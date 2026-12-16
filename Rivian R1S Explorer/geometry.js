// Metres. +X aft, +Y up, +Z driver's side. Each part owns one indexed mesh.
const PI=Math.PI, tau=2*PI, {sin,cos,abs,sqrt,min,max,pow}=Math;
const vadd=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]], scale=(a,k)=>[a[0]*k,a[1]*k,a[2]*k],
 sub=(a,b)=>vadd(a,scale(b,-1)), dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],
 cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],
 unit=a=>scale(a,1/(Math.hypot(...a)||1)), mix=(a,b,t)=>a+(b-a)*t, lerp=(a,b,t)=>vadd(a,scale(sub(b,a),t)),
 clamp=(a,l,h)=>max(l,min(a,h)), axes=[[1,0,0],[0,1,0],[0,0,1]];
const parts=[],groups=['Overview','Exterior','Interior','Chassis','Powertrain'];
let current;
function part(name,group,description,move,pin=null){
 current={name,group,description,move,pin,id:parts.length+1,v:[],i:[],lo:[99,99,99],hi:[-99,-99,-99]};
 parts.push(current); return current;
}
function material(hex,type=0){return [0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)/255).concat(type)}
const paint=material('476858',1),glass=material('101a22',2),black=material('101316',3),trim=material('272b30',4),rubber=material('1f2124',5),dark=material('090a0c'),steel=material('999fa5',6),silver=material('d7dbe0',6),alloy=material('555c64',6),blue=material('11a7dc',3),gold=material('e6b141',6),led=material('f5ffff',7),red=material('ff2134',7),orange=material('f57323',4);
function grid(m,w,h,fn,normal){
 let {v,i,lo,hi}=current,start=v.length/10;
 for(let j=0;j<=h;j++)for(let k=0;k<=w;k++){
  let a=k/w,b=j/h,p=fn(a,b),e=.00005;
  const n=normal?normal(a,b):unit(cross(sub(fn(min(1,a+e),b),fn(max(0,a-e),b)),sub(fn(a,min(1,b+e)),fn(a,max(0,b-e)))));
  // Textured decals and screens carry local UV in the two unused color channels.
  if([10,11,14,15,17].includes(m[3]))v.push(...p,...n,a,b,0,m[3]);
  else v.push(...p,...n,...m);
  for(let l=0;l<3;l++){lo[l]=min(lo[l],p[l]);hi[l]=max(hi[l],p[l])}
  if(j*k){let t=start+j*(w+1)+k;i.push(t-w-2,t-w-1,t,t,t-1,t-w-2)}
 }
}
function quad(m,a,b,c,d){grid(m,1,1,(u,v)=>lerp(lerp(a,b,u),lerp(d,c,u),v))}
function box(m,c,size,r=0,rot=0,ax=2){
 let s=scale(size,.5);r=min(r,...s.map(t=>t*.999));
 function turn(p){if(!rot)return p;let a=(ax+1)%3,b=(ax+2)%3,q=p.slice();q[a]=p[a]*cos(rot)-p[b]*sin(rot);q[b]=p[a]*sin(rot)+p[b]*cos(rot);return q}
 for(let j=0;j<3;j++)for(let sign of [-1,1]){
  let a=(j+1)%3,b=(j+2)%3,steps=r?[0,.5,1]:[0],count=r?5:1;
  function position(u,l){let t=Math.round(u*count);return (u<.5?-1:1)*(s[l]-r*steps[min(t,count-t)])}
  function face(u,v,norm){let p=[];p[j]=s[j]*sign;p[a]=position(u,a);p[b]=position(v,b);
   let q=p.map((t,l)=>clamp(t,-s[l]+r,s[l]-r)),n=r?unit(sub(p,q)):scale(axes[j],sign);
   return norm?turn(n):vadd(c,turn(vadd(q,scale(n,r))))}
  grid(m,count,count,face,(u,v)=>face(u,v,true))
 }
}
function basis(d){let n=unit(d),x=unit(cross(n,abs(n[1])<.9?axes[1]:axes[0]));return [x,cross(n,x)]}
function tube(m,a,b,r,R=r,n=16,caps=true){
 let d=sub(b,a),[x,y]=basis(d),dir=t=>vadd(scale(x,cos(t*tau)),scale(y,sin(t*tau)));
 grid(m,n,1,(u,v)=>vadd(lerp(a,b,v),scale(dir(u),mix(r,R,v))),(u)=>unit(vadd(dir(u),scale(d,(r-R)/dot(d,d)))));
 if(caps)for(let t of [0,1])grid(m,n,1,(u,v)=>vadd(t?b:a,scale(dir(u),v*(t?R:r))),()=>unit(d))
}
function cyl(m,c,r,l,axis=2,n=32){let d=scale(axes[axis],l/2);tube(m,sub(c,d),vadd(c,d),r,r,n)}
function pipe(m,pts,r,n=8){for(let i=1;i<pts.length;i++)tube(m,pts[i-1],pts[i],r,r,n,false)}
function lathe(m,c,ax,profile,n=64){
 let f=([z,r],u)=>vadd(c,ax===2?[r*cos(u*tau),r*sin(u*tau),z]:ax===1?[r*cos(u*tau),z,r*sin(u*tau)]:[z,r*sin(u*tau),r*cos(u*tau)]);
 for(let i=1;i<profile.length;i++)grid(m,n,1,(u,v)=>lerp(f(profile[i-1],u),f(profile[i],u),v))
}
function ring(m,c,ax,r,t,n=48){lathe(m,c,ax,Array.from({length:11},(_,i)=>[t*sin(i*tau/10),r+t*cos(i*tau/10)]),n)}
function arc(a,b,n,fn){return Array.from({length:n+1},(_,i)=>fn(mix(a,b,i/n)))}
function badge(c,r,ax,m){
 const at=(u,v)=>vadd(c,ax===0?[0,r*v,-r*u]:ax===1?[r*v,0,r*u]:[r*u,r*v,0]);
 for(let s of [-1,1]){
  for(let k of [-1,1]){
   quad(m,at(0,s),at(.956*k,s*.044),at(.638*k,s*.044),at(0,s*.682));
   quad(m,at(.043*k,s*.524),at(.567*k,0),at(.24*k,0),at(.043*k,s*.197))
  }
 }
}

