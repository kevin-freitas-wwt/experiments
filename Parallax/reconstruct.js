import {problem,coverage,observe} from './diagnostics.js';
import {interpolate} from './interpolate.js';
import * as store from './storage.js?v=4';
import {initialize,align} from './photogrammetry.js?v=6';
import {depthMaps} from './depth.js';
import {recoverWalls,backgrounds} from './walls.js?v=5';
import {bounds,volume,integrate,mesher,fuse} from './fusion.js?v=6';
import {scaleFromTrack} from './scale.js?v=4';
import {poseAt} from './poses.js';
import {sections,place} from './sections.js';

function raster(w,h){
  const canvas=new OffscreenCanvas(w,h);
  return canvas.getContext('2d',{willReadFrequently:true,alpha:false});
}

// A short scan can go straight to the mesh. For longer walks keep only one
// section's depth maps live at a time. The whole walk shares one volume,
// so overlapping surfaces contribute to the same mesh.
export async function build(data,report,stats=[]){
  const {width,height,source,run,fillMode='wide'}=data;
  const total=store.count(data);
  if(total<6) throw Error('Capture at least six different viewpoints. Aim for 20 or more.');
  report('Loading reconstruction tools',0,1);
  await initialize();
  const scale=Math.min(1,384/Math.max(width,height));
  const w=Math.round(width*scale),h=Math.round(height*scale);
  const full=raster(width,height),small=raster(w,h);
  async function decode(frame){
    const photo=await createImageBitmap(frame.photo);
    full.drawImage(photo,0,0,width,height);
    small.drawImage(photo,0,0,w,h);
    photo.close();
    const pixels=full.getImageData(0,0,width,height).data;
    const color=small.getImageData(0,0,w,h).data,gray=new Uint8Array(w*h);
    for(let i=0;i<gray.length;i++) gray[i]=.299*color[4*i]+.587*color[4*i+1]+.114*color[4*i+2];
    return {pixels,w,h,color,gray};
  }
  // Original recordings fit a single solve and have no chunk store.
  const chunks=source?sections(total):[[0,total]],long=chunks.length>1;
  const known=new Map(),tracked=new Map(),boxes=[],textureFrames=[];
  let scene,lastError,landmarks=0,pairs=0,wallSamples=0,interpolated=0,usedFallback=false;
  const progress=i=>(label,done,n)=>report(long?(i+1)+'/'+chunks.length+' · '+label:label,done,n);
  for(const [i,[start,end]] of chunks.entries()){
    const tick=progress(i),started=performance.now();
    const section={firstPhoto:start+1,lastPhoto:end,attempts:[],joined:false};
    const frames=await store.photos(data,start,end),poses=await store.positions(data,frames);
    section.photoQuality=frames.map(({t,sharpness,overlap})=>({
      sec:t,sharpness,overlapFraction:overlap,tracked:!!poseAt(poses,t)
    }));
    stats.push(section);
    let result;
    try{
      const primary=await align({...data,frames,poses},decode,tick,section);
      for(const model of [primary,primary.backup]){
        if(!model) continue;
        const attempt={method:model.tracked?'motion-fallback':'photo',
          registeredPhotos:model.cameras.map(c=>start+c.index+1),landmarks:model.points.length};
        section.attempts.push(attempt);
        for(const c of model.cameras) observe(attempt,'focalPxAtDepthResolution',c.K.fx);
        try{
          const maps=await depthMaps(model,tick);
          const stereo=coverage(maps);
          tick('Checking flat surfaces',0,1);
          let added=recoverWalls(maps,tick);
          const walls=coverage(maps);
          if(fillMode!=='off') tick('Filling depth gaps',0,1);
          const filled=interpolate(maps,fillMode,tick);
          const after=coverage(maps);
          attempt.depth=maps.map((m,k)=>({photo:start+m.index+1,pixels:m.w*m.h,
            stereo:stereo[k],wallFill:walls[k]-stereo[k],interpolation:after[k]-walls[k],
            missing: m.w*m.h-after[k]}));
          if(long){
            bounds(maps); // reject empty geometry before changing the shared path
            if(!place(model,maps,known)) throw Error('Too few shared camera positions to join sections.');
          }
          if(fillMode==='wide'){
            tick('Extending plain walls',0,1);
            const layers=backgrounds(maps);
            attempt.hiddenWallSamples=layers.reduce((n,layer)=>n+layer.added,0);
            added+=attempt.hiddenWallSamples;
            maps.push(...layers);
          }
          if(!long){
            scene=fuse(maps,tick,fillMode);
            for(const c of model.cameras) known.set(c.tPhoto,{C:c.C,tPhoto:c.tPhoto});
          }
          interpolated+=filled;
          result={model,maps,added};
          break;
        }catch(error){lastError=error;attempt.failure=problem(error.message);}
      }
    }catch(error){lastError=error;section.failure=problem(error.message);}
    section.solveMs=performance.now()-started;
    if(!result) continue;
    section.joined=true;
    const {model,maps,added}=result;
    for(const c of model.cameras){
      const pose=poseAt(poses,c.tPhoto);
      if(pose) tracked.set(c.tPhoto,pose);
    }
    landmarks+=model.points.length;
    pairs+=model.pairCount;
    wallSamples+=added;
    usedFallback ||= !!model.tracked;
    textureFrames.push(...maps.map(c=>c.tint??(start+c.index)));
    if(long){
      const compact=maps.map(({R,C,K,w,h,color,depth,cost,valid,tint})=>({R,C,K,w,h,color,depth,cost,valid,tint}));
      await store.cacheMaps(source,run,boxes.length,compact);
      boxes.push(bounds(maps));
    }
  }
  if(!known.size) throw lastError||Error('No connected views. Try walking more slowly.');
  const views=textureFrames.length,side=Math.max(4,Math.ceil(Math.sqrt(views)));
  const tw=Math.min(w*2,Math.floor(3072/side)),th=Math.min(h*2,Math.floor(3072/side));
  if(long){
    let grid=volume(boxes);
    for(let i=0;i<boxes.length;i++){
      const maps=await store.readMaps(source,run,i);
      integrate(grid,maps,(label,k,n)=>report(label+' '+(i+1)+'/'+boxes.length,k,n));
    }
    const center=[...known.values()][known.size>>1];
    const builder=mesher(grid,report,side,center,fillMode);
    grid=null;
    for(let i=0;i<boxes.length;i++){
      report('Choosing textures',i,boxes.length);
      for(const c of await store.readMaps(source,run,i)) builder.add(c);
    }
    scene=builder.finish();
    await store.clearMaps(source,run);
  }
  const metric=usedFallback?{meters:null,reason:'Used the tracked path to recover the model. No independent scale check was possible.'}
    :scaleFromTrack([...known.values()].sort((a,b)=>a.tPhoto-b.tPhoto),[...tracked.values()],scene.unit);
  Object.assign(scene,metric,{
    registered:known.size,trackedPhotos:tracked.size,landmarks,views,pairs,wallSamples,interpolated,fillMode,version:2,
    sections:chunks.length,joined:long?boxes.length:1
  });
  const atlas=raster(tw*side,th*side);
  for(const [i,index] of textureFrames.entries()){
    report('Applying photo textures',i,views);
    if(Array.isArray(index)){
      atlas.fillStyle='rgb('+index.join(',')+')';
      atlas.fillRect((i%side)*tw,Math.floor(i/side)*th,tw,th);
      continue;
    }
    const [frame]=await store.photos(data,index,index+1);
    const photo=await createImageBitmap(frame.photo);
    atlas.drawImage(photo,(i%side)*tw,Math.floor(i/side)*th,tw,th);
    photo.close();
  }
  scene.atlas=await atlas.canvas.convertToBlob({type:'image/jpeg',quality:.94});
  return scene;
}
