import assert from 'node:assert/strict';
import {interpolate,mendVolume} from '../interpolate.js';
import {fuse} from '../fusion.js';

const w=160,h=120,f=130,K={fx:f,fy:f,cx:w/2,cy:h/2};
const R=[[1,0,0],[0,1,0],[0,0,1]];
function views(door=false){
  return [-.24,0,.24].map((x,i)=>{
    const depth=new Float32Array(w*h),valid=new Float32Array(w*h);
    const color=new Uint8Array(4*w*h).fill(120);
    const truth=[];
    for(let p=0;p<w*h;p++){
      const u=(p%w-K.cx)/f,v=(Math.floor(p/w)-K.cy)/f;
      const z=(4+.22*x)/(1-.22*u); // sloped, so linear Z gives the wrong answer
      const X=x+u*z,Y=v*z;
      const missing=Math.abs(X)<.67&&Math.abs(Y)<.53;
      if(!missing) valid[p]=z;
      else if(door && i===0) valid[p]=6;
      // A foreground panel must stay in front of the interpolated wall.
      if(X< -1 && Y>0) valid[p]=2;
      depth[p]=valid[p];
      truth.push(z);
    }
    return {w,h,K,C:[x,0,0],R,inverse:R,depth,valid,color,truth,cost:new Float32Array(w*h)};
  });
}
const noop=()=>{},maps=views(),mid=maps[1],original=mid.valid.slice();
assert.equal(interpolate(maps,'off'),0);
assert.deepEqual(mid.valid,original);
const before=fuse(maps,noop,'off');
assert.ok(interpolate(maps,'wide')>0);
let holes=0,correct=0;
for(let p=0;p<original.length;p++){
  if(original[p]) assert.equal(mid.valid[p],original[p]);
  else{
    holes++;
    if(Math.abs(mid.valid[p]-mid.truth[p])<.001) correct++;
  }
}
const after=fuse(maps,noop);
console.log('Accurate depth fills',correct,'of',holes,'triangles',before.faces.length/3,'→',after.faces.length/3);
assert.ok(correct>holes*.9);
assert.ok(after.faces.length>before.faces.length*1.04);
const open=views(true);
interpolate(open);
assert.equal(open[1].valid[60*w+80],0,'one camera sees through the opening');
const blank=views();
blank.forEach(c=>c.valid.fill(0));
assert.equal(interpolate(blank),0);
const grid={field:new Float32Array(125),weight:new Uint8Array(125),step:1,nx:5,ny:5,nz:5};
grid.weight[61]=grid.weight[63]=1;
assert.equal(mendVolume(grid,true),0,'a single axis cannot bridge two surfaces');
grid.weight[57]=grid.weight[67]=1;
assert.equal(mendVolume(grid,true),1);
assert.equal(grid.weight[62],2);
