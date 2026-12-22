import {poseAt} from './poses.js';
import {distance} from './geometry.js';
const median=a=>a.sort((x,y)=>x-y)[a.length>>1];

// Bring a similarity reconstruction into metres by comparing distances in
// the *same* photo pairs along independent visual and visual-inertial paths.
// Never compare across tracker resets or use inertial-only predictions.
export function scaleFromTrack(cameras,poses,unit){
  const missing=reason=>({meters:null,reason});
  const usable=[];
  for(const c of cameras){
    const closest=poseAt(poses,c.tPhoto);
    if(closest) usable.push({c,p:closest});
  }
  if(usable.length<5) return missing('Too few photos had reliable motion tracking for a scale estimate.');
  const ratios=[],used=new Set();
  for(const [i,a] of usable.entries()) for(let j=i+1;j<usable.length;j++){
    const b=usable[j];
    const dt=b.p.t-a.p.t;
    if(dt>8) break;
    if(dt<.55||a.p.reset!==b.p.reset) continue;
    const real=distance(a.p.position,b.p.position);
    const visual=distance(a.c.C,b.c.C);
    if(real<.12||real>dt*1.5||visual<unit*.045) continue;
    ratios.push(real/visual);
    used.add(a);used.add(b);
  }
  const ratio=median(ratios);
  const spread=median(ratios.map(v=>Math.abs(v/ratio-1)));
  if(used.size<5||ratios.length<7||!(spread<.12)||ratios.filter(v=>Math.abs(v/ratio-1)<.23).length<ratios.length*.72)
    return missing('The motion and photo paths did not agree closely enough for measurements.');
  return {meters:unit*ratio,scaleViews:used.size,spread};
}
