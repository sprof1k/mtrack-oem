'use strict';
// MGU App Kit gearbox decoders, MIT. See NOTICE.
const GEARS = { G1: 1, G2: 2, G3: 3, G4: 4, G5: 5, G6: 6, G7: 7, G8: 8, G9: 9, G10: 10, R: -1, N_OR_P: 0 };
// the binding may hand enums over as names or as wire numbers (G1 = 3 ... G10 = 12, R = 1, N_OR_P = 2)
const gearOf = (x) => (typeof x === 'number' ? (x >= 3 && x <= 12 ? x - 2 : x === 1 ? -1 : x === 2 ? 0 : undefined) : GEARS[x]);
// selector position (statusActualStageDrive): names or wire numbers (P = 1, R = 2, N = 3, D = 4);
// the gear field alone can't tell P from N (both N_OR_P)
const STAGES = { P: 'P', R: 'R', N: 'N', D: 'D', 1: 'P', 2: 'R', 3: 'N', 4: 'D' };
const stageOf = (x) => STAGES[x];
/**
 * The shifter programme (D / S / M) from the gearbox status, when the car puts one there: field names differ
 * between cars, so every selector-like field is looked at, enum names or on/off flags (after
 * cauliflowermossgrape's car_vitals, MIT). 'D' when nothing says S or M.
 */
function displayProgram(raw) {
    if(raw===0 || raw===1 || raw===2)return ['D','S','M'][raw];
    if(typeof raw!=='string')return null;
    const s=raw.trim().toUpperCase();
    if(/^[012]$/.test(s))return ['D','S','M'][Number(s)];
    const match=/^([DSM])(?:_MINUS_PROGRAMM|_PROGRAMM?|[1-9])?$/.exec(s);
    return match ? match[1] : null;
}
function programOf(o) {
    const named=displayProgram(o && o.displayProgramGearbox);
    if(named)return named;
    if(o && (o.statusActualStageDrive==='M'||o.statusActualStageDrive==='S'))return o.statusActualStageDrive;
    for (const k of Object.keys(o || {})) {
        if (k === 'statusActualGearDrive' || /StageDrive/.test(k) || !/select|lever|position|program|mode|range|manual|sport|tip/i.test(k)) continue;
        const v = o[k];
        if (v === true || v === 1) { if (/manual|tip/i.test(k)) return 'M'; if (/sport/i.test(k)) return 'S'; continue; }
        const x = String(v).toUpperCase();
        if (/NOT|INACTIVE|INVALID|SIGNAL|UNKNOWN|OFF|NO_/.test(x)) continue;
        if (typeof v==='string' && /^S(?:_MINUS_PROGRAMM|_PROGRAMM?|[1-9])$/.test(x))return 'S';
        if (/MANU|TIPP|^M$|^M_|_M$|^M\d/.test(x)) return 'M';
        if (/SPORT|^S$|_S$|^DS$/.test(x)) return 'S';
    }
    return 'D';
}
function selectionOf(x) {
    const n = typeof x === 'number' ? x : { N: 1, R: 2, P: 3, NP: 4 }[x] || (/^_\d$/.test(String(x)) ? 4 + Number(String(x).slice(1)) : undefined);
    if (n === 1) return { stage: 'N', gear: 0 };
    if (n === 2) return { stage: 'R', gear: -1 };
    if (n === 3) return { stage: 'P', gear: 0 };
    if (n === 4) return { stage: undefined, gear: 0 };              // N or P, not told apart
    if (n >= 5 && n <= 13) return { stage: 'D', gear: n - 4 };
    return undefined;                                               // initialising / invalid
}

module.exports={selectionOf, gearOf, stageOf, programOf, displayProgram};
