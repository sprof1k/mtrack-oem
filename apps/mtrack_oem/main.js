'use strict';

const mgu = require('./kit/mgu');
const { ClusterRender } = require('./cluster_render_client');
const Live = require('./live');
const { Track, width, height } = require('./mtrack');
const tachometer = require('./tach');

const START_MS = 15000;
const sport = mode => mode==='SPORT'||mode==='SPORT+';

function panelInfo(s) {
    const t=s.target;
    if(t && t.state!=='shown' && t.state!=='idle')
        return [t.state,t.holder,t.reason || s.reason].filter(Boolean).join(' ');
    return [s.layer,s.reason].filter(Boolean).join(' ') || (s.ref?'no layer reply':'check cluster-render');
}

mgu.run({
    start(ctx) {
        const signals=new Live(ctx);
        let current=null;
        function status(text) {
            ctx.log.info(text);
            ctx.ui.text('STATUS', text.replace(/\s+/g,' ').slice(0,96));
        }
        function stop(message) {
            const s=current;
            current=null;
            signals.active=false;
            if(s){
                clearInterval(s.timer);
                try {
                    if(s.tach)s.tach.drop();
                    if(s.ref)s.c.drop(s.ref);
                } finally {s.c.close();}
            }
            if(message)status(message);
        }
        function waiting(s) {
            const note='Waiting - '+panelInfo(s);
            if(s.note!==note)status(note);
            s.note=note;
        }
        function healthy(s) {
            if(!signals.valid())stop('Off - speed or RPM unavailable');
            else if(!s.armed && !s.shown && signals._raw('speed')!==0)stop('Off - activate at standstill');
            else if(s.follow && !signals._raw('driveMode'))stop('Off - drive mode unavailable');
            else if((!s.ref || s.visible && !s.shown) && Date.now()-s.since>=START_MS)
                stop('Off - '+panelInfo(s));
            else return true;
            return false;
        }
        function confirm(s) {
            if(s.shown || !s.visible || !s.baseShown || (s.tach && !s.tachShown))return;
            if(!healthy(s))return;
            s.shown=true;
            if(s.info){s.windowStart=Date.now();s.ticks=0;}
            status((s.info?'Mode info':'M Track')+' active - km/h - '+(s.tach?'GPU':'CPU')+(s.follow?' - SPORT auto':''));
        }
        function fallback(s,why) {
            if(!s.tach)return;
            if(s.info)return stop('Off - Mode info requires GPU');
            ctx.log.warn('RPM effect unavailable, using pixels: '+why);
            s.tach.drop();
            s.tach=null;
            s.tachShown=false;
            s.shown=false;
            s.lastPaint=0;
            if(s.visible){
                paint(s);
                if(s===current)confirm(s);
            }
        }
        function visible(s,wanted) {
            s.visible=wanted;
            s.shown=s.baseShown=s.tachShown=false;
            s.since=Date.now();
            s.stats=s.since;
            s.samples=signals.rpmCount;
            s.updates=s.tach?s.tach.updates:0;
            s.note='';
            if(wanted){
                // Refresh the hidden frame first, never replay the last Sport reading.
                s.track.resume=true;
                s.track.draw(signals,s,s.since,false);
                if(s.track.first)return stop('Off - frame rejected');
            }
            s.c.set(s.ref,{visible:wanted});
            if(s.tach)s.c.set(s.tach.ref,{visible:wanted});
            if(!wanted)status('BMW - waiting for SPORT / SPORT+');
            else status('Switching to M Track');
        }
        function paint(s) {
            if(s!==current)return;
            try {
                if(!healthy(s)||!s.ref)return;
                const now=Date.now();
                if(s.follow){
                    const wanted=sport(signals._raw('driveMode'));
                    if(wanted!==s.visible){
                        if(!wanted || (!s.c.blocked && signals.freshForSwitch()))visible(s,wanted);
                        return;
                    }
                }
                if(!s.visible)return;
                if(s.baseShown && s.tach && !s.tachShown && now-s.since>7000)
                    return fallback(s,'no effect confirmation');
                // A local callback/backpressure guard, not a measurement of panel FPS.
                if(s.info&&s.shown){
                    if(!s.c.blocked)s.ticks++;
                    const elapsed=now-s.windowStart;
                    if(elapsed>=2000){
                        if(s.ticks*1000<30*elapsed)return stop('Off - Mode info renderer slow');
                        s.windowStart=now;s.ticks=0;
                    }
                }
                // One outstanding socket write. Do not enqueue old telemetry.
                if(s.c.blocked && !s.track.first)return;
                if(!s.tach && now-s.lastPaint<95 && now>=s.lastPaint)return;
                s.lastPaint=now;
                s.track.draw(signals,s,now,false);
                if(s.track.first)return stop('Off - frame rejected');
                if(now-s.stats>=10000){
                    const dt=(now-s.stats)/1000;
                    ctx.log.info('RPM samples/s '+((signals.rpmCount-s.samples)/dt).toFixed(1)+
                        ', updates/s '+((s.tach?s.tach.updates-s.updates:0)/dt).toFixed(1)+
                        ', renderer '+(s.tach?'GPU':'CPU'));
                    s.samples=signals.rpmCount;s.updates=s.tach?s.tach.updates:0;s.stats=now;
                }
            } catch(err){ctx.log.error(String(err));stop('Off - display error');}
        }
        function enable(follow) {
            if(current && current.follow===follow)return;
            if(!signals.valid())return stop('Off - waiting for speed and RPM. Try again');
            if(signals._raw('speed')!==0){
                if(!current)status('Off - activate at standstill');
                return;
            }
            if(follow && !signals._raw('driveMode'))return stop('Off - drive mode unavailable');
            if(current)stop();
            try{
                const info=signals.setting('layout')==='info';
                if(info&&signals.setting('tachometer')!=='auto')return stop('Off - Mode info requires GPU');
                const c=new ClusterRender(ctx.spec.id),now=Date.now();
                const Layout=info?require('./mode_info').Info:Track;
                const s={c,info,track:new Layout(),since:now,ref:0,shown:false,follow,visible:true,
                    stats:now,samples:signals.rpmCount,updates:0,lastPaint:0};
                current=s;
                signals.active=true;
                status('Connecting to cluster-render');
                c.on('ready',()=>{
                    if(s!==current||s.ref||!healthy(s))return;
                    try {
                        s.armed=follow;
                        s.visible=!follow || sport(signals._raw('driveMode'));
                        const opts={target:'panel',klass:'content',z:1,x:0,y:0,w:width,h:height,
                            iw:width,ih:height,visible:s.visible};
                        if(follow && c.preload)opts.preload=true;
                        s.ref=c.image(opts);
                        if(!s.ref)return stop('Off - layer unavailable');
                        if(signals.setting('tachometer')==='auto'){
                            try {s.tach=tachometer.attach(c,s.track,s.visible);}
                            catch(e){ctx.log.warn('GPU unavailable: '+e);}
                        }
                        if(info&&!s.tach)return stop('Off - Mode info requires GPU');
                        s.track.draw(signals,s,Date.now(),false);
                        if(s.track.first)return stop('Off - frame rejected');
                        if(!s.visible)status('BMW - waiting for SPORT / SPORT+');
                    } catch(e){ctx.log.error(String(e));stop('Off - image creation failed');}
                });
                c.on('target',(name,state,holder,reason)=>{
                    if(s!==current||name!=='panel')return;
                    s.target={state,holder,reason};
                    if(state==='unavailable')return stop('Off - '+panelInfo(s));
                    if(s.visible && !s.shown && state!=='shown')waiting(s);
                });
                c.on('layer',(ref,state,reason)=>{
                    if(s!==current)return;
                    const gpu=s.tach && ref===s.tach.ref;
                    if(ref!==s.ref && !gpu)return;
                    if(gpu && state==='error')return fallback(s,reason);
                    if(!s.visible && state!=='error')return;
                    s.layer=state;s.reason=reason;
                    if(state==='shown'){
                        if(gpu)s.tachShown=true;else s.baseShown=true;
                        confirm(s);
                    }else if(!s.shown && ['waiting','stalled','suspended','hidden'].indexOf(state)>=0){
                        if(gpu)s.tachShown=false;else s.baseShown=false;
                        waiting(s);
                    }else stop('Off - layer '+state+(reason?' '+reason:''));
                });
                c.on('refused',(op,ref,reason)=>{
                    if(s!==current)return;
                    if(s.tach && (ref===s.tach.ref||ref===s.tach.asset))return fallback(s,reason);
                    if(ref && ref!==s.ref && !c.layers.has(ref))return;
                    stop('Off - refused '+op+(reason?' '+reason:''));
                });
                c.on('disconnected',()=>{if(s===current)stop('Off - renderer disconnected');});
                s.timer=setInterval(()=>paint(s),16);
                c.connect();
            }catch(err){ctx.log.error(String(err));stop('Off - startup error');}
        }
        ctx.ui.onClick('START',()=>enable(false));
        ctx.ui.onClick('FOLLOW',()=>enable(true));
        ctx.ui.onClick('STOP',()=>stop('Off'));
        process.on('exit',()=>stop());
        status('Off');
    }
});
