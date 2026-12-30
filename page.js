// Text, clips and the film. Works even if the 3D can't start.
const $=s=>document.querySelector(s),D=await(await fetch('events.json')).json(),N=D.events.length,P=D.patch,share=P.n/N;
export const blob=async u=>URL.createObjectURL(await(await fetch(u)).blob());
$('#numt').textContent=`${D.checked?'close calls':'possible close calls'} in ten minutes`;
$('#half').textContent=share>.46&&share<.55?'Half of them are in this one corner':`${Math.round(share*100)}% of them are in this one corner`;
$('#halfp').textContent=`${P.n} of the ${N} are inside the box, about ${P.mw} by ${P.mh} metres, where traffic from two roads cuts across. That's the spot I'd fix first. Tap any dot.`;
$('#bars').innerHTML=D.funnel.map(([n,t])=>`<div class="bar"><span><i style="width:${Math.max(.4,n/D.funnel[0][0]*100)}%"></i><b>${n.toLocaleString('en')}</b></span><p>${t}</p></div>`).join('');
// near-miss clips load and play only when they are on screen
const seen=new IntersectionObserver(es=>es.forEach(async e=>{const v=e.target;if(e.isIntersecting){if(!v.src)v.src=await blob(v.dataset.src);v.play().catch(()=>{})}else v.pause()}),{rootMargin:'200px'});
document.querySelectorAll('figure video').forEach(v=>seen.observe(v));
const box=$('#film'),film=$('#film video');const open=async()=>{box.showModal();if(!film.src)film.src=await blob('media/film.mp4');film.currentTime=0;film.play().catch(()=>{})};
$('#play').onclick=$('#play2').onclick=open;$('#close').onclick=()=>box.close();box.onclose=()=>film.pause();box.onclick=e=>{if(e.target===box)box.close()};
