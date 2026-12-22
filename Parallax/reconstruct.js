import {joinSections,transformMaps} from './graph.js?v=9';
import {fillAI} from './ai.js?v=9';
import {blendAtlas} from './blend.js?v=9';
import {problem,coverage,observe} from './diagnostics.js?v=9';
import {interpolate} from './interpolate.js';
import * as store from './storage.js?v=9';
import {initialize,align} from './photogrammetry.js?v=9';
import {depthMaps,rotate,transpose} from './depth.js?v=9';
import {recoverWalls,backgrounds} from './walls.js?v=9';
import {bounds,volume,integrate,mesher,fuse} from './fusion.js?v=9';
import {scaleFromTrack} from './scale.js?v=9';
import {poseAt} from './poses.js';
import {sections,place,newGroup,rankGroups} from './sections.js?v=9';

// Use the mesh's exact change of basis. Rays run through the four image
// boundaries (pixel centers start at zero), in clockwise order from top left.
export function cameraView({index,C,R,K,w,h,depth,support,tracked},{basis,mid},unit){
  const center=rotate(basis,C).map((v,i)=>(v-mid[i])/unit);
  const inverse=transpose(R);
  const corners=[[0,0],[w,0],[w,h],[0,h]].map(([x,y])=>{
    const ray=[(x-.5-K.cx)/K.fx,(y-.5-K.cy)/K.fy,1];
    return rotate(basis,rotate(inverse,ray));
  });
  return {index,center,corners,depth,support,tracked};
}

function raster(w,h){
  const canvas=new OffscreenCanvas(w,h);
  return canvas.getContext('2d',{willReadFrequently:true,alpha:false});
}

