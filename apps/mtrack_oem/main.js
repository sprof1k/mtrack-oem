'use strict';

const mgu = require('./kit/mgu');
const { ClusterRender } = require('./cluster_render_client');
const Live = require('./live');
const { Track, width, height } = require('./mtrack');
const tachometer = require('./tach');

const START_MS = 15000;
const LOCK_MS = 120000;
const slotLocked = (state,reason) => state==='locked' ||
    (state==='waiting' && /\bslot locked\b/i.test(reason||''));
const sport = mode => mode==='SPORT'||mode==='SPORT+';

function panelInfo(s) {
    const t=s.target;
    if(t && t.state!=='shown' && t.state!=='idle')
        return [t.state,t.holder,t.reason || s.reason].filter(Boolean).join(' ');
    return [s.layer,s.reason].filter(Boolean).join(' ') || (s.ref?'no layer reply':'check cluster-render');
}

mgu.run({
    // The Store can start us before the menu exists. Without explicit
    // opt-in leave the BMW panel and vehicle signal providers alone.
    background(ctx){
        const startup=ctx.settings.get('startup');
        return startup==='follow'||startup==='always'?session(ctx,startup):null;
    },
    start(ctx){
        (ctx.background||session(ctx)).attach(ctx.ui);
    }
});

function session(ctx,startup){
        const signals=new Live(ctx);
        let current=null,ui=null,last='Off',startupTimer=null;
        function status(text) {
            ctx.log.info(text);
            last=text.replace(/\s+/g,' ').slice(0,96);
            if(ui)ui.text('STATUS',last);
        }
        function onBC(manual){
            const s=current;
            if(!s || !s.shown || !s.visible || s.lockedAt!=null || signals.checkControl)return;
            s.bcPending=true;
            if(!manual){
                status('BC - button received');
                s.bcUntil=Date.now()+1500;
            }
        }
        function stop(message) {
            signals.bcHeld=null;
            clearInterval(startupTimer);
            startupTimer=null;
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
        // A KOMBI warning may temporarily take a shown panel off screen.
        // Keep our existing layers and let the renderer handle the lock.
        function lockPanel(s) {
            if(s.lockedAt==null)s.lockedAt=Date.now();
            s.shown=false;
            waiting(s);
        }
        function unlockPanel(s) {
            if(s.lockedAt==null)return;
            s.lockedAt=null;
            s.since=Date.now();
            s.note='';
            s.track.resume=true;
            s.lastPaint=0;
        }
        function waiting(s) {
            const note=s.lockedAt!=null?'BMW - waiting for panel unlock':'Waiting - '+panelInfo(s);
            if(s.note!==note)status(note);
            s.note=note;
        }
        function healthy(s) {
            if(!signals.valid())stop('Off - speed or RPM unavailable');
            else if(!s.shown && s.visible && signals._raw('speed')>0 && !signals.freshForSwitch(s.follow))
                stop('Off - stale start data');
            else if(s.follow && !signals._raw('driveMode'))stop('Off - drive mode unavailable');
            else if(s.lockedAt!=null && Date.now()-s.lockedAt>=LOCK_MS)
                stop('Off - panel still locked');
            else if((!s.ref || s.visible && !s.shown && s.lockedAt==null) && Date.now()-s.since>=START_MS)
                stop('Off - '+panelInfo(s));
            else return true;
            return false;
        }
        function confirm(s) {
            if(s.shown || s.lockedAt!=null || !s.visible || !s.baseShown || (s.tach && !s.tachShown))return;
            if(!healthy(s))return;
            s.shown=true;
            s.tickAt=s.statAt=Date.now();s.tickCount=s.longTicks=0;s.rpmStart=signals.rpmCount;
            if(s.info){s.readyAt=Date.now();s.windowStart=Date.now();s.ticks=0;}
            activeStatus(s);
        }
        function activeStatus(s){
            status(s.name+' active - km/h - '+(s.tach?'GPU':'CPU')+(s.follow?' - SPORT auto':'')+
                (s.info&&s.gpuReason?' / '+s.gpuReason:''));
        }
        function fallback(s,why) {
            if(!s.tach)return;
            s.gpuReason=why||'effect error';
            s.track.resume=true;
            ctx.log.warn('RPM effect unavailable, using pixels: '+why);
            const effect=s.tach;
            s.tach=null;
            effect.drop();
            s.since=Date.now();
            s.tachShown=false;
            s.shown=false;
            s.lastPaint=0;
            if(s.visible){
                paint(s);
                if(s===current)confirm(s);
            }
        }
        function hiddenStatus(){
            return signals.checkControl?'BMW - Check Control '+signals.ccNumbers:'BMW - waiting for SPORT / SPORT+';
        }
        function visible(s,wanted) {
            s.visible=wanted;
            if(!wanted && s.track.notices)s.track.notices.reset();
            s.lockedAt=null;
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
            s.bcPending=false;s.bcUntil=0;
            if(!wanted)status(hiddenStatus());
            else status('Switching to '+s.name);
        }
        function paint(s) {
            if(s!==current)return;
            try {
                if(!healthy(s)||!s.ref)return;
                const now=Date.now();
                // For confirmed doors at rest, ID7 exposes the OEM message
                // area and ID8 adds its own banner. BMW slot locks still win.
                const wanted=!signals.needsStock(now) && (!s.follow||sport(signals._raw('driveMode')));
                if(wanted!==s.visible){
                    if(!wanted || (!s.c.blocked && signals.freshForSwitch(s.follow)))visible(s,wanted);
                    return;
                }
                if(!s.visible){
                    const note=hiddenStatus();
                    if(last!==note)status(note);
                    return;
                }
                if(s.bcUntil && now>=s.bcUntil && s.shown){s.bcUntil=0;activeStatus(s);}
                if(s.shown && signals.bcUnavailable && !s.bcReported){
                    s.bcReported=true;status('BC - signal unavailable');s.bcUntil=now+3000;
                }
                if(s.lockedAt==null && (s.baseShown||s.page) && s.tach && !s.tachShown && now-s.since>(s.info?1500:7000))
                    return fallback(s,'no effect confirmation');
                // A local callback/backpressure guard, not a measurement of panel FPS.
                if(s.page && s.shown){
                    if(!s.c.blocked)s.readyAt=now;
                    else if(now-s.readyAt>1500)return stop('Off - ID8 renderer stalled');
                }else if(s.info&&s.shown){
                    if(!s.c.blocked)s.ticks++;
                    const elapsed=now-s.windowStart;
                    if(elapsed>=2000){
                        if(s.ticks*1000<30*elapsed)return stop('Off - Mode info renderer slow');
                        s.windowStart=now;s.ticks=0;
                    }
                }
                // One outstanding socket write. Do not enqueue old telemetry.
                if(s.c.blocked && !s.track.first)return;
                if(!s.info && !s.tach && !s.bcPending && now-s.lastPaint<(s.cpuPeriod||32) && now>=s.lastPaint)return;
                if(s.shown){
                    if(now-s.tickAt>33)s.longTicks++;
                    s.tickCount++;s.tickAt=now;
                    const span=now-s.statAt;
                    if(span>=3000){
                        const rate=n=>Math.round(n*1000/span);
                        const stats=signals.setting('timing')==='on';
                        if(!s.bcUntil && stats && ui)status((s.tach?'GPU':'CPU')+
                            ' | loop '+rate(s.tickCount)+'/s | RPM '+rate(signals.rpmCount-s.rpmStart)+'/s | >33ms '+s.longTicks);
                        if(!stats&&s.showStats&&!s.bcUntil)activeStatus(s);
                        s.showStats=stats;
                        s.statAt=now;s.rpmStart=signals.rpmCount;s.tickCount=s.longTicks=0;
                    }
                }
                if(s.bcPending && s.shown){
                    s.bcPending=false;
                    s.track.cycleBC(signals);
                }
                s.lastPaint=now;
                s.track.draw(signals,s,now,false);
                // Bound CPU transport cost on long blades, and back off on a
                // slow head unit. Keep the 16 ms health check independent.
                if(!s.info&&!s.tach)s.cpuPeriod=Math.min(96,Math.max(32,
                    Math.ceil(s.track.patchBytes/6400),3*(Date.now()-now)));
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
        function waitForData(follow,timeout) {
            clearInterval(startupTimer);
            const deadline=timeout?Date.now()+timeout:Infinity;
            status('BMW - waiting for live data');
            signals.active=true;
            startupTimer=setInterval(()=>{
                if(Date.now()>=deadline)return stop('Off - stale start data');
                if(signals.valid() && (!follow || signals._raw('driveMode')) && signals.freshForSwitch(follow))
                    enable(follow);
            },timeout?50:200);
        }
        function enable(follow) {
            const layout=signals.setting('layout');
            const page=layout==='track8'?signals.setting('track8Page')||'trip':null;
            const car=page?signals.setting('tripCar'):null;
            const lang=signals.setting('clusterLanguage');
            signals.listenBC(onBC);
            const info=layout==='info'||!!page;
            const renderer=signals.setting('tachometer');
            if(current&&current.follow===follow&&current.info===info&&current.page===page&&current.car===car&&current.lang===lang&&current.renderer===renderer)return;
            if(!signals.valid())return stop('Off - waiting for speed and RPM. Try again');
            if(follow&&!signals._raw('driveMode')){
                if(!current)status('Off - drive mode unavailable');
                return;
            }
            // Keep a running display until a replacement has current telemetry.
            if(signals._raw('speed')>0&&!signals.freshForSwitch(follow)){
                if(current)return status('Active - switch skipped, stale data');
                // Idle polling runs every 500 ms. Wait briefly for a fresh
                // pair of speed/RPM readings before acquiring the panel.
                return waitForData(follow,1000);
            }
            if(current||startupTimer)stop();
            try{
                const c=new ClusterRender(ctx.spec.id),now=Date.now();
                const Layout=page?require('./track8').Track8:info?require('./mode_info').Info:Track;
                const name=page?'M Track ID8':info?'Mode info':'M Track';
                const s={c,info,page,car,lang,name,renderer,track:page?new Layout(page,car):new Layout(),since:now,ref:0,shown:false,follow,visible:true,
                    stats:now,samples:signals.rpmCount,updates:0,lastPaint:0};
                s.track.configure(lang);
                if(info){
                    signals.listenDoors();
                    s.track.notices=new (require('./notices').Notices)(lang);
                }
                current=s;
                signals.active=true;
                status('Connecting to cluster-render');
                c.on('ready',()=>{
                    if(s!==current||s.ref||!healthy(s))return;
                    try {
                        s.visible=!signals.needsStock(Date.now()) && (!follow || (sport(signals._raw('driveMode'))&&signals.freshForSwitch()));
                        const opts={target:'panel',klass:'content',z:1,x:0,y:0,w:width,h:height,
                            iw:width,ih:height,visible:s.visible};
                        if(follow && c.preload)opts.preload=true;
                        s.ref=c.image(opts);
                        if(!s.ref)return stop('Off - layer unavailable');
                        if(renderer==='auto'){
                            try {s.tach=tachometer.attach(c,s.track,s.visible);}
                            catch(e){s.gpuReason='init: '+e.message;ctx.log.warn('GPU unavailable: '+e);}
                        }
                        s.track.draw(signals,s,Date.now(),false);
                        if(s.track.first)return stop('Off - frame rejected');
                        if(!s.visible)status(hiddenStatus());
                    } catch(e){ctx.log.error(String(e));stop('Off - image creation failed');}
                });
                c.on('target',(name,state,holder,reason)=>{
                    if(s!==current||name!=='panel')return;
                    s.target={state,holder,reason};
                    if(state==='unavailable')return stop('Off - '+panelInfo(s));
                    if(s.visible && s.ref && slotLocked(state,reason))return lockPanel(s);
                    if(s.lockedAt!=null && state==='shown'){
                        if(!healthy(s))return;
                        unlockPanel(s);
                        confirm(s);
                    }
                    if(s.visible && !s.shown && state!=='shown')waiting(s);
                });
                c.on('layer',(ref,state,reason)=>{
                    if(s!==current)return;
                    const gpu=s.tach && ref===s.tach.ref;
                    if(ref!==s.ref && !gpu)return;
                    if(s.visible && (slotLocked(state,reason) || (s.lockedAt!=null && state==='waiting'))){
                        if(gpu)s.tachShown=false;else s.baseShown=false;
                        return lockPanel(s);
                    }
                    if(gpu && (state==='error'||(s.visible&&s.tachShown&&state!=='shown')))return fallback(s,'effect: '+(reason||state));
                    if(!s.visible && state!=='error')return;
                    s.layer=state;s.reason=reason;
                    if(state==='shown'){
                        if(s.lockedAt!=null && !healthy(s))return;
                        unlockPanel(s);
                        if(gpu)s.tachShown=true;else s.baseShown=true;
                        confirm(s);
                    }else if(!s.shown && ['waiting','stalled','suspended','hidden'].indexOf(state)>=0){
                        if(gpu)s.tachShown=false;else s.baseShown=false;
                        waiting(s);
                    }else stop('Off - layer '+state+(reason?' '+reason:''));
                });
                c.on('refused',(op,ref,reason)=>{
                    if(s!==current)return;
                    // Older services can reject an unsupported operation without a layer id.
                    const effectOp=['asset','effect','bind','uniform'].indexOf(op)>=0;
                    if(!ref && effectOp && !s.tach)return;
                    if(s.tach && (ref===s.tach.ref||ref===s.tach.asset||(!ref&&effectOp)))
                        return fallback(s,op+': '+(reason||'refused'));
                    if(ref && ref!==s.ref && !c.layers.has(ref))return;
                    stop('Off - refused '+op+(reason?' '+reason:''));
                });
                c.on('disconnected',()=>{if(s===current)stop('Off - renderer disconnected');});
                s.timer=setInterval(()=>paint(s),16);
                c.connect();
            }catch(err){ctx.log.error(String(err));stop('Off - startup error');}
        }
        process.on('exit',()=>stop());
        if(startup){
            // Arm once per app start. After a fault or Stop, do not take
            // the panel back in this session without an explicit request.
            waitForData(startup==='follow');
        }
        return {attach(screen){
            ui=screen;
            ui.onClick('START',()=>enable(false));
            ui.onClick('FOLLOW',()=>enable(true));
            ui.onClick('STOP',()=>stop('Off'));
            ui.onClick('NEXTBC',()=>onBC(true));
            ui.text('STATUS',last);
        }};
}
