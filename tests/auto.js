'use strict';
// Exercise background startup, including cancellation from a connected menu.
const assert=require('assert'),path=require('path');
const {headUnit}=require('../kit/tools/hu-stub');
const stage=path.resolve('dist/mtrack_oem');
const client=require(path.join(stage,'source/javascript/cluster_render_client'));
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let started=0,closed=0,errors=0,status='';
let wire,holdFirstFrame=false;
class Transport extends client.ClusterRender {
    _open(){
        started++;wire=this;
        this.connected=true;
        this.sock={destroy:()=>closed++,write:b=>{
            if(b[4]===70)return true;
            const msg=JSON.parse(b.slice(5).toString());
            if(msg.op==='layer'||msg.op==='set')setImmediate(()=>this._event(holdFirstFrame?
                {ev:'layer',ref:msg.ref,state:'waiting',reason:'target waiting: slot locked'}:
                {ev:'layer',ref:msg.ref,state:msg.visible?'shown':'hidden'}));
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
    const active=layout==='track8'?/M Track ID8 active/:layout==='track'?/M Track active/:/Mode info active/;
    const cancel=process.argv[3]==='cancel';
    const startup=cancel?'always':process.argv[3]||'follow';
    const hu=headUnit(stage,{live:true,noScreens:!cancel,sets:{startup,layout},
      dataDir:path.resolve('data-auto'),log:{info:v=>{status=v;},debug(){},warn(){},error:e=>{errors++;console.error(e);}}});
    hu.start();
    await delay(240);
    assert.strictEqual(started,0);
    const speed=kph=>hu.feed('de.bmw.infotainment.vehicle.Vehicle2','statusCarSpeed2',{speedVehicleCentreOfGravity:64*kph});
    const rpm=value=>hu.feed('de.bmw.infotainment.vehicle.CDS','statusEngineSpeed2',{actualValueRPMEngineCrankshaft:4*value});
    function feed(mode){
        speed(65);
        rpm(1800);
        hu.feed('de.bmw.infotainment.drivingexcitement.FES','statusFESVehicleDynamicSwitchHMI',{actualValueModeDrivingExperience:mode});
    }
    if(cancel){
        hu.ui.comp('STOP').emit('action',{row:0});
        await until(()=>status==='Off');
        feed(4);await delay(460);
        assert.strictEqual(started,0);
        assert.strictEqual(hu.settings.get('startup'),'always');
        assert.strictEqual(errors,0);
        console.log('Stop cancels pending startup for this session.');
        return;
    }
    if(startup==='always'){
        // A lone sample and a stale pair must both leave the OEM panel alone.
        speed(0);await delay(450);
        rpm(820);await delay(240);
        assert.strictEqual(started,0);
        holdFirstFrame=layout==='track8';
        speed(0);rpm(820); // No FES or menu required.
        await until(()=>holdFirstFrame?status==='BMW - waiting for panel unlock':active.test(status));
        const all=Array.from(wire.layers.keys());
        const refs=all.filter(ref=>wire.layers.get(ref).kind!=='asset');
        assert.strictEqual(refs.length,2);
        const lock=ref=>wire._event({ev:'layer',ref,state:'waiting',reason:'target waiting: slot locked'});
        const show=ref=>wire._event({ev:'layer',ref,state:'shown'});
        const wall=Date.now;
        try{
            if(holdFirstFrame){
                Date.now=()=>wall()+19000;
                speed(0);rpm(850);
                await delay(100);
                assert.deepStrictEqual(Array.from(wire.layers.keys()),all);
                holdFirstFrame=false;
                for(const ref of refs)show(ref);
                assert(active.test(status)&&/GPU/.test(status),status);
                console.log('ID8 started on GPU after a 19 s slot lock before its first frame.');
            }
            // G12 can lock a shown layer without a separate target event.
            for(const ref of refs)lock(ref);
            assert.strictEqual(status,'BMW - waiting for panel unlock');
            Date.now=()=>wall()+42000;
            speed(0);rpm(900);
            await delay(90);
            assert.strictEqual(closed,0);
            assert.deepStrictEqual(Array.from(wire.layers.keys()),all);
            for(const ref of refs)show(ref);
            assert(active.test(status),status);
            assert(/GPU/.test(status),status);
            // The opposite event order must also preserve the same layers.
            for(const ref of refs.slice().reverse())lock(ref);
            for(const ref of refs.slice().reverse())show(ref);
            assert(active.test(status),status);
        }finally{Date.now=wall;}
        const stalk=n=>hu.feed('de.bmw.body.Light','IndicatorSteeringColumn',{operationColumnStalks:n});
        const message=(n,k)=>hu.feed('de.bmw.infotainment.KombiIF','statusMenuCCMessage',
            {numberCheckControlMessage1:n,numberCheckControlMessage2:k,numberCheckControlMessage3:65534});
        speed(0);rpm(850);
        const shown=ref=>wire.layers.get(ref).opts.visible;
        message(100,0);
        await until(()=>/Check Control/.test(status));
        assert(refs.every(ref=>!shown(ref)));
        stalk(64);stalk(0);
        message(0,120);await delay(60);
        assert(refs.every(ref=>!shown(ref)));
        message(65534,0);
        await until(()=>active.test(status));
        assert(refs.every(shown));
        const image=wire.layers.get(refs[0]).image;
        if(layout!=='track'){
            const head=()=>Buffer.from(image.slice(0,108*1920*4));
            const blank=head();
            const door=v=>hu.feed('de.bmw.body.DoorsWindowsRoofMirrors','CentralLockingSystemAndPanelStatus2',
                {statusDoorSwitchDRD:v});
            // The message itself is enough without an optional door provider.
            message(15,65534);speed(0);rpm(850);
            await until(()=>!head().equals(blank));
            assert(refs.every(shown),'door took down ID8');
            message(14,17);await delay(60);assert(refs.every(shown));
            message(15,77);
            await until(()=>refs.every(ref=>!shown(ref)));
            assert(/15\/77/.test(status));
            message(15,0);speed(0);rpm(850);
            await until(()=>active.test(status));
            assert(!head().equals(blank));
            speed(5);await until(()=>refs.every(ref=>!shown(ref)));
            message(0,0);speed(0);rpm(850);await until(()=>active.test(status));
            assert(head().equals(blank));
            door(1);speed(0);rpm(850);
            await until(()=>!head().equals(blank));
            message(77,0);
            await until(()=>refs.every(ref=>!shown(ref)));
            door(0);message(0,0);speed(0);rpm(850);
            await until(()=>active.test(status));
            assert(head().equals(blank),'stale door after OEM handoff');
            assert(refs.every(shown));
            console.log(layout+' door, OEM priority, clean return passed.');
        }
        if(layout==='track'){
            const beforeDoor=Buffer.from(image);
            message(15,0);speed(0);rpm(850);
            await until(()=>!beforeDoor.equals(image));
            assert(refs.every(shown),'ID7 switched to stock for a door');
            assert(beforeDoor.slice(0,624*7680).equals(image.slice(0,624*7680)),'ID7 must not get ID8 banners');
            for(let y=624;y<720;y++)for(let x=742;x<1168;x++){
                assert.strictEqual(image[4*(1920*y+x)+3],0,'BMW door area must be transparent');
            }
            message(0,0);
            await until(()=>image.equals(beforeDoor));
            console.log('ID7 OEM door aperture and exact restoration passed.');
        }
        const before=Buffer.from(image);
        stalk(255);stalk(64);stalk(64);stalk(255);
        await delay(50);assert(before.equals(image));
        stalk(0);stalk(0);
        await until(()=>/button received/.test(status)&&!image.equals(before));
        const once=Buffer.from(image);
        stalk(64);stalk(0);await delay(60);
        assert(once.equals(image),'BC bounced twice');
        assert.deepStrictEqual(Array.from(wire.layers.keys()),all);
        console.log(layout+' BC and Check Control priority passed.');
        message(101,0);await until(()=>/Check Control/.test(status));
        message(0,0);speed(0);rpm(900);await until(()=>active.test(status));
        for(const mode of [4,1,2,7,63]){
            feed(mode);await delay(80);
            assert(active.test(status),status);
            assert.strictEqual(closed,0);
        }
        lock(refs[0]);
        rpm(65535/4);
        await until(()=>closed===1);
        feed(4);await delay(460);
        assert.strictEqual(started,1);
        assert.strictEqual(errors,0);
        console.log(layout+' Always passed cold start, mode changes, missing FES, invalid RPM and no retry.');
        return;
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
