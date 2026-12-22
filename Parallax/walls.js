// Recover broad, low-contrast patches before depth fusion. A patch must
// touch measured geometry, and the same plane must explain several views.
import {dot,rotate,subtract,unproject} from './depth.js';

const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
const unit=v=>v.map(x=>x/Math.hypot(...v));
const error=(plane,p)=>Math.abs(dot(plane.n,p)-plane.d);
let seed;
const pick=a=>a[Math.floor((seed=seed*16807%2147483647)/2147483647*a.length)];

// Smooth paint tolerates noise and gradual changes in lighting. A sharp
// edge, including an edge around a doorway, splits the connected regions.
function patches(c){
  const {w,h,gray,color}=c;
  const labels=new Int32Array(w*h),queue=new Int32Array(w*h);
  for(let y=2;y<h-2;y++) for(let x=2;x<w-2;x++){
    const p=y*w+x;
    let lo=255,hi=0;
    for(let v=-2;v<=2;v++) for(let u=-2;u<=2;u++){
      const val=gray[p+v*w+u];
      if(val<lo) lo=val;
      if(val>hi) hi=val;
    }
    if(hi-lo<22) labels[p]=-1;
  }
  const regions=[];
  for(let p=0;p<labels.length;p++){
    if(labels[p]!==-1) continue;
    const id=regions.length+1;
    labels[p]=id;queue[0]=p;
    let count=1;
    for(let j=0;j<count;j++){
      const a=queue[j];
      for(const b of [a-1,a+1,a-w,a+w]){
        if(labels[b]!==-1) continue;
        if(Math.abs(color[a*4]-color[b*4])+Math.abs(color[a*4+1]-color[b*4+1])+
           Math.abs(color[a*4+2]-color[b*4+2])>42) continue;
        labels[b]=id;queue[count++]=b;
      }
    }
    if(count<Math.max(180,w*h*.007)){
      for(let j=0;j<count;j++) labels[queue[j]]=0;
    }else regions.push({id,pixels:queue.slice(0,count),c,labels});
  }
  return regions;
}

// Refine the winning plane by fitting the smallest-variance direction of
// its inliers. Iteration on the adjugate also works on an exactly flat set.
function refine(points,n){
  const mid=[0,0,0];
  for(const p of points) for(let i=0;i<3;i++) mid[i]+=p[i]/points.length;
  const rows=[[0,0,0],[0,0,0],[0,0,0]];
  for(const p of points){
    const v=subtract(p,mid);
    for(let i=0;i<3;i++) for(let j=0;j<3;j++) rows[i][j]+=v[i]*v[j];
  }
  const adj=rows.map((_,i)=>cross(rows[(i+1)%3],rows[(i+2)%3]));
  for(let i=0;i<3;i++){
    const next=rotate(adj,n);
    if(!Math.hypot(...next)) break;
    n=unit(next);
  }
  return {n,d:dot(n,mid)};
}

function measuredPlanes(maps,tol){
  let samples=[];
  for(const c of maps){
    for(let p=0;p<c.valid.length;p+=37){
      if(c.valid[p]) samples.push(unproject(c,p%c.w,Math.floor(p/c.w),c.valid[p]));
    }
  }
  const planes=[],min=Math.max(48,samples.length*.028);
  while(planes.length<8&&samples.length>min){
    let winner,top=0;
    for(let i=0;i<240;i++){
      const a=pick(samples),b=pick(samples),c=pick(samples);
      const normal=cross(subtract(a,b),subtract(a,c));
      if(Math.hypot(...normal)<tol*tol*70) continue;
      const n=unit(normal),d=dot(a,n);
      let score=0;
      for(let k=0;k<samples.length;k+=3){
        const e=Math.abs(dot(samples[k],n)-d);
        if(e<tol) score+=1-(e/tol)**2;
      }
      if(score>top){winner={n,d};top=score;}
    }
    if(!winner||top*3<min*.65) break;
    for(let pass=0;pass<3;pass++){
      const inliers=samples.filter(p=>error(winner,p)<tol);
      if(inliers.length<min) break;
      winner=refine(inliers,winner.n);
    }
    planes.push(winner);
    samples=samples.filter(p=>error(winner,p)>tol*1.4);
  }
  return planes;
}

