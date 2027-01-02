'use strict';
// Simulate only the renderer transport. Keep the app, signal decoder and
// cluster-render message encoder intact, including the GPU path.
const assert=require('assert'),path=require('path');
const stage=path.resolve('dist/mtrack_oem');
const mod=file=>require(path.join(stage,'source/javascript',file));
const client=mod('cluster_render_client');
const {headUnit}=require('../kit/tools/hu-stub');
const {Track}=mod('mtrack');
const wait=ms=>new Promise(done=>setTimeout(done,ms));
let status='',wire,opens=0,closed=0,errors=0;
let refuseMask=false, silentEffect=false;
class Transport extends client.ClusterRender {
    asset(options){return refuseMask?0:super.asset(options);}
    _open(){
        opens++;wire=this;this.connected=true;
        this.controls=[];this.frames=[];this.visible={};
        this.sock={destroy:()=>{closed++;},write:b=>{
            if(b[4]===70){
                this.frames.push({ref:b.readUInt32LE(5),bytes:b.length});
                return true;
            }
            const m=JSON.parse(b.slice(5).toString());
            this.controls.push(m);
            if(m.op==='layer'||m.op==='set'){
                this.visible[m.ref]=m.visible;
                if(silentEffect&&m.kind==='effect')return true;
                setImmediate(()=>this._event({ev:'layer',ref:m.ref,state:m.visible?'shown':'hidden'}));
            }
            if(m.op==='drop')delete this.visible[m.ref];
            return true;
        }};
        this._event({ev:'hello',backend:'id7',targets:'panel:1920x720',preload:1});
    }
}
client.ClusterRender=Transport;
async function until(fn){
    for(let i=0;i<100;i++){if(fn())return;await wait(20);}
    throw Error('timed out at '+status);
}
async function run(){
    const hu=headUnit(stage,{live:true,dataDir:path.resolve('data-sport'),image:()=>Promise.resolve(),
        log:{info:()=>{},debug:()=>{},warn:()=>{},error:e=>{errors++;console.error(e);}}});
    hu.ui.text=async (k,v)=>{if(k==='STATUS')status=v;};
    hu.start();
    const press=k=>hu.ui.comp(k).emit('action',{});
    const speed=n=>hu.feed('de.bmw.infotainment.vehicle.Vehicle2','statusCarSpeed2',{speedVehicleCentreOfGravity:n*64});
    const rpm=n=>hu.feed('de.bmw.infotainment.vehicle.CDS','statusEngineSpeed2',{actualValueRPMEngineCrankshaft:n*4});
    const mode=n=>hu.feed('de.bmw.infotainment.drivingexcitement.FES','statusFESVehicleDynamicSwitchHMI',{actualValueModeDrivingExperience:n});
    const box=n=>hu.feed('de.bmw.infrastructure.VehicleInformation','statusGearboxDrive',{statusActualStageDrive:n,statusActualGearDrive:'G4'});
    const prog=n=>hu.feed('de.bmw.infotainment.misc.MDrive','dataDisplayGearbox',{displayProgramGearbox:n});
    let live;
    const oldDraw=Track.prototype.draw;
    Track.prototype.draw=function(h,s,t,f){live=h;return oldDraw.call(this,h,s,t,f);};
    await until(()=>status==='Off');
    mode(4);rpm(1800);speed(45);box('D');prog(0);press('FOLLOW');
    await until(()=>/BMW - waiting/.test(status));
    const layer=kind=>wire.controls.find(m=>m.op==='layer'&&m.kind===kind);
    const image=layer('image'),effect=layer('effect');
    assert(image.preload && !image.visible && !effect.visible);
    assert.strictEqual(wire.frames.length,2);
    assert(wire.controls.some(m=>m.op==='bind'&&m.sampler==='u_mask'));
    speed(60);rpm(3000);mode('SPORT_DYNAMIC');
    await until(()=>/active.*GPU/.test(status));
    assert(wire.visible[image.ref]&&wire.visible[effect.ref]);
    assert.strictEqual(live._token('stage'),'D');
    prog('S_MINUS_PROGRAMM');assert.strictEqual(live._token('stage'),'S');
    box('D');assert.strictEqual(live._token('stage'),'S');
    prog(2);assert.strictEqual(live._token('stage'),'M');
    box('P');assert.strictEqual(live._token('stage'),'P');
    box('D');prog(1);assert.strictEqual(live._token('stage'),'S');
    prog(0);assert.strictEqual(live._token('stage'),'D');
    mode('SPORT_EXPERT');
    await wait(100);
    assert(/active/.test(status));
    const start=wire.controls.length,count=wire.frames.length;
    for(let i=1;i<=12;i++){rpm(3000+i*90);await wait(42);}
    await wait(55);
    const tips=wire.controls.slice(start).filter(m=>m.name==='u_tips');
    assert(tips.length>=8,'lost RPM changes');
    assert.strictEqual(wire.frames.length,count,'RPM change sent image data');
    console.log(tips.length+' RPM changes, '+tips.reduce((n,m)=>n+JSON.stringify(m).length+5,0)+' control bytes, zero image uploads.');
    mode(3);await until(()=>/BMW - waiting/.test(status));
    assert(!wire.visible[image.ref]&&!wire.visible[effect.ref]);
    speed(62);rpm(1200);mode(2);await until(()=>/active.*GPU/.test(status));
    mode(7);await until(()=>/BMW - waiting/.test(status));
    await wait(380);
    mode(1);await wait(70);assert(!wire.visible[image.ref],'stale activation');
    speed(62);rpm(1300);await until(()=>/active.*GPU/.test(status));
    assert.strictEqual(opens,1);
    mode(63);await until(()=>/Off.*mode unavailable/.test(status));assert.strictEqual(closed,1);
    mode(2);await wait(70);assert.strictEqual(opens,1);
    speed(0);rpm(750);press('START');await until(()=>/active.*GPU/.test(status));
    const fx=layer('effect');
    wire._event({ev:'error',op:'bind',ref:fx.ref,reason:'bench rejection'});
    await until(()=>!wire.layers.has(fx.ref));
    assert.strictEqual(wire.layers.size,1);
    press('STOP');await until(()=>closed===2);
    const setting=(k,row)=>hu.ui.comp('SET_'+k).emit('action',{row});
    assert.strictEqual(hu.settings.get('layout'),'track');
    setting('LAYOUT',1);
    await until(()=>hu.settings.get('layout')==='info');
    rpm(800);speed(0);mode(2);press('START');
    await until(()=>/Mode info active.*GPU/.test(status));
    assert.strictEqual(wire.frames.length,2);
    const id8=layer('effect');
    assert(id8.fs.includes('u_tips'));
    wire._event({ev:'error',op:'bind',ref:id8.ref,reason:'bench rejection'});
    await until(()=>/Mode info active.*CPU.*bind/.test(status));
    assert.strictEqual(wire.layers.size,1);
    const afterFailure=wire.frames.length;
    rpm(2000);
    await until(()=>wire.frames.length>afterFailure);
    press('STOP');await until(()=>closed===3);
    setting('TACHOMETER',1);
    await until(()=>hu.settings.get('tachometer')==='cpu');
    rpm(800);speed(0);press('START');
    await until(()=>/Mode info active.*CPU/.test(status));
    assert.strictEqual(wire.frames.length,1);
    assert(!layer('effect'));
    press('STOP');await until(()=>closed===4);
    setting('TACHOMETER',0);
    await until(()=>hu.settings.get('tachometer')==='auto');
    mode(2);rpm(800);speed(0);press('FOLLOW');
    await until(()=>/Mode info active.*GPU/.test(status));
    wire._event({ev:'layer',ref:layer('effect').ref,state:'error',reason:'compile failed'});
    await until(()=>/Mode info active.*CPU.*compile failed/.test(status));
    mode(4);await until(()=>/BMW - waiting/.test(status));
    mode(2);rpm(900);speed(0);
    await until(()=>/Mode info active.*CPU/.test(status));
    wire.blocked=true;
    for(let i=0;i<24&&closed<5;i++){
        mode(2);rpm(800);speed(0);await wait(100);
    }
    assert.strictEqual(closed,5);
    assert(/renderer slow/.test(status),status);
    refuseMask=true;
    rpm(800);speed(0);press('START');
    await until(()=>/Mode info active.*CPU.*init/.test(status));
    assert.strictEqual(wire.frames.length,1);
    press('STOP');await until(()=>closed===6);
    refuseMask=false;
    silentEffect=true;
    rpm(800);speed(0);press('START');
    for(let i=0;i<22&&!/CPU.*no effect/.test(status);i++){
        rpm(800);speed(0);await wait(100);
    }
    assert(/Mode info active.*CPU.*no effect/.test(status),status);
    assert.strictEqual(wire.layers.size,1);
    press('STOP');await until(()=>closed===7);
    // First activation, then a change of layout with the same activation mode.
    setting('LAYOUT',0);await until(()=>hu.settings.get('layout')==='track');
    silentEffect=false;
    speed(90);rpm(2400);mode(4);press('START');
    await until(()=>/M Track active/.test(status));
    setting('LAYOUT',1);await until(()=>hu.settings.get('layout')==='info');
    await wait(400);press('START');
    await until(()=>/switch skipped/.test(status));
    assert.strictEqual(closed,7);
    speed(92);rpm(2500);press('START');
    await until(()=>/Mode info active/.test(status));
    assert.strictEqual(closed,8);
    press('STOP');await until(()=>closed===9);
    // Idle polling can leave a gap between valid and fresh samples.
    const before=opens;
    speed(70);rpm(1800);await wait(410);press('START');
    await until(()=>/waiting for live data/.test(status));
    assert.strictEqual(opens,before);
    await until(()=>/Off - stale start/.test(status));
    assert.strictEqual(opens,before);
    speed(71);rpm(1800);await wait(410);press('START');
    await until(()=>/waiting for live data/.test(status));
    press('STOP');await until(()=>status==='Off');
    speed(72);rpm(1800);await wait(410);
    assert.strictEqual(opens,before);
    press('START');await until(()=>/waiting for live data/.test(status));
    speed(73);rpm(1850);
    await until(()=>/Mode info active/.test(status));
    assert.strictEqual(opens,before+1);
    press('STOP');await until(()=>closed===10);
    // Third layout: both startup paths, active loss, late loss, silent
    // renderer, different pages, drive-mode visibility and full shutdown.
    setting('LAYOUT',2);await until(()=>hu.settings.get('layout')==='track8');
    assert.strictEqual(hu.settings.get('track8Page'),'trip');
    assert.strictEqual(hu.settings.get('tripCar'),'g12');
    const start8=(action='START')=>{speed(0);rpm(850);mode(2);press(action);};
    const cpu8=()=>/M Track ID8 active.*CPU/.test(status);
    const gpu8=()=>/M Track ID8 active.*GPU/.test(status);
    const stop8=async()=>{press('STOP');await until(()=>status==='Off');assert.strictEqual(wire.layers.size,0);};
    refuseMask=true;start8();await until(cpu8);
    assert.strictEqual(wire.layers.size,1);
    refuseMask=false;
    setting('TRIPCAR',2);await until(()=>hu.settings.get('tripCar')==='g30');
    setting('TRIPCAR',4);await until(()=>hu.settings.get('tripCar')==='g05');
    start8();await until(gpu8);
    const countFrames=wire.frames.length;
    press('NEXTBC');
    await until(()=>wire.frames.length>countFrames);
    assert(gpu8() && wire.frames[wire.frames.length-1].bytes<1200000);
    setting('TRACK8PAGE',1);await until(()=>hu.settings.get('track8Page')==='engine');
    start8();await until(gpu8);
    const originalNow=Date.now;
    try{
        Date.now=()=>originalNow()+21000;
        speed(0);rpm(2200);mode(1);
        wire._event({ev:'layer',ref:layer('effect').ref,state:'error',reason:'late compile error'});
        await until(cpu8);
        assert.strictEqual(wire.layers.size,1);
        const n=wire.frames.length;
        rpm(4300);await until(()=>wire.frames.length>n);
        await stop8();
    }finally{Date.now=originalNow;}
    start8();await until(gpu8);
    wire._event({ev:'error',op:'uniform',reason:'unsupported'});
    await until(cpu8);
    wire._event({ev:'error',op:'bind',reason:'unsupported'});
    assert.strictEqual(wire.layers.size,1);
    await stop8();
    setting('TRACK8PAGE',2);await until(()=>hu.settings.get('track8Page')==='setup');
    silentEffect=true;start8();
    for(let i=0;i<23&&!cpu8();i++){rpm(850);speed(0);await wait(100);}
    assert(cpu8()&&/no effect/.test(status),status);
    await stop8();silentEffect=false;
    setting('TRACK8PAGE',3);await until(()=>hu.settings.get('track8Page')==='track');
    start8('FOLLOW');await until(gpu8);
    mode(4);await until(()=>/BMW - waiting/.test(status));
    mode(1);rpm(1700);speed(60);await until(gpu8);
    wire._event({ev:'error',op:'bind',ref:layer('effect').ref,reason:'unsupported mask'});
    await until(cpu8);assert.strictEqual(wire.layers.size,1);
    mode(4);await until(()=>/BMW - waiting/.test(status));
    await stop8();
    setting('TACHOMETER',1);await until(()=>hu.settings.get('tachometer')==='cpu');
    start8();await until(cpu8);
    assert(!layer('effect')&&!layer('asset'));
    setting('LAYOUT',0);await until(()=>hu.settings.get('layout')==='track');
    start8();await until(()=>/M Track active/.test(status));
    await stop8();
    console.log('ID8 Trip, Engine, M data, TRACK, late GPU loss, timeout, manual CPU and SPORT passed.');
    assert.strictEqual(errors,0);
    console.log('SPORT, SPORT+, BMW fallback, D/S/M, GPU refusal and stop passed.');
}
run().then(()=>process.exit(0),e=>{console.error(e);process.exit(1);});
