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
