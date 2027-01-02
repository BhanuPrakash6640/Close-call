"""Find possible near misses in straight-down road video.

  python close_call.py run video.mp4 --weights vehicles.pt --out results
  python close_call.py run --tracks tracks.csv --fps 25 --px-per-m 16 --out results
  python close_call.py run steady.mp4 --tracks tracks.csv --fps 25 --px-per-m 16 --out results
  python close_call.py score results/labels.csv
"""
import argparse, json, math
from pathlib import Path

import cv2
import numpy as np
import pandas as pd
from scipy.signal import savgol_filter

GAPS = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0]
ANGLES = [15, 30, 45, 60]
CELL_M = 0.25
FAST = 4.0
MIN_SPEED = 2.0
WINDOW = 2.5
FLOOR = dict(brake=1.5, jerk=0.0, yaw=10.0)


# ---------- video to tracks ----------

def frames(video, step, start, seconds):
    cap = cv2.VideoCapture(str(video))
    fps = cap.get(cv2.CAP_PROP_FPS)
    cap.set(cv2.CAP_PROP_POS_MSEC, start * 1000)
    i = 0
    while (seconds is None or i < seconds * fps) and cap.grab():
        if i % step == 0:
            ok, f = cap.retrieve()
            if ok:
                yield i // step, f
        i += 1
    cap.release()


def predict_size(img):
    return (max(img.shape[:2]) + 31) // 32 * 32


