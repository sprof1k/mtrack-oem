'use strict';
// RHMI Text is not a reliable Unicode transport on this firmware. Use the SDK's
// UTF-8 StringBundle and StringId handles for non-ASCII values instead.
const { t } = require('./i18n');
const statusIds = require('./locale.json').statusIds || {};
const SLOT_COUNT = 256; // HMI accepts at most 1024 strings, including all static menu resources.
const slotId = (n) => 'SID_CN_DYNAMIC_' + ('0000' + n).slice(-4);
class HmiText {
    constructor() { this.slots = new Map(); }
    set(component, name, row, cell, value) {
        const key = JSON.stringify([name, row, cell]);
        // Resolve common statuses through the native display language. Keep
        // raw service diagnostics when they include a specific error reason.
        if (name === 'STATUS' && Object.prototype.hasOwnProperty.call(statusIds, value))
            return component.setValue(row, cell, statusIds[value], 'StringId');
        const text = t(value);
        if (!/[^\x20-\x7e]/.test(text)) return component.setValue(row, cell, text, 'Text');
        if (!this.slots.has(key)) {
            if (this.slots.size >= SLOT_COUNT) return Promise.reject(new Error('Chinese text resource pool exhausted'));
            this.slots.set(key, slotId(this.slots.size));
        }
        const sid = this.slots.get(key), bundle = component.getStringBundle();
        const strings = {}; strings[sid] = text;
        return bundle.setStrings(strings).then(() => component.setValue(row, cell, sid, 'StringId'));
    }
}
module.exports = { HmiText, SLOT_COUNT, slotId };
