'use strict';
const {Track}=require('./mtrack');
const {motion}=require('./tach');
const W=1920, valid=Number.isFinite;
const bound=n=>Math.max(0,Math.min(1,n));
const head=rpm=>valid(rpm)?Math.round(637-1.93*(10+246*bound(rpm/8000))):null;

// The mask is diagonal. Restore only covered pixels, even for large jumps
// whose bounding rectangles include other instruments.
function pixelRail(track){
    const [w,h,mask,x,y]=track.art.mask, f=track.frame,base=track.art.face[2];
    const sample=motion(y),rows=[];
    for(let j=0;j<h;j++){
        const offset=j*w;
        let l=0,r=w;
        while(l<w&&!mask[offset+l])l++;
        while(r>l&&!mask[offset+r-1])r--;
        if(l<r)rows[j]={l,r};
    }
    let old=h;
    return function draw(heads,ends,now,snap,dirty){
        const next=sample(heads,ends,now,snap)[0];
        const tip=next<0?h:next;
        if(tip===old)return;
        const start=Math.max(0,Math.min(tip,old)-6);
        const end=Math.min(h,Math.max(tip,old)+65);
        const span=Math.max(1,Math.min(64,h-tip));
        old=tip;
        let band;
        for(let j=start;j<end;j++){
            const row=rows[j];
            if(!row)continue;
            if(!band||j+y-band.y>=24){
                band={x:x+row.l,y:y+j,w:row.r-row.l,h:1};
                dirty.push(band);
            }else{
                const right=Math.max(band.x+band.w,x+row.r);
                band.x=Math.min(band.x,x+row.l);band.w=right-band.x;band.h=y+j-band.y+1;
            }
            const d=j-tip,t=bound(d/span),abs=Math.abs(d);
            const rgb=abs<=2?[255,248,250]:abs<=6?[9,6,12]:[255-42*t,85-69*t,89-43*t];
            let q=4*((j+y)*W+x+row.l);
            if(next<0||d< -6){
                base.copy(f,q,q,q+(row.r-row.l)*4);
                continue;
            }
            for(let i=row.l;i<row.r;i++,q+=4){
                const a=mask[j*w+i]/255;
                for(let c=0;c<3;c++)f[q+c]=Math.round(base[q+c]+a*(rgb[c]-base[q+c]));
            }
        }

    };
}

