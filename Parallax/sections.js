import {rotate,transpose,subtract,dot} from './depth.js';
import {distance} from './geometry.js';

// Balance sections to avoid a tail with too few viewpoints for stereo.
export function sections(total){
  if(total<=34) return [[0,total]];
  const overlap=10,count=Math.max(1,Math.ceil((total-overlap)/24));
  const step=(total-overlap)/count;
  return Array.from({length:count},(_,i)=>[Math.round(i*step),Math.round((i+1)*step)+overlap]);
}

const multiply=(A,B)=>A.map(row=>rotate(transpose(B),row));
const median=a=>a.sort((a,b)=>a-b)[a.length>>1];
const center=vectors=>[0,1,2].map(k=>median(vectors.map(v=>v[k])));
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
const unit=v=>v.map(x=>x/Math.hypot(...v));

// The same exposure has exactly the same rigid camera pose in both solves,
// even on a straight walk where positions alone cannot determine roll.
// Estimate a similarity and reject inconsistent shared cameras.
export function registration(cameras,known){
  const shared=[];
  for(const c of cameras){
    const ref=known.get(c.tPhoto);
    if(ref) shared.push({c,ref,Q:multiply(transpose(ref.R),c.R)});
  }
  if(shared.length<3) return;
  const ratios=[],baselines=[];
  for(const [i,a] of shared.entries()) for(const b of shared.slice(i+1)){
    const d=distance(a.c.C,b.c.C),base=distance(a.ref.C,b.ref.C);
    if(d>1e-6&&base>1e-6){ratios.push(base/d);baselines.push(base);}
  }
  if(ratios.length<3) return;
  const scale=median(ratios),span=median(baselines);
  if(ratios.filter(r=>Math.abs(r/scale-1)<.12).length<ratios.length*.55) return;
  const rows=[0,1,2].map(i=>center(shared.map(s=>s.Q[i])));
  const x=unit(rows[0]),z=unit(cross(x,rows[1])),Q=[x,cross(z,x),z];
  const project=v=>rotate(Q,v).map(x=>x*scale);
  const shift=center(shared.map(({c,ref})=>subtract(ref.C,project(c.C))));
  const transform=c=>({C:project(c.C).map((v,i)=>v+shift[i]),R:multiply(c.R,transpose(Q))});
  const consensus=shared.filter(({c,ref})=>{
    const {R,C}=transform(c);
    return distance(C,ref.C)<span*.085 && R.every((r,i)=>dot(r,ref.R[i])>.999);
  });
  if(consensus.length<Math.max(3,shared.length*.65)) return;
  return {scale,transform};
}

export function place(model,maps,known,link){
  const alignment=link??(known.size?registration(model.cameras,known):{scale:1,transform:({C,R})=>({C,R})});
  if(!alignment) return false;
  for(const c of model.cameras){
    Object.assign(c,alignment.transform(c));
    c.inverse=transpose(c.R);
    if(!known.has(c.tPhoto)) known.set(c.tPhoto,{C:c.C,R:c.R,tPhoto:c.tPhoto});
  }
  if(alignment.scale!==1) for(const c of maps){
    for(let p=0;p<c.valid.length;p++){
      c.valid[p]*=alignment.scale;
      c.depth[p]*=alignment.scale;
    }
  }
  return true;
}

// Keep successful sections even when an earlier solve lost the overlap.
// Timestamps identify exact shared exposures, not merely nearby poses.
export function newGroup(){
  return {known:new Map(),tracked:new Map(),chunks:[],textures:[],landmarks:0,
    pairs:0,wallSamples:0,interpolated:0,usedFallback:false};
}
export function rankGroups(groups){
  return [...groups].sort((a,b)=>b.known.size-a.known.size || b.landmarks-a.landmarks);
}

// Retry a broken handoff with a window centred on the missing views.
// The extra solve is only a coordinate link. It must independently agree
// with at least three cameras on each side before moving the new section.
export function bridgeRange(previous,next,total){
  if(previous==null||next==null||next<=previous||next-previous>21) return;
  return [Math.max(0,previous-5),Math.min(total,next+6)];
}
export function bridgeRegistration(bridge,known,cameras){
  if(bridge.tracked) return;
  const left=registration(bridge.cameras,known);
  if(!left) return;
  const right=new Map();
  for(const c of bridge.cameras){
    if(!known.has(c.tPhoto)) right.set(c.tPhoto,left.transform(c));
  }
  return registration(cameras,right);
}
