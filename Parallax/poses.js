// Photos land between tracker updates. Interpolate only across short,
// well-tracked intervals on the same trajectory. Quaternions q and -q
// represent the same orientation, so interpolate on the shorter arc.
export function poseAt(poses,t,min=10,tolerance=.09){
  let left,right;
  for(const p of poses){
    if(!(p.connected>=min)||Math.abs(p.t-t)>tolerance) continue;
    if(p.t<=t && (!left||p.t>left.t)) left=p;
    if(p.t>=t && (!right||p.t<right.t)) right=p;
  }
  if(!left||!right||right.t===left.t) return left||right;
  if(left.reset!==right.reset||right.t-left.t>.12) return t-left.t<=right.t-t?left:right;
  const w=(t-left.t)/(right.t-left.t);
  const position=left.position.map((a,i)=>a*(1-w)+w*right.position[i]);
  let orientation;
  if(left.orientation&&right.orientation){
    const b=right.orientation;
    const sign=left.orientation.reduce((sum,v,i)=>sum+v*b[i],0)<0?-1:1;
    const q=left.orientation.map((v,i)=>v*(1-w)+sign*w*b[i]);
    const length=Math.hypot(...q);
    if(length>0) orientation=q.map(v=>v/length);
  }
  return {t,position,orientation,reset:left.reset,connected:Math.min(left.connected,right.connected)};
}

// Revisited areas are rarely at symmetric times along a walk. Let motion
// propose extra photo pairs, then require the same visual verification.
export function revisits(poses,frames){
  const views=frames.map(f=>poseAt(poses,f.t,12));
  const pairs=[];
  for(const [i,a] of views.entries()){
    if(!a?.orientation) continue;
    const candidates=[];
    for(let j=i+7;j<views.length;j++){
      const b=views[j];
      if(!b?.orientation||a.reset!==b.reset) continue;
      const similarity=Math.abs(a.orientation.reduce((s,x,k)=>s+x*b.orientation[k],0));
      const distance=Math.hypot(...a.position.map((x,k)=>x-b.position[k]));
      if(similarity>.92 && distance<1.8) candidates.push({j,cost:Math.abs(distance-.36)+8*(1-similarity)});
    }
    candidates.sort((a,b)=>a.cost-b.cost);
    for(const {j} of candidates.slice(0,2)) pairs.push([i,j]);
  }
  return pairs;
}
