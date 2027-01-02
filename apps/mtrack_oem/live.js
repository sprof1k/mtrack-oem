'use strict';
// Decoding matches MGU App Kit and Bimmer Lab. Only subscribe to display values.
const { selectionOf, stageOf, gearOf, programOf, displayProgram } = require('./gear');
const CDS = 'de.bmw.infotainment.vehicle.CDS';
const SPEED = 'de.bmw.infotainment.vehicle.Vehicle2';
const FES = 'de.bmw.infotainment.drivingexcitement.FES';
const BOX = 'de.bmw.infrastructure.VehicleInformation';
const TANK = 'de.bmw.infotainment.KombiIF';
const DOORS = 'de.bmw.body.DoorsWindowsRoofMirrors';
const MDRIVE = 'de.bmw.infotainment.misc.MDrive';
const ENV = 'de.bmw.infrastructure.EnvironmentalInformation';
const MODES = [null, 'SPORT', 'SPORT+', 'SPORT IND', 'COMFORT', 'COMFORT+', 'COMFORT IND',
    'ECO PRO', 'ECO PRO+', 'ECO PRO IND', 'ADAPTIVE'];
const FES_INDEX = {
    SPORT:1, SPORT_DYNAMIC:1, SPORT_STANDARD:1, SPORT_EXPERT:2, SPORT_PLUS:2, SPORT_INDIVIDUAL:3,
    COMFORT:4, COMFORT_PLUS:5, COMFORT_INDIVIDUAL:6, ECO_PRO_EFFICIENT:7, ECO_PRO:7,
    ECO_PRO_PLUS:8, ECO_PRO_INDIVIDUAL:9, ADAPTIVE:10
};
function drivingMode(raw) {
    if (typeof raw === 'string') {
        const name = raw.trim().toUpperCase();
        raw = /^\d+$/.test(name) ? Number(name) : FES_INDEX[name];
    }
    return Number.isInteger(raw) && MODES[raw] || null;
}

function scale(n, invalid, factor, offset) {
    return Number.isInteger(n) && n >= 0 && n < invalid ? n * factor + offset : null;
}

class Live {
    constructor(ctx) {
        this.ctx = ctx;
        this.subs = {};
        this.samples = {};
        this.active=false;
        this.rpmCount=0;
        this.checkControl=false;
        this.clearAt=null;
        this.doorsAt=null;
        this.ccNumbers='';
        this.bcHeld=null;
        this.bcAt=null;
        const put = (source, key, value) => {
            if(key==='rpm')this.rpmCount++;
            this.samples[key] = { value, source, time: Date.now() };
        };
        const watch = (source, fields, pollMs) => {
            const fastField=source===CDS?'statusEngineSpeed2':source===SPEED?'statusCarSpeed2':source===FES?'statusFESVehicleDynamicSwitchHMI':null;
            ctx.signals.watch(source, '1', fields, ctx.log, pollMs ? {pollMs,fastField,
                fastMs:source===FES?250:50,fastEnabled:()=>this.active} : undefined)
                .then(s => { this.subs[source] = s; })
                .catch(e => ctx.log.warn('Unavailable ' + source + ' ' + e));
        };
        watch(CDS, {
            statusEngineSpeed2: v => put(CDS, 'rpm', scale(v && v.actualValueRPMEngineCrankshaft, 65535, .25, 0)),
            statusEngineTemperature: v => {
                put(CDS, 'oil', scale(v && v.temperatureEngineOilDrive, 255, 1, -48));
                put(CDS, 'coolant', scale(v && v.temperatureEngineDrive, 255, 1, -48));
            }
        }, 500);
        watch(SPEED, {
            statusCarSpeed2: v => put(SPEED, 'speed', scale(v && v.speedVehicleCentreOfGravity, 65535, 1/64, 0))
        }, 500);
        watch(FES, {
            statusFESVehicleDynamicSwitchHMI: v => put(FES, 'driveMode', drivingMode(v && v.actualValueModeDrivingExperience)),
            statusActualValueTorque2: v => {
                const tq = scale(v && v.actualValueTorqueCrankshaft, 4095, .5, -1023.5);
                put(FES, 'torque', tq === null ? null : Math.max(0,tq));
            },
            statusSwitchDriveDynamicSport2: v => put(FES, 'boost', scale(v && v.displayBoostPressure, 255, .01, 0))
        }, 1000);
        watch(TANK, {
            statusMenuCCMessage: v => {
                this.clearAt=this.doorsAt=null;
                if(!v)return;
                const ids=[v.numberCheckControlMessage1,v.numberCheckControlMessage2,v.numberCheckControlMessage3];
                const active=ids.filter(n=>Number.isInteger(n)&&n>0&&n<65534);
                const complete=ids.every(n=>Number.isInteger(n)&&n>=0&&n<65535);
                // A partial update cannot clear a previous warning or prove
                // that the only active messages concern doors.
                if(!complete&&!active.length)return;
                this.checkControl=active.length>0;
                this.ccNumbers=active.join('/');
                if(this.checkControl)this.bcHeld=null;
                if(!complete)return;
                if(!active.length)this.clearAt=Date.now();
                // BMW SIB 61 17 21: CC IDs 14, 15, 16 and 17 are door warnings.
                else if(active.every(n=>n>=14&&n<=17))this.doorsAt=Date.now();
            },
            statusRangeTankStatus: v => {
                put(TANK, 'fuel', scale(v && v.fluidLevelFuelTank, 255, 1, 0));
                put(TANK, 'rangeKm', scale(v && v.range, 4095, 1, 0));
            }
        }, 10000);
        watch(ENV, {
            ExteriorTemperature: v => put(ENV, 'outside', scale(v && v.temperatureExterior, 255, .5, -40))
        });
        watch(MDRIVE, {
            dataDisplayGearbox:v=>put(MDRIVE,'programme',displayProgram(v && v.displayProgramGearbox))
        });
        watch(BOX, {
            statusGearboxDrive: v => {
                const stage = v && (v.statusActualStageDrive==='S'||v.statusActualStageDrive==='M')?'D':stageOf(v && v.statusActualStageDrive);
                const gear = gearOf(v && v.statusActualGearDrive);
                put(BOX, 'box', { stage, gear, program: programOf(v) });
            },
            DataPowerTrain2: v => {
                const s = selectionOf(v && v.statusGearSelectionDrive);
                if (s) {
                    const prev = this._raw('box');
                    s.program = s.stage === 'D' && prev && prev.stage === 'D' ? prev.program : 'D';
                    put(BOX, 'box', s);
                }
            }
        });
    }

