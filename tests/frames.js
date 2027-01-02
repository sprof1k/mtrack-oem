'use strict';
// Run after the bench has built the app. Check the actual packed artwork and pixel patches.
const assert=require('assert');
const {Track,tip}=require('../dist/mtrack_oem/source/javascript/mtrack');
const W=1920,H=720,frame=Buffer.alloc(W*H*4);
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
// Both needles follow the same tick centres. Sample each mirrored bevel,
// including end caps which must remain visible under the moving fill.
const redAt=(x,y)=>frame[(y*W+x)*4];
const bevels=[[649,82,664],[601,134,612],[560,194,579],[521,259,533],
              [510,330,535],[521,406,533],[546,481,565],[570,548,580],[596,610,611]];

for(const rpm of [0,750,1200,2800,4100,4700,5400,5800,6300,6650,6700,7000,8000,7900,4300,1800,20,null,0]){
 Object.assign(v,{rpm,speed:rpm===null?null:Math.round(rpm/24),gear:rpm>1000?'4':'P',stage:rpm>1000?'D':'P',
  torque:rpm===null?null:rpm/10,coolant:rpm===null?null:70+rpm/130,boost:rpm===null?null:rpm/2500,oil:rpm===null?null:50+rpm/80,fuel:rpm===null?null:rpm/8000});
 track.draw(hud,{ref:1,c:client},500,false);
 for(const mirror of [x=>x,x=>W-1-x]){
  for(const [base,y,end] of bevels){
   assert(redAt(mirror(end),y)>redAt(mirror(base),y)+38,'tick inset '+base+','+y);
  }
  assert(redAt(mirror(632),611)>145,'closed bottom edge');
  assert(redAt(mirror(522),300)>145,'inner rail');
  assert(redAt(mirror(628),118)>140,'red sector');
 }
 // At low RPM the centred M occupies just 85 px. On the way back
 // down, neither the shift lights nor the old model number may remain.
 if(rpm===750 || rpm===4300){
  const y=80;
  const bright=[];
  for(let x=750;x<1170;x++){
   const p=(y*W+x)*4;
   if(Math.max(frame[p],frame[p+1],frame[p+2])>100)bright.push(x);
  }
  assert(bright.length>40 && bright[0]>=915 && bright[bright.length-1]<=1004);
 }
 if(rpm===750){
  // Mirrored dots under the tick marks, fading above the red band.
  for(const [x,y] of [[600,549],[1319,549]]){
   const red=(dx,dy)=>frame[4*((y+dy)*W+x+dx)];
   for(const dy of [0,-9,-18]){
    assert(red(0,dy)>red(2,dy)+38 && red(0,dy)>red(-2,dy)+38);
    assert(red(0,dy)>red(0,dy-9));
   }
   assert(Math.abs(red(0,9)-229)<=4 && Math.abs(red(0,9)-red(2,9))<3);
   assert.strictEqual(track.edge,10);
   for(let dy=5;dy<15;dy++)assert.strictEqual(red(0,dy),red(0,9));
   assert(red(0,4)<200 && red(0,15)<175);
  }
 }
 // Inner fuel rim at the 3/4 tick must disappear as the tank drains.
 const rim=frame[(505*W+73)*4];
 if(v.fuel===null || v.fuel<0.67)assert(rim<40,'fuel rim above fill');
 if(v.fuel>0.9)assert(rim>210,'missing illuminated fuel rim');
 // Points on either side of 100 C, including the originally fixed stroke.
 for(const p of [[1815,590,80],[1852,510,130]]){
  const red=frame[(p[1]*W+p[0])*4];
  if(v.oil===null||v.oil<p[2]-10)assert(red<60,'rim above oil '+v.oil+' at '+p);
  if(v.oil>p[2]+12)assert(red>205,'missing oil rim '+v.oil+' at '+p);
 }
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
// Keep the speed centred through the change from two to three digits.
function brightSpan(x0,y0,x1,y1,threshold){
 let left=x1,right=x0;
 for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
  if(frame[(y*W+x)*4]>(threshold||135)){left=Math.min(left,x);right=Math.max(right,x);}
 }
 assert(left<=right,'empty readout');
 return [left,right];
}
for(const speed of [0,99,100,163,444,8]){
 Object.assign(v,{speed,gear:'4',stage:'D'});
 track.draw(hud,{ref:1,c:client},500,false);
 for(const span of [brightSpan(810,401,1110,480),brightSpan(790,245,1130,360,220)]){
  assert(Math.abs(span[0]+span[1]-1919)<=3,'off centre '+speed+' '+span);
 }
 const unit=brightSpan(1110,401,1190,480);
 assert(unit[0]-brightSpan(810,401,1110,480)[1]>=14,'speed overlaps unit');
}
assert(!track.art.modeS[2].equals(track.art.mode5[2]),'S must be distinct from digit 5');
for(const stage of ['P','N','R','D','S','M']){
 for(const gear of ('DSM'.includes(stage)?'123456789':stage)){
  Object.assign(v,{gear,stage});
  track.draw(hud,{ref:1,c:client},500,false);
  const span=brightSpan(790,245,1130,360,220);
  assert(Math.abs(span[0]+span[1]-1919)<=3,'off centre '+gear+stage);
  if(gear!==stage){
   const mode=brightSpan(790,275,span[0]-1,360);
   assert(mode[1]<=span[0]-10 && mode[0]>790,'mode clearance '+stage+gear);
   assert(brightSpan(790,245,1130,360)[1]===span[1],'stale mode beside digit');
  }
 }
}
console.log('Centred gear, speed and unit clearance passed.');
// Sample peak outline contrast against the nearby fill at the upper
// shoulders, outside bends and lower runs of both side plaques.
for(const [x,y,dx,dy] of [[363,111,0,1],[142,271,1,0],[279,536,0,-1],
                            [1570,119,0,1],[1791,289,-1,0],[1629,535,0,-1]]){
 const light=i=>{
  const p=4*((y+dy*i)*W+x+dx*i);
  return (frame[p]+frame[p+1]+frame[p+2])/3;
 };
 const delta=Math.max(light(-1),light(0),light(1),light(2))-light(6);
 assert(light(6)>=16 && light(6)<=27,'side fill '+x+','+y);
 assert(delta>=29&&delta<=38,'side outline contrast '+x+','+y+' = '+delta);
}
// The transparent area remains at native coordinates through every update.
function checkArea(name,x0,y0,x1,y1,opacity){
 for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
  const i=(y*W+x)*4;
  assert.strictEqual(frame[i+3],opacity,name);
  if(opacity && x>=245 && x<1690) assert.strictEqual(frame[i]|frame[i+1]|frame[i+2],0,name);
 }
}
checkArea('fuel trim',65,640,215,658,255);
checkArea('dial left',235,640,716,655,255);
checkArea('sign edge',490,640,577,669,255);
checkArea('dial right',1170,640,1680,656,255);
checkArea('oil trim',1710,640,1885,658,255);
checkArea('left trim',716,640,730,648,255);
// The upper ledge and lower sliver come from different rows of the G12 dial.
checkArea('upper sliver',730,640,735,648,255);
checkArea('upper point',735,640,741,642,255);
checkArea('lower sliver',716,648,725,653,255);
checkArea('lower point',725,648,728,650,255);
checkArea('door icon and native messages',742,640,1168,720,0);
checkArea('door corner',738,644,742,648,0);
checkArea('door edge',729,648,742,653,0);
checkArea('lower door icon',716,653,742,720,0);
checkArea('belt',587,663,627,701,0);
checkArea('range and time',80,660,484,720,0);
checkArea('mode',1220,656,1380,720,0);
checkArea('gear and temperature',1380,660,1840,720,0);
// Custom strip patches must not leak even a single pixel into the
// notification, belt or gear windows, or change the main dashboard.
const stock=Buffer.from(frame);
const settings={bottomRow:'track',clockZone:'2',redline:7000};
hud.setting=k=>settings[k];
const jan=Date.UTC(2026,0,15,11,4);
function renderStrip(now){
 track.draw(hud,{ref:1,c:client},now,false);
 assert(frame.slice(0,640*W*4).equals(stock.slice(0,640*W*4)));
 for(let y=640;y<H;y++){
  for(const pair of [[550,1168],[1380,1460]]){
   const p=4*(y*W+pair[0]),q=4*(y*W+pair[1]);
   assert(frame.slice(p,q).equals(stock.slice(p,q)),'strip overlaps native area');
  }
 }
}
for(const tuple of [[613,7.5,'COMFORT+'],[0,0,'SPORT+'],[4094,-40,'COMFORT IND'],[21,3,'ECO PRO IND']]){
 [v.rangeKm,v.outside,v.driveMode]=tuple;
 renderStrip(jan);
 for(const span of [[0,324],[324,550],[1168,1380],[1460,1920]])brightSpan(span[0],660,span[1],720);
 assert.strictEqual(track.clock,'13:04');
}
settings.clockZone='3';
renderStrip(jan+60000);
assert.strictEqual(track.clock,'14:05');
settings.bottomRow='bmw';
renderStrip(jan+60000);
assert(frame.equals(stock),'BMW row must be restored exactly');
console.log('G12 strip, clock, extreme values and transparent OEM message windows passed.');
const priorTorque=v.torque;
settings.rightPanel='bc';
for(const torque of [420,800,0,null]){
 v.torque=torque;
 track.draw(hud,{ref:1,c:client},jan,false);
 checkArea('BC',1432,166,1736,458,0);
}
v.torque=priorTorque;
settings.rightPanel='power';
track.draw(hud,{ref:1,c:client},jan,false);
assert(frame.equals(stock),'BMW widget should restore original power panel');
assert.strictEqual(full,1);
assert(track.art.face[2].equals(original));
console.log(tests+' frame comparisons passed. '+full+' full upload, mean patch '+Math.round(changed/(tests-1))+' bytes.');