function equation(c,{n,d}){
  const [a,b,k]=rotate(c.R,n),{fx,fy,cx,cy}=c.K;
  const base=d-dot(n,c.C);
  return (x,y)=>base/(k+a*(x-cx)/fx+b*(y-cy)/fy);
}

// Collect measurements inside each patch and just outside its outline.
// A floor can supply a wall's position even without a single wall match:
// intersect the rays along the paint boundary with the measured floor.
function anchors(region,planes,tol){
  const {c,labels,pixels,id}=region;
  const {w,h,valid}=c;
  const support=planes.map(plane=>({plane,depth:equation(c,plane),hits:[],seam:[]}));
  for(const p of pixels){
    const x=p%w,y=Math.floor(p/w);
    if(p%7===0 && valid[p]){
      for(const s of support) if(Math.abs(s.depth(x,y)-valid[p])<tol*1.7) s.hits.push([x,y]);
    }
    for(const [u,v] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const stride=u+v*w;
      if(labels[p+stride]===id) continue;
      let count=0;
      for(let j=3;j<=12;j++){
        const X=x+u*j,Y=y+v*j;
        if(X<0||X>=w||Y<0||Y>=h) break;
        const q=p+stride*j;
        if(labels[q]||!valid[q]) continue;
        const s=support.find(s=>Math.abs(s.depth(X,Y)-valid[q])<tol*1.7);
        if(!s) continue;
        s.hits.push([X,Y]);
        if(++count===2){
          const z=s.depth(x+2*u,y+2*v);
          if(z>0 && Math.abs(z-valid[q])<.12*z)
            s.seam.push({point:unproject(c,x+2*u,y+2*v,z),region});
          break;
        }
      }
    }
  }
  return support;
}

function offer(region,plane,score){
  if(!(score>region.score)) return;
  const {c,pixels}=region;
  const depth=equation(c,plane);
  let agree=0,conflict=0,within=0;
  const spacing=Math.max(1,Math.floor(pixels.length/500));
  for(let i=0;i<pixels.length;i+=spacing){
    const p=pixels[i],z=depth(p%c.w,Math.floor(p/c.w));
    if(z>c.range.depthMin*.75&&z<c.range.depthMax*1.35) within++;
    if(!c.valid[p]) continue;
    if(Math.abs(z-c.valid[p])<.035*z) agree++;
    else conflict++;
  }
  if(within<.78*pixels.length/spacing || conflict>Math.max(8,agree*.3)) return;
  region.score=score;region.plane=plane;region.depth=depth;
}

function direct(region,{hits,plane}){
  if(hits.length<20) return;
  const {w}=region.c;
  const [x,y]=hits[0];
  let span=0,dx=0,dy=0;
  for(const [u,v] of hits){
    const d=Math.hypot(u-x,v-y);
    if(d>span){span=d;dx=u-x;dy=v-y;}
  }
  // A single bordering line also belongs to the adjacent surface. Demand
  // a two-dimensional footprint before extending a measured plane.
  const spread=hits.filter(([u,v])=>Math.abs((u-x)*dy-(v-y)*dx)>span*Math.max(8,Math.sqrt(region.pixels.length)*.2));
  if(spread.length<8||span<.45*Math.sqrt(region.pixels.length)) return;
  let projected=0,left=w,right=0,top=region.c.h,bottom=0;
  const bins=new Set();
  for(const [u,v] of hits){
    left=Math.min(left,u);right=Math.max(right,u);top=Math.min(top,v);bottom=Math.max(bottom,v);
    bins.add((u>>3)+((v>>3)<<12));
    if(region.labels[u+v*w]===region.id) projected++;
  }
  // The silhouette of furniture in front of a wall also has a broad
  // perimeter. Its supporting rectangle covers little of the empty area.
  let covered=0;
  for(const p of region.pixels){
    const u=p%w,v=Math.floor(p/w);
    if(u>=left&&u<=right&&v>=top&&v<=bottom) covered++;
  }
  if(bins.size>=8 && covered>region.pixels.length*.4 && (projected>10||spread.length>hits.length*.08))
    offer(region,plane,2+covered/region.pixels.length+bins.size*.01);
}

