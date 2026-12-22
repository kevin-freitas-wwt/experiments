// Atlas seams have separate vertices, so all three vertices of a triangle
// point into the same tile. Repeated tiles can belong to one exposure.
// A tile of -1 is a synthesized wall color, never a source photograph.
export function contributions({alignment,faces,uv}){
  if(!alignment) return;
  const {side,tiles}=alignment;
  const source=new Int32Array(uv.length/2),counts=new Map();
  for(let i=0;i<source.length;i++){
    const tile=Math.floor(uv[2*i]*side)+side*Math.floor(uv[2*i+1]*side);
    source[i]=tiles[tile]??-1;
  }
  for(let i=0;i<faces.length;i+=3){
    const index=source[faces[i]];
    if(index>=0) counts.set(index,(counts.get(index)||0)+1);
  }
  return {source,counts};
}

export function photoInfo(scan,part){
  const cameras=scan.scene.alignment?.cameras??[];
  const info=new Map(cameras.map(c=>[c.index,c]));
  const sections=scan.buildStats?.sections;
  const others=new Map(),failed=new Set();
  for(const section of sections??[]){
    const attempt=section.attempts?.find(a=>!a.failure);
    if(!attempt || section.failure || !(section.part||section.joined)){
      for(let i=section.firstPhoto-1;i<section.lastPhoto;i++) failed.add(i);
      continue;
    }
    const depth=new Set(attempt.depth?.map(d=>d.photo));
    for(const n of attempt.registeredPhotos??[]){
      if((section.part??1)!==part+1) others.set(n-1,section.part);
      else if(!scan.scene.alignment){
        const entry=info.get(n-1)??{index:n-1};
        entry.depth ||= depth.has(n);
        entry.tracked ||= attempt.method==='motion-fallback';
        info.set(n-1,entry);
      }
    }
  }
  return {info,describe(index,count){
    const c=info.get(index);
    if(!c){
      if(others.has(index)) return 'Aligned in Part '+others.get(index);
      if(failed.has(index)) return 'Unused · Section failed';
      return sections||cameras.length?'Unaligned':'Usage unavailable';
    }
    const roles=[c.tracked?'Motion aligned':'Aligned'];
    if(c.depth) roles.push('Depth');
    if(c.support) roles.push('Stereo');
    if(count) roles.push(count.toLocaleString()+' textured triangles');
    return roles.join(' · ');
  }};
}

export function cameraBounds(cameras){
  const lo=[-1,-1,-1],hi=[1,1,1];
  for(const {center} of cameras) for(let i=0;i<3;i++){
    lo[i]=Math.min(lo[i],center[i]);
    hi[i]=Math.max(hi[i],center[i]);
  }
  const pivot=hi.map((v,i)=>(v+lo[i])/2);
  return {pivot,radius:Math.max(...hi.map((v,i)=>v-pivot[i]))};
}

// Keep long paths to a few SVG elements even when hundreds of cameras
// are visible. Don't draw a connection across an unregistered exposure.
export function drawCameras(shape,project,cameras,selected,radius){
  let path='',dots='',last=-2,active;
  const targets=[];
  for(const c of cameras){
    const [x,y]=project(...c.center);
    targets.push({x,y,index:c.index});
    path+=(c.index===last+1?'L':'M')+x+' '+y;
    last=c.index;
    if(c.index===selected) active=c;
    else dots+='M'+(x-3)+' '+y+'a3 3 0 1 0 6 0a3 3 0 1 0 -6 0';
  }
  shape('path',{d:path,fill:'none',stroke:'#d8e6ec','stroke-width':1.5,'stroke-dasharray':'4 3'});
  shape('path',{d:dots,fill:'#e3f4fc',stroke:'#1b3840','stroke-width':1});
  if(active){
    const {center,corners}=active;
    const near=ray=>project(...ray.map((v,i)=>center[i]+v*radius*.32)).slice(0,2);
    const origin=project(...center).slice(0,2),frame=corners.map(near);
    const direction=center.map((_,i)=>corners.reduce((sum,p)=>sum+p[i],0)/4);
    const axis=near(direction.map(v=>v*1.8));
    // Mark the top of the photo so roll is visible even for square images.
    const top=near(direction.map((v,i)=>v+1.4*((corners[0][i]+corners[1][i])/2-v)));
    shape('polygon',{points:frame.join(' '),fill:'#81efce33','stroke-width':2});
    shape('polygon',{points:[frame[0],top,frame[1]].join(' '),fill:'#81efce','stroke-width':1});
    shape('path',{d:frame.map(p=>'M'+origin+'L'+p).join(''),fill:'none','stroke-width':1.5});
    shape('path',{d:'M'+origin+'L'+axis,'stroke-dasharray':'4 3','stroke-width':2});
    shape('circle',{cx:origin[0],cy:origin[1],r:6,fill:'#81efce',stroke:'#0e2824','stroke-width':2});
  }
  return targets;
}
