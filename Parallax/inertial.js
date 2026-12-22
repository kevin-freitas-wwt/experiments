import {dot,rotate,subtract,transpose} from './depth.js';
import {distance} from './geometry.js';

function rotation([w,x,y,z]){
  // visloc reports camera to world. WebSfM uses world to camera.
  return [[1-2*y*y-2*z*z,2*x*y+2*w*z,2*x*z-2*w*y],
    [2*x*y-2*w*z,1-2*x*x-2*z*z,2*y*z+2*w*x],
    [2*x*z+2*w*y,2*y*z-2*w*x,1-2*x*x-2*y*y]];
}

// If sparse registration fails, use the actual tracked poses for the
// strongest continuous segment. Seed depth only from matched features
// whose viewing rays meet to within a small reprojection error.
export function trackedModel(views,images,pairs,data){
  const {width,height,focal35,poses=[]}=data;
  const f=focal35/43.27*1.25*Math.max(width,height);
  const groups=new Map();
  for(const [uuid,view] of views){
    let best=null,dt=.06;
    for(const p of poses){
      const d=Math.abs(p.t-view.tPhoto);
      if(d<dt && p.connected>=12 && p.orientation){dt=d;best=p;}
    }
    if(!best) continue;
    if(!groups.has(best.reset)) groups.set(best.reset,[]);
    const R=rotation(best.orientation);
    const K={fx:f*view.w/width,fy:f*view.h/height,cx:(view.w-1)/2,cy:(view.h-1)/2};
    groups.get(best.reset).push({...view,uuid,R,K,C:best.position,inverse:transpose(R)});
  }
  const cameras=[...groups.values()].sort((a,b)=>b.length-a.length)[0];
  if(!cameras||cameras.length<4) return;
  const viewUuids=cameras.map(c=>c.uuid);
  const pts=[],vcam=[],vstart=[0];
  function ray(c,i){
    const {x,y}=images[c.index].keypoints[i];
    return rotate(c.inverse,[(x-(width-1)*.5)/f,(y-(height-1)*.5)/f,1]);
  }
  for(const {idA,idB,matches} of pairs){
    const i=viewUuids.indexOf(idA),j=viewUuids.indexOf(idB);
    if(i<0||j<0) continue;
    const a=cameras[i],b=cameras[j],delta=subtract(b.C,a.C);
    if(Math.hypot(...delta)<.04) continue;
    for(const [ia,ib] of matches){
      const u=ray(a,ia),v=ray(b,ib);
      const l=dot(u,u),m=dot(u,v),n=dot(v,v),det=l*n-m*m;
      if(det<.001) continue;
      const za=(n*dot(delta,u)-m*dot(delta,v))/det;
      const zb=(m*dot(delta,u)-l*dot(delta,v))/det;
      if(Math.min(za,zb)<.22||Math.max(za,zb)>15) continue;
      const A=u.map((x,k)=>a.C[k]+za*x),B=v.map((x,k)=>b.C[k]+zb*x);
      if(distance(A,B)*f>Math.min(za,zb)*6) continue;
      pts.push(A.map((x,k)=>(x+B[k])/2));
      vcam.push(i,j);
      vstart.push(vcam.length);
    }
  }
  if(pts.length<50) return;
  const points={length:pts.length,vstart,vcam,viewUuids,xyz:i=>pts[i]};
  return {cameras,points,pairCount:pairs.length,tracked:true};
}
