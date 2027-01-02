'use strict';
// Decode only the selected labels and page, never a second full instrument panel.
const zlib=require('zlib');
const w=1920;
function tile(t,key){
    if(!t.panels)t.panels=require('./hud_data').json('panels.json');
    const a=t.panels[key];
    const data=zlib.inflateSync(Buffer.from(a[2],'base64'));
    if(data.length!==a[0]*a[1]*4)throw Error('invalid panel tile');
    return [a[0],a[1],data,a[3],a[4]];
}
function put(t,key,sprite){
    const [width,h,data,x,y]=sprite||tile(t,key);
    for(let j=0;j<h;j++){
        const q=((y+j)*w+x)*4;
        data.copy(t.art.face[2],q,j*width*4,(j+1)*width*4);
        data.copy(t.frame,q,j*width*4,(j+1)*width*4);
    }
    if(!t.first)t.pending.push({x,y,w:width,h});
}
function configure(t,lang){
    t.uk=lang==='uk';
    if(!t.uk)return;
    if(t.page){
        put(t,'ukspeed');
        if(t.page!=='setup')put(t,'uk'+t.page);
        for(const ch of 'АБВГҐДЕЄЖЗИІЇЙКЛМНОПРСТУФХЦЧШЩЬЮЯкмгодбарт')t.art['label'+ch]=tile(t,'label'+ch);
    }else if(t.info){
        put(t,'center10');put(t,'infoUnit0');put(t,'infoUnit1');
    }else{
        put(t,'unitkm/h');put(t,'unitbar');put(t,'powerUnits');
        for(const ch of 'км')t.art['stripUnit'+ch]=tile(t,'stripUnit'+ch);
    }
}
function next(t,hud){
    t.pending=[];
    if(t.page){
        const order=['trip','engine','setup','track'];
        const next=order[(order.indexOf(t.page)+1)%order.length];
        if(next==='track'||t.page==='track'){
            put(t,'wide'+next);put(t,'side'+next);
            for(const key of ['fuel','leftFuel','oil','trackOil','gear','speed'])delete t.prev[key];
        }else put(t,'left'+next);
        if(t.uk){
            if(next!=='setup')put(t,'uk'+next);
            if(next==='track'||t.page==='track')put(t,'ukspeed');
        }
        if(next==='trip')t.placeCar();
        t.page=next;
        t.lastTime=null;
        for(const key of Object.keys(t.prev))if(/^(infoLabel|coolant|boost|tank)/.test(key))delete t.prev[key];
    }else if(t.info){
        t.alt=!t.alt;
        put(t,'center'+Number(!!t.uk)+Number(t.alt));
        for(let i=0;i<5;i++){
            delete t.prev['infoLabel'+i];
            delete t.prev['level'+i];
        }
    }else{
        if(!t.power){
            const b=Buffer.alloc(304*292*4);
            for(let j=0;j<292;j++){
                const q=((166+j)*w+1432)*4;
                t.art.face[2].copy(b,j*304*4,q,q+304*4);
            }
            t.power=[304,292,b,1432,166];
            for(const ch of '0123456789.-%°C kmкм')t.art['bc'+ch]=tile(t,'bc'+ch);
        }
        t.alt=((t.alt||0)+1)%3;
        put(t,'right',t.alt?null:t.power);
        delete t.prev.bc;
        delete t.prev.bcTop;delete t.prev.bcBottom;
        if(t.alt){
            const pos=(t.uk?4:0)+(t.alt-1)*2;
            t.titles=[tile(t,'title'+pos),tile(t,'title'+(pos+1))];
        }
    }
    t.resume=true;
}
function readings(t,hud,update,stamp){
    const raw=k=>hud._raw(k),fuel=raw('fuel'),range=raw('rangeKm');
    const value=(v,unit)=>Number.isFinite(v)?Math.round(v)+unit:'--';
    const lines=t.alt===1?[value(Number.isFinite(fuel)?fuel*100:null,'%'),value(range,t.uk?' км':' km')]:
        [value(raw('oil'),' °C'),value(raw('coolant'),' °C')];
    lines.forEach((text,i)=>{
        const top=184+i*120;
        update(i?'bcBottom':'bcTop',text,1462,top,242,90,()=>{
            stamp(t.frame,t.titles[i],1473,top);
            const glyphs=Array.from(text,ch=>t.art['bc'+ch]);
            let x=1581-Math.floor(glyphs.reduce((n,g)=>n+g[3],0)/2);
            for(const g of glyphs){stamp(t.frame,g,x,top+35);x+=g[3];}
        });
    });
}
module.exports={configure,next,readings};
