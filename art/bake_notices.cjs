// Run with Node and @napi-rs/canvas from any directory. Only the baked tiles ship.
const {createCanvas,GlobalFonts,Path2D}=require('@napi-rs/canvas');
const fs=require('fs'),path=require('path'),zlib=require('zlib');
GlobalFonts.registerFromPath(path.join(__dirname,'RobotoCondensed.ttf'),'Cluster');
let c;
function line(d,stroke='#fff',width=3,fill=null){
 const p=new Path2D(d);c.lineWidth=width;c.lineJoin='round';c.strokeStyle=stroke;
 if(fill){c.fillStyle=fill;c.fill(p)}c.stroke(p)
}

const headings={
 uk:{door:'Двері відчинено.',fuel:'Малий запас ходу. Заправте авто.',cold:'Можлива ожеледиця.'},
 en:{door:'Door open.',fuel:'Low range. Please refuel.',cold:'Risk of ice.'}
};
function notice(title,kind){
 c.save(); c.translate(330,67);
 const w=kind==='fuel'?612:536;
 const g=c.createLinearGradient(0,-45,0,45);g.addColorStop(0,'#205593');g.addColorStop(.12,'#153e77');g.addColorStop(1,'#0b1c39');
 c.beginPath();c.roundRect(-w/2,-45,w,90,6);
 c.shadowColor='#000d';c.shadowBlur=16;c.shadowOffsetY=6;c.fillStyle=g;c.fill();c.shadowColor='transparent';c.strokeStyle='#497ba7';c.lineWidth=1;c.stroke();
 c.translate(-w/2+4,0);
 c.translate(57,0);
 if(kind==='door'){
  line('M-14 -16 Q-14 -27 0 -27 Q14 -27 14 -16 V21 Q14 28 0 28 Q-14 28 -14 21Z M-12 -11Q0 -16 12 -11L9 -2H-9Z M-10 11H10L12 18Q0 21 -12 18Z M-20 -10L-14 -12M14 -12L20 -10','#eff6ff',2.6);
  line('M-15 -8L-31 4M15 -8L31 4','#ff5156',5)
 }else if(kind==='fuel'){
  line('M-23 20H10M-19 20V-22H5V20M-18 -3H4M5 2C21 -3 8 18 18 18Q23 18 23 10V-8L12 -19M22 -5H16V-13','#ffbd3e',4);
 }else{for(let j=0;j<6;j++){line('M0 0V-26M-7 -20L0 -13L7 -20','#f4fcff',3);c.rotate(Math.PI/3)}}
 c.textAlign='left';c.textBaseline='middle';c.fillStyle='#fff';c.font='500 34px Cluster';c.fillText(title,54,-1,w-137);
 c.restore();
}


const tiles={};
for(const lang of ['uk','en'])for(const [kind,title] of Object.entries(headings[lang])){
 const canvas=createCanvas(660,134);
 c=canvas.getContext('2d');
 notice(title,kind);
 const pixels=c.getImageData(0,0,660,134).data;
 tiles[lang+kind]=zlib.deflateSync(Buffer.from(pixels),{level:9}).toString('base64');
}
fs.writeFileSync(path.join(__dirname,'../apps/mtrack_oem/hud/notices.json'),JSON.stringify(tiles)+'\n');
