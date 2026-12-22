import assert from 'node:assert/strict';
import {axes,orbitPivot,surfaceAt} from '../orbit.js';

const scene={xyz:[-2,-2,0,2,-2,0,0,2,0,-2,-2,1,2,-2,1,0,2,1],faces:[0,1,2,3,4,5]};
const scratch=new Float32Array(scene.xyz.length);
const cut=[0,0,0,1];
const approx=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b);
for(const perspective of [.16,0]){
  const view={rows:axes(0,0,0),pivot:[0,0,0],perspective,depthScale:.29,
    width:400,height:600,unit:800,shiftX:-.8,shiftY:.2};
  const focus=surfaceAt(scene,view,cut,scratch);
  approx(focus.world[0],.4*(1-perspective));
  approx(focus.world[1],-.15*(1-perspective));
  approx(focus.world[2],1);
  const behind=surfaceAt(scene,view,[0,0,-1,.5],scratch);
  approx(behind.world[2],0);
  for(const angles of [[.5,.2,.7],[-1.4,.7,-.9],[0,0,0]]){
    const rotated=axes(...angles);
    const pivot=orbitPivot(focus,rotated);
    const local=rotated.map(row=>row.reduce((s,v,k)=>s+v*(focus.world[k]-pivot[k]),0));
    local.forEach((v,k)=>approx(v,focus.local[k]));
  }
  const hole={xyz:[.45,-.2,.7],faces:[]};
  assert.equal(surfaceAt(hole,view,cut,scratch),undefined);
  const gap=surfaceAt(hole,view,cut,scratch,0,0,true);
  approx(gap.world[2],.7);
  approx(gap.world[0],.4*(1-perspective*.7));
  const empty=surfaceAt(hole,view,[0,0,-1,0],scratch,0,0,true);
  approx(empty.world[2],0);
}
console.log('Visible focus, clipping, gaps and camera-space anchor preservation passed');
