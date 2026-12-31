import * as T from 'three';
import {EffectComposer} from './lib/postprocessing/EffectComposer.js';
import {RenderPass} from './lib/postprocessing/RenderPass.js';
import {UnrealBloomPass} from './lib/postprocessing/UnrealBloomPass.js';
import {OutputPass} from './lib/postprocessing/OutputPass.js';
import story from './camera.js';
const $=s=>document.querySelector(s),cl=(v,a=0,b=1)=>Math.min(b,Math.max(a,v)),mix=(a,b,t)=>a+(b-a)*t,E3=t=>{t=cl(t);return t*t*(3-2*t)},ss=(a,b,t)=>E3((t-a)/(b-a));
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches,small=innerWidth<860;
const [D,L]=await Promise.all(['traffic.json','events.json'].map(f=>fetch(f).then(r=>r.json())));
const {fps,ppm,w,h}=D,GW=w/ppm,GH=h/ppm,X=x=>x/ppm-GW/2,Z=y=>y/ppm-GH/2,FIRST=-8,LAST=849;

// ---------- renderer with glow ----------
const box3=$('#scene'),R=new T.WebGLRenderer({antialias:false,powerPreference:'high-performance'});R.setPixelRatio(Math.min(devicePixelRatio,small?1.5:1.75));box3.append(R.domElement);
const S=new T.Scene();S.background=new T.Color(0x05070b);const C=new T.PerspectiveCamera(34,1,.5,900);
const comp=new EffectComposer(R,new T.WebGLRenderTarget(4,4,{type:T.HalfFloatType,samples:small?2:4}));comp.addPass(new RenderPass(S,C));const bloom=new UnrealBloomPass(new T.Vector2(256,256),.4,.45,.6);comp.addPass(bloom);comp.addPass(new OutputPass());

// ---------- road photo and drone footage, both fading out at the edges ----------
const c=document.createElement('canvas');c.width=512;c.height=372;{const g=c.getContext('2d'),d=g.createImageData(512,372),s=(a,b,v)=>E3((v-a)/(b-a));for(let y=0;y<372;y++)for(let x=0;x<512;x++){const u=x/511,v=y/371,m=s(.03,.16,u)*s(0,.13,1-u)*s(0,.13,v)*s(.07,.2,1-v),i=(y*512+x)*4;d.data[i]=d.data[i+1]=d.data[i+2]=m*255;d.data[i+3]=255}g.putImageData(d,0,0)}
const fade=new T.CanvasTexture(c),plane=new T.PlaneGeometry(GW,GH),flat=(o,y,n)=>{const m=new T.Mesh(plane,new T.MeshBasicMaterial({alphaMap:fade,transparent:true,depthWrite:false,...o}));m.rotation.x=-Math.PI/2;m.position.y=y;m.renderOrder=n;S.add(m);return m};
const photo=await new T.TextureLoader().loadAsync('dark.jpg');photo.colorSpace=T.SRGBColorSpace;photo.anisotropy=8;const ground=flat({map:photo},0,-3);
// the footage is stepped frame by frame, so it always matches the tracked positions
const still=document.createElement('canvas');still.width=w;still.height=h;const pen=still.getContext('2d'),ft=new T.CanvasTexture(still);ft.colorSpace=T.SRGBColorSpace;ft.generateMipmaps=false;ft.minFilter=T.LinearFilter;ft.anisotropy=8;
const film=flat({map:ft},.01,-2),vid=Object.assign(document.createElement('video'),{muted:true,playsInline:true,preload:'auto'});let curF=null,wantF=0,busy=false,busyAt=0;
vid.onseeked=()=>{pen.drawImage(vid,0,0,w,h);ft.needsUpdate=true;curF=wantF;busy=false};
// every frame up to 360, then every fourth one, to keep the download small
const seek=(F,now)=>{F=cl(F,FIRST,LAST);F=F<360?Math.min(359,Math.round(F)):360+Math.min(122,Math.round((F-360)/4))*4;const i=F<360?F-FIRST:360-FIRST+(F-360)/4;if(!vid.readyState||F===curF||busy&&now-busyAt<900)return;busy=true;busyAt=now;wantF=F;vid.currentTime=(i+.5)/24};
fetch('media/junction.mp4').then(r=>r.blob()).then(b=>{vid.src=URL.createObjectURL(b);vid.load();if(small)vid.play().then(()=>vid.pause()).catch(()=>{})}).catch(()=>{});