function fromSeams(base,seams,tol){
  if(seams.length<32) return;
  // A straight junction with an adjacent plane constrains a perpendicular
  // face. Reject short segments and require agreement across camera poses.
  for(let pass=0;pass<4&&seams.length>=32;pass++){
    let best=[],winner;
    for(let i=0;i<160;i++){
      const a=pick(seams).point,b=pick(seams).point;
      const edge=subtract(a,b);
      if(Math.hypot(...edge)<tol*13) continue;
      const n=unit(cross(base.n,edge)),plane={n,d:dot(n,a)};
      const inliers=seams.filter(s=>error(plane,s.point)<tol*1.55);
      if(inliers.length>best.length){best=inliers;winner=plane;}
    }
    if(best.length<32) break;
    const along=cross(base.n,winner.n);
    const coords=best.map(s=>dot(s.point,along)).sort((a,b)=>a-b);
    const length=coords[Math.floor(coords.length*.96)]-coords[Math.floor(coords.length*.04)];
    const byPatch=new Map();
    for(const {region} of best) byPatch.set(region,(byPatch.get(region)||0)+1);
    const views=new Set([...byPatch].filter(([,n])=>n>=7).map(([r])=>r.c));
    if(length>tol*22&&views.size>=3){
      const center=best.map(s=>dot(s.point,winner.n)).sort((a,b)=>a-b);
      winner.d=center[center.length>>1];
      for(const [r,n] of byPatch) if(n>=6) offer(r,winner,Math.min(1.9,n*.005+length/(tol*120)+views.size*.05));
    }
    seams=seams.filter(s=>error(winner,s.point)>tol*2);
  }
}

function complete(region,others){
  const {c,pixels,depth}=region;
  const {w,K,valid}=c;
  const views=others.filter(o=>o!==c).map(o=>{
    const delta=subtract(c.C,o.C);
    return {...o,t:rotate(o.R,delta),M:o.R.map(r=>c.R.map(s=>dot(r,s)))};
  });
  let added=0;
  for(const p of pixels){
    if(valid[p]) continue;
    const x=p%w,y=Math.floor(p/w),z=depth(x,y);
    if(!(z>c.range.depthMin*.75&&z<c.range.depthMax*1.35)) continue;
    const X=(x-K.cx)*z/K.fx,Y=(y-K.cy)*z/K.fy;
    let matches=0,conflicts=0;
    for(const o of views){
      const {M,t,K,valid}=o;
      const Z=M[2][0]*X+M[2][1]*Y+M[2][2]*z+t[2];
      if(Z<=0) continue;
      const u=Math.round((M[0][0]*X+M[0][1]*Y+M[0][2]*z+t[0])*K.fx/Z+K.cx);
      const v=Math.round((M[1][0]*X+M[1][1]*Y+M[1][2]*z+t[1])*K.fy/Z+K.cy);
      if(u<0||u>=o.w||v<0||v>=o.h) continue;
      const q=u+v*o.w;
      if(valid[q]>Z*1.045){conflicts++;continue;}
      if(valid[q] && valid[q]<Z*.955) continue; // occluded foreground
      const candidate=o.proposed[q];
      if(!(valid[q]||Math.abs(candidate-Z)<Z*.035)) continue;
      let difference=0;
      for(let k=0;k<3;k++) difference+=Math.abs(o.color[4*q+k]-c.color[4*p+k]);
      if(difference<90) matches++;
    }
    if(matches>=2 && !conflicts){c.fill[p]=z;added++;}
  }
  return added;
}

export function recoverWalls(maps,report=()=>{}){
  seed=37429;
  const regions=maps.flatMap(patches);
  if(!regions.length) return 0;
  const median=maps.map(c=>c.range.median).sort((a,b)=>a-b)[maps.length>>1];
  const tol=median*.009;
  const planes=measuredPlanes(maps,tol);
  const seams=planes.map(()=>[]);
  for(const region of regions){
    region.score=0;
    const support=anchors(region,planes,tol);
    support.forEach((s,i)=>{
      direct(region,s);
      for(const hit of s.seam) seams[i].push(hit);
    });
  }
  planes.forEach((base,i)=>fromSeams(base,seams[i],tol));
  for(const c of maps){
    c.proposed=new Float32Array(c.valid.length);
    c.fill=new Float32Array(c.valid.length);
  }
  for(const {pixels,c,depth} of regions) if(depth){
    for(const p of pixels) c.proposed[p]=depth(p%c.w,Math.floor(p/c.w));
  }
  let added=0;
  for(const [i,r] of regions.entries()){
    report('Checking flat surfaces',i,regions.length);
    if(r.depth) added+=complete(r,maps);
  }
  for(const c of maps){
    for(let i=0;i<c.fill.length;i++) if(c.fill[i]) c.valid[i]=c.fill[i];
    delete c.proposed;
    delete c.fill;
  }
  return added;
}

