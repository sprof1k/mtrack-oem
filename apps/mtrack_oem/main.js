'use strict';

const mgu = require('./kit/mgu');
const { ClusterRender } = require('./cluster_render_client');
const Live = require('./live');
const { Track, width, height } = require('./mtrack');

// The iDrive 7 renderer may wait up to 10 s for the stock display at boot.
const START_MS = 15000;

function panelInfo(s) {
    const t = s.target;
    const layer = [s.layer, s.reason].filter(Boolean).join(' ');
    if (t && t.state !== 'shown' && t.state !== 'idle') {
        return [t.state, t.holder, t.reason || s.reason].filter(Boolean).join(' ');
    }
    return layer || (s.ref ? 'no layer reply' : 'check cluster-render');
}

mgu.run({
    start(ctx) {
        const signals = new Live(ctx);
        let current = null;
        function status(text) {
            ctx.log.info(text);
            ctx.ui.text('STATUS', text.replace(/\s+/g, ' ').slice(0, 96));
        }
        function stop(message) {
            const s = current;
            current = null;
            if (s) {
                clearInterval(s.timer);
                try { if (s.ref) s.c.drop(s.ref); } finally { s.c.close(); }
            }
            if (message) status(message);
        }
        function canStart(s) {
            if (!signals.valid()) stop('Off - speed or RPM unavailable');
            else if (signals._raw('speed') !== 0) stop('Off - activate at standstill');
            else if (Date.now() - s.since >= START_MS) stop('Off - ' + panelInfo(s));
            else return true;
            return false;
        }
        function pending(s) {
            const note = 'Waiting - ' + panelInfo(s);
            if (s.note !== note) status(note);
            s.note = note;
        }
        function paint(s) {
            if (s !== current) return;
            try {
                if (!s.shown && !canStart(s)) return;
                if (s.shown && !signals.valid()) return stop('Off - speed or RPM unavailable');
                if (s.ref) {
                    s.track.draw(signals, s, Date.now(), false);
                    if (s.track.first) stop('Off - frame rejected');
                }
            } catch (err) {
                ctx.log.error(String(err));
                stop('Off - display error');
            }
        }
        function enable() {
            if (current) return;
            if (!signals.valid()) return status('Off - waiting for speed and RPM. Try again');
            if (signals._raw('speed') !== 0) return status('Off - activate at standstill');
            try {
                const c = new ClusterRender(ctx.spec.id);
                const s = { c, track: new Track(), since: Date.now(), ref: 0, shown: false };
                current = s;
                status('Connecting to cluster-render');
                c.on('ready', () => {
                    if (s !== current || s.ref) return;
                    if (!canStart(s)) return;
                    ctx.log.info('cluster-render ' + c.backend + ' ' + c.targets);
                    try {
                        s.ref = c.image({target:'panel', klass:'content', z:1, x:0, y:0,
                            w:width, h:height, iw:width, ih:height});
                        if (!s.ref) return stop('Off - layer unavailable');
                        paint(s);
                    } catch (e) { ctx.log.error(String(e)); stop('Off - image creation failed'); }
                });
                c.on('target', (name, state, holder, reason) => {
                    if (s !== current || name !== 'panel') return;
                    s.target = { state, holder, reason };
                    ctx.log.info('panel ' + [state, holder, reason].filter(Boolean).join(' '));
                    if (state === 'unavailable') return stop('Off - ' + panelInfo(s));
                    if (!s.shown && state !== 'shown') pending(s);
                });
                c.on('layer', (ref, state, reason) => {
                    if (s !== current || ref !== s.ref) return;
                    s.layer = state;
                    s.reason = reason;
                    ctx.log.info('layer ' + ref + ' ' + state + ' ' + (reason || ''));
                    if (state === 'shown') {
                        if (s.shown || !canStart(s)) return;
                        s.shown = true;
                        status('M Track active - km/h');
                    } else if (!s.shown && ['waiting', 'stalled', 'suspended', 'hidden'].indexOf(state) >= 0) {
                        // Keep the original layer and its pixels until acquisition finishes.
                        pending(s);
                    } else {
                        stop('Off - layer ' + state + (reason ? ' ' + reason : ''));
                    }
                });
                c.on('refused', (op, ref, reason) => {
                    if (s === current) stop('Off - refused ' + op + (reason ? ' ' + reason : ''));
                });
                c.on('disconnected', () => { if (s === current) stop('Off - renderer disconnected'); });
                s.timer = setInterval(() => paint(s), 100);
                c.connect();
            } catch (err) {
                ctx.log.error(String(err));
                stop('Off - startup error');
            }
        }
        ctx.ui.onClick('START', enable);
        ctx.ui.onClick('STOP', () => stop('Off'));
        process.on('exit', () => stop());
        status('Off');
    }
});
