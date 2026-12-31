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
  if(id===2){uploads++;return true;}
  if(!rects){full++;b.copy(frame);return true;}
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
draw(0);
for(const pair of [[740,641],[1180,680],[1420,667],[585,681],[412,695],[1650,690]]){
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