// A depth image can only describe the first surface on each ray. In the
// wider fill mode give a well-supported plain wall its own background
// layer behind occluders. Never replace the foreground, or close a gap
// where another camera actually measured space beyond the wall.
export function backgrounds(maps){
  seed=37429;
  const c=maps[maps.length>>1],{w,h,K,C,R,inverse}=c,depths=[];
  for(let p=0;p<c.valid.length;p+=31) if(c.valid[p]) depths.push(c.valid[p]);
  if(depths.length<100) return [];
  depths.sort((a,b)=>a-b);
  const tol=depths[depths.length>>1]*.009;
  const layers=[];
  for(const plane of measuredPlanes(maps,tol)){
    if(Math.abs(dot(R[2],plane.n))<.45) continue;
    const depth=equation(c,plane),support=new Uint8Array(w*h),channels=[[],[],[]];
    let hits=0;
    for(let p=0;p<w*h;p++){
      if(!c.valid[p]) continue;
      const z=depth(p%w,Math.floor(p/w));
      if(Math.abs(z-c.valid[p])>tol*2) continue;
      support[p]=1;
      if(++hits%9===0) for(let k=0;k<3;k++) channels[k].push(c.color[4*p+k]);
    }
    if(hits<w*h*.12) continue;
    const tint=channels.map(a=>a.sort((a,b)=>a-b)[a.length>>1]);
    // A textured border is fine as long as most of the face has one color.
    if(channels.some((a,k)=>a.filter(v=>Math.abs(v-tint[k])<24).length<a.length*.55)) continue;
    const valid=new Float32Array(w*h),color=new Uint8ClampedArray(4*w*h);
    const votes=new Uint8Array(w*h);
    for(const [dx,dy] of [[1,0],[0,1],[1,1],[-1,1],[2,1],[-2,1],[1,2],[-1,2]]){
      const stride=dx+dy*w;
      for(let y=0;y<h;y++) for(let x=0;x<w;x++){
        if(y>=dy&&x>=dx&&x-dx<w) continue;
        let last=-1;
        for(let u=x,v=y,p=y*w+x;u>=0&&u<w&&v<h;u+=dx,v+=dy,p+=stride){
          if(!support[p]) continue;
          if(last>=0 && (p-last)/stride*Math.hypot(dx,dy)<Math.max(w,h)*.5){
            for(let q=last+stride;q<p;q+=stride) votes[q]++;
          }
          last=p;
        }
      }
    }
    let added=0;
    for(let p=0;p<w*h;p++){
      for(let k=0;k<3;k++) color[4*p+k]=tint[k];
      color[4*p+3]=255;
      if(votes[p]<2) continue;
      const x=p%w,y=Math.floor(p/w),z=depth(x,y);
      if(z<tol*20||z>tol*300) continue;
      const point=unproject(c,x,y,z);
      let hidden=0;
      for(const o of maps){
        const [X,Y,Z]=rotate(o.R,subtract(point,o.C));
        if(Z<=0) continue;
        const u=Math.round(o.K.fx*X/Z+o.K.cx),v=Math.round(o.K.fy*Y/Z+o.K.cy);
        if(u<0||v<0||u>=o.w||v>=o.h) continue;
        const d=o.valid[v*o.w+u];
        if(d>Z*1.035){hidden=0;break;}
        if(d&&d<Z*.94) hidden++;
      }
      if(hidden>=2){valid[p]=z;added++;}
    }
    if(added<50) continue;
    // Overlap the confirmed rim so boundary triangles have texture.
    for(let p=0;p<w*h;p++) if(support[p]) valid[p]=depth(p%w,Math.floor(p/w));
    layers.push({w,h,K,C,R,inverse,valid,depth:valid,color,cost:new Float32Array(w*h),tint,added});
    if(layers.length===2) break;
  }
  return layers;
}
