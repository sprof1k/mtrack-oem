"use strict";
const root='../dist/mtrack_oem/source/javascript/',assert=require('assert');
const {Track}=require(root+'mtrack'),{Info}=require(root+'mode_info'),{Track8}=require(root+'track8');
let data={speed:123,rpm:3200,oil:103,coolant:92,boost:.8,driveMode:'COMFORT+',fuel:.62,rangeKm:512,torque:350,outside:-12.5};
const hud={_raw:k=>data[k],_token:k=>k==='stage'?'D':'4',_shift:()=>({rpm:6600}),setting:k=>k==='redline'?7000:'bmw'};
for(const lang of ['uk','en'])for(const t of [new Track(),new Info(),new Track8('trip','g05')]){
 const initial=t.page?'track8':t.info?'info':'track',count=t.page?4:t.info?2:3;
 const frame=Buffer.alloc(1920*720*4);
 t.configure(lang);
 const x={c:{pixels:(r,rects,b)=>{
 if(!rects){b.copy(frame);return true;}
 let k=0;
 for(const z of rects)for(let y=z.y;y<z.y+z.h;y++){b.copy(frame,4*(1920*y+z.x),k,k+4*z.w);k+=4*z.w;}
 assert.equal(k,b.length);
 assert(rects.length<=16&&k<3000000);
 return true;}},ref:1};
 let orig;
 for(let i=0;i<=count;i++){
 if(i)t.cycleBC(hud);
 t.draw(hud,x,2000+i*1000);
 assert(t.frame.equals(frame));
 if(t.page){
    const clean=new Track8(t.page,'g05');
    clean.configure(lang);
    clean.draw(hud,{ref:1,c:{pixels:()=>true}},5000);
    assert(clean.frame.equals(frame),'BC must match fresh '+t.page+' '+lang);
 }
 if(!i)orig=Buffer.from(frame);
 if(i===count)assert(frame.equals(orig),'failed to restore '+initial+lang);
 else if(i)assert(!frame.equals(orig),'no BC change');
 for(let y=640;y<720;y++)assert(orig.slice(y*7680,(y+1)*7680).equals(frame.slice(y*7680,(y+1)*7680)));
 }
 console.log(initial,lang,'BC round trip, panel and native strip passed.');
}
