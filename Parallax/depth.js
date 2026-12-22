import {computeDepthMap} from './vendor/websfm.js';
import {distance} from './geometry.js';

export const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const subtract=(a,b)=>a.map((v,i)=>v-b[i]);
export const rotate=(R,v)=>R.map(row=>dot(row,v));
export const transpose=R=>R.map((_,i)=>R.map(row=>row[i]));
export function quantile(values,p){
  return values[Math.floor((values.length-1)*p)];
}
export function unproject(c,x,y,z){
  const {fx,fy,cx,cy}=c.K;
  const v=rotate(c.inverse,[(x-cx)*z/fx,(y-cy)*z/fy,z]);
  return v.map((a,i)=>a+c.C[i]);
}
function relative(ref,other){
  return {...other,R:other.R.map(r=>ref.R.map(s=>dot(r,s))),t:rotate(other.R,subtract(ref.C,other.C))};
}
function seed(ref,points){
  const zList=[],seedDepth=new Float32Array(ref.w*ref.h);
  const {fx,fy,cx,cy}=ref.K;
  for(let i=0;i<points.length;i++){
    if(points.vcount && points.vcount[i]<3 && points.length>300) continue;
    const [x,y,z]=rotate(ref.R,subtract(points.xyz(i),ref.C));
    if(z<=0) continue;
    const u=Math.round(x*fx/z+cx),v=Math.round(y*fy/z+cy);
    if(u<0||v<0||u>=ref.w||v>=ref.h) continue;
    zList.push(z);
    seedDepth[v*ref.w+u]=z;
  }
  zList.sort((a,b)=>a-b);
  return {count:zList.length,median:quantile(zList,.5),depthMin:quantile(zList,.015)*.65,
    depthMax:quantile(zList,.985)*1.35,seedDepth};
}

// Use cameras separated enough to resolve depth but still looking at many
// of the same landmarks. A number of nearby video frames may share one pose.
export async function depthMaps({cameras,points},report,high=false){
  const counts=new Map(cameras.map(c=>[c.uuid,new Map()]));
  for(let p=0;p<points.length;p++){
    for(let k=points.vstart[p];k<points.vstart[p+1];k++){
      const group=counts.get(points.viewUuids[points.vcam[k]]);
      if(!group) continue;
      for(let j=points.vstart[p];j<points.vstart[p+1];j++){
        const key=points.viewUuids[points.vcam[j]];
        group.set(key,(group.get(key)||0)+1);
      }
    }
  }
  for(const c of cameras){
    c.inverse=transpose(c.R);
    c.range=seed(c,points);
    c.links=cameras.map(other=>{
      const ratio=distance(c.C,other.C)/c.range.median;
      const shared=counts.get(c.uuid).get(other.uuid)||0;
      const score=shared**.5*Math.min(1,ratio/.12,.22/ratio);
      return {other,score,ratio,shared};
    }).filter(v=>v.ratio>.025 && v.ratio<.58 && v.shared>=8).sort((a,b)=>b.score-a.score);
  }
  const usable=cameras.filter(c=>c.links.length>=2 && c.range.count>=20);
  if(usable.length<3) throw Error('Need more views with depth. Move around a corner with objects at different distances.');
  const maps=[],count=Math.min(high?22:14,usable.length);
  for(let i=0;i<count;i++){
    const c=usable[Math.round(i*(usable.length-1)/(count-1))];
    report('Estimating depth',i,count);
    const sources=c.links.slice(0,3).map(({other})=>{
      other.stereoSupport=true;
      return relative(c,other);
    });
    const {depth,cost}=await computeDepthMap(c.gray,c.w,c.h,c.K,sources,
      {...c.range,window:3,windowStep:2,iterations:high?5:3,bestK:2,seed:37+i});
    c.depth=depth;c.cost=cost;
    maps.push(c);
  }
  for(const c of maps){
    const neighbors=c.links.filter(l=>maps.includes(l.other)).slice(0,6).map(l=>relative(c,l.other));
    const {fx,fy,cx,cy}=c.K;
    const valid=c.valid=new Float32Array(c.depth.length);
    for(let p=0;p<valid.length;p++){
      const z=c.depth[p];
      if(!(z>0) || c.cost[p]>.56) continue;
      const x=(p%c.w-cx)*z/fx, y=(Math.floor(p/c.w)-cy)*z/fy;
      let sum=0, support=0;
      for(const {R,t,K,w,h,depth,cost} of neighbors){
        const Z=R[2][0]*x+R[2][1]*y+R[2][2]*z+t[2];
        if(Z<=0) continue;
        const u=Math.round((R[0][0]*x+R[0][1]*y+R[0][2]*z+t[0])*K.fx/Z+K.cx);
        const v=Math.round((R[1][0]*x+R[1][1]*y+R[1][2]*z+t[1])*K.fy/Z+K.cy);
        if(u<0||v<0||u>=w||v>=h) continue;
        const q=u+v*w,delta=depth[q]-Z;
        if(cost[q]<.56&&Math.abs(delta)<.022*Z){support++;sum+=delta;}
      }
      if(support>=2 || (support===1 && c.cost[p]<.25)) valid[p]=z+sum/(1+support);
    }
    cleanDepth(c);
  }
  return maps;
}

// Discard depth speckles, then fill short gaps only when opposing
// measurements support the same surface. Interpolate inverse depth so
// sloping planar surfaces stay planar in a perspective image.
function cleanDepth({valid,w,h}){
  const seen=new Uint8Array(valid.length),queue=new Int32Array(valid.length);
  for(let p=0;p<valid.length;p++){
    if(!valid[p]||seen[p]) continue;
    queue[0]=p;seen[p]=1;
    let n=1;
    for(let j=0;j<n;j++){
      const i=queue[j];
      for(const q of [i-1,i+1,i-w,i+w]){
        if(seen[q]||!valid[q]||Math.abs(valid[q]-valid[i])>.023*valid[i]) continue;
        seen[q]=1;queue[n++]=q;
      }
    }
    if(n<26) for(let j=0;j<n;j++) valid[queue[j]]=0;
  }
  for(const axis of [1,w]){
    const length=axis===1?w:h;
    for(let line=0;line<(axis===1?h:w);line++){
      const start=axis===1?line*w:line;
      let last=-1;
      for(let i=0;i<length;i++){
        const d=valid[start+i*axis];
        if(!d) continue;
        const gap=i-last;
        if(last>=0&&gap>1&&gap<=14){
          const prev=valid[start+last*axis];
          if(Math.abs(prev-d)<.045*d){
            for(let j=1;j<gap;j++) valid[start+(last+j)*axis]=gap/((gap-j)/prev+j/d);
          }
        }
        last=i;
      }
    }
  }
  const src=valid.slice();
  for(let p=w+1;p<src.length-w-1;p++){
    const z=src[p];
    if(!z) continue;
    let sum=0,count=0;
    for(let y=-1;y<=1;y++) for(let x=-1;x<=1;x++){
      const d=src[p+x+y*w];
      if(Math.abs(z-d)<z*.015){sum+=d;count++;}
    }
    valid[p]=sum/count;
  }
}
