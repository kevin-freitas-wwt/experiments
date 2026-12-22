import assert from 'node:assert/strict';
import {sections,registration,place} from '../sections.js';
import {poseAt,revisits} from '../poses.js';
import {distance} from '../geometry.js';

for(const n of [6,25,34,35,36,40,58,59,6000]){
  const parts=sections(n);
  assert.equal(parts[0][0],0);
  assert.equal(parts.at(-1)[1],n);
  for(const [i,[start,end]] of parts.entries()){
    assert.ok(end-start<=34 && end-start>=6);
    if(i) assert.equal(parts[i-1][1]-start,10);
  }
}
const pose=(t,x,q=1,reset=0)=>({t,position:[x,0,0],orientation:[q,0,0,0],reset,connected:20});
const a=pose(0,0),b=pose(.04,.08,-1);
assert.deepEqual(poseAt([a,b],.02).position,[.04,0,0]);
assert.deepEqual(poseAt([a,b],.02).orientation,[1,0,0,0]);
assert.equal(poseAt([a,{...b,reset:1}],.01),a);
assert.equal(poseAt([a,b],1),undefined);
const path=Array.from({length:12},(_,i)=>pose(i,i===9?.4:i));
assert.ok(revisits(path,path).some(([i,j])=>i===0&&j===9));
path[9].reset=1;
assert.equal(revisits(path,path).length,0);

// The same ten camera exposures expressed in two rotated, translated and
// differently scaled reconstructions. One bad position must not set scale.
const R=[[1,0,0],[0,1,0],[0,0,1]],globalR=[[0,1,0],[-1,0,0],[0,0,1]];
const cameras=path.map(({t})=>({C:[t,.2*t,t%2],R,tPhoto:t}));
const known=new Map(cameras.slice(0,10).map(({C:[x,y,z],tPhoto})=>
  [tPhoto,{C:[5-2*y,3+2*x,1+2*z],R:globalR,tPhoto}]));
known.get(5).C=[400,0,0];
assert.equal(registration(cameras,new Map([...known].slice(0,2))),undefined);
const bad=cameras.map(c=>({...c,C:[c.tPhoto**2,3,4]}));
assert.equal(registration(bad,known),undefined);
const map={valid:[1,0],depth:[.5,1]};
assert.ok(place({cameras},[map],known));
assert.ok(distance(known.get(11).C,[.6,25,3])<1e-6);
assert.deepEqual(map.valid,[2,0]);
assert.deepEqual(map.depth,[1,2]);
console.log('Section coverage, registration, motion interpolation and revisits passed');

// A sparse opening section can lose every handoff photo. The subsequent
// sections still share ten exposures each and should form the main model.
const {rankGroups,newGroup,bridgeRange,bridgeRegistration}=await import('../sections.js');
const {motionTimes}=await import('../tracker.js');
assert.deepEqual(sections(86),[[0,29],[19,48],[38,67],[57,86]]);
const shot=t=>({tPhoto:t,C:[t,t*.2,t%3],R});
const span=(first,last)=>Array.from({length:last-first+1},(_,k)=>shot(first+k));
const groups=[];
for(const list of [span(5,12),span(24,48),span(39,67).filter(c=>c.tPhoto!==52),span(58,86)]){
  const model={cameras:list};
  if(!groups.length||!place(model,[],groups.at(-1).known)){
    const group=newGroup();
    place(model,[],group.known);
    groups.push(group);
  }
}
assert.deepEqual(rankGroups(groups).map(g=>g.known.size),[62,8]);
assert.deepEqual(bridgeRange(11,23,86),[6,29]);
assert.ok(bridgeRegistration({cameras:span(7,29)},groups[0].known,span(24,48)));
assert.equal(bridgeRegistration({cameras:span(7,21)},groups[0].known,span(24,48)),undefined);
assert.equal(bridgeRegistration({tracked:true,cameras:span(7,29)},groups[0].known,span(24,48)),undefined);
const batch=Array.from({length:12},()=>({t:.4,interval:1/60}));
const repaired=motionTimes(batch,.2);
assert.equal(repaired.length,12);
assert.ok(repaired.every((t,i)=>t>(i?repaired[i-1]:.2)&&t<=.4));
assert.equal(repaired.at(-1),.4);
assert.ok(batch.every(s=>s.t===.4));
assert.deepEqual(motionTimes([{t:.3},{t:.33}],.25),[.3,.33]);
assert.deepEqual(motionTimes(batch,.5),[]);
assert.ok(motionTimes(batch.map(s=>({...s,t:4})),.2)[0]>3.79);
console.log('Disconnected start, camera links and batched motion timing passed');
