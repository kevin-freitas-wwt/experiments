import {triangulate} from './geometry.js';

const clamp=(x,l,h)=>Math.max(l,Math.min(x,h));
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const median=a=>a.sort((x,y)=>x-y)[a.length>>1];
const rms=a=>Math.sqrt(mean(a.map(v=>v*v)));

// Assume zero velocity at both ends. Estimate sensor bias during each
// stationary window, then remove the remaining linear velocity drift.
export function trajectory(samples, duration) {
  const unavailable = {baseline:null, reason:'No reliable linear acceleration data.'};
  const data=samples.filter(s=>Number.isFinite(s.x));
  const start=data.filter(s=>s.t<.75), end=data.filter(s=>s.t>duration-.75);
  if (duration<3.8 || start.length<5 || end.length<5 || data.length<40) return unavailable;
  const b0=mean(start.map(s=>s.x)), b1=mean(end.map(s=>s.x));
  const noise=Math.max(rms(start.map(s=>s.x-b0)),rms(end.map(s=>s.x-b1)));
  const t0=start.at(-1).t, t1=end[0].t;
  const active=data.filter(s=>s.t>=t0 && s.t<=t1);
  const acc=active.map(s=>s.x-b0-(b1-b0)*(s.t-t0)/(t1-t0));
  let velocity=0, angle=0;
  const path=[{t:t0,v:0,x:0}];
  for(let i=1;i<active.length;i++){
    const dt=active[i].t-active[i-1].t;
    if(dt>.16) return unavailable;
    velocity+=dt*(acc[i]+acc[i-1])*.5;
    angle+=dt*(active[i].turn||0);
    path.push({t:active[i].t,v:velocity,x:0});
  }
  let travel=0;
  for(let i=1;i<path.length;i++){
    const p=path[i], last=path[i-1];
    p.v-=velocity*(p.t-t0)/(t1-t0);
    const dx=(p.t-last.t)*(p.v+last.v)*.5;
    travel+=Math.abs(dx);
    p.x=last.x+dx;
  }
  const baseline=Math.abs(path.at(-1).x);
  if (samples.some(s=>s.angle!==samples[0].angle) || baseline<.09 || baseline>1.2 || noise>.22 || Math.abs(b0-b1)>.24 ||
      Math.abs(velocity)>.38 || travel>baseline*1.22 || Math.abs(angle)>6)
    return {baseline:null, reason:'Motion was inconsistent. Hold still at both ends and slide straight.'};
  return {baseline,angle};
}

function gray(frame) {
  const data=frame.pixels, g=new Uint8Array(data.length/4);
  for(let i=0;i<g.length;i++) g[i]=(data[4*i]*3+data[4*i+1]*6+data[4*i+2])*.1;
  return g;
}

// Find distinctive patches, then fit vertical registration as a function
// of image position (roll) and disparity (slightly diagonal travel).
function register(a,b,w,h,range) {
  const matches=[];
  const step=Math.round(Math.min(w,h)/12);
  const offsets=[];
  for(let j=-4;j<=4;j+=2) for(let i=-4;i<=4;i+=2) offsets.push(j*w+i);
  for(let y=20;y<h-20;y+=step) for(let x=9;x<w-9;x+=step){
    const p=y*w+x;
    let contrast=0;
    for(const k of offsets) contrast+=Math.abs(a[p+k]-a[p]);
    if(contrast<260) continue;
    let best=Infinity, dx=0, dy=0;
    for(let v=-15;v<=15;v++) for(let u=Math.max(-range,5-x);u<=Math.min(range,w-x-6);u++){
      let sum=0;
      const q=p+u+v*w;
      for(let i=0;i<offsets.length && sum<best;i++){
        const k=offsets[i]; sum+=Math.abs(a[p+k]-b[q+k]);
      }
      if(sum<best){best=sum; dx=u; dy=v;}
    }
    if(best<Math.min(600,contrast*.78)) matches.push({x:x-w/2,dx,dy});
  }
  if(matches.length<8) throw Error('Too few matching details. Try a well-lit area with textured objects.');
  const shift=median(matches.map(m=>m.dx));
  if(Math.abs(shift)<3) throw Error('Too little sideways movement. Slide farther while keeping the camera facing forward.');
  const sign=Math.sign(shift);
  let best=[], model;
  // Deterministic robust consensus over triples.
  for(let i=0;i<320;i++){
    const p=matches[i%matches.length], q=matches[(i*37+3)%matches.length], r=matches[(i*i+17)%matches.length];
    const x=q.x-p.x, z=r.x-p.x, d=q.dx-p.dx, e=r.dx-p.dx;
    const det=x*e-z*d;
    const roll=det?((q.dy-p.dy)*e-(r.dy-p.dy)*d)/det:0;
    const slope=det?(x*(r.dy-p.dy)-z*(q.dy-p.dy))/det:0;
    const offset=p.dy-roll*p.x-slope*p.dx;
    if(Math.abs(roll)>.09 || Math.abs(slope)>.42) continue;
    const good=matches.filter(m=>sign*m.dx>=2 && Math.abs(m.dy-offset-roll*m.x-slope*m.dx)<1.45);
    if(good.length>best.length){ best=good; model={offset,roll,slope}; }
  }
  if(best.length<Math.max(7,matches.length*.16)) throw Error('Views did not align. Keep your phone level and slide more slowly.');
  return {...model,sign,shift:Math.abs(median(best.map(m=>m.dx)))};
}

