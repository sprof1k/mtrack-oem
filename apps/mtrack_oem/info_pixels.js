'use strict';
// Image-only Mode info. Index the actual mask runs once. The body gradient
// is anchored to the scale so only the leading band and newly covered rows
// have to cross the socket. Never repaint adjacent digits or the BMW strip.
const {motion}=require('./tach');
const BAND=48;
function pixels(track){
    const [w,h,mask,x,y]=track.art.mask;
    const f=track.frame,base=track.art.face[2],sample=motion(0);
    const blades=[0,1].map(i=>{
        const rows=[];
        const lo=i?w-w/6:0,hi=i?w:w/6;
        for(let j=0;j<h;j++){
            let start=lo,end=hi;
            while(start<end&&!mask[j*w+start])start++;
            if(start===end)continue;
            while(!mask[j*w+end-1])end--;
            rows[y+j]={start:x+start,end:x+end,offset:j*w-x};
        }
        return {rows,head:y+h,tip:i?[255,77,96]:[85,213,255],foot:i?[83,4,19]:[7,62,90]};
    });
    function paint(blade,head,dirty){
        const old=blade.head;
        if(head===old)return;
        blade.head=head;
        const top=Math.max(y,Math.min(head,old));
        const bottom=Math.min(y+h,Math.max(head,old)+BAND);
        let left=1920,right=0;
        for(let j=top;j<bottom;j++){
            const r=blade.rows[j];
            if(!r)continue;
            if(r.start<left)left=r.start;
            if(r.end>right)right=r.end;
            let q=4*(1920*j+r.start);
            if(j<head){
                base.copy(f,q,q,q+4*(r.end-r.start));
                continue;
            }
            const dy=j-head;
            const fade=Math.min(1,dy/BAND);
            const t=fade*(.18+.82*(j-y)/h);
            const a=(dy<4?1:1-.2*fade)/255;
            const red=blade.tip[0]+t*(blade.foot[0]-blade.tip[0]);
            const green=blade.tip[1]+t*(blade.foot[1]-blade.tip[1]);
            const blue=blade.tip[2]+t*(blade.foot[2]-blade.tip[2]);
            for(let k=r.start;k<r.end;k++,q+=4){
                const alpha=mask[r.offset+k]*a;
                f[q]=Math.round(base[q]+(red-base[q])*alpha);
                f[q+1]=Math.round(base[q+1]+(green-base[q+1])*alpha);
                f[q+2]=Math.round(base[q+2]+(blue-base[q+2])*alpha);
            }
        }
        if(right>left)dirty.push({x:left,y:top,w:right-left,h:bottom-top});
    }
    return function(heads,ends,now,snap,dirty){
        const pos=sample(heads,ends,now,snap);
        paint(blades[0],pos[0],dirty);
        paint(blades[1],pos[1],dirty);
    };
}
module.exports=pixels;
