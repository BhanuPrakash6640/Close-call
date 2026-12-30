import * as T from 'three';
import {EffectComposer} from './lib/postprocessing/EffectComposer.js';
import {RenderPass} from './lib/postprocessing/RenderPass.js';
import {UnrealBloomPass} from './lib/postprocessing/UnrealBloomPass.js';
import {OutputPass} from './lib/postprocessing/OutputPass.js';
const $=s=>document.querySelector(s),cl=(v,a=0,b=1)=>Math.min(b,Math.max(a,v)),mix=(a,b,t)=>a+(b-a)*t,ease=t=>(t=cl(t),t*t*(3-2*t));
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches,small=innerWidth<860;
const [D,L]=await Promise.all(['traffic.json','events.json'].map(f=>fetch(f).then(r=>r.json())));
const {fps,ppm,w,h}=D,GW=w/ppm,GH=h/ppm,X=x=>x/ppm-GW/2,Z=y=>y/ppm-GH/2,END=44.3;

// ---------- renderer with glow ----------
const box=$('#scene'),R=new T.WebGLRenderer({antialias:false,powerPreference:'high-performance'});R.setPixelRatio(Math.min(devicePixelRatio,small?1.5:1.75));box.append(R.domElement);
const S=new T.Scene();S.background=new T.Color(0x05070b);const C=new T.PerspectiveCamera(34,1,1,600);
const comp=new EffectComposer(R,new T.WebGLRenderTarget(4,4,{type:T.HalfFloatType,samples:small?2:4}));comp.addPass(new RenderPass(S,C));const bloom=new UnrealBloomPass(new T.Vector2(256,256),.4,.45,.55);comp.addPass(bloom);comp.addPass(new OutputPass());

// ---------- road photo and live drone footage, both fading out at the edges ----------
const c=document.createElement('canvas');c.width=512;c.height=372;{const g=c.getContext('2d'),d=g.createImageData(512,372),s=(a,b,v)=>ease((v-a)/(b-a));for(let y=0;y<372;y++)for(let x=0;x<512;x++){const u=x/511,v=y/371,m=s(.03,.16,u)*s(0,.13,1-u)*s(0,.13,v)*s(.07,.2,1-v),i=(y*512+x)*4;d.data[i]=d.data[i+1]=d.data[i+2]=m*255;d.data[i+3]=255}g.putImageData(d,0,0)}
const fade=new T.CanvasTexture(c),plane=new T.PlaneGeometry(GW,GH),flat=(o,y,n)=>{const m=new T.Mesh(plane,new T.MeshBasicMaterial({alphaMap:fade,transparent:true,depthWrite:false,...o}));m.rotation.x=-Math.PI/2;m.position.y=y;m.renderOrder=n;S.add(m);return m};
const photo=await new T.TextureLoader().loadAsync('dark.jpg');photo.colorSpace=T.SRGBColorSpace;photo.anisotropy=8;const ground=flat({map:photo},0,-2);
const vid=Object.assign(document.createElement('video'),{muted:true,loop:true,playsInline:true}),vt=new T.VideoTexture(vid);vt.colorSpace=T.SRGBColorSpace;const film=flat({map:vt,opacity:0},.02,-1);let live=false;
fetch('media/junction.mp4').then(r=>r.blob()).then(b=>{vid.src=URL.createObjectURL(b);vid.oncanplay=()=>{live=true;vid.play().catch(()=>{})}}).catch(()=>{});

// ---------- one light trail per vehicle: x and z are the road, y is seconds ago ----------
const COL={0:[.75,.9,1],4:[1,.62,.16],1:[.25,1,.55],2:[.3,.6,1],3:[1,.35,.8]},pos=[],mid=[],col=[],ix=[],SEG=small?4:6;
for(const t of D.tracks){const n=t.x.length;if(n<20)continue;let P=[];for(let i=0;i<n;i+=3)P.push([X(t.x[i]),(t.f0+i)/fps,Z(t.y[i])]);
 P=P.map((_,i)=>{let a=[0,0,0],m=0;for(let j=-5;j<=5;j++){const q=P[i+j];if(q){a=a.map((v,k)=>v+q[k]);m++}}return a.map(v=>v/m)});
 const r=t.k===3?.3:t.k===2?.15:t.k===1?.12:.08,b=pos.length/3;
 P.forEach((p,i)=>{const q=P[Math.min(P.length-1,i+1)],o=P[Math.max(0,i-1)];let dx=q[0]-o[0],dz=q[2]-o[2];const l=Math.hypot(dx,dz)||1;dx/=l;dz/=l;for(let s=0;s<SEG;s++){const a=s/SEG*6.2832,u=Math.cos(a)*r,v=Math.sin(a)*r;pos.push(-dz*u,v,dx*u);mid.push(...p);col.push(...COL[t.k])}
  if(i)for(let s=0;s<SEG;s++){const A=b+(i-1)*SEG+s,B=b+(i-1)*SEG+(s+1)%SEG;ix.push(A,B,A+SEG,B,B+SEG,A+SEG)}})}
