'use strict';
// Exercise the real background entry point with no RHMI screens.
const assert=require('assert'),path=require('path');
const {headUnit}=require('../kit/tools/hu-stub');
const stage=path.resolve('dist/mtrack_oem');
const client=require(path.join(stage,'source/javascript/cluster_render_client'));
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let started=0,closed=0,errors=0,status='';
class Transport extends client.ClusterRender {
    _open(){
        started++;
        this.connected=true;
        this.sock={destroy:()=>closed++,write:b=>{
            if(b[4]===70)return true;
            const msg=JSON.parse(b.slice(5).toString());
            if(msg.op==='layer'||msg.op==='set')setImmediate(()=>this._event({
                ev:'layer',ref:msg.ref,state:msg.visible?'shown':'hidden'}));
            return true;
        }};
        this._event({ev:'hello',backend:'id7',targets:'panel:1920x720',preload:1});
    }
}
client.ClusterRender=Transport;
async function until(condition){
    for(let i=0;i<80;i++){if(condition())return;await delay(20);}
    throw Error('background timeout '+status);
}
async function run(){
    const layout=process.argv[2]||'info';
    const active=layout==='track8'?/M Track ID8 active/:/Mode info active/;
    const hu=headUnit(stage,{live:true,noScreens:true,sets:{startup:'follow',layout},
      dataDir:path.resolve('data-auto'),log:{info:v=>{status=v;},debug(){},warn(){},error:e=>{errors++;console.error(e);}}});
    hu.start();
    await delay(240);
    assert.strictEqual(started,0);
    function feed(mode){
        hu.feed('de.bmw.infotainment.vehicle.Vehicle2','statusCarSpeed2',{speedVehicleCentreOfGravity:64*65});
        hu.feed('de.bmw.infotainment.vehicle.CDS','statusEngineSpeed2',{actualValueRPMEngineCrankshaft:4*1800});
        hu.feed('de.bmw.infotainment.drivingexcitement.FES','statusFESVehicleDynamicSwitchHMI',{actualValueModeDrivingExperience:mode});
    }
    feed(4);await until(()=>/BMW - waiting/.test(status));
    feed(1);await until(()=>active.test(status));
    feed(7);await until(()=>/BMW - waiting/.test(status));
    feed(2);await until(()=>active.test(status));
    feed(63);await until(()=>closed===1);
    feed(1);await delay(460);
    assert.strictEqual(started,1);
    assert.strictEqual(errors,0);
    console.log(layout+' background start, moving SPORT/SPORT+, return to BMW and no retry after loss passed.');
}
run().then(()=>process.exit(0),e=>{console.error(e);process.exit(1);});
