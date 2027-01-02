'use strict';
const assert=require('assert'),root='../dist/mtrack_oem/source/javascript/';
const {Notices}=require(root+'notices'),{Info}=require(root+'mode_info'),{Track8}=require(root+'track8');
const Live=require(root+'live');
const now=Date.now;
let at=1000;
Date.now=()=>at;
const fields={},subs={};
const signals=new Live({settings:{get:()=>68},log:console,signals:{watch:(source,version,handlers)=>{
    Object.assign(fields,handlers);
    return Promise.resolve(subs[source]={available:true});
}}});
signals.listenDoors();
const door=v=>fields.CentralLockingSystemAndPanelStatus2({statusDoorSwitchPSDR:v});
const list=(a,b,c)=>fields.statusMenuCCMessage({numberCheckControlMessage1:a,numberCheckControlMessage2:b,numberCheckControlMessage3:c});
const range=n=>fields.statusRangeTankStatus({range:n,fluidLevelFuelTank:5});
const temp=n=>fields.ExteriorTemperature({temperatureExterior:2*(n+40)});
setImmediate(()=>{
    try{
        const n=new Notices('uk'),pick=()=>n.select(signals,at);
        const speed=v=>fields.statusCarSpeed2({speedVehicleCentreOfGravity:v*64});
        for(const id of [14,15,16,17]){
            list(65534,id,0);
            speed(1);assert(signals.needsStock(at));
            speed(0);assert(!signals.needsStock(at));
            assert.strictEqual(pick(),'door');
            assert(signals.needsStock(at+15001));
        }
        list(14,15,16);assert(!signals.needsStock(at));
        list(15,65534,18);assert(signals.needsStock(at));
        list(15,65535,0);assert(signals.needsStock(at));
        list(0,0,65535);assert(signals.needsStock(at));
        list(14,0,0);
        subs['de.bmw.infotainment.KombiIF'].available=false;
        assert(signals.needsStock(at));
        subs['de.bmw.infotainment.KombiIF'].available=true;
        list(0,0,0);n.reset();signals.clearAt=null;
        range(40);temp(2);door('PSDR_OFFEN');
        assert.strictEqual(pick(),'');
        list(0,65534,65535);assert.strictEqual(pick(),'');
        list(0,65534,0);assert.strictEqual(pick(),'');
        at+=600;assert.strictEqual(pick(),'door');
        door('PSDR_GESCHLOSSEN');assert.strictEqual(pick(),'');
        at+=600;assert.strictEqual(pick(),'fuel');
        range(50);pick();at+=600;assert.strictEqual(pick(),'cold');
        list(0,65534,345);assert(signals.checkControl);assert.strictEqual(pick(),'');
        list(0,0,0);assert(!signals.checkControl);
        door(1);pick();at+=700;assert.strictEqual(pick(),'door');
        door(255);assert.strictEqual(pick(),'');
        at+=800;assert.strictEqual(pick(),'cold');
        const kombi=subs['de.bmw.infotainment.KombiIF'];
        kombi.available=false;assert.strictEqual(pick(),'');
        kombi.available=true;
        at+=16000;assert.strictEqual(pick(),'');
        list(0,0,0);range(100);temp(5);door(0);assert.strictEqual(pick(),'');
        temp(3);pick();at+=600;assert.strictEqual(pick(),'cold');
        at+=10000;list(0,0,0);at+=10000;assert.strictEqual(pick(),'');
        for(const lang of ['uk','en'])for(const track of [new Info(),new Track8('trip','g12')]){
            track.configure(lang);track.notices=new Notices(lang);
            const data={speed:0,rpm:820,oil:90,fuel:.6,rangeKm:550,outside:10,driveMode:'COMFORT'};
            const hud={_raw:k=>data[k],_token:()=> 'P',_shift:()=>({rpm:6500}),noticesAllowed:()=>true};
            const frame=Buffer.alloc(1920*720*4);
            let calls=0;
            const state={ref:1,c:{pixels:(ref,rects,b)=>{
                calls++;
                if(!rects)b.copy(frame);
                else{
                    let i=0;
                    for(const r of rects)for(let y=r.y;y<r.y+r.h;y++){
                        b.copy(frame,4*(y*1920+r.x),i,i+r.w*4);i+=r.w*4;
                    }
                    assert.strictEqual(i,b.length);
                }
                return true;
            }}};
            function draw(ms){
                at+=ms;track.draw(hud,state,at,false);assert(frame.equals(track.frame));
            }
            draw(1);const initial=Buffer.from(frame);
            const header=()=>Buffer.from(frame.slice(0,108*7680));
            const clean=header();
            for(const e of ['door','fuel','cold']){
                data.door=e==='door';data.rangeKm=e==='fuel'?40:550;data.outside=e==='cold'?2:10;
                draw(1);draw(610);
                assert.strictEqual(track.notices.kind,e);
                assert(!header().equals(clean));
                const prev=calls;
                draw(16);assert.strictEqual(calls,prev,'idle redraw');
                assert(initial.slice(640*7680).equals(frame.slice(640*7680)));
                if(e==='door'){
                    const snapshot=header();
                    for(let i=0;i<(track.page?4:2);i++){
                        track.cycleBC(hud);draw(25);assert(header().equals(snapshot));
                    }
                }
            }
            hud.noticesAllowed=()=>false;draw(1);
            assert(header().equals(clean),'failed to restore header');
        }
        console.log('ID8 localized notices, priority, clearing, BC, provider loss and native row passed.');
    }finally{Date.now=now;}
});
