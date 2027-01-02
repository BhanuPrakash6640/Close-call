# Close Call

**Finds the crashes that almost happened, from drone video of a road junction.**

**Live site: [close-call-ochre.vercel.app](https://close-call-ochre.vercel.app)**

Crashes get counted. Near misses usually don't, so nobody knows which corner is dangerous until someone gets hurt. Close Call follows the vehicles in a drone video and marks the moments when two of them cross the same spot a second or less apart.

<img src="docs/method.gif" width="400" alt="A motorbike's and a rickshaw's paths cross on the road, then stand up in 3D to show the 0.33 second gap between them">

*The trick is to draw time as height. Two paths that cross on the road pass at different heights, and the red gap is the time between them. Nothing really lifts off the road.*

## What it found

In 10 minutes at Polashi junction in Dhaka, it marked **71 possible close calls**. **36 of them are in one patch of about 14 by 11 metres.**

| About 0.1 s apart | 0.33 s apart |
|:---:|:---:|
| ![A cycle rickshaw crosses just in front of a bus](docs/rickshaw-bus.gif) | ![A motorbike crosses a spot, then a cycle rickshaw](docs/motorbike-rickshaw.gif) |
| A cycle rickshaw clears the front of a bus | A motorbike crosses, then a cycle rickshaw |

![The 71 close calls on the road, with the busiest corner outlined](docs/corner.jpg)

They're called *possible* because the tool only measures the gap. I then watched all 71 clips by hand: **20 were real** (28%, 95% range 19% to 40%), meaning someone braked hard, swerved, or they almost touched. With a gap of 0.5 seconds or less, 14 of 33 were real. Above that, 6 of 38. I was the only person checking.

## How it works

```mermaid
flowchart TD
    A[Drone video] --> B[Find vehicles<br/>YOLO26 rotated boxes]
    B --> C[Follow each one<br/>ByteTrack]
    A --> D[Steady the video<br/>ORB features]
    D --> C
    C --> E[Split the road into 25 cm squares<br/>and measure the gap in each one]
    E --> G[Filter and merge]
    G --> H[71 possible close calls]
```

The key idea is measuring **time**, not distance. For each 25 cm square of road, the code records when a vehicle leaves and when the next one arrives:

```
gap = second vehicle's arrival - first vehicle's exit
```

Road safety research calls this *post-encroachment time*. The nice part is that a time gap doesn't depend on getting the map scale exactly right.

## From 1,017 down to 71

My first version flagged 1,017 near misses in 10 minutes. That's more than one every second, which isn't believable. It was counting slow traffic and vehicles driving side by side.

| Step | Count | Rule |
|---|---:|---|
| First version | 1,017 | Gap under 1.5 s, crossing at 30° or more, both moving |
| Stricter | 111 | Gap of 1 s or less, 45° or more, the faster vehicle at 4 m/s or more, both tracked for at least 2 s |
| Really crossing | 105 | Paths pass within 0.5 m of each other, at 45° to 150° |
| Repeats merged | **71** | The same moment is only counted once |

## The detector

YOLO26s with rotated boxes, trained for 25 epochs on tiles from the DRASHTI-HaOBB drone images of Ahmedabad. Its 14 vehicle types are grouped into 4: bike, auto, car and heavy.

| Tested on 500 held-out tiles (20,477 vehicles) | Score |
|---|---:|
| mAP50 | 0.99 |
| mAP50-95 | 0.78 |

These scores are for Ahmedabad images like the ones it trained on. **They are not its accuracy on the Dhaka video**, which has no labels to test against.

## Does the result hold up?

**The time limit.** I picked 1 second, so I tried others on the same 10 minutes:

| Gap up to | Possible close calls | In the busiest corner |
|---|---:|---:|
| 0.5 s | 25 | 64% |
| 0.75 s | 50 | 58% |
| **1 s** | **71** | **49%** |
| 1.5 s | 109 | 40% |
| 2 s | 136 | 40% |

The count depends a lot on the limit. The corner doesn't: it's about 2% of the picture, and it stays the worst spot at every limit, more so at shorter gaps.

**Did anyone brake or swerve?** 64 of the 71 could be judged. 19 (30%) had hard braking or a sharp turn, against about 18% expected by chance. Most of those were vehicles already turning. Where paths crossed at 60° or more, it was 7 of 44 (16%), which is no more than chance. So these are close crossings at low speed, and I can't say drivers were reacting to danger.

**condPET check.** The tool also applies the idea from [Bhavsar et al. 2026](https://www.mdpi.com/2227-7080/14/7/442): the following vehicle must be too fast for the gap, and must brake or turn between the first vehicle arriving and its own arrival. None of the 71 pass both. Following vehicles average about 2.4 m/s as they approach, so only 2 of the 71 were above the critical speed. Both of those were real. My version is simpler than the paper's: it uses braking and turning limits, without their change-point step. The follower reacted in time in 6, of which 2 were real, too few to say anything. On this slow junction, a small gap is still the best single sign.

## What it gets wrong

- It covers 10 minutes at one junction. It finds close calls and doesn't predict crashes.
- A small gap isn't always dangerous. Some are slow vehicles passing behind each other.
- The model has no cycle-rickshaw type, so rickshaws are mostly labelled as bikes and some are missed. The website tells them apart by width.
- Distances and speeds could be off by about 20%, because the scale comes from typical vehicle sizes.
- It needs video filmed straight down. A normal CCTV angle won't work without retraining.

## Try it

**The website** is live at [close-call-ochre.vercel.app](https://close-call-ochre.vercel.app). It's plain HTML and JavaScript with no build step:

```bash
git clone https://github.com/BhanuPrakash6640/Close-call.git
cd Close-call
python -m http.server
```

Then open http://localhost:8000. As you scroll, one camera move goes from the drone video to the 71 close calls. You can drag to look around and click any dot.

![The website](docs/site.jpg)

**The detection** runs on Kaggle:

1. Run [`1_train_and_track.ipynb`](notebooks/1_train_and_track.ipynb) with a GPU. It downloads the data, trains the model and tracks the vehicles.
2. Run [`2_near_misses_and_videos.ipynb`](notebooks/2_near_misses_and_videos.ipynb) with the first notebook's output added as an input. No GPU needed. It writes `events.csv`, a review clip of each event, a heatmap and a 3D replay.

## Run it on your own video

[`close_call.py`](close_call.py) does everything in one command. It needs video filmed straight down and a YOLO rotated-box model.

```bash
pip install -r requirements.txt
python close_call.py run video.mp4 --weights vehicles.pt --out results
```

The scale comes from the length of one vehicle type, an auto (2.6 m) by default. If your model has no autos, name another type **and its real length**, for example `--ref-class Sedan --ref-length 4.3`. With the wrong length every speed is wrong and events go missing. The script prints the typical speed so you can check.

Already have tracks? Skip the detector. The CSV needs `frame,id,cls,x,y,L,W` in pixels, with x and y at the vehicle's centre:

```bash
python close_call.py run --tracks tracks.csv --fps 25 --px-per-m 16 --out results
```

| Output | What it is |
|---|---|
| `events.csv` | Each possible near miss, with the gap, angle, speed, braking, jerk and turning |
| `sensitivity.csv` | How the count changes for gaps of 0.5 to 2 s and crossing angles of 15° to 60° |
| `clips/` | A slowed-down clip of each event (needs the video) |
| `labels.csv` | Fill in `real` with yes or no while watching the clips |

Then get the precision with its 95% range:

```bash
python close_call.py score results/labels.csv
```

**Braking and swerving.** For each event, the script checks the 2.5 seconds before the second vehicle arrives. A vehicle counts as reacting if it braked or turned harder than 95% of ordinary driving by the same vehicle type in the same video. It also prints how often that happens by chance, so you can tell if the result means anything. Turning at the junction also counts as a sharp turn, so check the clips. Setting limits from ordinary driving follows the idea in [Bhavsar et al. (2026)](https://www.mdpi.com/2227-7080/14/7/442), but the rules here are simpler.

## What's in here

| Path | What it is |
|---|---|
| `close_call.py` | The whole pipeline in one script |
| `notebooks/` | Training, tracking and near-miss detection |
| `scene.js` | The 3D scene: lifted vehicles, trails, dots and the outlined corner (three.js) |
| `camera.js` | The camera move as you scroll |
| `page.js` | Text, counts and videos on the page |
| `events.json` | The 71 close calls: time, gap, vehicle types and position |
| `traffic.json` | 45 seconds of tracked vehicle paths |
| `media/` | The film and the clips used on the site |

The trained model isn't included. You can recreate it with the first notebook.

## Next

- Get a second person to check the same 71 clips
- Add a cycle-rickshaw type to the detector
- Run it on a junction in Hyderabad. If you have straight-down drone video of one, please [message me](https://www.linkedin.com/in/bhanu-prakash-reddy-369305393).

## Credits

- **Video:** [DRINF: Dhaka Road Intersection Nadir Footage](https://huggingface.co/datasets/hamimmahmud0/DRINF) by Hamim Mahmud, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), doi [10.57967/hf/10301](https://doi.org/10.57967/hf/10301). Cropped, steadied, recoloured and marked up. Close-ups in the film are sharpened with [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN), for looks only. The detection used the original video.
- **Training images:** [DRASHTI-HaOBB](https://zenodo.org/records/18278989), Bhavsar et al., Ahmedabad University, CC BY-NC-ND 4.0, doi [10.5281/zenodo.18278989](https://doi.org/10.5281/zenodo.18278989). Used for non-commercial training only. No images from it are in this repo.
- **Tools:** [Ultralytics YOLO](https://github.com/ultralytics/ultralytics) (AGPL-3.0), [three.js](https://threejs.org) (MIT), OpenCV and the Overpass font (OFL).

Built by [Bhanu Prakash Reddy](https://www.linkedin.com/in/bhanu-prakash-reddy-369305393), a computer science student in Hyderabad, India.