    listenDoors(){
        if(this.doorSub)return;
        const key='CentralLockingSystemAndPanelStatus2';
        this.doorSub=this.ctx.signals.watch(DOORS,'1',{
            [key]:v=>{
                const values=v?[v.statusDoorSwitchDRD,v.statusDoorSwitchPSD,
                    v.statusDoorSwitchDRDR,v.statusDoorSwitchPSDR]:[];
                const open=values.some(n=>n===1 || (typeof n==='string' && /_OFFEN$/.test(n)));
                this.samples.door={value:open,source:DOORS,time:Date.now()};
            }
        },this.ctx.log).then(s=>{this.subs[DOORS]=s;})
            .catch(e=>this.ctx.log.warn('Optional door signal unavailable '+e));
    }

    freshList(at,now){
        const sub=this.subs[TANK];
        return at!==null && now>=at && now-at<=15000 && !!sub && sub.available && !sub.error;
    }

    doorNotice(now){
        return this.checkControl && this.freshList(this.doorsAt,now) && this._raw('speed')===0;
    }

    needsStock(now){
        return this.checkControl && !this.doorNotice(now);
    }

    noticesAllowed(now){
        return !this.checkControl && this.freshList(this.clearAt,now);
    }

    // Never poll the stalk. Repeated "down" notifications and long holds
    // (OEM reset) must not advance our pages.
    listenBC(onPress){
        if(this.bcSub || this.setting('bcButton')!=='cycle')return;
        this.bcSub=this.ctx.signals.watch('de.bmw.body.Light','1',{
            IndicatorSteeringColumn:v=>{
                const n=v&&typeof v==='object'?v.operationColumnStalks:v;
                if(!Number.isInteger(n)||n<0||n>=255)return;
                const now=Date.now();
                if(n&64){
                    if(this.bcHeld===null)this.bcHeld=now;
                    return;
                }
                const start=this.bcHeld;
                this.bcHeld=null;
                if(start===null||now<start||now-start>=800||this.checkControl||
                    this.setting('bcButton')!=='cycle'||(this.bcAt!==null&&now>=this.bcAt&&now-this.bcAt<220))return;
                this.bcAt=now;
                onPress();
            }
        },this.ctx.log,{listenOnly:true}).then(sub=>{
            if(sub.error)this.bcUnavailable=true;
            return sub;
        }).catch(()=>{this.bcUnavailable=true;});
    }

    setting(key) { return this.ctx.settings.get(key); }

    _raw(key) {
        const v = this.samples[key];
        if (!v || v.value == null) return null;
        const sub = this.subs[v.source];
        if (!sub || sub.error || !sub.available) return null;
        // Gear and outside temperature are change notifications. Check their provider on every draw.
        const validMs = {speed:1600, rpm:1600, oil:5000, coolant:5000, torque:3000, boost:3000, fuel:30000, rangeKm:30000, driveMode:5000, door:20000};
        const age = Date.now() - v.time;
        if (age < 0 || age > (validMs[key] || Infinity)) return null;
        return key === 'fuel' ? Math.min(1, v.value / this.setting('tankLitres')) : v.value;
    }

    _token(name) {
        const b = this._raw('box');
        if (!b) return '-';
        if (['P','R','N'].indexOf(b.stage) >= 0) return b.stage;
        if (b.gear === -1) return 'R';
        if (name === 'stage') return b.stage === 'D' || b.gear > 0 ? this._raw('programme') || b.program || 'D' : '-';
        return b.gear >= 1 && b.gear <= 9 ? String(b.gear) : '-';
    }

    _shift() {
        const rpm = this.setting('redline') - this.setting('shiftBefore');
        return {rpm, now: false};
    }
    freshForSwitch(follow=true) {
        const now=Date.now();
        return (follow?['speed','rpm','driveMode']:['speed','rpm']).every(k=>{
            const sample=this.samples[k];
            return sample && now>=sample.time && now-sample.time<=(k==='driveMode'?1000:350);
        });
    }
    valid() {
        const speed = this._raw('speed'), rpm = this._raw('rpm');
        return speed !== null && speed < 500 && rpm !== null && rpm <= 8000;
    }
}
module.exports = Live;