const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('mid',new T.Float32BufferAttribute(mid,3));g.setAttribute('col',new T.Float32BufferAttribute(col,3));g.setIndex(ix);
const U={k:{value:1},now:{value:0},span:{value:40},vis:{value:1}};
const trails=new T.Mesh(g,new T.ShaderMaterial({uniforms:U,transparent:true,side:T.DoubleSide,vertexShader:`attribute vec3 mid,col;uniform float k,now;varying vec3 c;varying float age;void main(){age=now-mid.y;c=col;gl_Position=projectionMatrix*modelViewMatrix*vec4(vec3(mid.x,max(age,0.)*k,mid.z)+position,1.);}`,
 fragmentShader:`uniform float span,vis;varying vec3 c;varying float age;void main(){if(age<0.||age>span)discard;float f=pow(1.-age/span,.7);gl_FragColor=vec4(c*(.34+.24*f+exp(-age*2.2)*1.4),(1.-smoothstep(.62,1.,age/span))*vis);}`}));trails.frustumCulled=false;S.add(trails);

// ---------- close calls: each one drops onto the road ----------
const P=L.patch,inP=e=>e.x>=P.x&&e.x<=P.x+P.w&&e.y>=P.y&&e.y<=P.y+P.h,rain=new T.Group(),corner=new T.Group();S.add(rain,corner);const glow=(...v)=>new T.MeshBasicMaterial({color:new T.Color(...v),transparent:true,depthWrite:false,side:T.DoubleSide});
const ball=new T.SphereGeometry(.72,18,14),ringG=new T.RingGeometry(.88,1,40),tailG=new T.CylinderGeometry(.07,.07,7,6);
const drops=[...L.events].sort((a,b)=>a.t-b.t).map((e,i)=>{const d=new T.Mesh(ball,glow(1.7,.2,.1)),tail=new T.Mesh(tailG,glow(1.4,.2,.1)),rip=new T.Mesh(ringG,glow(2,.3,.16));rip.rotation.x=-Math.PI/2;rip.position.set(X(e.x),.12,Z(e.y));rain.add(d,tail,rip);return{e,d,tail,rip,at:.2+i/L.events.length*2.1}});
const edge=glow(1.6,1.6,1.6);{const x0=X(P.x),x1=X(P.x+P.w),z0=Z(P.y),z1=Z(P.y+P.h);for(const[a,b,q,d]of[[x0,z0,x1,z0],[x1,z0,x1,z1],[x1,z1,x0,z1],[x0,z1,x0,z0]]){const l=Math.hypot(q-a,d-b),m=new T.Mesh(new T.BoxGeometry(a===q?.3:l+.3,.1,a===q?l+.3:.3),edge);m.position.set((a+q)/2,.15,(b+d)/2);corner.add(m)}}

// ---------- pick a dot ----------
const names={bike:'bike or rickshaw',auto:'auto-rickshaw',car:'car',heavy:'truck or bus'},list=[...L.events].sort((a,b)=>a.gap-b.gap),clock=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');let picked=0;
function pick(i){picked=(i+list.length)%list.length;const e=list[picked],a=names[e.a];$('#pick').innerHTML=`<b>${e.gap.toFixed(2)} s</b><p>${a[0].toUpperCase()+a.slice(1)} first, then ${names[e.b]}. ${clock(e.t+10)} into the video.</p>`}
pick(0);$('#prev').onclick=()=>pick(picked-1);$('#next').onclick=()=>pick(picked+1);

// ---------- the story: what each scroll step looks like ----------
const PX=X(P.x+P.w/2),PZ=Z(P.y+P.h/2),steps=[
 {r:66,h:78,a:-.32,x:2,y:0,z:1,k:.5,span:6,film:.85,late:0,vis:1,rain:0,box:0,glow:.22,gnd:1},
 {r:122,h:45,a:-.95,x:1,y:19,z:0,k:1.16,span:40,film:0,late:1,vis:1,rain:0,box:0,glow:.5,gnd:1.2},
 {r:74,h:84,a:-.25,x:3,y:0,z:-1,k:.05,span:2,film:0,late:1,vis:0,rain:1,box:0,glow:.3,gnd:1.55},
 {r:14,h:72,a:-.05,x:PX-5,y:0,z:PZ,k:.05,span:2,film:0,late:1,vis:0,rain:1,box:1,glow:.3,gnd:1.55}];
