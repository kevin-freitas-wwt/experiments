// A node is a bundle-adjusted section. An edge maps one local camera rig
// into another. Keep scale in the graph because monocular solves have
// independent units. No edge is accepted on thumbnail similarity alone.
import {rotate,transpose,dot,subtract} from './depth.js?v=9';
import {registration,bridgeRegistration,bridgeRange,newGroup} from './sections.js?v=9';
const I=[[1,0,0],[0,1,0],[0,0,1]];
const identity=()=>({Q:I,t:[0,0,0],scale:1});
const mult=(a,b)=>a.map(r=>rotate(transpose(b),r));
const apply=(g,v)=>rotate(g.Q,v).map((x,i)=>g.scale*x+g.t[i]);
const compose=(a,b)=>({Q:mult(a.Q,b.Q),t:apply(a,b.t),scale:a.scale*b.scale});
function inverse(g){
  const Q=transpose(g.Q);
  return {Q,t:rotate(Q,g.t).map(x=>-x/g.scale),scale:1/g.scale};
}
function fromLink(link){
  const {R,C}=link.transform({R:I,C:[0,0,0]});
  return {Q:transpose(R),t:C,scale:link.scale};
}
function move(g,c){
  return {C:apply(g,c.C),R:mult(c.R,transpose(g.Q))};
}
const unit=v=>v.map(x=>x/Math.hypot(...v));
function blend(poses){
  const mean=f=>poses.reduce((n,g)=>n+f(g),0)/poses.length;
  const rows=I.map((_,i)=>I.map((_,j)=>mean(g=>g.Q[i][j])));
  const x=unit(rows[0]),y=unit(rows[1].map((v,i)=>v-x[i]*dot(x,rows[1])));
  const z=x.map((_,i)=>x[(i+1)%3]*y[(i+2)%3]-x[(i+2)%3]*y[(i+1)%3]);
  return {Q:[x,y,z],t:I.map((_,i)=>mean(g=>g.t[i])),scale:Math.exp(mean(g=>Math.log(g.scale)))};
}

// Fix the first rig to remove gauge freedom. Iteratively project the
// neighborhood mean back onto Sim(3), distributing closure error over
// both sides of each cycle. A tree needs only the initial traversal.
export function optimize(nodes,edges){
  const adjacency=nodes.map(()=>[]);
  for(const {a,b,link} of edges){
    adjacency[a].push([b,link]);adjacency[b].push([a,inverse(link)]);
  }
  const components=[],poses=[];
  for(let i=0;i<nodes.length;i++){
    if(poses[i]) continue;
    const ids=[i];
    poses[i]=identity();
    for(const j of ids) for(const [k,g] of adjacency[j]){
      if(!poses[k]){poses[k]=compose(poses[j],g);ids.push(k);}
    }
    const cycles=ids.reduce((n,j)=>n+adjacency[j].length,0)/2-ids.length+1;
    if(cycles) for(let it=0;it<Math.min(160,ids.length*12);it++){
      for(const j of ids) if(j!==i){
        const estimates=adjacency[j].map(([k,g])=>compose(poses[k],inverse(g)));
        poses[j]=blend([poses[j],...estimates]);
      }
    }
    components.push({ids:ids.sort((a,b)=>a-b),cycles});
  }
  return {poses,components};
}

