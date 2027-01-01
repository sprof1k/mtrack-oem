'use strict';
const assert=require('assert');
const root='../dist/mtrack_oem/source/javascript/';
const {Track8}=require(root+'track8');
const {HmiText}=require(root+'kit/hmi-text');
const uk=require(root+'../rhmiData/variantGroups/Common/texts/uk_UA.json');
const en=require(root+'../rhmiData/variantGroups/Common/texts/en_GB.json');
const hmi=new HmiText();
let calls=0;
for(const s of ['Off','M Track ID8 active - km/h - CPU','BMW - waiting for SPORT / SPORT+',
    'BMW - waiting for panel unlock','Off - panel still locked']){
    hmi.set({setValue(row,cell,value,type){
        calls++;
        assert.strictEqual(type,'StringId');
        assert.strictEqual(en[value],s);
        assert(/[а-яієї]/i.test(uk[value]));
    }},'STATUS',0,'Text',s);
}
assert.strictEqual(calls,5);
const stock=new Track8('trip').frame;
const seen=new Set();
for(const car of ['g12','g20','g30','g05']){
    const t=new Track8('trip',car);
    assert(t.frame.equals(t.art.face[2]));
    const rows=[];
    for(let y=0;y<720;y++){
        const a=y*1920*4,b=a+1920*4;
        if(y<357||y>=540)assert(t.frame.slice(a,b).equals(stock.slice(a,b)));
        else{
            assert(t.frame.slice(a,a+276*4).equals(stock.slice(a,a+276*4)));
            assert(t.frame.slice(a+510*4,b).equals(stock.slice(a+510*4,b)));
            rows.push(t.frame.slice(a+276*4,a+510*4));
        }
    }
    assert(!t.frame.equals(stock));
    seen.add(Buffer.concat(rows).toString('base64'));
}
assert.strictEqual(seen.size,4);
assert(new Track8('trip','unknown').frame.equals(stock));
assert(new Track8('engine','g05').frame.equals(new Track8('engine').frame));
console.log('Native status IDs and four different Trip cars with unchanged surrounding pixels passed.');
