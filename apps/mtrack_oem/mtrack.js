'use strict';
// M Track OEM+ panel renderer. Node 8 syntax, no DOM, no timers or vehicle I/O.
// Upload a base image once, then only changed rectangles to cluster-render.
const zlib = require('zlib');
const W = 1920, ART_H = 660, H = 720;
// This transform is baked into every SVG pass. Only dynamic coordinates
// need it on the car. The BMW strip below ART_H stays in panel coordinates.
const Z = 1.15, DX = -167, DY = -54, K = W / 2250 * Z;
const size = n => Math.round(n*Z);
const X = n => size(n)+DX, row = n => size(n)+DY;
const GLOW = size(89), EDGE = size(9), RAIL = size(171);
// G12 LCI, native 1920 x 720 panel. The stock dial ends sit below the
// artwork. Only extend black over those ends.
// Coordinates are exclusive at the right and bottom. Zero alpha keeps
// BMW's message area, seat belt light, clock, gear and drive mode visible.
function panelFace(face,info) {
    const rgba = Buffer.alloc(W * H * 4);
    face.copy(rgba);
    // Only the outer dials continue below 640. Restore transparency over
    // the message and drive-mode areas, without clipping their new tips.
    for(let y=640;y<660;y++){
        if(!info)rgba.fill(OPAQUE,4*(y*W+245),4*(y*W+1690));
        let left=y<648?730:716;
        // G12 M Track: two small pieces of the stock dial extend into the
        // upper-left corner of the message cutout below the left RPM zero.
        // Follow their sloping ends. Leave the rest of the BMW strip alone.
        if(!info && y<653)left=y<648?742-(y-640):729-(y-648);
        // Track8 cyan rail ends at y=639. The OEM dial tip is just
        // below its left edge. Keep the warning row at y>=653 open.
        if(typeof info==='string' && y<653){
            left=y<648?746-(y-640):730-(y-648);
            rgba.fill(OPAQUE,4*(y*W+716),4*(y*W+left));
        }
        rgba.fill(0,4*(y*W+left),4*(y*W+(y<656?1168:1380)));
    }
    // Bottom of the cropped sign, stopping before BMW's belt light.
    for(let y=ART_H;y<670;y++)rgba.fill(OPAQUE,4*(y*W+484),4*(y*W+582));
    return [W, H, rgba];
}
const Y = y => (y - 458.4375) * K + DY;
const rpmY = y => Math.round(Y(571+(y-571)*1.10));
const bottoms = [rpmY(1084.5),rpmY(1084.5)];
const finite = Number.isFinite;
const clamp = n => Math.min(1, Math.max(0, n));
const levels = [1084.5,1026.5,964,895,824.5,759,698.5,642.5,594.5];
function tip(rpm) {
    const t = clamp(rpm / 8000) * 8, i = Math.min(7, Math.floor(t));
    return levels[i] + (t - i) * (levels[i+1] - levels[i]);
}
function rgb(a, b, t) {
    const v = clamp(t);
    return [0,1,2].map(i => Math.round(a[i] + (b[i] - a[i]) * v));
}
function ink(buf,x,y,c) {
    const p=(y*W+x)*4;
    buf[p]=c[0];buf[p+1]=c[1];buf[p+2]=c[2];
}
function restore(dst,src,r) {
    for(let i=0;i<r.h;i++){
        const p=((r.y+i)*W+r.x)*4;
        src.copy(dst,p,p,p+r.w*4);
    }
}
function stamp(dst,a,x,y) {
    const w=a[0],h=a[1],src=a[2];
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
        const p=(j*w+i)*4, alpha=src[p+3];
        if(!alpha)continue;
        const q=((j+y)*W+x+i)*4;
        for(let k=0;k<3;k++)dst[q+k]=Math.round((dst[q+k]*(255-alpha)+src[p+k]*alpha)/255);
    }
}
function text(dst,art,kind,s,cx,y) {
    const arr=String(s).split('').map(ch=>art[kind+ch]||art[kind+'-']);
    const gap=size(kind==='speed'?5:8);
    let x=Math.round(cx-(arr.reduce((n,a)=>n+a[0],0)+(arr.length-1)*gap)/2);
    arr.forEach(a=>{stamp(dst,a,x,y);x+=a[0]+gap;});
}
function load(info){
    const track8=typeof info==='string';
    const art=require('./hud_data').json(track8?'track8.json':info?'info.json':'mtrack.json'),out={};
    Object.keys(art).forEach(k=>{
        if(track8 && ['trip','engine','setup','track'].indexOf(k)>=0 && k!==info)return;
        const a=art[k],bytes=zlib.inflateSync(Buffer.from(a[2],'base64'));
        if(bytes.length!==a[0]*a[1]*(k==='mask'?1:4))throw Error('invalid sprite '+k);
        out[k]=[a[0],a[1],bytes].concat(a.slice(3));
    });
    if(track8)out.face=out[info];
    if(!out.face||out.face[0]!==W||out.face[1]!==ART_H)throw Error('missing M Track art');
    if(!info&&(out.face[3]!==Z||out.face[4]!==DX||out.face[5]!==DY))throw Error('wrong artwork scale');
    if(track8 && (out.face[3]!==1.93||out.face[4]!==960||out.face[5]!==637))throw Error("ID8 scale mismatch");
    if(info&&!track8&&(out.face[3]!==1.025||out.face[4]!==-44.5||out.face[5]!==-29.25))throw Error('Mode info scale mismatch');
    out.face=panelFace(out.face[2],info);
    return out;
}
function makeRows(sprite,right){
    const [w,h,mask,x0,y0]=sprite;
    const lo=right?W/2:x0,hi=right?x0+w:W/2,rows=[];
    let left=hi,last=lo;
    for(let y=y0;y<y0+h;y++){
        const offset=(y-y0)*w-x0;
        let start=hi,end=lo;
        for(let x=lo;x<hi;x++)if(mask[offset+x]>1){start=Math.min(start,x);end=x+1;}
        if(end>start){
            rows.push({y,start,end,offset});
            left=Math.min(left,start);last=Math.max(last,end);
        }
    }
    return {rows,left,width:last-left,top:y0,bottom:y0+h};
}
// Outer edge of the two mirrored blades in 980 x 576 mask coordinates.
// Used only for lighting. The SVG mask still defines all visible edges.
function outerEdge(y){
    const t=Math.abs(y-288);
    if(t<=64)return 52+.00293*t*t;
    const d=t-64;
    return 64+d*(y<288 ? .49+.0012*d : .30+.00023*d);
}
function blade(dst,art,rows,top,bottom){
    if(!finite(top))return;
    const mask=art.mask[2],base=art.face[2];
    rows.forEach(r=>{
        const dy=r.y-top;
        if(dy < -GLOW||r.y>bottom)return;
        let color,amount=1;
        if(dy>=0){
            const t=clamp(dy/Math.max(1,bottom-top));
            color=t<.34?rgb([166,166,165],[139,139,140],t/.34):rgb([139,139,140],[58,58,59],(t-.34)/.66);
        }else if(dy>=-EDGE) color=[229,9,23];
        else {color=[247,2,24];amount=Math.pow((dy+GLOW)/(GLOW-EDGE),1.45);}
        const glow=dy < -EDGE;
        const edge=glow?outerEdge(r.y-art.mask[4]):0;
        const dotY=glow?(Math.abs(dy+EDGE)%9)-5:0;
        for(let x=r.start;x<r.end;x++){
            const p=(r.y*W+x)*4,m=mask[r.offset+x];
            if(!m)continue;
            // White-minus-background coverage keeps the original bright tick edges.
            let a=amount*Math.min(1,m/Math.max(1,255-base[p+1]));
            let point=0;
            if(glow){
                const u=Math.min(x-art.mask[3],art.mask[3]+art.mask[0]-1-x);
                const outer=clamp(1-(u-edge)/46);
                const dotX=u%9-4;
                point=clamp(1-.36*(dotX*dotX+dotY*dotY))*(.28+.72*outer);
                a*=Math.min(1,.31+.62*outer+point*.84);
            }
            for(let k=0;k<3;k++){
                const lit=color[k]+point*(k===0?8:k===1?74:48);
                dst[p+k]=Math.round(base[p+k]+(lit-base[p+k])*a);
            }
        }
    });
}
function rail(dst,x,y,level,temperature){
    const n=Math.round(RAIL*clamp(level));
    for(let row=-size(9);row<size(12);row++){
        const left=x+Math.round(row*.75);
        if(row>=0){
            for(let i=0;i<RAIL;i++){
                if(i>=size(84)&&i<size(87))continue;
                if(i<n){
                    const v=Math.min(250,86+Math.round(184*i/n));
                    ink(dst,left+i,y+row,[v,v,Math.min(255,v+10)]);
                }else if(row<size(5))ink(dst,left+i,y+row,temperature&&i>size(132)?[255,35,28]:[168,167,165]);
            }
        }
        if(finite(level)&&row<size(5))for(let i=-size(5);i<0;i++)ink(dst,left+n+i,y+row,[255,48,34]);
    }
}
// Each sprite contains the composited grey fill and a separate coverage
// channel for the red edge. Follow the slanted ticks in SVG space.
const fuelStops=[[349,1106],[306,1094],[270,1049],[246,988],[255,953]];
const oilStops=[[1957,1102],[1992,1090],[2033,1042],[2056,988],[2045,939]];
function sideGauge(dst,art,ratio,oil){
    if(!finite(ratio))return;
    const a=oil?art.oilArc:art.fuelArc, w=a[0],h=a[1],src=a[2];
    const left=a[3],top=a[4];
    const stops=oil?oilStops:fuelStops,dir=oil?-1:1;
    const u=clamp(ratio)*4,i=Math.min(3,Math.floor(u)),t=u-i;
    const x0=DX+K*(stops[i][0]*(1-t)+stops[i+1][0]*t);
    const y0=50+Y(stops[i][1]*(1-t)+stops[i+1][1]*t);
    const slope=oil ? .29 : .225;
    for(let x=left;x<left+w;x++){
        const dx=(x+.5-x0)*dir;
        const head=y0-slope*dx;
        const tint=clamp((58*Z-dx)/(22*Z));
        for(let y=Math.max(top,Math.floor(head-5*Z));y<top+h;y++){
            const j=((y-top)*w+x-left)*4,coverage=src[j+3];
            if(!coverage)continue;
            const dy=y+.5-head;
            const pos=(y*W+x)*4;
            const bright=clamp(dy+.5);
            const red=clamp(4*Z+.5-Math.abs(dy))*tint*coverage/255;
            for(let c=0;c<3;c++){
                const grey=dst[pos+c]+(src[j+c]-dst[pos+c])*bright;
                dst[pos+c]=Math.round(grey+((c===0?255:c===1?38:24)-grey)*red);
            }
        }
    }
}
// The frame underneath is the native BMW strip mask. Invalid data restores
// the original pixels for that cell on the next patch, including its alpha.
let kyiv;
function localClock(zone, now) {
    const d = new Date(now);
    if (!Number.isFinite(d.getTime()) || d.getUTCFullYear() < 2020) return null;
    const pad = n => ('0'+n).slice(-2);
    if (zone==='2' || zone==='3') {
        return pad((d.getUTCHours()+Number(zone))%24)+':'+pad(d.getUTCMinutes());
    }
    if (zone!=='kyiv') return null;
    if (kyiv===undefined) {
        kyiv=null;
        for (const name of ['Europe/Kyiv','Europe/Kiev']) {
            try {
                kyiv=new Intl.DateTimeFormat('en-GB',{timeZone:name,hour:'2-digit',minute:'2-digit',hour12:false});
                break;
            } catch (e) { /* A build without ICU keeps the native clock. */ }
        }
    }
    if (!kyiv) return null;
    try {
        const s=kyiv.format(d).replace(/^24:/,'00:');
        return /^[0-2][0-9]:[0-5][0-9]$/.test(s)?s:null;
    } catch (e) { return null; }
}
function stripText(dst,art,centre,top,num,unit,mode,pump) {
    const glyphs=[];
    let width=0;
    function add(kind,s) {
        for (const c of s) {
            const glyph=art[kind+c];
            if (!glyph) throw Error('unknown strip glyph');
            glyphs.push([glyph,width-3,0]);
            width+=glyph[3];
        }
    }
    if (pump) {
        glyphs.push([art.pump,0,5]);
        width+=art.pump[0]+7;
    }
    if (mode) add('stripMode',mode);
    if (num) add('stripNum',num);
    if (unit) { width+=6; add('stripUnit',unit); }
    const left=Math.round(centre-width/2);
    for (const g of glyphs) stamp(dst,g[0],left+g[1],top+g[2]);
}
function bottomRow(track,hud,now,update) {
    const f=track.frame,a=track.art;
    const custom=hud.setting('bottomRow')==='track';
    const range=custom?hud._raw('rangeKm'):null, outside=custom?hud._raw('outside'):null;
    const mode=custom?hud._raw('driveMode'):null;
    const zone=custom?hud.setting('clockZone'):'bmw';
    const minute=Math.floor(now/60000);
    if (minute!==track.minute || zone!==track.zone) {
        track.minute=minute; track.zone=zone; track.clock=localClock(zone,now);
    }
    const time=track.clock;
    function cell(key,value,left,right,top,paint) {
        update(key,value,left,top,right-left,H-top,()=>{
            if (value==null) return;
            for(let y=top;y<H;y++){
                const p=(y*W+left)*4;
                f.fill(OPAQUE,p,p+4*(right-left));
            }
            paint();
        });
    }
    // Exclude the belt lamp, message window and x=1380..1459 gear window.
    cell('distance',finite(range)?range:null,0,324,660,()=>{
        stripText(f,a,179,661,String(range),track.uk?'км':'km',null,true);
    });
    cell('clock',time,324,550,660,()=>{
        stripText(f,a,425,661,time);
        for(let y=675;y<703;y++)ink(f,331,y,[76,76,87]);
    });
    cell('driveMode',mode,1168,1380,656,()=>{
        stripText(f,a,1274,655,null,null,mode);
    });
    cell('outside',finite(outside)?outside:null,1460,W,660,()=>{
        const temp=(outside>0?'+':'')+outside.toFixed(1);
        stripText(f,a,1685,661,temp,'°C');
    });
}
const OPAQUE=Buffer.from([0,0,0,255]);
// The transport allows 16 rectangles. Remove enclosed changes on a BC
// page swap, then combine the cheapest pair only if the limit is exceeded.
function boundPatches(rects){
    for(let i=rects.length-1;i>=0;i--){
        const a=rects[i];
        if(rects.some((b,j)=>j!==i&&a.x>=b.x&&a.y>=b.y&&a.x+a.w<=b.x+b.w&&a.y+a.h<=b.y+b.h))rects.splice(i,1);
    }
    while(rects.length>16){
        let cost=Infinity,p,q,box;
        for(let i=0;i<rects.length;i++)for(let j=0;j<i;j++){
            const a=rects[i],b=rects[j],x=Math.min(a.x,b.x),y=Math.min(a.y,b.y);
            const w=Math.max(a.x+a.w,b.x+b.w)-x,h=Math.max(a.y+a.h,b.y+b.h)-y;
            const delta=w*h-a.w*a.h-b.w*b.h;
            if(delta<cost){cost=delta;p=i;q=j;box={x,y,w,h};}
        }
        rects.splice(p,1);rects[q]=box;
    }
}
class Track {
    constructor(info){
        this.glow=GLOW;this.edge=EDGE;
        this.art=load(info);this.frame=Buffer.from(this.art.face[2]);
        this.rows=info?null:[makeRows(this.art.mask,false),makeRows(this.art.mask,true)];
        this.prev={};this.first=true;
    }
    configure(lang){require('./panels').configure(this,lang);}
    cycleBC(hud){require('./panels').next(this,hud);}
    draw(hud,x,now,force){
        const a=this.art,f=this.frame,first=this.first||force,dirty=this.pending||[];
        const pageChanged=!!this.pending;
        this.pending=null;
        this.patchBytes=0;
        const update=(key,val,l,t,w,h,fn)=>{
            if(!first&&this.prev[key]===val)return;
            let rect={x:l,y:t,w,h};
            this.prev[key]=val;
            // For a speed digit, a gauge or a shift pair, upload just the
            // changed bounds. In particular, do not resend all three digits.
            const crop=!first && (key==='speed'||key==='shift'||key.startsWith('infoLabel')||h<=30);
            if(crop){
                if(!this.scratch || this.scratch.length<w*h) this.scratch=new Uint32Array(w*h);
                if(!this.words) this.words=new Uint32Array(f.buffer,f.byteOffset,W*H);
                for(let j=0;j<h;j++){
                    const p=(t+j)*W+l;
                    this.scratch.set(this.words.subarray(p,p+w),j*w);
                }
            }
            restore(f,a.face[2],rect);fn();
            if(crop){
                let x0=w,x1=0,y0=h,y1=0;
                for(let j=0;j<h;j++){
                    const p=(t+j)*W+l,q=j*w;
                    let i=0;
                    while(i<w&&this.scratch[q+i]===this.words[p+i])i++;
                    if(i===w)continue;
                    x0=Math.min(x0,i);y0=Math.min(y0,j);y1=j+1;
                    i=w-1;
                    while(this.scratch[q+i]===this.words[p+i])i--;
                    x1=Math.max(x1,i+1);
                }
                if(!x1)return;
                rect={x:l+x0,y:t+y0,w:x1-x0,h:y1-y0};
            }
            if(key==='rpm0'||key==='rpm1'){
                // The CPU blades curve. Transfer narrow spans instead of
                // the large empty triangle around each blade.
                const rows=this.rows[key==='rpm0'?0:1].rows;
                let band;
                for(const r of rows){
                    if(r.y<t||r.y>=t+h)continue;
                    if(!band||r.y-band.y>=96){
                        band={x:r.start,y:r.y,w:r.end-r.start,h:1};
                        dirty.push(band);
                    }else{
                        const right=Math.max(band.x+band.w,r.end);
                        band.x=Math.min(band.x,r.start);band.w=right-band.x;band.h=r.y-band.y+1;
                    }
                }
            }else dirty.push(rect);
        };
        if(this.info)this.info(hud,x,now,first,update,{stamp,text,ink},dirty);
        else this.instruments(hud,x,now,first,update);
        if(this.notices)this.notices.draw(hud,now,update,stamp,f,pageChanged,this.prev);
        this.resume=false;
        if(first){this.first=!x.c.pixels(x.ref,null,f);return;}
        if(!dirty.length)return;
        if(pageChanged||dirty.length>16)boundPatches(dirty);
        this.patchBytes=dirty.reduce((n,r)=>n+r.w*r.h*4,0);
        const patch=Buffer.allocUnsafe(this.patchBytes);
        let offset=0;
        dirty.forEach(r=>{for(let j=0;j<r.h;j++){
            const p=((j+r.y)*W+r.x)*4;
            f.copy(patch,offset,p,p+r.w*4);offset+=r.w*4;
        }});
        if(!x.c.pixels(x.ref,dirty,patch))this.first=true;
    }
    instruments(hud,x,now,first,update){
        const a=this.art,f=this.frame;
        const raw=k=>hud._raw(k),rpm=raw('rpm'),speed=raw('speed'),torque=raw('torque');
        const gear=hud._token('gearnum'),stage=hud._token('stage');
        const sp=hud._shift();
        const reds=finite(rpm)&&rpm>=hud.setting('redline');
        let count=!finite(rpm)||rpm<=0?0:sp.now||rpm>=sp.rpm?7:Math.max(0,6-Math.floor((sp.rpm-rpm)/300));
        if(reds&&Math.floor(now/280)%2)count=6;
        const spriteUpdate=(key,value,img,fn)=>update(key,value,img[3],img[4],img[0],img[1],fn);
        const shift=a['shift'+count];
        spriteUpdate('shift',count,shift,()=>stamp(f,shift,shift[3],shift[4]));
        const val=finite(speed)&&speed>=0&&speed<999.5?String(Math.round(speed)):'--';
        const snap=first||this.resume;
        // Throttle just the expensive glyph uploads, never the live safety checks.
        if(snap||!x.tach||now<this.speedAt||now-this.speedAt>=200||
                val==='--'||val==='0'||this.prev.speed==='--'||this.prev.speed==='0'){
            if(this.prev.speed!==val)this.speedAt=now;
            update('speed',val,810,row(396),300,size(67),()=>text(f,a,'speed',val,W/2,row(403)));
        }
        const changedGear=this.prev.gear!==gear+stage;
        update('gear',gear+stage,790,row(260),340,size(101),()=>{
            const paired=/^[1-9]$/.test(gear)&&/^[DSM]$/.test(stage);
            if(paired){
                const digit=a['gear'+gear],mode=a['mode'+stage],gap=size(10);
                const left=Math.round((W-digit[0])/2);
                stamp(f,digit,left,row(270));
                stamp(f,mode,left-mode[0]-gap,row(298));
            }else text(f,a,'gear',gear==='-'&&stage!=='-'?stage:gear,W/2,row(270));
        });
        const pos=finite(rpm)&&rpm>=35?tip(rpm):null;
        const head=pos===null?null:rpmY(pos);
        const tips=[head,head];
        if(x.tach) x.tach.set(tips,bottoms,now,snap||changedGear||reds||sp.now||rpm>=sp.rpm);
        else for(let i=0;i<2;i++){
            const y=tips[i],bottom=bottoms[i];
            const b=this.rows[i];
            const top=Math.max(b.top,Math.min(y===null?bottom:y,this.prev['rpm'+i]||bottom)-GLOW);
            update('rpm'+i,y,b.left,top,b.width,b.bottom-top,()=>blade(f,a,b.rows,y,bottom));
        }
        const kw=finite(torque)&&finite(rpm)?Math.max(0,torque)*rpm/9549:null;
        const gauge=(name,v,min,max,left,top)=>{
            const level=finite(v)?clamp((v-min)/(max-min)):null;
            update(name,level===null?null:Math.round(level*RAIL),X(left)-18,row(top)-12,size(203),size(24),()=>rail(f,X(left),row(top),level,name==='water'));
        };
        gauge('water',raw('coolant'),70,130,350,265);
        // The stalk belongs to BMW. Expose the underlying widget only on request.
        const bc=!this.alt&&hud.setting('rightPanel')==='bc';
        const switched=this.prev.bc!==bc;
        if(switched||first){
            delete this.prev.torque;
            delete this.prev.power;
            update('bc',bc,1432,166,304,292,()=>{
                if(!bc)return;
                for(let y=166;y<458;y++)f.fill(0,4*(y*W+1432),4*(y*W+1736));
            });
        }
        const boost=raw('boost');
        const refresh=snap||!x.tach||now<this.railsAt||now-this.railsAt>=96;
        if(refresh)this.railsAt=now;
        if(refresh||!finite(boost))gauge('boost',boost,0,3,350,373);
        if(this.alt)require('./panels').readings(this,hud,update,stamp);
        if(!this.alt&&!bc&&(switched||refresh||!finite(torque)))gauge('torque',torque,0,900,1434,265);
        if(!this.alt&&!bc&&(switched||refresh||!finite(kw)))gauge('power',kw,0,500,1434,373);
        const fuel=raw('fuel'),oil=raw('oil');
        spriteUpdate('fuel',fuel,a.fuelArc,()=>sideGauge(f,a,fuel,false));
        spriteUpdate('oil',oil,a.oilArc,()=>sideGauge(f,a,finite(oil)?(oil-50)/100:null,true));
        bottomRow(this,hud,now,update);
        // The G12 footer already passes BMW's text through. While a door
        // alert is active, expose the headroom above it too, clear of the
        // dial tips, GPU mask and configurable bottom cells.
        const open=!!hud.checkControl && hud.doorNotice(now);
        if(open || this.prev.doorWindow){
            update('doorWindow',open,742,624,426,16,()=>{
                if(open)for(let y=624;y<640;y++){
                    f.fill(0,4*(y*W+742),4*(y*W+1168));
                }
            });
        }
    }
}
module.exports={Track,tip,width:W,height:H};
