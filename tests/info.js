'use strict';
const assert=require('assert');
const {Info,head}=require('../dist/mtrack_oem/source/javascript/mode_info');
const {attach}=require('../dist/mtrack_oem/source/javascript/tach');
const track=new Info(),frame=Buffer.alloc(1920*720*4);
const sample={speed:0,rpm:750,gear:'P',stage:'P',fuel:0,oil:50,driveMode:'COMFORT'};
const hud={_raw:k=>sample[k],_token:k=>k==='stage'?sample.stage:sample.gear,
  _shift:()=>({rpm:6700}),setting:k=>k==='bottomRow'?'track':'bc'};
const history=[];
let bytes=0,uploads=0,full=0;
const c={asset:()=>2,effect:()=>3,bind:()=>{},
 uniform:(id,k,v)=>{if(k==='u_tips')history.push(v);},
 pixels(id,rects,b){
  if(id===2){
   const [w,h,m]=track.art.mask;
   const strip=w/6;
   assert.strictEqual(b.length,2*strip*h);
   for(let i=0;i<h;i++){
    const off=i*2*strip;
    assert(m.slice(i*w+strip,(i+1)*w-strip).every(v=>!v),'mask truncated');
    assert(b.slice(off,off+strip).equals(m.slice(i*w,i*w+strip)));
    assert(b.slice(off+strip,off+2*strip).equals(m.slice((i+1)*w-strip,(i+1)*w)));
   }
   uploads++;return true;
  }
  if(!rects){full++;b.copy(frame);return true;}
  assert(rects.length<=16);
  let i=0;
  for(const r of rects){
   assert(r.y+r.h<=640 && r.x>=0 && r.x+r.w<=1920);
   for(let j=0;j<r.h;j++){
    b.copy(frame,((j+r.y)*1920+r.x)*4,i,i+r.w*4);
    i+=r.w*4;
   }
  }
  assert.strictEqual(i,b.length);bytes+=i;return true;
 }};
const x={ref:1,c,tach:attach(c,track,true)};
const draw=now=>track.draw(hud,x,now,false);
const speeds=[0,30,60,90,120,150,210,270,330];
for(let i=0;i<speeds.length;i++){
 assert.strictEqual(head(speeds[i],true),head(i*1000,false));
 if(i)assert(head(speeds[i],true)<head(speeds[i-1],true));
}
// Approximate the more restrictive top edge of the two corners measured
// on the G12. Enforce 8 px of clearance for both static and moving ink.
const edge=[227,185,152,125,104,85,70,57,46,38,31,25,20];
const face=track.art.face[2],rail=track.art.mask;
for(let x=0;x<1920;x++){
 const d=Math.min(x,1919-x,600),j=Math.min(11,Math.floor(d/50));
 const roof=edge[j]+(edge[j+1]-edge[j])*(d/50-j);
 for(let y=0;y<roof+8;y++){
  const p=4*(1920*y+x);
  if(Math.max(face[p],face[p+1],face[p+2])>55)assert.fail('bezel clips artwork '+x+','+y);
  if(y>=rail[4]&&x>=rail[3]&&x<rail[3]+rail[0]){
   assert.strictEqual(rail[2][(y-rail[4])*rail[0]+x-rail[3]],0);
  }
 }
}
for(const [x,y,w,h] of [[150,132,82,36],[1680,112,42,40],[320,71,76,32],[1425,72,174,33]]){
 let pixels=0;
 for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
  const p=4*(j*1920+i);
  if(Math.max(face[p],face[p+2])>100)pixels++;
 }
 assert(pixels>180,'missing upper scale label at '+x);
}
assert.strictEqual(head(330,true),110);
assert.strictEqual(head(8000,false),110);
assert.strictEqual(head(150,true),315);
assert.strictEqual(head(4000,false),377);
console.log('G12 rounded corners, labels and upper tick positions passed.');
draw(0);
for(const name of ['fuel','oil']){
 const [w,h,,left,top]=track.art[name];
 for(let j=top;j<top+h;j++){
  const begin=4*(1920*j+left),end=begin+w*4;
  assert(frame.slice(begin,end).equals(face.slice(begin,end)),name+' lit at zero');
 }
}
for(const pair of [[740,641],[721,649],[1180,680],[1420,667],[585,681],[412,695],[1650,690]]){
 assert.strictEqual(frame[(pair[1]*1920+pair[0])*4+3],0);
}
const ref=new Info();
const expected={ref:1,tach:{set(){}},c:{pixels(id,rect,b){assert(b.equals(frame),'stale Mode info patch');return true;}}};
for(const i of [0,1,2,3,4,5,6,7,8,9,10]){
 Object.assign(sample,{speed:i*33,rpm:i*800,gear:i?String(i%8+1):'P',stage:['P','D','S','M'][i%4],
  driveMode:['SPORT IND','COMFORT IND','SPORT+','ECO PRO IND'][i%4],fuel:i/10,oil:50+i*10,
  torque:i*90,boost:i/4,coolant:70+6*i});
 draw(300+i*250);
 ref.draw(hud,expected,5000,true);
}
Object.assign(sample,{oil:null,fuel:null,boost:null,coolant:null,torque:null,driveMode:null,speed:30,rpm:1000});
draw(3000);
ref.draw(hud,expected,5000,true);
const prior=history.length;
bytes=0;
for(let i=1;i<=125;i++){
 const j=Math.floor(i*16/50);
 sample.speed=30+j*2;sample.rpm=1000+j*90;
 sample.torque=200+j*5;sample.boost=j*.05;
 draw(3000+i*16);
}
const moves=history.length-prior;
assert(moves>=110&&moves<=125);
assert(bytes<2*1024*1024);
assert.strictEqual(full,1);
assert.strictEqual(uploads,1);
console.log('Mode info: '+moves+' GPU moves in 2 simulated seconds, '+bytes+' patch bytes, one mask.');
// Switch the running layer to pixels, then drive the needles in both directions.
// Compare incremental updates with a clean render, including the areas beside
// the rails where the speed digits and fuel/oil meters sit.
x.tach=null;
track.resume=true;
for(const i of [10,6,7,4,0,1,9,0]){
 Object.assign(sample,{speed:i*33,rpm:i*800,fuel:i/10,oil:50+10*i});
 draw(5500+300*(10-i));
 const clean=new Info();
 clean.draw(hud,{ref:1,c:expected.c},0,true);
 assert(track.frame.equals(frame));
}
let count=0;
bytes=0;
for(let i=1;i<=125;i++){
 const j=Math.floor(i*16/50);
 sample.speed=j*2;sample.rpm=j*90;
 sample.torque=200+j*5;sample.boost=j*.05;
 const before=bytes;
 draw(10000+i*16);
 if(bytes>before)count++;
}
assert(count>=110);
assert(bytes<8*1024*1024);
assert.strictEqual(full,1);
console.log('Mode info CPU: '+count+' patches in 2 simulated seconds, '+bytes+' bytes.');
Object.assign(sample,{speed:null,rpm:null});
draw(12100);
assert.strictEqual(track.prev.speed,'--');
const [w,h,mask,left,top]=track.art.mask;
for(let i=0;i<mask.length;i++){
 if(!mask[i])continue;
 const p=4*((top+Math.floor(i/w))*1920+left+i%w);
 assert.strictEqual(frame.readUInt32LE(p),track.art.face[2].readUInt32LE(p));
}
