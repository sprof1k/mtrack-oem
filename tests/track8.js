'use strict';
const assert=require('assert');
const {Track8,head}=require('../dist/mtrack_oem/source/javascript/track8');
const {attach}=require('../dist/mtrack_oem/source/javascript/tach');
const w=1920;
const data={};
const hud={_raw:k=>data[k],_token:k=>k==='stage'?data.stage:data.gear,_shift:()=>({rpm:6700})};
let total=0;
for(const page of ['trip','engine','setup','track']){
    const t=new Track8(page);
    for(const [x,y] of [[733,640],[738,643],[719,649],[721,651]]){
        const p=(y*w+x)*4;
        assert.deepStrictEqual(Array.from(t.frame.slice(p,p+4)),[0,0,0,255],'G12 dial tip '+page);
    }
    for(const [x,y] of [[748,640],[750,645],[732,650],[720,653],[1010,655]]){
        assert.strictEqual(t.frame[(y*w+x)*4+3],0,'BMW message strip '+page);
    }
    let masks=0,full=0,patches=0,bytes=0,moves=0,last;
    const mask=t.art.mask[2];
    for(let k=0;k<mask.length;k++)if(mask[k]){
        const band=k%496+.61*Math.floor(k/496);
        assert(band>=322&&band<=510,'GPU culls active rail');
    }
    const frame=Buffer.alloc(1920*720*4);
    const c={
        asset:o=>{assert.strictEqual(o.w*o.h,496*528);return 2;},
        effect:o=>{assert(o.fs.includes('u_tips'));return 3;},bind(){},drop(){},
        uniform(id,key,v){if(key==='u_tips'){moves++;last=v;}},
        pixels(id,rects,b){
            if(id===2){assert.strictEqual(b.length,496*528);masks++;return true;}
            if(!rects){b.copy(frame);full++;return true;}
            assert(rects.length<=16);
            let k=0;
            for(const r of rects){
                assert(r.x>=0&&r.y>=0&&r.x+r.w<=w&&r.y+r.h<=640);
                for(let j=0;j<r.h;j++){
                    b.copy(frame,4*((r.y+j)*w+r.x),k,k+r.w*4);
                    k+=r.w*4;
                }
            }
            assert.strictEqual(k,b.length);
            bytes+=k;patches++;
            return true;
        }
    };
    const state={ref:1,c,tach:attach(c,t,true)};
    Object.assign(data,{rpm:820,speed:0,stage:'P',gear:'P',boost:0,oil:100,coolant:90,torque:0,fuel:.68,rangeKm:553,driveMode:'COMFORT'});
    t.draw(hud,state,0,false);
    assert.strictEqual(last[0]+104,head(820));
    assert.strictEqual(frame[4*(1920*645+850)+3],0);
    assert(frame.slice(4*1920*670).every(v=>!v));
    for(let j=1;j<=125;j++){
        data.rpm=820+Math.floor(16*j/50)*100;
        t.draw(hud,state,j*16,false);
    }
    assert(moves>=110);
    assert.strictEqual(patches,0,'GPU sent pixel frames for just RPM');
    assert.strictEqual(masks,1);
    state.tach=null;t.resume=true;
    // Compare the transition to a clean CPU draw, then change every field.
    const clean=new Track8(page);
    const expected={ref:1,c:{pixels(id,rect,b){assert(!rect);assert(b.equals(frame),'stale '+page+' at '+data.rpm);return true;}}};
    const compare=now=>{
        t.draw(hud,state,now,false);
        clean.draw(hud,expected,now,true);
        assert(frame.equals(t.frame));total++;
    };
    compare(2100);
    for(const [i,rpm] of [0,820,6000,3000,8000,6800,6790,1,4200,null,0].entries()){
        Object.assign(data,{rpm,speed:[0,9,99,100,330,300,80,0,201,null,0][i],
            gear:['P','1','3','6','8','7','5','N','4','-','R'][i],
            stage:['P','M','S','D','M','D','S','N','D','-','R'][i],driveMode:i===9?null:'COMFORT IND',
            boost:i===9?null:i*.2,torque:i===9?null:i*90,coolant:i===9?null:i*6+70,
            fuel:i===9?null:i/10,oil:i===9?null:150-i*10});
        compare(2400+i*300);
        if(rpm>0){
            const top=head(rpm);
            const x=Math.round(1147+(618-top)*.61);
            const p=(top*w+x)*4;
            assert(frame[p]>235&&frame[p+1]>235&&frame[p+2]>235,'missing white line');
            assert(frame[p+w*4*8]>180&&frame[p+w*4*8+1]<100,'missing red fill');
        }
    }
    assert.strictEqual(full,1);
    patches=bytes=0;
    for(let j=1;j<=125;j++){
        data.rpm=800+Math.floor(j*16/50)*100;
        t.draw(hud,state,6000+j*16,false);
    }
    assert(patches>=110 && bytes<8*1024*1024);
    console.log('Track8 '+page+': '+moves+' GPU updates, '+patches+' CPU patches, '+bytes+' bytes per 2 s');
}
console.log(total+' exact ID8 CPU frame comparisons passed, including GPU fallback.');
