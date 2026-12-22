const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const unit=a=>a.map(v=>v/Math.hypot(...a));
const cross=(a,b)=>a.map((_,i)=>a[(i+1)%3]*b[(i+2)%3]-a[(i+2)%3]*b[(i+1)%3]);
const orient=(v,towards)=>dot(v,towards)<0?v.map(x=>-x):v;
const negate=v=>v.map(x=>-x);

// Estimate vertical from strong horizontal patches or the intersection
// of two walls. Keep the central phone's up direction as a sign prior.
export function constrainRoom(xyz,planes,center,step){
  const up=negate(center.R[1]),back=negate(center.R[2]);
  const normals=planes.map(p=>p.slice(0,3));
  const walls=normals.filter(n=>Math.abs(dot(n,up))<.33);
  let y=normals.find(n=>Math.abs(dot(n,up))>.94);
  if(!y&&walls.length){
    const side=walls.find(n=>Math.abs(dot(n,walls[0]))<.1);
    if(side) y=unit(cross(walls[0],side));
  }
  y=y?orient(y,up):up;
  const front=walls.find(n=>Math.abs(dot(n,y))<.1);
  let z=front??back;
  if(Math.abs(dot(z,back))<.707) z=cross(z,y);
  const x=unit(cross(y,orient(z,back)));
  const basis=[x,y,cross(x,y)];
  const layout=[];
  // Snap only strongly supported nearly parallel or perpendicular faces.
  // A corner vertex may be constrained by two orthogonal planes.
  for(const plane of planes){
    const n=plane.slice(0,3),axis=basis.findIndex(a=>Math.abs(dot(n,a))>.998);
    if(axis<0) continue;
    const normal=basis[axis],values=[];
    for(let i=0;i<xyz.length;i+=3){
      const v=xyz.slice(i,i+3);
      if(Math.abs(dot(n,v)-plane[3])<step*1.5) values.push(dot(normal,v));
    }
    if(values.length<100) continue;
    const offset=values.sort((a,b)=>a-b)[values.length>>1];
    let support=0;
    for(let i=0;i<xyz.length;i+=3){
      const v=xyz.slice(i,i+3),d=dot(normal,v)-offset;
      if(Math.abs(d)>step*2||Math.abs(dot(n,v)-plane[3])>step*2) continue;
      for(let j=0;j<3;j++) xyz[i+j]-=d*normal[j]*.85;
      support++;
    }
    const kind=axis!==1?'wall':offset<dot(center.C,y)?'floor':'ceiling';
    layout.push({axis,offset,kind,support});
  }
  return {basis,layout};
}

export function limits(xyz){
  const min=[Infinity,Infinity,Infinity],max=min.map(v=>-v);
  for(let i=0;i<xyz.length;i++){
    const k=i%3;min[k]=Math.min(min[k],xyz[i]);max[k]=Math.max(max[k],xyz[i]);
  }
  return {min,max};
}

// A height histogram per overhead cell distinguishes vertical surfaces
// from floor or ceiling samples. Empty cells remain unknown.
export function drawPlan(canvas,{xyz,faces,meters}){
  const {min,max}=limits(xyz),width=max[0]-min[0],depth=max[2]-min[2];
  const span=Math.max(width,depth,.001),step=span/180;
  const grid=new Uint16Array(181*181);
  for(let i=0;i<xyz.length;i+=3){
    const x=Math.round((xyz[i]-min[0])/step),z=Math.round((xyz[i+2]-min[2])/step);
    const level=Math.round(15*(xyz[i+1]-min[1])/Math.max(.001,max[1]-min[1]));
    grid[x+181*z]|=1<<level;
  }
  // Rasterize the actual mesh in XZ. Sparse vertices alone leave a
  // checkerboard on continuous floors, especially on simplified meshes.
  const stride=3,scaleY=15/Math.max(.001,max[1]-min[1]);
  for(let j=0;j<faces.length;j+=3){
    const a=stride*faces[j],b=stride*faces[j+1],c=stride*faces[j+2];
    const x=(xyz[a]-min[0])/step,z=(xyz[a+2]-min[2])/step;
    const dx=(xyz[b]-xyz[a])/step,dz=(xyz[b+2]-xyz[a+2])/step;
    const ex=(xyz[c]-xyz[a])/step,ez=(xyz[c+2]-xyz[a+2])/step;
    const det=dx*ez-dz*ex;
    if(Math.abs(det)<1e-5) continue;
    const left=Math.ceil(x+Math.min(0,dx,ex)),right=x+Math.max(0,dx,ex);
    const bottom=z+Math.max(0,dz,ez);
    for(let v=Math.ceil(z+Math.min(0,dz,ez));v<=bottom;v++) for(let u=left;u<=right;u++){
      const t=((u-x)*ez-(v-z)*ex)/det,s=(dx*(v-z)-dz*(u-x))/det;
      if(t<0||s<0||s+t>1) continue;
      const y=xyz[a+1]*(1-s-t)+xyz[b+1]*t+xyz[c+1]*s;
      grid[u+181*v]|=1<<Math.round((y-min[1])*scaleY);
    }
  }
  const ctx=canvas.getContext('2d');
  canvas.width=800;canvas.height=800;
  ctx.fillStyle='#101a20';ctx.fillRect(0,0,800,800);
  const left=400-width/step*1.8,top=400-depth/step*1.8;
  for(let i=0;i<grid.length;i++) if(grid[i]){
    let count=0;
    for(let m=grid[i];m;m&=m-1) count++;
    ctx.fillStyle=count>=5?'#81efce':count>=2?'#589e99':'#32444c';
    ctx.fillRect(left+i%181*3.6,top+Math.floor(i/181)*3.6,4,4);
  }
  const label=v=>meters?'≈ '+(v*meters).toFixed(2)+' m':(v/span*100).toFixed(0)+'%';
  ctx.fillStyle='#e9fffa';ctx.font='500 28px system-ui';ctx.textAlign='center';
  ctx.fillText(label(width),400,top-24);
  ctx.translate(left-24,400);ctx.rotate(-Math.PI/2);ctx.fillText(label(depth),0,0);
}
