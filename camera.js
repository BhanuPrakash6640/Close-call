// The one camera move behind the page and the film: where the camera is, and what is showing, at each moment.
export default ({pch,mix,cl,E3,ss,X,Z,HX,HZ,lo,hi,N0,fps,P,at,TA})=>{
 const PX=X(P.x+P.w/2),PZ=Z(P.y+P.h/2),I=4.6,dur=39.6,K=pch;
 // traffic time: real speed, slower for the crossing, then fast
 const n=K([-I,0,2,7.4,9.5,12.6,14.3,18.4,18.8],[N0-1.95-I,N0-1.95,N0+.12,lo-.3,hi+.02,hi+1.25,hi+3.6,35.35,35.4]);
 const k=K([0,9,12.6,18.2,18.9,20.2,28.5,31,35],[3,3,3,1.25,1.25,.002,.002,1.05,1.14]);
 const T=[-I,-2.7,0,1.8,3.9,5.6,7.6,9.5,12.4,14.8,18,20.3,22.8,24.5,28.3,31.2,35],
 r =K(T,[112,100,27,25,38,44,28,17.5,19,88,146,112,112,76,68,136,146]),
 el=K(T,[88,88,88,86,50,38,29,22,19,24,19,48,50,86,87,21,18]),
 az=K(T,[0,0,0,.02,.4,.55,.66,.62,.42,.45,.15,-.25,-.32,-.05,0,.42,.68]),
 w =K([-3.1,-.3,4,8,9.2],[0,1,1,.25,0]),
 tx=K(T,[4,4,HX,HX,HX,HX,HX,HX,HX,HX*.5,2,3,3,PX,PX,1,1]),
 tz=K(T,[0,0,HZ,HZ,HZ,HZ,HZ,HZ,HZ,HZ*.5,0,-1,-1,PZ-2.5,PZ-2.5,0,0]),
 ty=K(T,[0,0,0,0,3,6.5,12,14.6,15.2,15,21,3,2,0,0,16,18]);
 return{dur,I,at:T0=>{const t=T0-I,nn=n(t),b=at(TA,Math.min(nn,lo+.3)*fps),W=w(t),x=mix(tx(t),b[0],W),z=mix(tz(t),b[1],W),y=ty(t),R=r(t),e=el(t)*Math.PI/180,a=az(t);
  const every=ss(3.5,4.5,t)*(1-.975*ss(6.0,7.4,t)),pull=ss(12.4,14.4,t),fin=ss(28.4,29.4,t),o=Math.max(every,pull);
  return{n:nn,k:k(t),footage:t<19.6,all:Math.max(o*(1-ss(19.5,20.3,t)),fin),cardsAll:o,cards:1-ss(18.4,19.2,t),gain:1-.38*pull,trail:1,hot:Math.max(ss(-1.2,-.2,t)*(1-ss(19.5,20.2,t)),fin)*mix(1,.75,pull),tag:ss(lo,lo+.05,nn)*(1-ss(12.3,13,t)),
   film:mix(mix(mix(1,.45,ss(2,4.6,t)),.22,ss(6,8,t)),0,ss(12.6,15,t)),gnd:mix(mix(.9,1.1,ss(2,5,t)),1.5,ss(18.9,20.9,t))-.35*fin,bloom:mix(mix(.12,.28,ss(1.8,4,t)),.4,pull)-.1*ss(18.9,20.9,t)+.18*fin,
   rain:t>19.4?t-19.4:null,dim:ss(23.1,24.3,t),box:ss(23.7,24.3,t)*(1-fin),p:[x+Math.sin(a)*Math.cos(e)*R,y+Math.sin(e)*R,z+Math.cos(a)*Math.cos(e)*R],t:[x,y,z]}}}};