// Map a component and its selection anchor together. Preserve normals under scaling.
function reshape(part,fn){
 const {v,lo,hi}=part;
 lo.fill(Infinity);hi.fill(-Infinity);
 for(let i=0;i<v.length;i+=10){
  const [x,y,z,sx=1,sy=1,sz=1]=fn(v[i],v[i+1],v[i+2]);
  const n=unit([v[i+3]/sx,v[i+4]/sy,v[i+5]/sz]);
  v[i]=x;v[i+1]=y;v[i+2]=z;
  for(let j=0;j<3;j++){lo[j]=min(lo[j],v[i+j]);hi[j]=max(hi[j],v[i+j]);v[i+j+3]=n[j]}
 }
 if(part.pin)part.pin=fn(...part.pin).slice(0,3);
}
// A rounded rectangular surface, with curvature restricted to the corners.
function plaque(m,w,h,r,point){
 const at=(u,v)=>{let x=w*(u-.5),y=h*(v-.5),a=clamp(x,r-w/2,w/2-r),b=clamp(y,r-h/2,h/2-r);
 const k=min(1,r/(Math.hypot(x-a,y-b)||1));return point(a+(x-a)*k,b+(y-b)*k)};
 grid(m,32,16,at);
}

// Store contiguous mesh ranges so articulated pieces still share one part in Overview.
function piece(name,description,move=[0,0,0],joint=null){
 (current.pieces??=[]).push({name,description,move,joint,start:current.i.length,first:current.v.length})
}

// Draw one opaque prototype repeatedly within the same selectable node.
// Placements are translations and optional rotations about the vehicle Z axis.
function repeatMesh(count,placement,build){
 const start=current.i.length,first=current.v.length;
 build();
 const copies=Array.from({length:count},(_,i)=>placement(i));
 (current.runs??=[]).push({start,first,count:current.i.length-start,end:current.v.length,copies})
}
function aroundZ(x,y,t){
 return [x*(1-cos(t))+y*sin(t),y*(1-cos(t))-x*sin(t),0,t]
}
