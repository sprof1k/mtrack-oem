'use strict';
// ID8 hints and confirmed door-only Check Control messages.
const zlib=require('zlib');
const W=660,H=134;

class Notices {
    constructor(lang){
        this.kind='';
        this.lang=lang==='uk'?'uk':'en';
        this.reset();
    }
    reset(){
        this.candidate='';
        this.last=0;
        this.iced=false;
        this.iceUntil=0;
    }
    select(hud,now){
        if(hud.checkControl && hud.doorNotice(now)){
            // A confirmed door warning is immediate, even without body-service data.
            this.last=now;
            this.candidate='door';
            this.since=now-600;
            return 'door';
        }
        if(now<this.last || !hud.noticesAllowed(now)){
            this.reset();
            return '';
        }
        this.last=now;
        const range=hud._raw('rangeKm'),temp=hud._raw('outside');
        if(Number.isFinite(temp) && temp>4)this.iced=false;
        if(Number.isFinite(temp) && temp<=3 && !this.iced){
            this.iced=true;
            this.iceUntil=now+20000;
        }
        const next=hud._raw('door')===true?'door':
            Number.isFinite(range)&&range>=0&&range<50?'fuel':
            Number.isFinite(temp)&&temp<=3&&now<this.iceUntil?'cold':'';
        // Give the native list time to arrive. Never retain a cleared hint.
        if(next!==this.candidate){
            this.candidate=next;
            this.since=now;
        }
        return now-this.since>=600?next:'';
    }
    draw(hud,now,update,stamp,frame,pageChanged,prev){
        const next=this.select(hud,now);
        if(!next&&!this.kind)return;
        this.kind=next;
        // TRACK and Trip replace a section of the header when BC is pressed.
        if(pageChanged)delete prev.notice;
        update('notice',next,630,10,W,H,()=>{
            if(!next)return;
            if(!this.tiles)this.tiles=require('./hud_data').json('notices.json');
            const key=this.lang+next;
            let data=this.tiles[key];
            if(!data)return;
            if(typeof data==='string'){
                data=zlib.inflateSync(Buffer.from(data,'base64'));
                if(data.length!==W*H*4)throw Error('Invalid ID8 notice');
                this.tiles[key]=data;
            }
            stamp(frame,[W,H,data],630,10);
        });
    }
}
module.exports={Notices};
