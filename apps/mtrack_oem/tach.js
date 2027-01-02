'use strict';
// The immutable coverage texture preserves the SVG's contours and graduations.
// One vec4 moves both needles together. Positions are measured in mask pixels.
const fs = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_mask;
uniform vec4 u_tips;
uniform vec3 u_geometry;
void main() {
    // Both sides of the 980px coverage map are narrower than 24%.
    if(v_uv.x>0.24 && v_uv.x<0.76){gl_FragColor=vec4(0.0);return;}
    float a = texture2D(u_mask, v_uv).r;
    float y = floor(v_uv.y * u_geometry.x);
    bool left = v_uv.x < 0.5;
    float head = left ? u_tips.x : u_tips.y;
    float endY = left ? u_tips.z : u_tips.w;
    float dy = y - head;
    if (a <= 0.0 || head < 0.0 || y > endY || dy < -u_geometry.y) {
        gl_FragColor = vec4(0.0);
        return;
    }
    vec3 col;
    if (dy >= 0.0) {
        float t = clamp(dy/max(1.0,endY-head),0.0,1.0);
        vec3 mid = vec3(163.0,161.0,174.0);
        col = t < 0.34 ? mix(vec3(177.0,176.0,187.0), mid, t/0.34)
                       : mix(mid,vec3(70.0,69.0,82.0),(t-0.34)/0.66);
    } else if (dy >= -u_geometry.z) {
        col = vec3(248.0,13.0,30.0);
    } else {
        // As in mtrack.blade: light falls off toward the inside of the
        // blade. The 9 px dot grid follows the tip under the printed ticks.
        float u = floor(min(v_uv.x,1.0-v_uv.x)*980.0);
        float t = abs(y-288.0);
        float d = t-64.0;
        float edge = t<=64.0 ? 52.0+0.00293*t*t :
            64.0+d*(y<288.0 ? 0.49+0.0012*d : 0.30+0.00023*d);
        float outer = clamp(1.0-(u-edge)/46.0,0.0,1.0);
        vec2 delta = mod(vec2(u,-dy-u_geometry.z),9.0)-vec2(4.0,5.0);
        float point = clamp(1.0-0.36*dot(delta,delta),0.0,1.0)*(0.28+0.72*outer);
        col = vec3(247.0,2.0,24.0)+point*vec3(8.0,74.0,48.0);
        a *= min(1.0,0.31+0.62*outer+point*0.84)
             *pow(max(0.0,(dy+u_geometry.y)/(u_geometry.y-u_geometry.z)),1.45);
    }
    gl_FragColor = vec4(col/255.0, a);
}`;

const infoFs=`
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_mask;
uniform vec4 u_tips;
uniform vec3 u_geometry;
void main(){
    gl_FragColor=vec4(0.0);
    if(v_uv.x>0.1667 && v_uv.x<0.8333)return;
    bool left=v_uv.x<0.5;
    float head=left?u_tips.x:u_tips.y;
    float dy=floor(v_uv.y*u_geometry.x)-head;
    if(head<0.0 || dy<0.0)return;
    vec2 uv=vec2(v_uv.x*3.0-(left?0.0:2.0),v_uv.y);
    float a=texture2D(u_mask,uv).r;
    if(a<=0.0)return;
    float t=clamp(dy/max(128.0,u_tips.z-head),0.0,1.0);
    vec3 top=left?vec3(85.0,213.0,255.0):vec3(255.0,77.0,96.0);
    vec3 base=left?vec3(7.0,62.0,90.0):vec3(83.0,4.0,19.0);
    vec3 col=mix(top,base,max(0.0,(t-0.2)/0.8));
    gl_FragColor=vec4(col/255.0,a*(dy<4.0?1.0:mix(1.0,0.80,min(t*5.0,1.0))));
}`;

// M Track ID8: one R8 mask. Keep the highlight short so the CPU path
// can update only the moving end with exactly the same shading.
const track8Fs=`
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_mask;
uniform vec4 u_tips;
uniform vec3 u_geometry;
void main(){
    gl_FragColor=vec4(0.0);
    // Bound the diagonal before sampling its 496 x 528 mask.
    float band=v_uv.x*496.0+v_uv.y*322.08;
    if(band<320.0 || band>512.0)return;
    float d=floor(v_uv.y*u_geometry.x)-u_tips.x;
    if(u_tips.x<0.0 || d < -6.0)return;
    float a=texture2D(u_mask,v_uv).r;
    if(a<=0.0)return;
    float t=clamp(d/clamp(u_tips.z-u_tips.x,1.0,64.0),0.0,1.0);
    vec3 col=mix(vec3(255.,85.,89.),vec3(213.,16.,46.),t);
    if(abs(d)<=6.0)col=abs(d)<=2.0?vec3(255.,248.,250.):vec3(9.,6.,12.);
    gl_FragColor=vec4(col/255.0,a);
}`;

function motion(y){
    // With 20 Hz telemetry, traverse a small step in three display ticks.
    // Never extrapolate past a reading or queue samples behind a stalled socket.
    let target,from,current,start,previous;
    return function sample(heads,bottoms,now,snap){
        const next=heads[0]===null?-1:heads[0]-y;
        const right=heads[1]===null?-1:heads[1]-y;
        if(snap || !target || next<0 || target[0]<0 || now<previous || now-previous>64 ||
                Math.abs(next-current[0])>40 || Math.abs(right-current[1])>40){
            target=current=[next,right];
            from=null;
        }else{
            if(next!==target[0] || right!==target[1]){
                target=[next,right];
                from=current;
                start=now;
            }
            if(from){
                const t=Math.min(1,(now-start+16)/48);
                current=target.map((end,i)=>from[i]+(end-from[i])*t);
                if(t===1)from=null;
            }
        }
        previous=now;
        return [Math.round(current[0]),Math.round(current[1]),bottoms[0]-y,bottoms[1]-y];
    };
}

// The middle two-thirds of the Mode info mask is empty. Place the two strips
// next to each other in a single small texture, keeping panel geometry.
function pack(mask,w,h){
    const strip=w/6,out=Buffer.alloc(strip*2*h);
    for(let j=0;j<h;j++){
        mask.copy(out,j*strip*2,j*w,j*w+strip);
        mask.copy(out,(j*2+1)*strip,(j+1)*w-strip,(j+1)*w);
    }
    return out;
}

function attach(c,track,visible) {
    const [w,h,mask,x,y]=track.art.mask;
    const base=track.art.face[2],coverage=track.page?mask:track.info?pack(mask,w,h):Buffer.alloc(w*h);
    if(!track.info)for(const blade of track.rows)for(const r of blade.rows){
        for(let i=r.start;i<r.end;i++){
            const p=r.offset+i;
            coverage[p]=Math.min(255,Math.round(255*mask[p]/Math.max(1,255-base[(r.y*1920+i)*4+1])));
        }
    }
    let asset=0,ref=0,last='',updates=0;
    const drop=()=>{if(ref)c.drop(ref);if(asset)c.drop(asset);};
    try {
        asset=c.asset({target:'panel',format:'r8',sampling:'nearest',w:track.info&&!track.page?w/3:w,h});
        if(!asset||!c.pixels(asset,null,coverage))throw Error('RPM mask rejected');
        ref=c.effect({target:'panel',klass:'content',z:2,x,y,w,h,visible,fs:track.page?track8Fs:track.info?infoFs:fs});
        if(!ref)throw Error('RPM effect rejected');
        c.bind(ref,'u_mask',asset);
        c.uniform(ref,'u_geometry',[h,track.glow,track.edge]);
        const sample=motion(y);
        function set(heads,bottoms,now,snap){
            const v=sample(heads,bottoms,now,snap);
            const key=v.join(',');
            if(key===last)return;
            c.uniform(ref,'u_tips',v);
            last=key;updates++;
        }
        return {ref,asset,set,drop,get updates(){return updates;}};
    } catch(e) {drop();throw e;}
}
module.exports={attach,fs,motion};
