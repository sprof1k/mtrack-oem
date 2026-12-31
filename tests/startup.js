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
const canvas=Buffer.alloc(1920*640*4);
let layers=0, frames=0, patches=0, closed=0, failures=0, sock, status='';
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
                    assert.strictEqual(m.h,640);
                    layers++;
                    send({ev:'layer',ref:m.ref,state:'shown'});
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
                    assert.strictEqual(b.length,14+1920*640*4);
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
    press('START');await sleep(60);
    assert(!sock && /waiting/.test(status));
    feed(90,2400);press('START');await sleep(70);
    assert(!sock && /standstill/.test(status));
    feed(0,750);
    hu.feed('de.bmw.infrastructure.VehicleInformation','statusGearboxDrive',{statusActualStageDrive:'P',statusActualGearDrive:'N_OR_P'});
    hu.feed('de.bmw.infotainment.KombiIF','statusRangeTankStatus',{fluidLevelFuelTank:40});
    hu.feed('de.bmw.infotainment.vehicle.CDS','statusEngineTemperature',{temperatureEngineDrive:146,temperatureEngineOilDrive:153});
    press('START');
    await until(()=>frames===1 && /active/.test(status),'first frame');
    if(process.env.TEST_PARKED) require('fs').writeFileSync(process.env.TEST_PARKED,canvas);
    press('START');press('SET_TANKLITRES',38);
    await sleep(100);
    assert.strictEqual(hu.settings.get('tankLitres'),78);
    press('SET_TANKLITRES',25);
    await sleep(160);
    hu.feed('de.bmw.infrastructure.VehicleInformation','statusGearboxDrive',{statusActualStageDrive:'D',statusActualGearDrive:'G4'});
    hu.feed('de.bmw.infotainment.drivingexcitement.FES','statusActualValueTorque2',{actualValueTorqueCrankshaft:2977});
    hu.feed('de.bmw.infotainment.drivingexcitement.FES','statusSwitchDriveDynamicSport2',{displayBoostPressure:130});
    const old=patches;
    feed(163,5700);
    await until(()=>patches>old,'incremental update');
    assert.strictEqual(layers,1);
    // Verify the raw samples and actual transmitted image against the reference scenario.
    const data={speed:163,rpm:5700,torque:465,boost:1.3,fuel:40/65,coolant:98,oil:105};
    const reference=new (require(path.join(stage,'source/javascript/mtrack')).Track)();
    reference.draw({_raw:k=>data[k],_token:k=>k==='stage'?'D':'4',_shift:()=>({rpm:6700}),setting:()=>7000},
        {ref:1,c:{pixels:(id,r,b)=>{assert(canvas.equals(b),'live frame mismatch');return true;}}},0,true);
    if(process.env.TEST_FRAME) require('fs').writeFileSync(process.env.TEST_FRAME,canvas);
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
    assert.strictEqual(failures,0);
    console.log('HMI, signal gates, single layer, updates, settings, stop, stale data and renderer loss passed.');
    server.close();
}
run().then(()=>process.exit(0),e=>{console.error(e);process.exit(1);});