// 24-bit census descriptors make the patch cost less sensitive to exposure.
function census(g,w,h) {
  const out=new Uint32Array(w*h);
  for(let y=2;y<h-2;y++) for(let x=2;x<w-2;x++){
    const p=y*w+x;
    let bits=0;
    for(let v=-2;v<=2;v++) for(let u=-2;u<=2;u++){
      bits=(bits<<1)|(g[p+v*w+u]<g[p]);
    }
    out[p]=bits;
  }
  return out;
}
function popcount(x){
  x-=(x>>>1)&0x55555555;
  x=(x&0x33333333)+((x>>>2)&0x33333333);
  return (((x+(x>>>4))&0x0f0f0f0f)*0x01010101)>>>24;
}

// Drop isolated groups of matches, particularly near occluded edges.
function filterRegions(shifts,w,h){
  const seen=new Uint8Array(w*h), queue=new Int32Array(w*h);
  let count=0;
  for(let i=0;i<shifts.length;i++){
    if(!shifts[i] || seen[i]) continue;
    let end=1;
    seen[i]=1; queue[0]=i;
    for(let k=0;k<end;k++){
      const p=queue[k];
      for(const q of [p-1,p+1,p-w,p+w]){
        if(seen[q] || !shifts[q] || Math.abs(shifts[q]-shifts[p])>1.7) continue;
        seen[q]=1;
        queue[end++]=q;
      }
    }
    if(end<48) for(let k=0;k<end;k++) shifts[queue[k]]=0;
    else count+=end;
  }
  return count;
}

function stereo(a,b,w,h,align,range) {
  const ca=census(a,w,h), cb=census(b,w,h), n=w*h;
  const integral=new Int32Array(n), costs=new Uint16Array(n*(range+1));
  const best=new Int32Array(n).fill(1e8), shifts=new Float32Array(n);
  const reverse=new Int32Array(n).fill(1e8), backward=new Uint16Array(n);
  function partner(p,d){
    const x=p%w;
    const v=Math.round(align.offset+align.roll*(x-w/2)+align.slope*d*align.sign);
    return p+d*align.sign+v*w;
  }
  const r=4;
  for(let d=1;d<=range;d++){
    for(let y=1;y<h;y++){
      let row=0;
      for(let x=1;x<w;x++){
        const p=y*w+x, u=x+d*align.sign;
        const v=y+Math.round(align.offset+align.roll*(x-w/2)+align.slope*d*align.sign);
        const q=v*w+u;
        row+=u<2||u>=w-2||v<2||v>=h-2?45:
          popcount(ca[p]^cb[q])*2+Math.min(24,Math.abs(a[p]-b[q]));
        integral[p]=integral[p-w]+row;
      }
    }
    for(let y=r+1;y<h-r;y++) for(let x=r+1;x<w-r;x++){
      const p=y*w+x, br=p+r*w+r, tr=br-(2*r+1)*w;
      const cost=integral[br]-integral[tr]-integral[br-2*r-1]+integral[tr-2*r-1];
      const q=partner(p,d);
      if(cost<reverse[q]) {reverse[q]=cost;backward[q]=d;}
      costs[d*n+p]=cost;
      if(cost<best[p]) {best[p]=cost;shifts[p]=d;}
    }
  }
  for(let p=0;p<n;p++){
    const d=shifts[p], i=d*n+p;
    let other=1e8;
    for(let k=1;k<=range;k++) if(Math.abs(k-d)>2) other=Math.min(other,costs[k*n+p]);
    if(d<2||d>=range || Math.abs(backward[partner(p,d)]-d)>1 || best[p]>1850 || other<best[p]*1.09+45 || d<align.shift*.24 || d>align.shift*4){
      shifts[p]=0; continue;
    }
    const l=costs[i-n], m=costs[i], u=costs[i+n];
    shifts[p]+=clamp(.5*(l-u)/Math.max(1,l+u-2*m),-.5,.5);
  }
  const count=filterRegions(shifts,w,h);
  if(count<n*.035) throw Error('Depth was uncertain. Try more light, a smaller slide, or a more detailed scene.');
  // At an occluded border, continue a nearby surface in the same
  // scanline before diffusing values from neighboring rows.
  for(let y=0;y<h;y++){
    const start=y*w, end=start+w-1;
    let l=start, r=end;
    while(l<=end && !shifts[l]) l++;
    while(r>=start && !shifts[r]) r--;
    if(r-l>w*.3) {
      if(l-start<range+8) shifts.fill(shifts[l],start,l);
      if(end-r<range+8) shifts.fill(shifts[r],r+1,end+1);
    }
  }
  // Propagate the local median into untextured patches and occlusions.
  let src=shifts, dst=new Float32Array(n);
  for(let pass=0;pass<6;pass++){
    const step=[2,2,5,10,4,1][pass];
    const values=[];
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){
      const p=y*w+x;
      values.length=0;
      if(pass>=2 && pass<=4 && src[p]) {dst[p]=src[p]; continue;}
      for(let dy=-2;dy<=2;dy++) for(let dx=-2;dx<=2;dx++){
        const u=x+dx*step, v=y+dy*step;
        if(u>=0&&u<w&&v>=0&&v<h&&src[v*w+u]) values.push(src[v*w+u]);
      }
      dst[p]=values.length>=(pass===0?6:1)?median(values):0;
    }
    [src,dst]=[dst,src];
  }
  return {shifts:src, coverage:count/n};
}