// ---- tracks, smoothed. height = seconds since the lift began
const N0=150/fps,COL={0:[.75,.9,1],4:[1,.62,.16],1:[.25,1,.55],2:[.3,.6,1],3:[1,.35,.8]},HA=28540,HB=28324;
const sm=(v,r)=>v.map((_,i)=>{let a=0,m=0;for(let j=-r;j<=r;j++)if(v[i+j]!==undefined){const q=1-Math.abs(j)/(r+1);a+=v[i+j]*q;m+=q}return a/m});
const TR=D.tracks.filter(t=>t.x.length>=20).map(t=>{const x=sm(t.x,7),y=sm(t.y,7),c2=sm(t.a.map(a=>Math.cos(2*a)),9),s2=sm(t.a.map(a=>Math.sin(2*a)),9);return{id:t.id,k:t.k,L:t.L/ppm,W:t.W/ppm,f0:t.f0,n:x.length,x:x.map(X),z:y.map(Z),a:c2.map((c,i)=>Math.atan2(s2[i],c)/2)}});
const at=(t,F)=>{const i=cl(F-t.f0,0,t.n-1.001),j=Math.floor(i),u=i-j;return[mix(t.x[j],t.x[j+1],u),mix(t.z[j],t.z[j+1],u),t.a[Math.round(i)]]};
const U={k:{value:3},now:{value:0},n0:{value:N0},all:{value:0},top:{value:1}};
// light trails for everyone
{const pos=[],mid=[],col=[],ix=[],hot=[],SEG=small?4:6;for(const t of TR){const st=3,b=pos.length/3,r=t.k===3?.3:t.k===2?.15:t.k===1?.12:.08,hh=t.id===HA||t.id===HB?1:0;let m=0;let N=[1,0,0];for(let i=0;i<t.n;i+=st){const a=Math.max(0,i-4),q=Math.min(t.n-1,i+4);let T3=[t.x[q]-t.x[a],(q-a)/fps*2,t.z[q]-t.z[a]];const l=Math.hypot(...T3)||1;T3=T3.map(v=>v/l);let d=N[0]*T3[0]+N[1]*T3[1]+N[2]*T3[2];N=N.map((v,j)=>v-d*T3[j]);const nl=Math.hypot(...N)||1;N=N.map(v=>v/nl);const B=[T3[1]*N[2]-T3[2]*N[1],T3[2]*N[0]-T3[0]*N[2],T3[0]*N[1]-T3[1]*N[0]];for(let s=0;s<SEG;s++){const g=s/SEG*6.2832,u=Math.cos(g)*r,v=Math.sin(g)*r;pos.push(N[0]*u+B[0]*v,N[1]*u+B[1]*v,N[2]*u+B[2]*v);mid.push(t.x[i],(t.f0+i)/fps,t.z[i]);col.push(...COL[t.k]);hot.push(hh)}
  if(m)for(let s=0;s<SEG;s++){const A=b+(m-1)*SEG+s,B=b+(m-1)*SEG+(s+1)%SEG;ix.push(A,B,A+SEG,B,B+SEG,A+SEG)}m++}}
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('mid',new T.Float32BufferAttribute(mid,3));g.setAttribute('col',new T.Float32BufferAttribute(col,3));g.setAttribute('hot',new T.Float32BufferAttribute(hot,1));g.setIndex(ix);
 var trails=new T.Mesh(g,new T.ShaderMaterial({uniforms:U,transparent:true,side:T.DoubleSide,vertexShader:`attribute vec3 mid,col;attribute float hot;uniform float k,now,n0;varying vec3 c;varying float age,ho,up;void main(){age=now-mid.y;c=col;ho=hot;up=mid.y-n0;gl_Position=projectionMatrix*modelViewMatrix*vec4(vec3(mid.x,max(0.,mid.y-n0)*k+.05,mid.z)+position,1.);}`,
 fragmentShader:`uniform float all,top;varying vec3 c;varying float age,ho,up;void main(){float a=mix(all,0.,ho)*top;if(age<0.||a<.01)discard;float e=exp(-age*1.4);gl_FragColor=vec4(c*(.42+.12*min(1.,up*.05)+e*1.1),a*smoothstep(-.2,1.2,up));}`}));trails.frustumCulled=false;S.add(trails)}
