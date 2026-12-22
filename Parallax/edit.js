// Keep a single remap for all vertex attributes so removed geometry is
// absent from the point cloud, ruler, floor plan and every model export.
export function crop(scene,project,rect){
  const {xyz,faces}=scene;
  const remap=new Int32Array(xyz.length/3).fill(-1);
  const keep=[],indices=[];
  for(let i=0;i<xyz.length;i+=3){
    const [x,y]=project(xyz[i],xyz[i+1],xyz[i+2]);
    if(x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom) remap[i/3]=-2;
  }
  for(let j=0;j<faces.length;j+=3){
    if(remap[faces[j]]===-2||remap[faces[j+1]]===-2||remap[faces[j+2]]===-2) continue;
    for(let i=j;i<j+3;i++){
      const p=faces[i];
      if(remap[p]<0){remap[p]=keep.length;keep.push(p);}
      indices.push(remap[p]);
    }
  }
  if(!indices.length||indices.length===faces.length) return;
  const result={...scene,faces:new Uint32Array(indices),edited:true};
  for(const [key,stride] of Object.entries({xyz:3,rgb:3,uv:2,confidence:1})){
    const src=scene[key];
    if(!src) continue;
    const dest=result[key]=new src.constructor(stride*keep.length);
    for(let i=0;i<keep.length;i++) for(let j=0;j<stride;j++) dest[i*stride+j]=src[keep[i]*stride+j];
  }
  delete result.parts;delete result.partRun;
  return result;
}

// Convert the reconstructed photo frame into the viewer's yaw, pitch,
// roll and field of view. Use edge differences to cancel principal offset.
export function eyePose({center,corners:[tl,tr,br,bl]}){
  const diff=(a,b)=>a.map((v,i)=>v-b[i]);
  const norm=v=>v.map(x=>x/Math.hypot(...v));
  const right=norm(diff(tr,tl)),up=norm(diff(tl,bl));
  const back=right.map((_,i)=>right[(i+1)%3]*up[(i+2)%3]-right[(i+2)%3]*up[(i+1)%3]);
  const span=[Math.hypot(...diff(tr,tl)),Math.hypot(...diff(tl,bl))];
  const mid=tl.map((v,i)=>(v+br[i])/2);
  const offset=[right,up].map(axis=>-axis.reduce((s,x,k)=>s+mid[k]*x,0));
  return {center:[...center],yaw:Math.atan2(back[0],back[2]),pitch:Math.asin(Math.max(-1,Math.min(1,back[1]))),
    roll:Math.atan2(right[1],up[1]),span,offset};
}
