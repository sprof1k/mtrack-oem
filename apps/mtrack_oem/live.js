'use strict';
// Decoding matches MGU App Kit and Bimmer Lab. Only subscribe to display values.
const { selectionOf, stageOf, gearOf, programOf } = require('./gear');
const CDS = 'de.bmw.infotainment.vehicle.CDS';
const SPEED = 'de.bmw.infotainment.vehicle.Vehicle2';
const FES = 'de.bmw.infotainment.drivingexcitement.FES';
const BOX = 'de.bmw.infrastructure.VehicleInformation';
const TANK = 'de.bmw.infotainment.KombiIF';

function scale(n, invalid, factor, offset) {
    return Number.isInteger(n) && n >= 0 && n < invalid ? n * factor + offset : null;
}

class Live {
    constructor(ctx) {
        this.ctx = ctx;
        this.subs = {};
        this.samples = {};
        const put = (source, key, value) => {
            this.samples[key] = { value, source, time: Date.now() };
        };
        const watch = (source, fields, pollMs) => {
            ctx.signals.watch(source, '1', fields, ctx.log, pollMs ? {pollMs} : undefined)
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
            statusActualValueTorque2: v => {
                const tq = scale(v && v.actualValueTorqueCrankshaft, 4095, .5, -1023.5);
                put(FES, 'torque', tq === null ? null : Math.max(0,tq));
            },
            statusSwitchDriveDynamicSport2: v => put(FES, 'boost', scale(v && v.displayBoostPressure, 255, .01, 0))
        }, 1000);
        watch(TANK, {
            statusRangeTankStatus: v => put(TANK, 'fuel', scale(v && v.fluidLevelFuelTank, 255, 1, 0))
        }, 10000);
        watch(BOX, {
            statusGearboxDrive: v => {
                const stage = stageOf(v && v.statusActualStageDrive);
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

    setting(key) { return this.ctx.settings.get(key); }

    _raw(key) {
        const v = this.samples[key];
        if (!v || v.value == null) return null;
        const sub = this.subs[v.source];
        if (!sub || sub.error || !sub.available) return null;
        // Gear is a change-only notification. All other sources have getters.
        const validMs = {speed:1600, rpm:1600, oil:5000, coolant:5000, torque:3000, boost:3000, fuel:30000};
        const age = Date.now() - v.time;
        if (age < 0 || age > (validMs[key] || Infinity)) return null;
        return key === 'fuel' ? Math.min(1, v.value / this.setting('tankLitres')) : v.value;
    }

    _token(name) {
        const b = this._raw('box');
        if (!b) return '-';
        if (['P','R','N'].indexOf(b.stage) >= 0) return b.stage;
        if (b.gear === -1) return 'R';
        if (name === 'stage') return b.stage === 'D' || b.gear > 0 ? b.program || 'D' : '-';
        return b.gear >= 1 && b.gear <= 9 ? String(b.gear) : '-';
    }

    _shift() {
        const rpm = this.setting('redline') - this.setting('shiftBefore');
        return {rpm, now: false};
    }
    valid() {
        const speed = this._raw('speed'), rpm = this._raw('rpm');
        return speed !== null && speed < 500 && rpm !== null && rpm <= 8000;
    }
}
module.exports = Live;
