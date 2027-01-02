'use strict';
// Deterministic 20 Hz input, 16 ms callbacks. No display FPS assumption.
const assert=require('assert');
const {Track}=require('../dist/mtrack_oem/source/javascript/mtrack');
const {attach}=require('../dist/mtrack_oem/source/javascript/tach');
const track=new Track(),values={rpm:1000,speed:30,torque:210,boost:1};
const mask=track.art.mask[2];
for(let k=0;k<mask.length;k++)if(mask[k])assert(k%980<230||k%980>=750);
let stage='D',tips=[],bytes=0,speeds=0;
const hud={_raw:k=>values[k],_token:k=>k==='stage'?stage:'4',
 _shift:()=>({rpm:6700}),setting:k=>k==='redline'?7000:k==='rightPanel'?'power':'bmw'};
const c={asset:()=>2,effect:()=>3,bind:()=>{},
 pixels(id,rects,b){if(rects)bytes+=b.length;return true;},
 uniform(id,name,v){if(name==='u_tips')tips.push(v.slice());}};
const x={ref:1,c,tach:attach(c,track,true)};
function draw(time){track.draw(hud,x,time,false);}
draw(0);
for(let i=1;i<=125;i++){
 const sample=Math.floor(i*16/50);
 const before=track.prev.speed;
 Object.assign(values,{rpm:1000+sample*75,speed:30+sample,torque:210+sample*5,boost:1+sample/40});
 draw(i*16);
 if(before!==track.prev.speed)speeds++;
}
for(let i=1;i<tips.length;i++){
 for(const side of [0,1])assert(tips[i][side]<tips[i-1][side],'reverse or stale RPM');
}
assert(tips.length>=110&&tips.length<=126);
assert(speeds>=9&&speeds<=10);
for(const v of tips){
 assert.strictEqual(v[0],v[1],'left and right needle heights');
 assert.strictEqual(v[2],v[3],'left and right zero positions');
}
console.log('2 seconds, 40 input changes, '+(tips.length-1)+' GPU moves, '+speeds+' speed changes, '+bytes+' image bytes.');
const n=tips.length;
draw(2016);draw(2032);draw(2048);draw(2064);
assert(tips.length<=n+2);
const settled=tips.length;
draw(2080);
assert.strictEqual(tips.length,settled);
function immediate(at,rpm){
 values.rpm=rpm;
 draw(at);
 const n=tips.length;
 draw(at+16);draw(at+32);
 assert.strictEqual(tips.length,n,'delayed snap '+rpm);
}
stage='S';immediate(2096,4100);
immediate(2144,6680);
immediate(2192,6710);
immediate(2496,6770);
values.speed=0;
immediate(2544,0);
assert.strictEqual(track.prev.speed,'0');
assert.deepStrictEqual(tips[tips.length-1].slice(0,2),[-1,-1]);
values.speed=42;immediate(2592,1500);
assert.strictEqual(track.prev.speed,'42');
values.speed=null;immediate(2640,null);
assert.strictEqual(track.prev.speed,'--');
assert.deepStrictEqual(tips[tips.length-1].slice(0,2),[-1,-1]);
