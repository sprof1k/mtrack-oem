'use strict';
const {Track}=require('./mtrack');
const speeds=[0,30,60,90,120,150,210,270,330];
const ticks=[624,573,515,456,396,336,280,223,136];
const clamp=v=>Math.min(1,Math.max(0,v));
const valid=Number.isFinite;
const pos=y=>Math.round(1.025*y-29.25);
const ends=[pos(624),pos(624)];
// Tick distances in the SVG are not uniform. Never use the held speed
// digits for the continuously moving blue rail.
function head(value,left){
    if(!valid(value)||value<=0)return ends[0]+1;
    let i=0;
    while(i<7&&value>(left?speeds[i+1]:(i+1)*1000))i++;
    const low=left?speeds[i]:i*1000;
    const t=clamp((value-low)/(left?speeds[i+1]-low:1000));
    return pos(ticks[i]+(ticks[i+1]-ticks[i])*t);
}
class Info extends Track{
    constructor(){super(true);}
    info(hud,x,now,first,update,draw,dirty){
        const a=this.art,f=this.frame,raw=k=>hud._raw(k);
        const rpm=raw('rpm'),speed=raw('speed');
        const gear=hud._token('gearnum'),stage=hud._token('stage');
        const snap=first||this.resume,changed=this.prev.gear!==gear+stage;
        const heads=[head(speed,true),head(rpm,false)];
        const immediate=snap||changed||rpm>=hud._shift().rpm||!valid(rpm)||!valid(speed)||
            (speed===0&&this.prev.speed!=='0')||(rpm===0&&this.running);
        if(x.tach)x.tach.set(heads,ends,now,immediate);
        else{
            if(!this.paintPixels)this.paintPixels=require('./info_pixels')(this);
            this.paintPixels(heads,ends,now,immediate,dirty);
        }
        this.running=rpm>0;
        const val=valid(speed)&&speed>=0&&speed<999.5?String(Math.round(speed)):'--';
        if(snap||now<this.speedAt||now-this.speedAt>=200||val==='--'||val==='0'||
                this.prev.speed==='--'||this.prev.speed==='0'){
            if(this.prev.speed!==val)this.speedAt=now;
            update('speed',val,349,284,316,71,()=>draw.text(f,a,'speed',val,507,286));
        }
        update('gear',gear+stage,1394,298,238,78,()=>{
            const symbol=gear==='-'&&stage!=='-'?stage:gear;
            draw.text(f,a,'gear',symbol,1495,302);
            if(/^[1-9]$/.test(gear)&&/^[DSM]$/.test(stage)){
                draw.stamp(f,a['mode'+stage],1504+Math.round(a['gear'+gear][0]/2),331);
            }
        });
        // Active portions of the segmented side meters retain the SVG cuts.
        const side=(key,v)=>{
            const tile=a[key],w=tile[0],h=tile[1],l=tile[3],top=tile[4];
            const n=valid(v)&&v>0?pos(625-178*clamp(v)):top+h;
            update(key,n,l,top,w,h,()=>{
                for(let y=n;y<top+h;y++){
                    const offset=(y-top)*w*4;
                    tile[2].copy(f,(1920*y+l)*4,offset,offset+w*4);
                }
            });
        };
        side('fuel',raw('fuel'));
        const oil=raw('oil');
        side('oil',valid(oil)?(oil-50)/100:null);
        const due=snap||now<this.dataAt||now-this.dataAt>=200;
        if(due)this.dataAt=now;
        const mode=raw('driveMode'),torque=raw('torque'),boost=raw('boost'),temp=raw('coolant');
        const kw=valid(torque)&&valid(rpm)?Math.max(0,torque)*rpm/9549:null;
        function row(i,value,ratio){
            if(i&&!due&&value!=='--')return;
            const y=215+65*i;
            update('infoLabel'+i,value,892,y-2,266,38,()=>{
                let right=i?1097:1156;
                for(let k=value.length-1;k>=0;k--){
                    const glyph=a['label'+value[k]]||a['label-'];
                    right-=glyph[0]-4;
                    draw.stamp(f,glyph,right-2,y-2);
                }
            });
            const count=Math.round(402*clamp(ratio));
            update('level'+i,count,751,y+37,407,7,()=>{
                for(let j=0;j<7;j++)for(let k=0;k<count;k++){
                    if(k%136>129)continue;
                    draw.ink(f,755+k-Math.round(j*4/6),y+37+j,k<272?[201,214,230]:[244,16,42]);
                }
            });
        }
        const fmt=(n,d)=>valid(n)?n.toFixed(d):'--';
        row(0,mode||'--',!mode?0:mode==='SPORT+'?1:/^SPORT/.test(mode)?2/3:1/3);
        if(this.alt){
            const fuel=raw('fuel'),range=raw('rangeKm'),outside=raw('outside');
            row(1,valid(fuel)?fmt(fuel*100,0):'--',valid(fuel)?fuel:0);
            row(2,fmt(range,0),0);
            row(3,fmt(oil,0),valid(oil)?(oil-50)/100:0);
            row(4,fmt(outside,1),0);
            return;
        }
        row(1,fmt(torque,0),valid(torque)?torque/900:0);
        row(2,fmt(kw,0),valid(kw)?kw/500:0);
        row(3,fmt(boost,1),valid(boost)?boost/3:0);
        row(4,fmt(temp,0),valid(temp)?(temp-70)/60:0);
    }
}
module.exports={Info,head};
