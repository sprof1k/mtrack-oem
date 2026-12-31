'use strict';

const mgu = require('./kit/mgu');
const { ClusterRender } = require('./cluster_render_client');
const Live = require('./live');
const { Track } = require('./mtrack');

mgu.run({
    start(ctx) {
        const signals = new Live(ctx);
        let current = null;
        function status(text) {
            ctx.log.info(text);
            ctx.ui.text('STATUS', text);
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
        function paint(s) {
            if (s !== current) return;
            try {
                if (!signals.valid()) return stop('Off - speed or RPM unavailable');
                if (!s.shown && Date.now() - s.since > 6000)
                    return stop('Off - check cluster-render');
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
                    if (!signals.valid() || signals._raw('speed') !== 0) return stop('Off - check vehicle data');
                    try {
                        s.ref = c.image({target:'panel', klass:'content', z:1, x:0, y:0,
                            w:1920, h:640, iw:1920, ih:640});
                        if (!s.ref) return stop('Off - layer unavailable');
                        paint(s);
                    } catch (e) { ctx.log.error(String(e)); stop('Off - panel unavailable'); }
                });
                c.on('layer', (ref,state) => {
                    if (s !== current || ref !== s.ref) return;
                    if (state === 'shown') {
                        s.shown = true;
                        status('M Track active - km/h');
                    } else if (s.shown || state !== 'stalled') stop('Off - panel unavailable');
                });
                c.on('refused', () => { if (s === current) stop('Off - renderer refused layer'); });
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