def find_px_per_m(model, video, a, ref):
    """Try several zooms, keep the ones where the model sees most, and measure the reference vehicle there."""
    n = sum(1 for _ in frames(video, a.step * 25, a.start, a.seconds))
    pics = [f for i, f in frames(video, a.step * 25, a.start, a.seconds) if i % max(1, n // 4) == 0][:4]
    tests = []
    for z in np.geomspace(0.25, 1.3, 8):
        size, score = [], 0.0
        for f in pics:
            g = cv2.resize(f, None, fx=z, fy=z, interpolation=cv2.INTER_AREA if z < 1 else cv2.INTER_CUBIC)
            o = model.predict(g, imgsz=predict_size(g), conf=0.3, max_det=1000, device=a.device, verbose=False)[0].obb
            if o is not None and len(o):
                size += list(o.xywhr[o.cls.int() == ref, 2:4].max(1).values.cpu().numpy() / z)
                score += float(o.conf.sum())
        if len(size) >= 5:
            tests.append((score, float(np.median(size))))
    if not tests:
        raise SystemExit("Too few reference vehicles to work out the scale. Pass --px-per-m.")
    best = max(t[0] for t in tests)
    return float(np.median([t[1] for t in tests if t[0] > best * 0.8])) / a.ref_length


def track(a):
    from ultralytics import YOLO
    model = YOLO(a.weights)
    names = [model.names[i] for i in sorted(model.names)]
    cap = cv2.VideoCapture(str(a.video))
    fps, w, h = (cap.get(p) for p in (cv2.CAP_PROP_FPS, cv2.CAP_PROP_FRAME_WIDTH, cv2.CAP_PROP_FRAME_HEIGHT))
    cap.release()
    if not fps or not w:
        raise SystemExit(f"Can't read {a.video}")
    a.step = max(1, round(fps / 25))
    video_ppm = a.px_per_m
    if video_ppm is None:
        if a.ref_class not in names:
            raise SystemExit(f"--ref-class must be one of {names}, or pass --px-per-m")
        video_ppm = find_px_per_m(model, a.video, a, names.index(a.ref_class))
    zoom = a.zoom or float(np.clip(a.work_px_per_m / video_ppm, 0.2, 1.5))
    ppm, size = video_ppm * zoom, (int(w * zoom) // 2 * 2, int(h * zoom) // 2 * 2)
    print(f"{w:.0f}x{h:.0f} at {fps:.2f} fps, {video_ppm:.1f} px per metre, zoom {zoom:.2f}")

    orb, bf = cv2.ORB_create(2000), cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
    ref, A, rows, warps, back = None, np.float64([[1, 0, 0], [0, 1, 0]]), [], [], []
    for i, f in frames(a.video, a.step, a.start, a.seconds):
        s = min(1, 1280 / f.shape[1])
        k, d = orb.detectAndCompute(cv2.cvtColor(cv2.resize(f, None, fx=s, fy=s, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY), None)
        pts = np.float32([p.pt for p in k]) / s
        if d is not None and ref is None:
            ref = (pts, d)
        elif d is not None:
            m = bf.match(d, ref[1])
            if len(m) > 30:
                E, inl = cv2.estimateAffinePartial2D(pts[[x.queryIdx for x in m]], ref[0][[x.trainIdx for x in m]], ransacReprojThreshold=2)
                if E is not None and inl.sum() > 25:
                    A = E
        warps.append(A * zoom)
        g = cv2.warpAffine(f, warps[-1], size)
        if i % 250 == 0 and len(back) < 45:
            back.append(g)
        o = model.track(g, imgsz=predict_size(g), conf=0.2, max_det=1000, persist=True, tracker="bytetrack.yaml", device=a.device, verbose=False)[0].obb
        if o is not None and o.id is not None:
            for q, t, c in zip(o.xywhr.cpu().numpy(), o.id.int().tolist(), o.cls.int().tolist()):
                rows.append((i, t, names[c], q[0], q[1], max(q[2:4]), min(q[2:4])))
        if i % 500 == 0:
            print("frame", i)
    df = pd.DataFrame(rows, columns=["frame", "id", "cls", "x", "y", "L", "W"])
    if df.empty:
        raise SystemExit("Nothing was tracked. Check the weights and the camera angle.")
    df.to_csv(a.out / "tracks.csv", index=False)
    np.save(a.out / "warps.npy", np.stack(warps))
    cv2.imwrite(str(a.out / "background.png"), np.median(np.stack(back), 0).astype(np.uint8))
    return df, fps / a.step, ppm


# ---------- tracks to near misses ----------

def clean(df, rate, ppm):
    out = {}
    for tid, g in df.groupby("id"):
        g = g.drop_duplicates("frame").sort_values("frame")
        if len(g) < rate:
            continue
        fr = np.arange(g.frame.iloc[0], g.frame.iloc[-1] + 1)
        rx, ry = (np.interp(fr, g.frame, g[c]) for c in ("x", "y"))
        n = max(3, int(rate * 0.4) | 1)
        x, y = (np.convolve(np.pad(v, n // 2, mode="edge"), np.ones(n) / n, "valid") for v in (rx, ry))
        if np.hypot(x - x[0], y - y[0]).max() < 5 * ppm or len(fr) < 2 * rate:
            continue
        k, j = max(1, int(rate * 0.2)), np.arange(len(x))
        lo, hi = np.maximum(j - k, 0), np.minimum(j + k, len(x) - 1)
        vx, vy = (x[hi] - x[lo]) / (hi - lo) * rate, (y[hi] - y[lo]) / (hi - lo) * rate
        sp = np.hypot(vx, vy) / ppm
        moving = np.where(sp > 1)[0]
        if not len(moving):
            continue
        last = np.maximum.accumulate(np.where(sp > 1, j, -1))
        ang = np.arctan2(vy, vx)[np.where(last < 0, moving[0], last)]
        out[tid] = dict(fr=fr, x=x, y=y, sp=sp, ang=ang, L=g.L.median(), W=g.W.median(), cls=g.cls.mode()[0], **motion(rx, ry, rate, ppm))
    return out


def motion(x, y, rate, ppm):
    """Braking (m/s2), jerk (m/s3) and turning (deg/s) at every frame. Ends are dropped: smoothing is unreliable there."""
    n = int(rate * 0.8) | 1
    vx, vy = (savgol_filter(v / ppm, n, 2, deriv=1, delta=1 / rate) for v in (x, y))
    sp = savgol_filter(np.hypot(vx, vy), n, 2)
    acc = savgol_filter(np.hypot(vx, vy), n, 2, deriv=1, delta=1 / rate)
    jerk = np.gradient(acc, 1 / rate)
    yaw = np.degrees(savgol_filter(np.unwrap(np.arctan2(vy, vx)), n, 2, deriv=1, delta=1 / rate))
    yaw[sp < MIN_SPEED] = np.nan
    for v in (acc, jerk, yaw):
        v[:n // 2] = v[-(n // 2):] = np.nan
    return dict(acc=acc, jerk=jerk, yaw=yaw)


def occupancy(tracks, cell):
    """For each square of road, when each vehicle entered it and left it."""
    cells = {}
    for tid, t in tracks.items():
        keys, js = [], []
        for j in range(len(t["fr"])):
            ca, sa = abs(np.cos(t["ang"][j])), abs(np.sin(t["ang"][j]))
            hx, hy = (ca * t["L"] + sa * t["W"]) / 2, (sa * t["L"] + ca * t["W"]) / 2
            gx, gy = np.meshgrid(np.arange(math.floor((t["x"][j] - hx) / cell), math.ceil((t["x"][j] + hx) / cell) + 1),
                                 np.arange(math.floor((t["y"][j] - hy) / cell), math.ceil((t["y"][j] + hy) / cell) + 1))
            dx, dy = (gx + 0.5) * cell - t["x"][j], (gy + 0.5) * cell - t["y"][j]
            ca, sa = np.cos(t["ang"][j]), np.sin(t["ang"][j])
            inside = (abs(dx * ca + dy * sa) <= t["L"] / 2) & (abs(dy * ca - dx * sa) <= t["W"] / 2)
            keys.append(np.stack([gx[inside], gy[inside]], 1))
            js.append(np.full(inside.sum(), j))
        keys, js = np.concatenate(keys), np.concatenate(js)
        if not len(keys):
            continue
        u, inv = np.unique(keys, axis=0, return_inverse=True)
        inv = inv.ravel()
        first, last = np.full(len(u), len(t["fr"])), np.full(len(u), -1)
        np.minimum.at(first, inv, js)
        np.maximum.at(last, inv, js)
        for (cx, cy), f, l in zip(u.tolist(), first.tolist(), last.tolist()):
            cells.setdefault((cx, cy), []).append((int(t["fr"][f]), int(t["fr"][l]), f, l, tid))
    for v in cells.values():
        v.sort()
    return cells


def crossings(tracks, cells, rate, ppm, max_gap, min_angle, max_angle=150):
    """The closest crossing of every pair, before repeats are merged."""
    cell, best = CELL_M * ppm, {}
    for (cx, cy), v in cells.items():
        for a, b in zip(v, v[1:]):
            gap = (b[0] - a[1] - 1) / rate
            if not 0 <= gap <= max_gap:
                continue
            A, B = tracks[a[4]], tracks[b[4]]
            turn = abs((np.degrees(A["ang"][a[3]] - B["ang"][b[2]]) + 180) % 360 - 180)
            if turn < min_angle or A["sp"][a[3]] < MIN_SPEED or B["sp"][b[2]] < MIN_SPEED:
                continue
            key = (min(a[4], b[4]), max(a[4], b[4]))
            if key not in best or gap < best[key]["exact"]:
                best[key] = dict(gap=round(gap, 2), exact=gap, frame=int(b[0]), first=a[4], second=b[4], first_type=A["cls"], second_type=B["cls"],
                                 angle=round(turn), x=round((cx + 0.5) * cell), y=round((cy + 0.5) * cell))
    keep = []
    for e in best.values():
        A, B = tracks[e["first"]], tracks[e["second"]]
        speed = lambda t, f: float(t["sp"][int(np.clip(f - t["fr"][0], 0, len(t["sp"]) - 1))])
        e["fast"] = round(max(speed(B, e["frame"]), speed(A, e["frame"] - 1 - round(e["gap"] * rate))), 1)
        if (e["frame"] - max(A["fr"][0], B["fr"][0])) / rate < 0.5 or e["fast"] < FAST or e["angle"] > max_angle:
            continue
        pa, pb = (np.stack([t[c][abs(t["fr"] - e["frame"]) <= max(2, e["gap"] + 1) * rate] for c in ("x", "y")], 1) for t in (A, B))
        if np.linalg.norm(pa[:, None] - pb[None], axis=2).min() / ppm < 0.5:
            keep.append(e)
    return keep


def merge(found, rate, ppm):
    """Count one moment once, keeping its smallest gap."""
    kept = []
    for e in sorted(found, key=lambda e: (e["gap"], e["frame"])):
        if not any(abs(e["frame"] - k["frame"]) < 2 * rate and (math.hypot(e["x"] - k["x"], e["y"] - k["y"]) < 4 * ppm
                   or {e["first"], e["second"]} & {k["first"], k["second"]}) for k in kept):
            kept.append(e)
    return sorted(kept, key=lambda e: e["frame"])


# ---------- did anyone brake or swerve? ----------

def peak(t, end, rate):
    """Hardest braking, sharpest negative jerk and fastest turn in the WINDOW seconds before `end`."""
    m = (t["fr"] > end - WINDOW * rate) & (t["fr"] <= end)
    acc, jerk, yaw = t["acc"][m], t["jerk"][m], t["yaw"][m]
    if np.isfinite(acc).sum() < 0.6 * WINDOW * rate:
        return None
    return dict(brake=max(0.0, -np.nanmin(acc)), jerk=max(0.0, -np.nanmin(jerk)), yaw=float(np.nanmax(abs(yaw))) if np.isfinite(yaw).any() else 0.0)


def normal_driving(tracks, busy, rate, pct):
    """What the same vehicle types do when they aren't in a close crossing."""
    rows = []
    for tid, t in tracks.items():
        if tid in busy:
            continue
        for end in range(int(t["fr"][0] + WINDOW * rate), int(t["fr"][-1]) + 1, int(WINDOW * rate)):
            m = (t["fr"] > end - WINDOW * rate) & (t["fr"] <= end)
            p = peak(t, end, rate) if t["sp"][m].max() >= FAST else None
            if p:
                rows.append(dict(cls=t["cls"], **p))
    d = pd.DataFrame(rows, columns=["cls", "brake", "jerk", "yaw"])
    if len(d) < 30:
        return None, None, d
    cut = lambda g: {k: max(FLOOR[k], float(g[k].quantile(pct / 100))) for k in FLOOR}
    limit = {c: cut(g if len(g) >= 30 else d) for c, g in d.groupby("cls")}
    limit[None] = cut(d)
    fires = float(np.mean([r.brake > limit[r.cls]["brake"] or r.yaw > limit[r.cls]["yaw"] for r in d.itertuples()]))
    return limit, fires, d


def cond_pet(e, A, B, limit, rate):
    """Conditional PET, after Bhavsar et al. 2026: the follower was too fast for the gap, and it braked or turned
    between the leader reaching the spot and the follower reaching it."""
    dx, dy, ca, sa = e["x"] - A["x"], e["y"] - A["y"], np.cos(A["ang"]), np.sin(A["ang"])
    on = (abs(dx * ca + dy * sa) <= A["L"] / 2 + 4) & (abs(dy * ca - dx * sa) <= A["W"] / 2 + 4) & (A["fr"] < e["frame"])
    t1 = int(A["fr"][on][0]) if on.any() else e["frame"] - 1 - round(e["exact"] * rate)
    speed = float(B["sp"][B["fr"] <= max(t1, B["fr"][0] + 2)].mean())
    critical = 2 * 9.8 * 0.8 * e["exact"]
    m = (B["fr"] >= t1) & (B["fr"] <= e["frame"])
    acc, yaw = B["acc"][m], B["yaw"][m]
    act = "unknown"
    if limit and np.isfinite(acc).any():
        lim = limit.get(B["cls"], limit[None])
        turned = np.isfinite(yaw).any() and np.nanmax(abs(yaw)) > lim["yaw"]
        act = "yes" if -np.nanmin(acc) > lim["brake"] or turned else "no"
    both = "no" if speed <= critical or act == "no" else act
    return dict(follower_speed=round(speed, 1), critical_speed=round(critical, 1), follower_reacted=act, cond_pet=both)


def add_reactions(events, tracks, limit, rate):
    for e in events:
        e.update(cond_pet(e, tracks[e["first"]], tracks[e["second"]], limit, rate))
        known = 0
        for who in ("first", "second"):
            t, act = tracks[e[who]], ""
            p = peak(t, e["frame"], rate) if limit else None
            if p:
                known += 1
                lim = limit.get(t["cls"], limit[None])
                act = "+".join(n for n, k in (("braked", "brake"), ("swerved", "yaw")) if p[k] > lim[k]) or "no"
                e.update({f"{who}_{k}": round(v, 1) for k, v in p.items()})
            e[f"{who}_reaction"] = act or "unknown"
        acts = [e["first_reaction"], e["second_reaction"]]
        e["evasive"] = "yes" if any(x not in ("no", "unknown") for x in acts) else "no" if known == 2 else "unknown"
    return events


# ---------- checking by hand ----------

def clips(a, events, rate, tracks):
    folder = a.out / "clips"
    folder.mkdir(exist_ok=True)
    half = 240
    if a.tracks:
        a.step, size, warps = 1, None, None
    else:
        warps = np.load(a.out / "warps.npy")
        size = cv2.imread(str(a.out / "background.png")).shape[1::-1]
    pre, post = int(1.5 * rate), int(1.5 * rate)
    jobs, need = [], {}
    for e in events:
        w = cv2.VideoWriter(str(folder / f"{e['event']:03d}.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), rate / 2, (2 * half, 2 * half))
        jobs.append(w)
        for f in range(e["frame"] - pre, e["frame"] + post):
            need.setdefault(f, []).append((e, w))
    for i, f in frames(a.video, a.step, a.start, a.seconds):
        for e, w in need.get(i, []):
            g = f.copy() if warps is None else cv2.warpAffine(f, warps[i], size)
            for who, col in (("first", (0, 200, 255)), ("second", (60, 60, 255))):
                t = tracks[e[who]]
                j = i - t["fr"][0]
                if 0 <= j < len(t["fr"]):
                    cv2.polylines(g, [np.int32(cv2.boxPoints(((t["x"][j], t["y"][j]), (t["L"], t["W"]), np.degrees(t["ang"][j]))))], True, col, 2, cv2.LINE_AA)
            g = cv2.copyMakeBorder(g, half, half, half, half, cv2.BORDER_CONSTANT)
            w.write(g[e["y"]:e["y"] + 2 * half, e["x"]:e["x"] + 2 * half])
    for w in jobs:
        w.release()


def score(path):
    d = pd.read_csv(path)
    ans = d["real"].astype(str).str.strip().str.lower()
    yes, no = ans.isin(["yes", "y", "1", "true", "1.0"]), ans.isin(["no", "n", "0", "false", "0.0"])
    n = int((yes | no).sum())
    if not n:
        raise SystemExit("Fill the 'real' column with yes or no first.")

    def line(name, k, n):
        if n:
            p, z = k / n, 1.96
            mid, half = (p + z * z / 2 / n) / (1 + z * z / n), z * math.sqrt(p * (1 - p) / n + z * z / 4 / n / n) / (1 + z * z / n)
            print(f"{name}: {k} of {n} are real, {p:.0%} (95% range {max(0, mid - half):.0%} to {min(1, mid + half):.0%})")
    line("All checked", int(yes.sum()), n)
    for col, name in (("evasive", "Someone reacted"), ("follower_reacted", "Follower reacted in time"), ("cond_pet", "condPET")):
        for v in ("yes", "no") if col in d else ():
            m = d[col].astype(str) == v
            line(f"{name} = {v}", int((yes & m).sum()), int(((yes | no) & m).sum()))
    print(f"{len(d) - n} not checked yet")


# ---------- the whole run ----------

def run(a):
    a.out.mkdir(parents=True, exist_ok=True)
    if a.tracks:
        if not (a.fps and a.px_per_m):
            raise SystemExit("--tracks also needs --fps and --px-per-m")
        df, rate, ppm = pd.read_csv(a.tracks), a.fps, a.px_per_m
        missing = {"frame", "id", "cls", "x", "y", "L", "W"} - set(df.columns)
        if missing:
            raise SystemExit(f"{a.tracks} is missing columns: {sorted(missing)}")
    elif a.video and a.weights:
        if a.ref_length is None and not a.px_per_m:
            if a.ref_class.lower() != "auto":
                raise SystemExit(f"Add --ref-length: how long is a {a.ref_class} in metres? The scale is wrong without it (a sedan is about 4.3)")
            a.ref_length = 2.6
        df, rate, ppm = track(a)
    else:
        raise SystemExit("Give a video and --weights, or --tracks")

    tracks = clean(df, rate, ppm)
    print(len(tracks), "moving vehicles. Measuring the gaps...")
    cells = occupancy(tracks, CELL_M * ppm)
    top = max(GAPS + [a.max_gap])
    found = {ang: crossings(tracks, cells, rate, ppm, top, ang) for ang in sorted(set(ANGLES + [a.min_angle]))}
    busy = {i for e in found[min(found)] for i in (e["first"], e["second"])}
    limit, fires, base = normal_driving(tracks, busy, rate, a.percentile)
    pick = lambda gap, ang: add_reactions(merge([dict(e) for e in found[ang] if e["exact"] <= gap], rate, ppm), tracks, limit, rate)

    table = []
    for ang in sorted(found):
        for gap in sorted(set(GAPS + [a.max_gap])):
            ev = pick(gap, ang)
            table.append(dict(max_gap=gap, min_angle=ang, events=len(ev), evasive=sum(e["evasive"] == "yes" for e in ev), unknown=sum(e["evasive"] == "unknown" for e in ev)))
    table = pd.DataFrame(table)
    table.to_csv(a.out / "sensitivity.csv", index=False)

    events = pick(a.max_gap, a.min_angle)
    for n, e in enumerate(events, 1):
        e.update(event=n, time=round(e["frame"] / rate, 1))
    cols = ["event", "time", "gap", "angle", "fast", "first_type", "second_type", "evasive", "follower_reacted", "follower_speed", "critical_speed", "cond_pet", "first_reaction", "second_reaction", "x", "y", "frame", "first", "second"]
    cols += [f"{w}_{k}" for w in ("first", "second") for k in ("brake", "jerk", "yaw")]
    ev = pd.DataFrame(events).reindex(columns=cols)
    ev.to_csv(a.out / "events.csv", index=False)
    labels = a.out / "labels.csv"
    if labels.exists():
        print("labels.csv already exists, so it was left alone")
    else:
        ev[["event", "time", "gap", "evasive", "follower_reacted", "cond_pet"]].assign(real="").to_csv(labels, index=False)
    chance = None if fires is None else 1 - (1 - fires) ** 2
    json.dump(dict(fps=rate, px_per_m=ppm, max_gap=a.max_gap, min_angle=a.min_angle, vehicles=len(tracks), events=len(ev),
                   evasive=int((ev.evasive == "yes").sum()), unknown=int((ev.evasive == "unknown").sum()), chance_rate=chance,
                   normal_windows=len(base), limits={str(k): v for k, v in (limit or {}).items() if k is not None}), open(a.out / "summary.json", "w"), indent=1)
    if a.video and not a.no_clips and len(ev):
        clips(a, events, rate, tracks)

    typical = float(np.median([np.percentile(t["sp"], 75) for t in tracks.values()])) * 3.6 if tracks else 0
    print(f"Scale: {ppm:.1f} px per metre. Typical moving speed: {typical:.0f} km/h. If that looks wrong, the scale is wrong.")
    print(f"\n{len(ev)} possible near misses (gap up to {a.max_gap} s, angle {a.min_angle} to 150)")
    if chance is None:
        print("Too little normal driving in this video to judge braking and swerving")
    else:
        known = int((ev.evasive != "unknown").sum())
        print(f"{int((ev.evasive == 'yes').sum())} of the {known} that could be judged had hard braking or a sharp turn. By chance you'd expect about {chance:.0%}.")
    if len(ev):
        print(f"{int((ev.cond_pet == 'yes').sum())} of them also pass condPET (too fast for the gap, and the follower reacted)")
    print("\nEvents by gap (down) and smallest crossing angle (across):")
    print(table.pivot(index="max_gap", columns="min_angle", values="events").to_string())
    print(f"\nSaved in {a.out}. Fill the 'real' column of labels.csv, then run: python close_call.py score {labels}")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run", help="video or tracks in, near misses out")
    r.add_argument("video", nargs="?")
    r.add_argument("--weights", help="a YOLO rotated-box (OBB) model")
    r.add_argument("--tracks", help="skip detection: a CSV with frame,id,cls,x,y,L,W in pixels. Add the video too if you want clips; its frames must match")
    r.add_argument("--fps", type=float, help="frame rate of --tracks")
    r.add_argument("--px-per-m", type=float, help="pixels per metre. Worked out from --ref-class if left out")
    r.add_argument("--ref-class", default="auto", help="vehicle type used to work out the scale")
    r.add_argument("--ref-length", type=float, help="its real length in metres. Needed unless the class is auto (2.6)")
    r.add_argument("--work-px-per-m", type=float, default=16.15, help="scale the video to this before detecting")
    r.add_argument("--zoom", type=float, help="set the resize factor yourself")
    r.add_argument("--start", type=float, default=0)
    r.add_argument("--seconds", type=float)
    r.add_argument("--max-gap", type=float, default=1.0)
    r.add_argument("--min-angle", type=int, default=45)
    r.add_argument("--percentile", type=float, default=95, help="how unusual braking or turning must be to count")
    r.add_argument("--device", default=None)
    r.add_argument("--no-clips", action="store_true")
    r.add_argument("--out", type=Path, default=Path("results"))
    s = sub.add_parser("score", help="precision from your hand-checked labels.csv")
    s.add_argument("labels")
    a = p.parse_args()
    run(a) if a.cmd == "run" else score(a.labels)
