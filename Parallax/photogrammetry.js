import {signature,similarity} from './graph.js?v=9';
import {revisits} from './poses.js';
import {trackedModel} from './inertial.js?v=9';
import {init, initMatch, initSift, detect_sift, match_descriptors, verify_matches_hf,
        reconstruct, cameraCenter} from './vendor/websfm.js';

export async function initialize(load=()=>undefined){
  await Promise.all([init(load('reconstruction')),initMatch(load('matching')),initSift(load('sift'))]);
}

function features(rgba,width,height,index,focal35){
  const flat=detect_sift(new Uint8Array(rgba.buffer,rgba.byteOffset,rgba.byteLength),width,height,.009,1600,1,true);
  const count=Math.max(0,Math.floor((flat.length-2)/133));
  const descriptors=new Float32Array(count*128), keypoints=[];
  for(let i=0;i<count;i++){
    const j=i*133;
    keypoints.push({x:flat[j],y:flat[j+1]});
    descriptors.set(flat.subarray(j+5,j+133),128*i);
  }
  const uuid='photo-'+index;
  const meta={width,height,focalLength35:focal35*1.25*Math.max(width,height)/Math.hypot(width,height)};
  return {uuid,name:uuid,kpStatus:'done',sensorId:'rear',meta,keypoints,descriptors};
}

function match(a,b){
  if(a.keypoints.length<15||b.keypoints.length<15) return;
  const flat=match_descriptors(a.descriptors,b.descriptors,128,.79,true);
  const n=flat.length/3;
  if(n<15) return;
  const p=new Float32Array(n*2),q=new Float32Array(n*2);
  for(let i=0;i<n;i++){
    const x=a.keypoints[flat[3*i]],y=b.keypoints[flat[3*i+1]];
    p[2*i]=x.x;p[2*i+1]=x.y;q[2*i]=y.x;q[2*i+1]=y.y;
  }
  const model=verify_matches_hf(p,q,1.65,1800,15,0,new Uint32Array());
  if(!model.length) return;
  const F=[0,3,6].map(i=>Array.from(model.subarray(i,i+3)));
  const matches=[];
  for(let i=0;i<n;i++) if(model[i+10]) matches.push([flat[i*3],flat[i*3+1]]);
  if(matches.length>=15) return {idA:a.uuid,idB:b.uuid,F,matches,inlierCount:matches.length,status:'done'};
}

// Decode one full-resolution photo at a time. Keep only a reduced color grid
// for the dense stage and a small descriptor set for camera registration.
export async function align(data,decode,report,stats={}){
  const {frames,width,height,focal35=26}=data;
  const images=[], pairs=[], views=new Map();
  for(let i=0;i<frames.length;i++){
    report('Finding detail',i,frames.length);
    const {pixels,...view}=await decode(frames[i]);
    const image=features(pixels,width,height,i,focal35);
    view.signature=signature(view.gray,view.w,view.h);
    view.quality=frames[i].quality??.75;
    images.push(image);
    views.set(image.uuid,{...view,tPhoto:frames[i].t,index:i});
  }
  const jobs=[];
  for(let i=0;i<images.length;i++){
    // Short baselines for tracking, longer ones to condition depth, plus
    // non-adjacent revisits to tie the returning pass to the first pass.
    for(let j=i+1;j<images.length;j++){
      if(j-i<=3 || j-i===6 || Math.abs(i+j-images.length+1)<=1 ||
        (i<2 && j>=images.length-3)) jobs.push([i,j]);
    }
  }
  // Look for asymmetric returns even without a motion path.
  const keys=[...views.values()].map(v=>v.signature);
  for(let i=0;i<keys.length;i++){
    const scores=[];
    for(let j=i+8;j<keys.length;j++) scores.push([j,similarity(keys[i],keys[j])]);
    for(const [j,s] of scores.sort((a,b)=>b[1]-a[1]).slice(0,data.high?3:1))
      if(s>.72&&!jobs.some(([a,b])=>a===i&&b===j)) jobs.push([i,j]);
  }
  if(data.split) for(let i=0;i<data.split;i++) for(let j=data.split;j<images.length;j++)
    if(!jobs.some(([a,b])=>a===i&&b===j)) jobs.push([i,j]);
  const scheduled=new Set(jobs.map(pair=>pair.join()));
  for(const pair of revisits(data.poses||[],frames)) if(!scheduled.has(pair.join())) jobs.push(pair);
  for(let k=0;k<jobs.length;k++){
    const [i,j]=jobs[k];
    report('Matching photos',k,jobs.length);
    const pair=match(images[i],images[j]);
    if(pair) pairs.push(pair);
  }
  if(data.split) stats.crossPairs=pairs.filter(p=>Number(p.idA.slice(6))<data.split&&Number(p.idB.slice(6))>=data.split&&p.inlierCount>=25).length;
  stats.keypointsByPhoto=images.map(image=>image.keypoints.length);
  stats.attemptedPairs=jobs.length;
  stats.verifiedPairs=pairs.length;
  stats.matchInliers=pairs.reduce((sum,p)=>sum+p.inlierCount,0);
  for(const im of images) delete im.descriptors;
  const failure='Too few overlapping views. Move sideways around a textured corner, keep objects in view and avoid turning in place.';
  if(pairs.length<3) throw Error(failure);
  report('Solving camera positions',0,1);
  const backup=trackedModel(views,images,pairs,data);
  const model=await reconstruct({images,pairs,settings:{refineIntrinsics:'f',reprjThreshold:2.5,baIterations:data.high?65:35}},
    {onProgress:(i,n)=>report('Solving camera positions',i,n)});
  const points=model.points;
  if(model.status!=='done'||model.cameras.length<4||!points||points.length<50){
    if(backup) return backup;
    throw Error(failure);
  }
  const cameras=model.cameras.map(cam=>{
    const view=views.get(cam.uuid);
    const sx=view.w/width,sy=view.h/height,k=cam.K;
    return {...cam,...view,C:cameraCenter(cam),K:{fx:k.fx*sx,fy:k.fy*sy,cx:(k.cx+.5)*sx-.5,cy:(k.cy+.5)*sy-.5}};
  }).sort((a,b)=>a.index-b.index);
  return {cameras,points,pairCount:pairs.length,backup};
}