export function signature(gray,w,h){
  const bins=new Float32Array(48);
  let avg=0;
  for(let y=0;y<h;y+=3) for(let x=0;x<w;x+=3){
    const i=Math.floor(y*6/h)*8+Math.floor(x*8/w);
    bins[i]+=gray[y*w+x];avg+=gray[y*w+x]/48;
  }
  const centered=bins.map(x=>x-avg),norm=Math.hypot(...centered)||1;
  return centered.map(x=>x/norm);
}
export function similarity(a,b){
  let sum=0;
  for(let k=0;k<a.length;k++) sum+=a[k]*b[k];
  return sum;
}
function candidate(left,right){
  let best;
  for(const a of left.known.values()) for(const b of right.known.values()){
    if(Math.abs(a.index-b.index)<9) continue;
    const score=similarity(a.signature,b.signature);
    if(!best||score>best.score) best={score,a,b};
  }
  return best;
}
function windowOf(node,c){
  return [...node.known.values()].sort((a,b)=>Math.abs(a.index-c.index)-Math.abs(b.index-c.index))
    .slice(0,7).map(v=>v.index).sort((a,b)=>a-b);
}
export async function joinSections(nodes,total,solve,report){
  const edges=[];
  for(let b=1;b<nodes.length;b++){
    const right=nodes[b],section=right.chunks[0].section;
    const cameras=[...right.known.values()],proposals=[];
    for(let a=0;a<b;a++){
      const left=nodes[a];
      const common=registration(cameras,left.known);
      if(common){edges.push({a,b,link:fromLink(common)});continue;}
      if(left.usedFallback||right.usedFallback) continue;
      if(a===b-1){
        const range=bridgeRange(left.lastIndex,cameras[0].index,total);
        if(range){
          const [start,end]=range;
          const retry=section.bridge={firstPhoto:start+1,lastPhoto:end,accepted:false};
          try{
            const bridge=await solve(Array.from({length:end-start},(_,i)=>start+i),retry);
            const link=bridgeRegistration(bridge,left.known,cameras);
            if(link){edges.push({a,b,link:fromLink(link)});retry.accepted=true;continue;}
          }catch{retry.failure='matching';}
        }
      }
      const pair=candidate(left,right);
      if(pair&&pair.score>.55) proposals.push({...pair,left,id:a});
    }
    section.revisits=[];
    for(const p of proposals.sort((a,b)=>b.score-a.score).slice(0,2)){
      const l=windowOf(p.left,p.a),r=windowOf(right,p.b).filter(i=>!l.includes(i));
      if(r.length<3) continue;
      const trial={photos:[...l,...r].map(i=>i+1),accepted:false};
      section.revisits.push(trial);
      try{
        const bridge=await solve([...l,...r],trial,l.length);
        if(trial.crossPairs<3) continue;
        const link=bridgeRegistration(bridge,p.left.known,cameras);
        if(!link) continue;
        edges.push({a:p.id,b,link:fromLink(link)});
        trial.accepted=true;
      }catch{trial.failure='matching';}
    }
  }
  report('Optimizing camera path',0,nodes.length);
  const {poses,components}=optimize(nodes,edges);
  return components.map(({ids,cycles})=>{
    const group=newGroup(),estimates=new Map();
    for(const i of ids){
      const n=nodes[i],chunk=n.chunks[0];
      chunk.pose=poses[i];
      chunk.section.loopConstraints=cycles;
      group.chunks.push(chunk);group.textures.push(...n.textures);
      for(const k of ['interpolated','wallSamples','landmarks','pairs']) group[k]+=n[k];
      group.usedFallback ||= n.usedFallback;
      for(const [t,p] of n.tracked) group.tracked.set(t,p);
      for(const [t,c] of n.known){
        if(!estimates.has(t)) estimates.set(t,[]);
        const dest=move(poses[i],c);
        estimates.get(t).push({Q:dest.R,t:dest.C,scale:1});
        const ref=group.known.get(t)??{...c};
        for(const k of ['support','tracked','depth']) ref[k] ||= c[k];
        group.known.set(t,ref);
      }
    }
    for(const [t,c] of group.known){
      const pose=blend(estimates.get(t));
      c.C=pose.t;c.R=pose.Q;
    }
    return group;
  });
}

export function transformMaps(maps,pose,known){
  for(const c of maps){
    const ref=known?.get(c.tPhoto);
    // Both depth passes and the displayed camera must use the same
    // consensus pose for an exposure shared by two sections.
    Object.assign(c,ref?{R:ref.R,C:ref.C}:move(pose,c));
    c.inverse=transpose(c.R);
    if(pose.scale!==1) for(const depths of new Set([c.valid,c.depth])){
      for(let i=0;i<depths.length;i++) depths[i]*=pose.scale;
    }
  }
  return maps;
}
