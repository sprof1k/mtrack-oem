'use strict';
// Exercise the staged app with the Kit HMI and a local renderer on a private pipe.
const assert = require('assert');
const path = require('path');
const net = require('net');
const { headUnit } = require('../kit/tools/hu-stub');
const stage = path.resolve('dist/mtrack_oem');
const pipe = process.platform === 'win32' ? '\\\\.\\pipe\\mt-qa-'+process.pid : path.join('/tmp','mt-qa-'+process.pid+'.sock');
const client = require(path.join(stage,'source/javascript/cluster_render_client'));
client.ClusterRender = class extends client.ClusterRender {
    constructor(id) { super(id, pipe); }
};
const canvas=Buffer.alloc(1920*720*4);
let layers=0, frames=0, patches=0, closed=0, failures=0, sock, status='';
let hold=false, reply, layerRef;
const server = net.createServer(s => {
    sock=s;
    let buf=Buffer.alloc(0);
    function send(o) {
        const body=Buffer.from('J'+JSON.stringify(o));
        const header=Buffer.alloc(4);
        header.writeUInt32LE(body.length,0);
        s.write(Buffer.concat([header,body]));
    }
    s.on('close',()=>{closed++;});
    s.on('data',chunk=>{
        buf=Buffer.concat([buf,chunk]);
        while(buf.length>=5 && buf.length>=4+buf.readUInt32LE(0)){
            const end=4+buf.readUInt32LE(0);
            const b=buf.slice(5,end),type=buf[4];
            buf=buf.slice(end);
            if(type===74){
                const m=JSON.parse(b.toString());
                if(m.op==='hello'){
                    assert.strictEqual(m.app,'mtrack_oem');
                    send({ev:'hello',backend:'bench',targets:'panel'});
                }
                if(m.op==='layer'){
                    assert.strictEqual(m.target,'panel');
                    assert.strictEqual(m.w,1920);
                    assert.strictEqual(m.h,720);
                    assert.strictEqual(m.iw,m.w);
                    assert.strictEqual(m.ih,m.h);
                    layers++;
                    layerRef=m.ref;
                    reply=send;
                    if (hold) {
                        send({ev:'target',target:'panel',state:'acquiring'});
                        send({ev:'layer',ref:m.ref,state:'waiting',reason:'acquiring slot'});
                    } else send({ev:'layer',ref:m.ref,state:'shown'});
                }
            } else if(type===70){
                if(b.readUInt16LE(12)) {
                    const count=b.readUInt16LE(12);
                    let j=14+8*count;
                    for(let i=0;i<count;i++) {
                        const off=14+8*i;
                        const x=b.readUInt16LE(off), y=b.readUInt16LE(off+2);
                        const w=b.readUInt16LE(off+4), h=b.readUInt16LE(off+6);
                        for(let row=y;row<y+h;row++) {
                            b.copy(canvas,(row*1920+x)*4,j,j+w*4);
                            j+=w*4;
                        }
                    }
                    assert.strictEqual(j,b.length);
                    patches++;
                }
                else {
                    assert.strictEqual(b.length,14+1920*720*4);
                    frames++;
                    b.copy(canvas,0,14);
                }
            }
        }
    });
});
const sleep=n=>new Promise(done=>setTimeout(done,n));
async function until(check,msg){
    for(let i=0;i<100;i++){if(check())return;await sleep(35);}
    throw Error(msg+' ('+status+')');
}
async function run(){
    await new Promise(resolve=>server.listen(pipe,resolve));
    // A fixed local minute keeps the reference and the live frame reproducible.
    const epoch=Date.UTC(2026,0,15,11,4,0),wall=Date.now,start=wall();
    Date.now=()=>epoch+(wall()-start);
    const hu=headUnit(stage,{live:true,dataDir:path.resolve('data'),image:()=>Promise.resolve(),
        log:{info:()=>{},debug:()=>{},warn:console.warn,error:(...e)=>{failures++;console.error(...e);}}});
    hu.ui.text=async (key,value)=>{if(key==='STATUS')status=value;};
    hu.start();
    const press=(k,row)=>hu.ui.comp(k).emit('action',{row});
    const feed=(speed,rpm)=>{
        hu.feed('de.bmw.infotainment.vehicle.CDS','statusEngineSpeed2',{actualValueRPMEngineCrankshaft:rpm*4});
        hu.feed('de.bmw.infotainment.vehicle.Vehicle2','statusCarSpeed2',{speedVehicleCentreOfGravity:speed*64});
    };
    await until(()=>status==='Off','startup');
    assert.strictEqual(hu.settings.get('bottomRow'),'bmw');
    assert.strictEqual(hu.settings.get('tachometer'),'auto');
    press('SET_TACHOMETER',1);
    press('START');await sleep(60);
    assert(!sock && /waiting/.test(status));
    assert.strictEqual(hu.settings.get('startup'),'off');
    feed(90,2400);await sleep(400);press('START');await sleep(70);
    assert(!sock && /waiting for live data/.test(status));
    await until(()=>/stale start/.test(status),'stale data timeout');
    assert(!sock);
    feed(0,750);
    hu.feed('de.bmw.infrastructure.VehicleInformation','statusGearboxDrive',{statusActualStageDrive:'P',statusActualGearDrive:'N_OR_P'});
    hu.feed('de.bmw.infotainment.KombiIF','statusRangeTankStatus',{fluidLevelFuelTank:40,range:613});
    const env='de.bmw.infrastructure.EnvironmentalInformation';
    const fes='de.bmw.infotainment.drivingexcitement.FES';
    hu.feed(env,'ExteriorTemperature',{temperatureExterior:95});
    hu.feed(fes,'statusFESVehicleDynamicSwitchHMI',{actualValueModeDrivingExperience:'COMFORT_PLUS'});
    hu.feed('de.bmw.infotainment.vehicle.CDS','statusEngineTemperature',{temperatureEngineDrive:146,temperatureEngineOilDrive:153});
    press('START');
    await until(()=>frames===1 && /active/.test(status),'first frame');
    const alpha=(x,y)=>canvas[(y*1920+x)*4+3];
    assert.strictEqual(alpha(546,663),255,'sign fragment');
    assert.strictEqual(alpha(738,641),255,'dial below left zero');
    assert.strictEqual(alpha(722,650),255,'lower dial fragment');
    assert.strictEqual(alpha(745,644),0,'door icon');
    assert.strictEqual(alpha(722,653),0,'lower door edge');
    assert.strictEqual(alpha(950,650),0,'Check Control');
    assert.strictEqual(alpha(607,666),0,'seat belt');
    assert.strictEqual(alpha(1420,664),0,'OEM gear');
    for(const x of [170,420,1250,1685]) assert.strictEqual(alpha(x,690),0,'BMW strip '+x);
    if(process.env.TEST_PARKED) require('fs').writeFileSync(process.env.TEST_PARKED,canvas);
    press('SET_RIGHTPANEL',1);
    await until(()=>alpha(1510,320)===0,'BMW widget cutout');
    press('SET_RIGHTPANEL',0);
    await until(()=>alpha(1510,320)===255,'power panel');
    press('START');press('SET_TANKLITRES',38);
    await sleep(100);
    assert.strictEqual(hu.settings.get('tankLitres'),78);
    press('SET_TANKLITRES',25);
    await sleep(160);
    hu.feed('de.bmw.infrastructure.VehicleInformation','statusGearboxDrive',{statusActualStageDrive:'D',statusActualGearDrive:'G4'});
    hu.feed('de.bmw.infotainment.drivingexcitement.FES','statusActualValueTorque2',{actualValueTorqueCrankshaft:2977});
    hu.feed('de.bmw.infotainment.drivingexcitement.FES','statusSwitchDriveDynamicSport2',{displayBoostPressure:130});
    hu.feed(fes,'statusFESVehicleDynamicSwitchHMI',{actualValueModeDrivingExperience:2});
    const old=patches;
    feed(163,5700);
    await until(()=>patches>old,'incremental update');
    assert.strictEqual(layers,1);
    // Verify the raw samples and actual transmitted image against the reference scenario.
    const data={speed:163,rpm:5700,torque:465,boost:1.3,fuel:40/65,coolant:98,oil:105,rangeKm:613,outside:7.5,driveMode:'SPORT+'};
    const reference=new (require(path.join(stage,'source/javascript/mtrack')).Track)();
    reference.draw({_raw:k=>data[k],_token:k=>k==='stage'?'D':'4',_shift:()=>({rpm:6700}),setting:k=>hu.settings.get(k)},
        {ref:1,c:{pixels:(id,r,b)=>{assert(canvas.equals(b),'live frame mismatch');return true;}}},epoch,true);
    if(process.env.TEST_FRAME) require('fs').writeFileSync(process.env.TEST_FRAME,canvas);
    press('SET_BOTTOMROW',1);
    await until(()=>alpha(420,690)===0,'native strip');
    for(const x of [170,420,1250,1685]) assert.strictEqual(alpha(x,690),0);
    press('SET_BOTTOMROW',0);
    await until(()=>alpha(420,690)===255,'custom strip restored');
    hu.feed(env,'ExteriorTemperature',{temperatureExterior:255});
    hu.feed('de.bmw.infotainment.KombiIF','statusRangeTankStatus',{fluidLevelFuelTank:40,range:4095});
    hu.feed(fes,'statusFESVehicleDynamicSwitchHMI',{actualValueModeDrivingExperience:63});
    feed(0,750);
    await until(()=>[170,1250,1685].every(x=>alpha(x,690)===0),'BMW per-cell fallback');
    assert.strictEqual(alpha(420,690),255);
    press('SET_CLOCKZONE',1);
    await until(()=>alpha(420,690)===0,'native clock');
    console.log('Live range, temperature, mode, time, strip control and signal loss passed.');
    press('STOP');
    await until(()=>closed===1 && status==='Off','manual stop');
    feed(0,800);press('START');
    await until(()=>frames===2,'restart');
    await until(()=>closed===2 && /unavailable/.test(status),'stale data');
    feed(0,750);press('START');
    await until(()=>frames===3,'second restart');
    sock.destroy();
    await until(()=>/disconnected/.test(status),'renderer loss');
    await sleep(400);
    assert.strictEqual(layers,3);
    hold=true;
    async function startHeld() {
        const before=frames;
        feed(0,750);
        press('START');
        await until(()=>frames===before+1 && /Waiting.*acquiring/.test(status),'pending panel');
    }
    await startHeld();
    reply({ev:'target',target:'panel',state:'parked',holder:'stock'});
    await until(()=>/parked stock/.test(status),'holder diagnosis');
    reply({ev:'target',target:'hud',state:'unavailable'});
    reply({ev:'target',target:'panel',state:'shown'});
    reply({ev:'layer',ref:layerRef,state:'stalled'});
    await until(()=>/Waiting.*stalled/.test(status),'pixels in transit');
    reply({ev:'layer',ref:layerRef,state:'shown'});
    await until(()=>/active/.test(status),'delayed acquisition');
    assert.strictEqual(layers,4);
    reply({ev:'layer',ref:layerRef,state:'suspended',reason:'exclusive'});
    await until(()=>/Off.*suspended.*exclusive/.test(status),'lost visible layer');
    await startHeld();
    // A moving vehicle needs current samples until acquisition completes.
    feed(18,1300);
    await until(()=>/Off.*stale start/.test(status),'stale data during acquisition');
    await startHeld();
    reply({ev:'error',op:'layer',ref:layerRef,reason:'pixel budget'});
    await until(()=>/Off.*refused layer pixel budget/.test(status),'refusal details');
    await startHeld();
    reply({ev:'target',target:'panel',state:'unavailable',reason:'test reason'});
    await until(()=>/Off.*unavailable test reason/.test(status),'unavailable target');
    await startHeld();
    press('STOP');
    await until(()=>status==='Off','cancel pending start');
    await startHeld();
    reply({ev:'target',target:'panel',state:'waiting',holder:'foreign',reason:'busy'});
    await until(()=>/Waiting.*foreign/.test(status),'slot in use');
    const realNow=Date.now, started=realNow();
    try {
        Date.now=()=>started+16000;
        feed(0,750);
        await until(()=>/Off.*waiting foreign busy/.test(status),'panel timeout');
    } finally { Date.now=realNow; }
    // Lock on cold start lasts longer than normal panel acquisition.
    const lock=()=>reply({ev:'target',target:'panel',state:'waiting',reason:'slot locked'});
    const locked=()=>status==='BMW - waiting for panel unlock';
    await startHeld();
    lock();
    reply({ev:'layer',ref:layerRef,state:'waiting',reason:'target waiting: slot locked'});
    await until(locked,'BMW warning');
    try {
        Date.now=()=>realNow()+30000;
        feed(0,800);
        await sleep(100);
        assert(locked(),status);
        reply({ev:'target',target:'panel',state:'shown'});
        reply({ev:'layer',ref:layerRef,state:'shown'});
        await until(()=>/active/.test(status),'auto-resume after unlock');
        lock();await until(locked,'second lock');
        press('STOP');await until(()=>status==='Off','cancel during lock');
    } finally { Date.now=realNow; }
    await startHeld();
    lock();await until(locked,'persistent lock');
    try {
        Date.now=()=>realNow()+90000;
        feed(0,800);lock();await sleep(90);
        assert(locked(),status);
        Date.now=()=>realNow()+121000;
        feed(0,800);
        await until(()=>status==='Off - panel still locked','bounded lock wait');
    } finally { Date.now=realNow; }
    console.log('Cold slot lock, recovery, cancellation and bounded wait passed.');
    await until(()=>closed===layers,'all connections closed');
    console.log('Delayed panel, loss, stale start, refusal, target diagnostics, cancel and timeout passed.');
    assert.strictEqual(failures,0);
    console.log('HMI, signal gates, single layer, updates, settings, stop, stale data and renderer loss passed.');
    server.close();
}
run().then(()=>process.exit(0),e=>{console.error(e);process.exit(1);});