const secs=[...document.querySelectorAll('.step')],now={...steps[0]};let where=0,rainT=0,turn=0,vel=0,clk=8,shown=-1,last=performance.now();
function target(){const y=scrollY,tops=secs.map(s=>s.offsetTop);let i=0;while(i<tops.length-1&&y>=tops[i+1])i++;where=i<tops.length-1?i+ease((y-tops[i])/(tops[i+1]-tops[i])*1.7-.45):i;const j=Math.min(steps.length-1,Math.floor(where)),a=steps[j],b=steps[Math.min(steps.length-1,j+1)],q=where-j,o={};for(const n in a)o[n]=mix(a[n],b[n],q);return o}
// drag sideways to turn the tower
let grab=null;R.domElement.addEventListener('pointerdown',e=>{grab={x:e.clientX,moved:0};R.domElement.setPointerCapture(e.pointerId)});
R.domElement.addEventListener('pointermove',e=>{if(!grab)return;const d=e.clientX-grab.x;grab.x=e.clientX;grab.moved+=Math.abs(d);turn-=d*.006;vel=-d*.006});
R.domElement.addEventListener('pointerup',e=>{if(grab&&grab.moved<7&&now.box>.5){let best=-1,bd=30;list.forEach((v,i)=>{const p=new T.Vector3(X(v.x),.35,Z(v.y)).project(C),d=Math.hypot((p.x+1)/2*innerWidth-e.clientX,(1-p.y)/2*innerHeight-e.clientY);if(d<bd){bd=d;best=i}});if(best>=0)pick(best)}grab=null});R.domElement.addEventListener('pointercancel',()=>grab=null);
let W=0,H=0;function size(){if(innerWidth===W&&Math.abs(innerHeight-H)<120&&small)return;W=innerWidth;H=innerHeight;R.setSize(W,H,false);comp.setPixelRatio(R.getPixelRatio());comp.setSize(W,H);bloom.setSize(W/2,H/2);C.aspect=W/H;C.updateProjectionMatrix()}addEventListener('resize',size);size();

function draw(dt,t){const o=target(),v=calm?1:1-Math.exp(-dt*4.5);for(const n in now)now[n]+=(o[n]-now[n])*v;
 if(!grab){turn+=vel;vel*=.93;turn*=1-dt*(where>1.5?3:.25)}
 clk=live&&vid.readyState>1?vid.currentTime:(clk+dt)%35;U.now.value=mix(clk,END,ease(now.late));U.k.value=now.k;U.span.value=now.span;U.vis.value=now.vis;trails.visible=now.vis>.01;
 film.material.opacity=live?now.film:0;if(live){if(now.film<.01&&!vid.paused)vid.pause();else if(now.film>=.01&&vid.paused&&!document.hidden)vid.play().catch(()=>{})}
 ground.material.color.setScalar(now.gnd);bloom.strength=now.glow;
 const on=where>1.55;rainT=on?rainT+dt*(calm?9:1):0;rain.visible=on;let n=0;const e=list[picked];
 if(on)for(const q of drops){const u=(rainT-q.at)/.42,s=u>0,y=u<1?46*(1-u*u):0;if(u>=1)n++;q.d.visible=s;q.tail.visible=s&&u<1;q.d.position.set(X(q.e.x),y+.35,Z(q.e.y));q.tail.position.set(X(q.e.x),y+4,Z(q.e.y));const m=(u-1)/1.5,me=q.e===e&&now.box>.4;q.rip.visible=me||m>0&&m<1;q.rip.scale.setScalar(me?2.1+.25*Math.sin(t/220):1+cl(m,0,9)*4.5);q.rip.material.opacity=me?1:cl(1-m);q.rip.material.color.setRGB(me?2:2,me?2:.3,me?2:.16);
  const out=!inP(q.e)&&!me?now.box:0;q.d.material.color.setRGB(me?2:mix(1.7,.42,out),me?2:mix(.2,.1,out),me?2:.1);q.d.scale.setScalar(u>=1?1+.6*Math.exp(-(u-1)*4):1)}
 if(n!==shown){shown=n;$('#num').textContent=n}corner.visible=now.box>.01;edge.opacity=now.box;
 const wide=C.aspect,far=small?Math.max(1,.95/wide):Math.max(1,1.5/wide),a=now.a+turn+(calm?0:Math.sin(t/9000)*.12*(1-now.box)*(where<1.6?1:.3));
 C.position.set(now.x+Math.sin(a)*now.r*far,now.y+(now.h-now.y)*far,now.z+Math.cos(a)*now.r*far);C.lookAt(now.x,now.y,now.z);const s=small?[0,.17]:[-.17,0];C.setViewOffset(W,H,s[0]*W,s[1]*H,W,H);comp.render()}
// if frames are slow, drop resolution first, then the glow, so weaker laptops and phones stay smooth
let slow=0,level=0;function tune(ms){if(ms>400||level>2)return;slow=slow*.94+ms*.06;if(slow>38&&performance.now()>4000){level++;slow=16;R.setPixelRatio(level===1?1:.8);bloom.enabled=level<3;R.setSize(W,H,false);comp.setPixelRatio(R.getPixelRatio());comp.setSize(W,H);bloom.setSize(W/2,H/2)}}
function frame(t){requestAnimationFrame(frame);tune(t-last);const dt=Math.min(.1,(t-last)/1000);last=t;const m=$('main').getBoundingClientRect(),q=$('.pairs').getBoundingClientRect();if(document.hidden||m.top<=0||q.top<=0&&q.bottom>=innerHeight)return;draw(dt,t)}
requestAnimationFrame(frame);window.__s={now,get where(){return where},get live(){return live},get n(){return shown}};
