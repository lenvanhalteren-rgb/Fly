// Gemeinsame Streckendaten (Client + Server). Deterministisch.
(function(root){
const T={N:12,R:55,LAPS:3,pts:[],obs:[],bring:[]};
for(let i=0;i<T.N;i++){const a=i/T.N*Math.PI*2;T.pts.push({x:Math.cos(a)*900*(1+.2*Math.sin(a*3)),y:200+70*Math.sin(a*2)+40*Math.cos(a*5),z:Math.sin(a)*600*(1+.2*Math.cos(a*2))});}
T.ground=(x,z)=>38+28*Math.sin(x*.003)*Math.cos(z*.004)+10*Math.sin(x*.011+z*.007);
let s=7;const rnd=()=>(s=s*16807%2147483647)/2147483647;
for(let i=0;i<40;i++){const a=rnd()*6.283,d=1300+rnd()*1500;T.obs.push({k:'m',x:Math.cos(a)*d*1.2,z:Math.sin(a)*d*.9,r:100+rnd()*130,h:220+rnd()*380});}
for(let i=0;i<8;i++){const a=rnd()*6.283,d=rnd()*300;T.obs.push({k:'m',x:Math.cos(a)*d,z:Math.sin(a)*d,r:90+rnd()*60,h:140+rnd()*120});}
for(let i=0;i<36;i++){const p=T.pts[i%T.N],a=rnd()*6.283,d=120+rnd()*120,r=14+rnd()*16,h=p.y+30+rnd()*160;if(i%T.N===11)continue;T.obs.push({k:'b',x:p.x+Math.cos(a)*d,z:p.z+Math.sin(a)*d,r,h});}
for(let i=0;i<T.N;i++){const a=T.pts[i],b=T.pts[(i+1)%T.N];T.bring.push({x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2});}
T.slot=i=>{const a=T.pts[T.N-1],b=T.pts[0];let dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;const l=Math.hypot(dx,dy,dz);dx/=l;dy/=l;dz/=l;const rl=Math.hypot(dx,dz)||1,c=i%5-2,w=Math.floor(i/5),back=90+w*45;return{x:a.x-dx*back-dz/rl*c*30,y:a.y-dy*back,z:a.z-dz*back+dx/rl*c*30};};
if(typeof module!=='undefined')module.exports=T;else root.TRACK=T;
})(this);
