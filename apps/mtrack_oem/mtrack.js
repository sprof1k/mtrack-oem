'use strict';
// M Track OEM+ panel renderer. Node 8 syntax, no DOM, no timers or vehicle I/O.
// Upload a base image once, then only changed rectangles to cluster-render.
const zlib = require('zlib');
const W = 1920, ART_H = 640, H = 670, K = W / 2250;
// G12 LCI, native 1920 x 720 panel. The stock dial ends sit below the
// artwork. Only extend black over those ends, never scale the dashboard.
// Coordinates are exclusive at the right and bottom. Zero alpha keeps
// BMW's message area, seat belt light, clock, gear and drive mode visible.
function panelFace(face) {
    const rgba = Buffer.alloc(W * H * 4);
    face.copy(rgba);
    function cover(left, right, bottom) {
        for (let y = ART_H; y < bottom; y++) {
            let a = (y * W + left) * 4 + 3;
            for (let x = left; x < right; x++, a += 4) rgba[a] = 255;
        }
    }
    cover(0, 716, 660);        // left arcs
    cover(484, 582, H);        // bottom of the cropped speed sign, before the belt light
    cover(1168, 1380, 656);    // above the two-line COMFORT PLUS label
    cover(1380, W, 660);       // above gear and ambient temperature
    return [W, H, rgba];
}
const Y = y => (y - 435) * K - 20;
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
    const gap=kind==='speed'?5:8;
    let x=Math.round(cx-(arr.reduce((n,a)=>n+a[0],0)+(arr.length-1)*gap)/2);
    arr.forEach(a=>{stamp(dst,a,x,y);x+=a[0]+gap;});
}
function load(){
    const art=require('./hud_data').json('mtrack.json'),out={};
    Object.keys(art).forEach(k=>{
        const a=art[k],bytes=zlib.inflateSync(Buffer.from(a[2],'base64'));
        if(bytes.length!==a[0]*a[1]*(k==='mask'?1:4))throw Error('invalid sprite '+k);
        out[k]=[a[0],a[1],bytes];
    });
    if(!out.face||out.face[0]!==W||out.face[1]!==ART_H)throw Error('missing M Track art');
    out.face=panelFace(out.face[2]);
    return out;
}
function makeRows(mask,lo,hi){
    const rows=[];
    for(let y=89;y<542;y++){
        let start=hi,end=lo;
        for(let x=lo;x<hi;x++)if(mask[(y-89)*850+x-560]>1){start=Math.min(start,x);end=x+1;}
        if(end>start)rows.push({y,start,end});
    }
    return rows;
}
function blade(dst,art,rows,top,bottom){
    if(!finite(top))return;
    const mask=art.mask[2],base=art.face[2];
    rows.forEach(r=>{
        const dy=r.y-top;
        if(dy < -89||r.y>bottom)return;
        let color,amount=1;
        if(dy>=0){
            const t=clamp(dy/Math.max(1,bottom-top));
            color=t<.34?rgb([177,176,187],[163,161,174],t/.34):rgb([163,161,174],[70,69,82],(t-.34)/.66);
        }else if(dy>=-11) color=[248,13,30];
        else {color=[224,0,25];amount=.67*Math.pow((dy+89)/78,1.45);}
        for(let x=r.start;x<r.end;x++){
            const p=(r.y*W+x)*4,m=mask[(r.y-89)*850+x-560];
            if(!m)continue;
            // White-minus-background coverage keeps the original bright tick edges.
            const a=amount*Math.min(1,m/Math.max(1,255-base[p+1]));
            for(let k=0;k<3;k++)dst[p+k]=Math.round(base[p+k]+(color[k]-base[p+k])*a);
        }
    });
}
function rail(dst,x,y,level,temperature){
    const n=Math.round(171*clamp(level));
    for(let row=-9;row<12;row++){
        const left=x+Math.round(row*.75);
        if(row>=0){
            for(let i=0;i<171;i++){
                if(i>=84&&i<=86)continue;
                if(i<n){
                    const v=Math.min(250,86+Math.round(184*i/n));
                    ink(dst,left+i,y+row,[v,v,Math.min(255,v+10)]);
                }else if(row<5)ink(dst,left+i,y+row,temperature&&i>132?[255,35,28]:[187,185,198]);
            }
        }
        if(finite(level)&&row<5)for(let i=-5;i<0;i++)ink(dst,left+n+i,y+row,[255,48,34]);
    }
}
// Each sprite contains the composited grey fill and a separate coverage
// channel for the red edge. Follow the slanted ticks in SVG space.
const fuelStops=[[349,1106],[306,1094],[270,1049],[246,988],[255,953]];
const oilStops=[[1957,1102],[1992,1090],[2033,1042],[2056,988],[2045,939]];
function sideGauge(dst,art,ratio,oil){
    if(!finite(ratio))return;
    const a=oil?art.oilArc:art.fuelArc, w=a[0],h=a[1],src=a[2];
    const left=oil?1620:200,top=oil?394:398;
    const stops=oil?oilStops:fuelStops,dir=oil?-1:1;
    const u=clamp(ratio)*4,i=Math.min(3,Math.floor(u)),t=u-i;
    const x0=K*(stops[i][0]*(1-t)+stops[i+1][0]*t);
    const y0=Y(stops[i][1]*(1-t)+stops[i+1][1]*t);
    const slope=oil ? .29 : .225;
    for(let x=left;x<left+w;x++){
        const dx=(x+.5-x0)*dir;
        const head=y0-slope*dx;
        const tint=clamp((58-dx)/22);
        for(let y=Math.max(top,Math.floor(head-5));y<top+h;y++){
            const j=((y-top)*w+x-left)*4,coverage=src[j+3];
            if(!coverage)continue;
            const dy=y+.5-head;
            const pos=(y*W+x)*4;
            const bright=clamp(dy+.5);
            const red=clamp(4.5-Math.abs(dy))*tint*coverage/255;
            for(let c=0;c<3;c++){
                const grey=dst[pos+c]+(src[j+c]-dst[pos+c])*bright;
                dst[pos+c]=Math.round(grey+((c===0?255:c===1?38:24)-grey)*red);
            }
        }
    }
}
class Track {
    constructor(){
        this.art=load();this.frame=Buffer.from(this.art.face[2]);
        this.rows=[makeRows(this.art.mask[2],560,980),makeRows(this.art.mask[2],980,1410)];
        this.prev={};this.first=true;
    }
    draw(hud,x,now,force){
        const a=this.art,f=this.frame,first=this.first||force,dirty=[];
        const update=(key,val,l,t,w,h,fn)=>{
            if(!first&&this.prev[key]===val)return;
            const rect={x:l,y:t,w,h};
            this.prev[key]=val;
            restore(f,a.face[2],rect);fn();dirty.push(rect);
        };
        const raw=k=>hud._raw(k),rpm=raw('rpm'),speed=raw('speed'),torque=raw('torque');
        const gear=hud._token('gearnum'),stage=hud._token('stage');
        const sp=hud._shift();
        const reds=finite(rpm)&&rpm>=hud.setting('redline');
        let count=!finite(rpm)||rpm<=0?0:sp.now||rpm>=sp.rpm?7:Math.max(0,6-Math.floor((sp.rpm-rpm)/300));
        if(reds&&Math.floor(now/280)%2)count=6;
        update('shift',count,798,135,404,68,()=>stamp(f,a['shift'+count],798,135));
        const val=finite(speed)&&speed>=0&&speed<999.5?String(Math.round(speed)):'--';
        update('speed',val,850,396,272,67,()=>text(f,a,'speed',val,994,403));
        update('gear',gear+stage,859,260,282,101,()=>{
            const paired=/^[1-9]$/.test(gear)&&/^[DSM]$/.test(stage);
            text(f,a,'gear',gear==='-'&&stage!=='-'?stage:gear,paired?944:1000,270);
            if(paired)text(f,a,'mode',stage,1041,298);
        });
        for(let i=0;i<2;i++){
            const y=finite(rpm)&&rpm>=35?Math.round(Y(i?tip(rpm)*.984+15.2:tip(rpm))):null;
            const bottom=Math.round(Y(i?1082.35:1084.5));
            const top=Math.max(89,Math.min(y===null?bottom:y,this.prev['rpm'+i]||bottom)-89);
            update('rpm'+i,y,i?1216:597,top,i?159:164,541-top,()=>blade(f,a,this.rows[i],y,bottom));
        }
        const kw=finite(torque)&&finite(rpm)?Math.max(0,torque)*rpm/9549:null;
        const gauge=(name,v,min,max,left,top)=>{
            const level=finite(v)?clamp((v-min)/(max-min)):null;
            update(name,level===null?null:Math.round(level*171),left-15,top-10,203,24,()=>rail(f,left,top,level,name==='water'));
        };
        gauge('water',raw('coolant'),70,130,350,265);
        gauge('boost',raw('boost'),0,3,350,373);
        gauge('torque',torque,0,900,1434,265);
        gauge('power',kw,0,500,1434,373);
        const fuel=raw('fuel'),oil=raw('oil');
        update('fuel',fuel,200,398,152,162,()=>sideGauge(f,a,fuel,false));
        update('oil',oil,1620,394,150,166,()=>sideGauge(f,a,finite(oil)?(oil-50)/100:null,true));
        if(first){this.first=!x.c.pixels(x.ref,null,f);return;}
        if(!dirty.length)return;
        const patch=Buffer.allocUnsafe(dirty.reduce((n,r)=>n+r.w*r.h*4,0));
        let offset=0;
        dirty.forEach(r=>{for(let j=0;j<r.h;j++){
            const p=((j+r.y)*W+r.x)*4;
            f.copy(patch,offset,p,p+r.w*4);offset+=r.w*4;
        }});
        if(!x.c.pixels(x.ref,dirty,patch))this.first=true;
    }
}
module.exports={Track,tip,width:W,height:H};