// the two in the near miss: a band as tall as the time each one takes to clear a spot
const TA=TR.find(t=>t.id===HA),TB=TR.find(t=>t.id===HB);let best=[9e9];for(let i=0;i<TA.n;i++)for(let j=0;j<TB.n;j++){const d=Math.hypot(TA.x[i]-TB.x[j],TA.z[i]-TB.z[j]);if(d<best[0])best=[d,i,j]}
const half=(t,o,i)=>{const a=Math.max(0,i-8),b=Math.min(t.n-1,i+8),v=Math.hypot(t.x[b]-t.x[a],t.z[b]-t.z[a])/((b-a)/fps);return(t.L+o.W)/2/Math.max(1,v)};
const ta=(TA.f0+best[1])/fps,tb=(TB.f0+best[2])/fps,ha=half(TA,TB,best[1]),hb=half(TB,TA,best[2]),HX=TA.x[best[1]],HZ=TA.z[best[1]],lo=ta+ha,hi=tb-hb;
const UB={...U,op:{value:1}};
for(const[t,hh,cc]of[[TA,ha,[.8,.92,1]],[TB,hb,[1,.56,.12]]]){const p=[],v=[],ix=[];for(let i=0;i<t.n;i++){const s=(t.f0+i)/fps;for(const e of[-1,1]){p.push(t.x[i],s,t.z[i]);v.push(e)}if(i){const a=(i-1)*2;ix.push(a,a+1,a+2,a+1,a+3,a+2)}}
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('e',new T.Float32BufferAttribute(v,1));g.setIndex(ix);
 const m=new T.Mesh(g,new T.ShaderMaterial({uniforms:{...UB,hh:{value:hh},c:{value:new T.Color(...cc)}},transparent:true,depthWrite:false,side:T.DoubleSide,vertexShader:`attribute float e;uniform float k,now,n0,hh;varying float s,v;void main(){v=e;s=position.y+e*hh;gl_Position=projectionMatrix*modelViewMatrix*vec4(position.x,max(0.,s-n0)*k+.06,position.z,1.);}`,
 fragmentShader:`uniform vec3 c;uniform float now,op,n0,k;varying float s,v;void main(){if(s>now)discard;float w=fwidth(v)*2.6,rim=smoothstep(1.-w-.02,1.-w*.4,abs(v)),fr=exp(-(now-s)*3.);float a=(.30+.12*v+.25*fr);gl_FragColor=vec4(c*mix(.75,1.5,rim),op*max(a,rim));}`}));m.frustumCulled=false;m.renderOrder=4;S.add(m);
 // its path drawn on the road, so the height is easy to read
 const q=[],qi=[];for(let i=0;i<t.n;i++){const a=Math.max(0,i-3),b=Math.min(t.n-1,i+3);let dx=t.x[b]-t.x[a],dz=t.z[b]-t.z[a];const l=Math.hypot(dx,dz)||1;for(const e of[-1,1])q.push(t.x[i]-dz/l*.09*e,(t.f0+i)/fps,t.z[i]+dx/l*.09*e);if(i){const a=(i-1)*2;qi.push(a,a+1,a+2,a+1,a+3,a+2)}}
 const g2=new T.BufferGeometry();g2.setAttribute('position',new T.Float32BufferAttribute(q,3));g2.setIndex(qi);const m2=new T.Mesh(g2,new T.ShaderMaterial({uniforms:{...UB,c:{value:new T.Color(...cc)}},transparent:true,depthWrite:false,side:T.DoubleSide,vertexShader:`varying float s;void main(){s=position.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position.x,.04,position.z,1.);}`,fragmentShader:`uniform vec3 c;uniform float now,op;varying float s;void main(){if(s>now)discard;gl_FragColor=vec4(c*.9,op*.4);}`}));m2.frustumCulled=false;m2.renderOrder=-1;S.add(m2)}