class Track8 extends Track{
    constructor(page,car){
        if(['trip','engine','setup','track'].indexOf(page)<0)page='trip';
        super(page);
        this.page=page;
        this.car=car;
        this.km=0;
        if(page==='trip')this.placeCar();
    }
    placeCar(){
        const car=this.car;
        // Only Trip needs a car. Bake it into this instance's background once,
        // leaving the original sedan intact if an optional sprite is missing.
        if(['g12','g20','g30','g05'].indexOf(car)>=0){
            try{
                const sprite=require('./hud_data').json('car-'+car+'.json');
                const rgba=require('zlib').inflateSync(Buffer.from(sprite.rgba,'base64'));
                const w=234,h=183;
                if(rgba.length===w*h*4)for(let j=0;j<h;j++){
                    const offset=4*((357+j)*W+276);
                    rgba.copy(this.frame,offset,4*j*w,4*(j+1)*w);
                    rgba.copy(this.art.face[2],offset,4*j*w,4*(j+1)*w);
                }
            }catch(e){ /* The original Trip artwork is already loaded. */ }
        }
    }
    info(hud,x,now,first,update,draw,dirty){
        const a=this.art,f=this.frame,raw=k=>hud._raw(k),snap=first||this.resume;
        const speed=raw('speed'),rpm=raw('rpm'),oil=raw('oil'),fuel=raw('fuel');
        const gear=hud._token('gearnum'),stage=hud._token('stage');
        const changed=this.prev.gear!==gear+stage;
        const pos=head(rpm),heads=[pos,pos],ends=[632,632];
        const immediate=snap||changed||!rpm||rpm>=hud._shift().rpm;
        if(x.tach)x.tach.set(heads,ends,now,immediate);
        else{
            if(!this.rail)this.rail=pixelRail(this);
            this.rail(heads,ends,now,immediate,dirty);
        }
        function centre(tile,cx,cy){
            draw.stamp(f,tile,Math.round(cx-tile[0]/2),Math.round(cy-tile[1]/2));
        }
        update('gear',gear+stage,830,277,258,116,()=>{
            const pair=/^[1-9]$/.test(gear)&&/^[DSM]$/.test(stage);
            if(pair){
                centre(a['pair'+gear],946,334);
                centre(a['stage'+stage],1047,369);
            }else centre(a['gear'+(gear==='-'?stage:gear)]||a['gear-'],960,334);
        });
        const val=valid(speed)&&speed>=0&&speed<999.5?String(Math.round(speed)):'--';
        if(snap||now<this.speedAt||now-this.speedAt>=200||val==='--'||val==='0'||this.prev.speed==='0'||this.prev.speed==='--'){
            if(this.prev.speed!==val)this.speedAt=now;
            update('speed',val,766,435,220,58,()=>{
                let right=983;
                for(let i=val.length-1;i>=0;i--){
                    const tile=a[(val.length===3?'fast':'speed')+val[i]];
                    right-=tile[0];draw.stamp(f,tile,right,463-tile[1]/2);
                    right-=val.length===3?4:5;
                }
            });
        }
        function gauge(key,ratio){
            const [w,h,tile,l,top]=a[key];
            const n=valid(ratio)?Math.round(bound(ratio)*h):null;
            update(key,n,l,top,w,h,()=>{
                for(let j=h-n;j<h;j++)tile.copy(f,4*((top+j)*W+l),4*j*w,4*(j+1)*w);
                if(n===null)centre(a['label-'],l+w/2,top+h/2);
            });
        }
        gauge(this.page==='track'?'leftFuel':'fuel',fuel);
        gauge(this.page==='track'?'trackOil':'oil',valid(oil)?(oil-50)/100:null);
        if(this.page==='track')return;
        function label(key,value,l,t,w){
            update('infoLabel'+key,value,l,t,w,38,()=>{
                const chars=Array.from(value,c=>a['label'+c]||a['label-']);
                const width=chars.reduce((sum,g)=>sum+g[3],0);
                let i=l+Math.floor((w-width)/2)-2;
                for(const tile of chars){
                    draw.stamp(f,tile,i,t);i+=tile[3];
                }
            });
        }
        function bar(key,ratio,l,t,w,cuts){
            const n=valid(ratio)?Math.round(w*bound(ratio)):null;
            update(key,n,l-9,t,w+10,16,()=>{
                if(n===null)return;
                for(let j=0;j<15;j++){
                    for(let i=0;i<(j<9?w:n);i++){
                        if(cuts.some(c=>i>=c&&i<c+3))continue;
                        const col=i<n?[247,247,252]:key==='coolant'&&i>w*.86?[222,38,56]:[130,154,181];
                        draw.ink(f,l+i-Math.round(j*.53),t+j,col);
                    }
                }
            });
        }
        const due=snap||now<this.dataAt||now-this.dataAt>=200;
        if(due)this.dataAt=now;
        if(this.page==='trip'){
            // Integrate valid, visible intervals only. Never infer distance
            // while another theme is shown or use demo odometer values.
            const dt=now-this.lastTime;
            if(!snap&&valid(speed)&&valid(this.lastSpeed)&&dt>0&&dt<=500)
                this.km+=(this.lastSpeed+speed)*dt/7200000;
            this.lastTime=now;this.lastSpeed=speed;
            const range=raw('rangeKm');
            label('tank',valid(fuel)?Math.round(fuel*100)+'%':'--',131,288,105);
            bar('tank',fuel,246,297,291,[108]);
            label('range',(this.uk?'ЗАПАС ':'RANGE ')+(valid(range)?Math.round(range):'--')+(this.uk?' км':' km'),188,550,231);
            label('trip',(this.uk?'ШЛЯХ ':'TRIP ')+this.km.toFixed(1)+(this.uk?' км':' km'),420,550,239);
        }else if(this.page==='engine'){
            const boost=raw('boost'),coolant=raw('coolant');
            if(due||!valid(boost))bar('boost',valid(boost)?boost/2:null,257,326,291,[79,220]);
            bar('coolant',valid(coolant)?(coolant-70)/60:null,257,413,291,[79,220]);
        }else{
            const mode=raw('driveMode'),tq=raw('torque');
            const kw=valid(tq)&&valid(rpm)?Math.max(0,tq)*rpm/9549:null;
            const line=(i,name,value)=>{
                label('key'+i,name,186,254+51*i,132);
                label('val'+i,value,320,254+51*i,225);
            };
            line(0,this.uk?'РЕЖИМ':'MODE',mode||'--');
            line(1,this.uk?'ПЕРЕД.':'GEAR',stage+(gear!==stage&&gear!=='-'?gear:''));
            if(due||!valid(tq))line(2,this.uk?'МОМЕНТ':'TORQUE',(valid(tq)?Math.round(tq):'--')+(this.uk?' Нм':' Nm'));
            if(due||!valid(kw))line(3,this.uk?'ПОТУЖН.':'POWER',(valid(kw)?Math.round(kw):'--')+(this.uk?' кВт':' kW'));
        }
    }
}
module.exports={Track8,head};
