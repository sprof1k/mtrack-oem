'use strict';
// Run after the bench has built the app. Check the actual packed artwork and pixel patches.
const assert=require('assert');
const {Track,tip}=require('../dist/mtrack_oem/source/javascript/mtrack');
const W=1920,H=640,frame=Buffer.alloc(W*H*4);
const track=new Track();
let changed=0,full=0,tests=0;
const client={pixels(ref,rects,b){
 if(!rects){assert.strictEqual(b.length,frame.length);b.copy(frame);full++;return true;}
 let p=0;
 rects.forEach(r=>{
  assert(r.x>=0&&r.y>=0&&r.x+r.w<=W&&r.y+r.h<=H);
  for(let y=r.y;y<r.y+r.h;y++){
   b.copy(frame,(y*W+r.x)*4,p,p+4*r.w);
   p+=r.w*4;
  }
 });
 assert.strictEqual(p,b.length);changed+=p;return true;
}};
assert.strictEqual(tip(8000),594.5);assert.strictEqual(tip(0),1084.5);
const v={};
const hud={_raw:k=>v[k],_token:k=>k==='stage'?v.stage:v.gear,_shift:()=>({rpm:6700,now:false}),setting:()=>7000};
const original=Buffer.from(track.art.face[2]);
for(const rpm of [0,750,1200,2800,4100,4700,5400,5800,6300,6650,6700,7000,8000,7900,4300,1800,20,null,0]){
 Object.assign(v,{rpm,speed:rpm===null?null:Math.round(rpm/24),gear:rpm>1000?'4':'P',stage:rpm>1000?'D':'P',
  torque:rpm===null?null:rpm/10,coolant:rpm===null?null:70+rpm/130,boost:rpm===null?null:rpm/2500,oil:rpm===null?null:50+rpm/80,fuel:rpm===null?null:rpm/8000});
 track.draw(hud,{ref:1,c:client},500,false);
 // At low RPM the centred M occupies just 74 px. On the way back
 // down, neither the shift lights nor the old model number may remain.
 if(rpm===750 || rpm===4300){
  const y=169;
  const bright=[];
  for(let x=798;x<1202;x++){
   const p=(y*W+x)*4;
   if(Math.max(frame[p],frame[p+1],frame[p+2])>100)bright.push(x);
  }
  assert(bright.length>40 && bright[0]>=962 && bright[bright.length-1]<=1037);
 }
 // Inner fuel rim at the 3/4 tick must disappear as the tank drains.
 const rim=frame[(443*W+209)*4];
 if(v.fuel===null || v.fuel<0.67)assert(rim<40,'fuel rim above fill');
 if(v.fuel>0.9)assert(rim>210,'missing illuminated fuel rim');
 const expected=Object.create(Track.prototype);
 Object.assign(expected,{art:track.art,rows:track.rows,frame:Buffer.from(original),prev:{},first:true});
 expected.draw(hud,{ref:1,c:{pixels:(id,rects,b)=>{if(!frame.equals(b)){
 let left=W,right=0,top=H,bottom=0;
 for(let i=0;i<b.length;i++)if(frame[i]!==b[i]){
  const x=(i>>2)%W,y=Math.floor(i/(4*W));left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);
 }
 assert.fail('stale pixels at '+rpm+' rpm, bounds '+[left,top,right,bottom].join(','));
}return true;}}},500,true);
 tests++;
}
assert.strictEqual(full,1);
assert(track.art.face[2].equals(original));
console.log(tests+' frame comparisons passed. '+full+' full upload, mean patch '+Math.round(changed/(tests-1))+' bytes.');
