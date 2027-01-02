'use strict';
const fs=require('fs'),assert=require('assert'),vm=require('vm');
const js=fs.readFileSync('kit/runtime/signals.js','utf8');
let notify,available,active=false,now=1000;
const timers={},getters=[],readings=[];
const cfg={fields:{rpm:{getter:true},oil:{getter:true}}};
const proxy={
 init:()=>Promise.resolve(),
 isAvailable:()=>true,
 subscribeToAvailability:f=>{available=f;},
 subscribe:({name,onReceive})=>{if(name==='rpm')notify=onReceive;},
 getValue:f=>new Promise(resolve=>getters.push({f,resolve}))
};
const api={exports:{}};
const req=n=>n==='fs'?{readFileSync:()=>JSON.stringify(cfg)}:n==='someip'?{buildProxy:()=>Promise.resolve(proxy)}:require(n);
vm.runInNewContext(js,{require:req,module:api,__dirname,setImmediate,Date:{now:()=>now},setInterval:(fn,ms)=>{timers[ms]=fn;}});
const tick=()=>new Promise(r=>setImmediate(r));
async function run(){
 await api.exports.watch('test','1',{rpm:v=>readings.push(v),oil:()=>{}},null,
   {pollMs:500,fastField:'rpm',fastMs:50,fastEnabled:()=>active});
 await tick();assert.deepStrictEqual(getters.map(x=>x.f),['rpm','oil']);
 getters.shift().resolve(700);getters.shift().resolve(90);await tick();
 active=true;timers[50]();await tick();
 assert.strictEqual(getters.length,1);
 timers[50]();notify(2100);getters.shift().resolve(800);await tick();
 assert.deepStrictEqual(readings,[700,2100]);
 timers[50]();await tick();assert.strictEqual(getters.length,0);
 now+=55;timers[50]();await tick();timers[50]();await tick();
 assert.strictEqual(getters.length,1);
 now+=500;getters.shift().resolve(1000);await tick();
 assert.deepStrictEqual(readings,[700,2100]);
 timers[50]();await tick();getters.shift().resolve(3100);await tick();
 assert.deepStrictEqual(readings,[700,2100,3100]);
 timers[50]();await tick();available(false);getters.shift().resolve(4000);await tick();
 assert.deepStrictEqual(readings,[700,2100,3100]);
 active=false;timers[50]();await tick();assert(!getters.length);
 const before=getters.length;
 await api.exports.watch('test','1',{rpm:()=>{}},null,{listenOnly:true});
 await tick();
 assert.strictEqual(getters.length,before,'subscribe-only input must not use the getter');
 console.log('Notification priority, slow samples, single outstanding read and loss passed.');
}
run().catch(e=>{console.error(e);process.exit(1);});