const gapBar=new T.Mesh(new T.CylinderGeometry(.13,.13,1,14),new T.MeshBasicMaterial({color:new T.Color(2.2,.16,.08),depthTest:false,transparent:true}));gapBar.renderOrder=9;S.add(gapBar);
// the real vehicles, cut out of the drone video, riding on top of their trails
const MX=TR.length,cg=new T.BufferGeometry(),cp=new Float32Array(MX*12),cu=new Float32Array(MX*8),cc=new Float32Array(MX*8),ca=new Float32Array(MX*4),ci=[];for(let i=0;i<MX;i++){cc.set([-1,-1,1,-1,1,1,-1,1],i*8);ci.push(i*4,i*4+1,i*4+2,i*4,i*4+2,i*4+3)}
cg.setAttribute('position',new T.BufferAttribute(cp,3));cg.setAttribute('uv',new T.BufferAttribute(cu,2));cg.setAttribute('q',new T.BufferAttribute(cc,2));cg.setAttribute('al',new T.BufferAttribute(ca,1));cg.setIndex(ci);
const cards=new T.Mesh(cg,new T.ShaderMaterial({uniforms:{m:{value:ft},gain:{value:1}},transparent:true,depthWrite:false,side:T.DoubleSide,vertexShader:`attribute vec2 q;attribute float al;varying vec2 u,v;varying float a;void main(){u=uv;v=q;a=al;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,fragmentShader:`uniform sampler2D m;uniform float gain;varying vec2 u,v;varying float a;void main(){vec2 d=abs(v);float r=pow(pow(d.x,5.)+pow(d.y,5.),.2);gl_FragColor=vec4(texture2D(m,u).rgb*gain,a*(1.-smoothstep(.7,1.,r)));}`}));cards.frustumCulled=false;cards.renderOrder=6;S.add(cards);
function setCards(n,k,all,op){const F=n*fps,y=Math.max(0,n-N0)*k+.12,FR=curF;let q=0;TR.forEach((t,i)=>{const hot=t===TA||t===TB,on=F>=t.f0&&F<t.f0+t.n-1,v=on?(hot?1:all)*op*cl((F-t.f0)/8)*cl((t.f0+t.n-1-F)/8):0;ca.fill(v,i*4,i*4+4);if(!v){cp.fill(0,i*12,i*12+12);return}
  const p=at(t,F),s=at(t,FR),A=t.L/2*1.16,B=t.W/2*1.25,co=[[-1,-1],[1,-1],[1,1],[-1,1]];co.forEach(([u,w],j)=>{const f=(o,px,pz)=>[px+Math.cos(o)*A*u-Math.sin(o)*B*w,pz+Math.sin(o)*A*u+Math.cos(o)*B*w],[x,z]=f(p[2],p[0],p[1]),[a,b]=f(s[2],s[0],s[1]);cp.set([x,y,z],(i*4+j)*3);cu.set([(a+GW/2)/GW,1-(b+GH/2)/GH],(i*4+j)*2)})});for(const a of['position','uv','al'])cg.attributes[a].needsUpdate=true}
// ---------- the 71 close calls
const P=L.patch,inP=e=>e.x>=P.x&&e.x<=P.x+P.w&&e.y>=P.y&&e.y<=P.y+P.h,glow=c=>new T.MeshBasicMaterial({color:new T.Color(...c),transparent:true,depthWrite:false,side:T.DoubleSide}),rain=new T.Group();S.add(rain);
const drops=[...L.events].sort((a,b)=>a.t-b.t).map((e,i)=>{const d=new T.Mesh(new T.SphereGeometry(.72,18,14),glow([1.7,.2,.1])),tail=new T.Mesh(new T.CylinderGeometry(.07,.07,7,6),glow([1.4,.2,.1])),rip=new T.Mesh(new T.RingGeometry(.88,1,40),glow([2,.3,.16]));rip.rotation.x=-Math.PI/2;rip.position.set(X(e.x),.12,Z(e.y));rain.add(d,tail,rip);d.renderOrder=tail.renderOrder=8;return{e,d,tail,rip,at:i/70*2.0}});
const box=new T.Group();S.add(box);const bm=new T.MeshBasicMaterial({color:new T.Color(1.6,1.6,1.6),transparent:true});{const x0=X(P.x),x1=X(P.x+P.w),z0=Z(P.y),z1=Z(P.y+P.h);for(const[a,b,c,d]of[[x0,z0,x1,z0],[x1,z0,x1,z1],[x1,z1,x0,z1],[x0,z1,x0,z0]]){const l=Math.hypot(c-a,d-b),q=new T.Mesh(new T.BoxGeometry(a===c?.32:l+.32,.1,a===c?l+.32:.32),bm);q.position.set((a+c)/2,.15,(b+d)/2);box.add(q)}}
function rainAt(t,dim,bx){let n=0;for(const o of drops){const u=(t-o.at)/.42,on=u>0;o.d.visible=on;o.tail.visible=on&&u<1;const y=u<1?46*(1-u*u):0;if(u>=1)n++;o.d.position.set(X(o.e.x),y+.35,Z(o.e.y));o.tail.position.set(X(o.e.x),y+4,Z(o.e.y));const v=(u-1)/1.5;o.rip.visible=v>0&&v<1;o.rip.scale.setScalar(1+Math.max(0,v)*4.5);o.rip.material.opacity=cl(1-v);const out=!inP(o.e);o.d.material.color.setRGB(out?mix(1.7,.42,dim):1.7,out?mix(.2,.1,dim):.2,.1);o.d.scale.setScalar(u>=1?1+.6*Math.exp(-(u-1)*4):1)}box.visible=bx>0;bm.opacity=bx;return n}
// ---------- pick a dot ----------
const names={bike:'bike or rickshaw',auto:'auto-rickshaw',car:'car',heavy:'truck or bus'},list=[...L.events].sort((a,b)=>a.gap-b.gap),clock=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');let picked=0;
function pick(i){picked=(i+list.length)%list.length;const e=list[picked],a=names[e.a];$('#pick').innerHTML=`<b>${e.gap.toFixed(2)} s</b><p>${a[0].toUpperCase()+a.slice(1)} first, then ${names[e.b]}. ${clock(e.t+10)} into the video.</p>`}
pick(0);$('#prev').onclick=()=>pick(picked-1);$('#next').onclick=()=>pick(picked+1);


// ---------- the story: each part of the page plays the shot up to its own moment ----------
const pch=(xs,ys)=>{const n=xs.length,h=[],d=[],m=[];for(let i=0;i<n-1;i++){h[i]=xs[i+1]-xs[i];d[i]=(ys[i+1]-ys[i])/h[i]}m[0]=0;m[n-1]=0;for(let i=1;i<n-1;i++)m[i]=d[i-1]*d[i]<=0?0:(()=>{const a=2*h[i]+h[i-1],b=h[i]+2*h[i-1];return(a+b)/(a/d[i-1]+b/d[i])})();return t=>{if(t<=xs[0])return ys[0];if(t>=xs[n-1])return ys[n-1];let i=0;while(t>xs[i+1])i++;const u=(t-xs[i])/h[i],a=u*u,b=a*u;return(2*b-3*a+1)*ys[i]+(b-2*a+u)*h[i]*m[i]+(3*a-2*b)*ys[i+1]+(b-a)*h[i]*m[i+1]}};

const TL=story({pch,mix,cl,E3,ss,X,Z,HX,HZ,lo,hi,N0,fps,P,at,TA,TB}),stops=[2.4,8.2,10.2,16.5,22.8,27.1,31],secs=[...document.querySelectorAll('.step')],tag=$('#tag');
let ft0=0,where=0,turn=0,vel=0,shown=-1,last=performance.now(),st=TL.at(0);$('#again').onclick=()=>{ft0=11.8};
// drag sideways to look around
let grab=null;R.domElement.addEventListener('pointerdown',e=>{grab={x:e.clientX,moved:0};R.domElement.setPointerCapture(e.pointerId)});
R.domElement.addEventListener('pointermove',e=>{if(!grab)return;const d=e.clientX-grab.x;grab.x=e.clientX;grab.moved+=Math.abs(d);turn-=d*.006;vel=-d*.006});
R.domElement.addEventListener('pointerup',e=>{if(grab&&grab.moved<7&&where===6){let best=-1,bd=30;list.forEach((v,i)=>{const p=new T.Vector3(X(v.x),.35,Z(v.y)).project(C),d=Math.hypot((p.x+1)/2*innerWidth-e.clientX,(1-p.y)/2*innerHeight-e.clientY);if(d<bd){bd=d;best=i}});if(best>=0)pick(best)}grab=null});R.domElement.addEventListener('pointercancel',()=>grab=null);
let W=0,H=0;function size(){if(innerWidth===W&&Math.abs(innerHeight-H)<120&&small)return;W=innerWidth;H=innerHeight;R.setSize(W,H,false);comp.setPixelRatio(R.getPixelRatio());comp.setSize(W,H);bloom.setSize(W/2,H/2);C.aspect=W/H;C.updateProjectionMatrix()}addEventListener('resize',size);size();

function draw(dt,t){
 const mid=scrollY+innerHeight*.55;where=0;secs.forEach((s,i)=>{if(mid>=s.offsetTop)where=i});
 const goal=stops[where],gap=goal-ft0,step=dt*(1+Math.abs(gap)*.55)*(gap<0?1.6:1);ft0=calm||Math.abs(gap)<=step?goal:ft0+Math.sign(gap)*step;
 const s=st=TL.at(ft0),n=s.n;if(!grab){turn+=vel;vel*=.93;turn*=1-dt*(Math.abs(gap)>.05||where>4?2.5:.12)}
 seek(n*fps,t);U.now.value=n;U.k.value=s.k;U.all.value=s.all;trails.material.depthWrite=s.all>.9;UB.op.value=s.hot;const real=curF!==null;cards.visible=real;cards.material.uniforms.gain.value=s.gain;if(real&&s.cards>.01&&ft0<23.8)setCards(n,s.k,s.cardsAll,s.cards);else cards.visible=false;
 film.visible=real&&s.film>.003;film.material.opacity=s.film;ground.material.color.setScalar(s.gnd);bloom.strength=s.bloom;
 gapBar.visible=n>lo&&s.tag>.01;const top=Math.min(n,hi),len=Math.max(.01,(top-lo)*s.k);gapBar.scale.y=len;gapBar.position.set(HX,(lo-N0)*s.k+len/2+.06,HZ);gapBar.material.opacity=s.tag;
 let num=0;rain.visible=s.rain!=null;if(rain.visible){num=rainAt(s.rain,s.dim,s.box);const e=list[picked];for(const q of drops)if(q.e===e&&where===6){q.d.material.color.setRGB(2,2,2);q.rip.visible=true;q.rip.scale.setScalar(2.1+.25*Math.sin(t/220));q.rip.material.opacity=1;q.rip.material.color.setRGB(2,2,2)}else q.rip.material.color.setRGB(2,.3,.16)}else box.visible=false;
 if(num!==shown){shown=num;$('#num').textContent=num}
 const far=Math.max(1,(small?.66:1.05)/C.aspect),a=turn+(calm||where>4?0:Math.sin(t/7000)*.07),[x,y,z]=s.t,dx=(s.p[0]-x)*far,dz=(s.p[2]-z)*far;
 C.position.set(x+dx*Math.cos(a)+dz*Math.sin(a),y+(s.p[1]-y)*far,z-dx*Math.sin(a)+dz*Math.cos(a));C.lookAt(x,y,z);const o=small?[0,.17]:[-.17,0];C.setViewOffset(W,H,o[0]*W,o[1]*H,W,H);C.updateMatrixWorld();
 tag.style.opacity=gapBar.visible?s.tag:0;if(gapBar.visible){const p=gapBar.position.clone().project(C);tag.textContent=(n>=hi-.001?.33:Math.min(.33,n-lo)).toFixed(2)+' s';tag.style.transform=`translate(${(p.x+1)/2*innerWidth+18}px,${(1-p.y)/2*innerHeight-22}px)`}
 comp.render()}
// if frames are slow, drop resolution first, then the glow, so weaker laptops and phones stay smooth
let slow=0,level=0;function tune(ms){if(ms>400||level>2)return;slow=slow*.94+ms*.06;if(slow>38&&performance.now()>4000){level++;slow=16;R.setPixelRatio(level===1?1:.8);bloom.enabled=level<3;R.setSize(W,H,false);comp.setPixelRatio(R.getPixelRatio());comp.setSize(W,H);bloom.setSize(W/2,H/2)}}
function frame(t){requestAnimationFrame(frame);tune(t-last);const dt=Math.min(.1,(t-last)/1000);last=t;if(document.hidden||$('.pairs').getBoundingClientRect().top<=0)return;draw(dt,t)}
requestAnimationFrame(frame);window.__s={get t(){return ft0},get where(){return where},get F(){return[curF,st.n*fps]},get n(){return shown}};