// A short scan can go straight to the mesh. For longer walks keep only one
// section's depth maps live at a time. Each connected part shares one volume,
// so overlapping surfaces contribute to the same mesh.
export async function build(data,report,stats=[]){
  const {width,height,source,run,fillMode='wide'}=data;
  const total=store.count(data);
  if(total<6) throw Error('Capture at least six different viewpoints. Aim for 20 or more.');
  report('Loading reconstruction tools',0,1);
  await initialize();
  const scale=Math.min(1,(data.high?512:384)/Math.max(width,height));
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
  const stops=[0,...(data.breaks||[]),total];
  const chunks=source?stops.slice(1).flatMap((end,i)=>sections(end-stops[i]).map(([a,b])=>[a+stops[i],b+stops[i]])):[[0,total]];
  const long=chunks.length>1;
  let groups=[],lastError,aiFailed=false;
  async function solve(indices,stats,split){
    const frames=[];
    for(const index of indices) frames.push(...await store.photos(data,index,index+1));
    return align({...data,frames,poses:[],split},decode,(label,i,n)=>report('Checking revisits · '+label,i,n),stats);
  }
  const progress=i=>(label,done,n)=>report(long?(i+1)+'/'+chunks.length+' · '+label:label,done,n);
  for(const [i,[start,end]] of chunks.entries()){
    const tick=progress(i),started=performance.now();
    const section={firstPhoto:start+1,lastPhoto:end,attempts:[],joined:false};
    const frames=await store.photos(data,start,end),poses=await store.positions(data,frames);
    section.photoQuality=frames.map(({t,sharpness,overlap,quality})=>({
      sec:t,sharpness,quality,overlapFraction:overlap,tracked:!!poseAt(poses,t)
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
          const maps=await depthMaps(model,tick,data.high);
          for(const c of maps) c.evidence=Uint8Array.from(c.valid,z=>z?3:0);
          const stereo=coverage(maps);
          tick('Checking flat surfaces',0,1);
          let added=recoverWalls(maps,tick);
          const walls=coverage(maps);
          for(const c of maps) for(let i=0;i<c.valid.length;i++)
            if(c.valid[i]&&!c.evidence[i]) c.evidence[i]=1;
          if(fillMode!=='off') tick('Filling depth gaps',0,1);
          const filled=interpolate(maps,fillMode,tick);
          const after=coverage(maps);
          attempt.depth=maps.map((m,k)=>({photo:start+m.index+1,pixels:m.w*m.h,
            stereo:stereo[k],wallFill:walls[k]-stereo[k],interpolation:after[k]-walls[k],
            missing: m.w*m.h-after[k]}));
          for(const c of maps) for(let i=0;i<c.valid.length;i++)
            if(c.valid[i]&&!c.evidence[i]) c.evidence[i]=2;
          if(data.ai&&!aiFailed){
            try{await fillAI(maps,data.high,tick);}
            catch{aiFailed=true;attempt.aiUnavailable=true;}
            const counts=coverage(maps);
            attempt.aiSamples=0;
            for(const [k,d] of attempt.depth.entries()){
              d.ai=counts[k]-after[k];d.missing-=d.ai;attempt.aiSamples+=d.ai;
            }
          }
          const group=newGroup();
          if(long){
            bounds(maps);
            place(model,maps,group.known);
          }
          if(fillMode==='wide'){
            tick('Extending plain walls',0,1);
            const layers=backgrounds(maps);
            attempt.hiddenWallSamples=layers.reduce((n,layer)=>n+layer.added,0);
            added+=attempt.hiddenWallSamples;
            maps.push(...layers);
          }
          if(!long){
            group.scene=fuse(maps,tick,fillMode,data.high);
            for(const c of model.cameras) group.known.set(c.tPhoto,{C:c.C,R:c.R,tPhoto:c.tPhoto});
          }
          groups.push(group);
          group.interpolated+=filled;
          result={model,maps,added,group};
          break;
        }catch(error){lastError=error;attempt.failure=problem(error.message);}
      }
    }catch(error){lastError=error;section.failure=problem(error.message);}
    section.solveMs=performance.now()-started;
    if(!result) continue;
    const {model,maps,added,group}=result;
    for(const c of model.cameras){
      // Overlap frames can serve different roles in adjacent sections.
      // Keep only calibration and flags, never the image or stereo graph.
      const ref=group.known.get(c.tPhoto);
      ref.index=start+c.index;ref.signature=c.signature;
      ref.K??=c.K; ref.w=c.w; ref.h=c.h;
      ref.depth ||= maps.includes(c);
      ref.support ||= !!c.stereoSupport;
      ref.tracked ||= !!model.tracked;
      const pose=poseAt(poses,c.tPhoto);
      if(pose) group.tracked.set(c.tPhoto,pose);
    }
    group.lastIndex=start+model.cameras.at(-1).index;
    group.landmarks+=model.points.length;
    group.pairs+=model.pairCount;
    group.wallSamples+=added;
    group.usedFallback ||= !!model.tracked;
    group.textures.push(...maps.map(c=>c.tint??(start+c.index)));
    group.chunks.push({i,section,box:null});
    if(long){
      const compact=maps.map(({R,C,K,w,h,color,depth,cost,valid,tint,evidence,quality,tPhoto})=>({R,C,K,w,h,color,depth,cost,valid,tint,evidence,quality,tPhoto}));
      await store.cacheMaps(source,run,i,compact);
    }
  }
  if(!groups.length) throw lastError||Error('No connected views. Try walking more slowly.');
  // A weak first fragment must never prevent two later sections from
  // merging. Render the largest connected reconstruction first.
  if(long) groups=await joinSections(groups,total,solve,report);
  const parts=[];
  let primary;
  for(const group of rankGroups(groups)){
    const part=parts.length;
    try{
      const scene=await renderGroup(group);
      if(!primary) primary=scene;
      else await store.savePart(run,part,scene);
      for(const {section} of group.chunks){
        section.part=part+1;
        section.joined=part===0;
      }
      parts.push({registered:scene.registered,joined:scene.joined,firstPhoto:group.chunks[0].section.firstPhoto,
        lastPhoto:group.chunks.at(-1).section.lastPhoto});
    }catch(error){
      lastError=error;
      for(const {section} of group.chunks) section.failure=problem(error.message);
    }
  }
  if(long) await store.clearMaps(source,run);
  if(!primary) throw lastError;
  if(parts.length>1) Object.assign(primary,{parts,partRun:run});
  return primary;

  async function renderGroup(group){
    const {known,tracked,landmarks,pairs,wallSamples,interpolated,usedFallback,textures:textureFrames}=group;
    const boxes=[];
    async function read(i){
      const chunk=group.chunks[i];
      return transformMaps(await store.readMaps(source,run,chunk.i),chunk.pose,known);
    }
    let scene=group.scene;
    const views=textureFrames.length,side=Math.max(4,Math.ceil(Math.sqrt(views)));
    const tile=Math.floor((data.high?4096:3072)/side);
    const tw=Math.min(w*2,tile),th=Math.min(h*2,tile);
    if(long){
      for(let i=0;i<group.chunks.length;i++){
        report('Aligning depth maps',i,group.chunks.length);
        boxes.push(bounds(await read(i)));
      }
      let grid=volume(boxes,data.high);
      for(let i=0;i<boxes.length;i++){
        const maps=await read(i);
        integrate(grid,maps,(label,k,n)=>report(label+' '+(i+1)+'/'+boxes.length,k,n));
      }
      const center=[...known.values()][known.size>>1];
      const builder=mesher(grid,report,side,center,fillMode);
      grid=null;
      for(let i=0;i<boxes.length;i++){
        report('Choosing textures',i,boxes.length);
        for(const c of await read(i)) builder.add(c);
      }
      scene=builder.finish();
    }
    scene.alignment={
      cameras:[...known.values()].map(c=>cameraView(c,scene.frame,scene.unit)).sort((a,b)=>a.index-b.index),
      side,tiles:textureFrames.map(index=>Number.isInteger(index)?index:-1)
    };
    delete scene.frame;
    const metric=usedFallback?{meters:null,reason:'Used the tracked path to recover the model. No independent scale check was possible.'}
      :scaleFromTrack([...known.values()].sort((a,b)=>a.tPhoto-b.tPhoto),[...tracked.values()],scene.unit);
    Object.assign(scene,metric,{
      high:!!data.high,ai:!!data.ai,aiFailed,
      aiSamples:group.chunks.reduce((n,{section})=>n+(section.attempts.at(-1)?.aiSamples||0),0),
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
    report('Blending photos',0,1);
    blendAtlas(atlas,scene);
    delete scene.correction;
    scene.atlas=await atlas.canvas.convertToBlob({type:'image/jpeg',quality:.94});
    return scene;
  }
}