export function reconstruct({frames,samples,duration,width:w,height:h}) {
  if(frames.length<2) throw Error('The recording was interrupted. Please try again.');
  const track=trajectory(samples,duration), range=Math.round(w*.28);
  function quality(frame){
    const nearby=samples.filter(s=>Math.abs(s.t-frame.t)<.12);
    const shake=nearby.length?mean(nearby.map(s=>Math.abs(s.x||0)+Math.abs(s.turn||0)*.05)):0;
    return frame.sharpness/(1+shake);
  }
  const choose=list=>list.sort((a,b)=>quality(b)-quality(a))[0];
  const first=choose(frames.filter(f=>f.t<.85))||frames[0];
  const last=choose(frames.filter(f=>f.t>duration-.85))||frames.at(-1);
  const a=gray(first), b=gray(last);
  const align=register(a,b,w,h,range);
  const {shifts,coverage}=stereo(a,b,w,h,align,range);
  // A nominal 67° field of view along the long edge. This affects depth.
  const focal=.755*Math.max(w,h);
  const reliable=track.baseline && first.t<.9 && last.t>duration-.9 && coverage>.12 && Math.abs(track.angle)*Math.PI/180*focal<align.shift*.4;
  const baseline=reliable?track.baseline:1;
  // Use a robust far plane to size the view without changing metric ratios.
  const sorted=shifts.slice().sort();
  const far=sorted[Math.floor(sorted.length*.025)] || align.shift;
  const near=sorted[Math.floor(sorted.length*.975)] || align.shift;
  const center=.5*focal*baseline*(1/far+1/near);
  const unit=Math.max(w,h)*baseline/(2*far);
  const xyz=new Float32Array(w*h*3), rgb=new Uint8Array(w*h*3);
  for(let i=0;i<w*h;i++){
    const d=clamp(shifts[i]||align.shift,far*.75,near*1.25);
    const scale=baseline/d;
    xyz[3*i]=(i%w-w/2)*scale/unit;
    xyz[3*i+1]=(h/2-Math.floor(i/w))*scale/unit;
    xyz[3*i+2]=(center-focal*scale)/unit;
    for(let k=0;k<3;k++) rgb[3*i+k]=first.pixels[4*i+k];
  }
  return {xyz,rgb,faces:triangulate(xyz,w,h,.13),fit:[Math.min(1.3,.83*Math.max(w,h)/w),Math.min(1.1,.85*Math.max(w,h)/h)],dot:.003,
    meters:reliable?unit:null,reason:reliable?'':track.reason||'Too much turning or too few reliable depth matches.',
    coverage,baseline:reliable?baseline:null};
}
