import {assess,coverageMap} from './guidance.js?v=9';
import {captureStats,motionStats,rate,previewStats,photoStats,timer,release as version,environment} from './diagnostics.js?v=9';
import {angle,calibration,tracker,inspect,trackedShift,photoCue} from './tracker.js?v=9';
import * as store from './storage.js?v=9';
const $=id=>document.getElementById(id);
const video=$('camera'),marks=$('markers');
let session;
// A tab may close before a cancelled worker's temporary depth maps are
// cleared. Keep a tab-local marker so reload can reclaim the space.
function clearScratch(source,run,keepParts=false){
  const cleanup=[store.clearMaps(source,run)];
  if(!keepParts) cleanup.push(store.clearParts(run));
  Promise.all(cleanup).then(()=>sessionStorage.removeItem('parallax-depth-'+run)).catch(()=>{});
}
try{
  for(const key of Object.keys(sessionStorage)){
    if(key.startsWith('parallax-depth-')) clearScratch(Number(sessionStorage.getItem(key)),key.slice('parallax-depth-'.length));
  }
}catch{}
export function captureSnapshot(){
  const s=session;
  if(!s) return;
  const stats=s.captureStats?structuredClone(s.captureStats):{
    release:version,environment:environment(),motionPermission:s.permission
  };
  stats.end=s.cameraFailure||'in-progress';
  return {captureStats:stats,snapshot:true,frameCount:s.frameCount||0,
    width:s.width,height:s.height,focal35:s.cal?.focal35,
    duration:s.recording?(performance.now()-s.start)/1000:0};
}
function cameraFailure(s,code){
  s.cameraFailure=code;
  $('captureReport').hidden=false;
}
function guide(title,detail){
  $('prompt').textContent=title;
  $('instruction').textContent=detail;
}
function time(stamp){
  const now=performance.now();
  return Number.isFinite(stamp)&&Math.abs(now-stamp)<1000?stamp:now;
}
function motion(e){
  const s=session;
  if(!s||s.finishing) return;
  const vector=v=>v?[v.x,v.y,v.z]:null;
  const rate=e.rotationRate;
  const sample={t:(time(e.timeStamp)-s.start)/1000,acceleration:vector(e.acceleration),
    gravityIncluded:vector(e.accelerationIncludingGravity),rotation:rate?[rate.alpha,rate.beta,rate.gamma]:null,
    interval:e.interval>1?e.interval/1000:e.interval};
  if(sample.gravityIncluded?.every(Number.isFinite)&&sample.rotation?.every(Number.isFinite)){
    s.motion=true;
    s.lastMotion=performance.now();
    if(!s.recording) $('sensor').textContent='Motion on';
  }
  if(!s.recording) return;
  s.map.motion(sample);
  s.samples.push(sample);
  motionStats(s.captureStats.motion,sample);
  if(sample.rotation?.every(Number.isFinite)) s.turn={t:sample.t,speed:Math.hypot(...sample.rotation)};
  s.tracker?.motion(sample);
}
function release(s){
  if(s.callback!=null) video.cancelVideoFrameCallback?.(s.callback);
  cancelAnimationFrame(s.raf);
  clearInterval(s.timer);
  s.tracker?.stop();
  window.removeEventListener('devicemotion',motion);
  if(s.recorder?.state==='recording') s.recorder.stop();
  s.stream?.getTracks().forEach(track=>track.stop());
  video.srcObject=null;
  marks.hidden=$('coverageBox').hidden=true;
}
function close(s,result){
  if(session!==s) return;
  session=null;
  for(const img of $('previews').children) URL.revokeObjectURL(img.src);
  $('previews').replaceChildren();
  $('previews').hidden=true;
  $('capture').classList.remove('processing');
  s.worker?.terminate();
  if(s.run) clearScratch(s.source,s.run,!!result?.scene?.partRun);
  clearTimeout(s.timeout);
  $('capture').hidden=true;
  $('home').hidden=false;
  s.resolve(result);
}
function cancel(){
  const s=session;
  if(!s) return;
  if(s.abort){s.abort();return;}
  if(s.recording && s.frameCount && !document.hidden && !confirm('Discard this recording and its saved photos?')) return;
  s.discard=true;
  release(s);
  if(s.id) s.writes.then(()=>store.remove(s.id)).catch(()=>{});
  close(s,null);
}
$('cancel').onclick=cancel;
window.addEventListener('pagehide',()=>{
  if(session?.recording) finish(session,'Recording interrupted.');
  else cancel();
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden && session?.stream?.active){
    if(session.recording && session.frameCount) finish(session,'Recording interrupted.');
    else cancel();
  }
});
function begin(resolve){
  const s=session={resolve,frames:[],samples:[],poses:[],start:performance.now()};
  $('home').hidden=true;
  $('capture').hidden=false;
  $('captureReport').hidden=$('progress').hidden=$('start').hidden=$('fillChoice').hidden=$('finish').hidden=$('strip').hidden=true;
  $('strip').replaceChildren();
  $('options').hidden=$('coverageBox').hidden=true;
  $('cancel').hidden=false;
  $('sensor').textContent='Camera only';
  return s;
}
export function capture(base){
  return new Promise(resolve=>{
    const s=begin(resolve);
    s.base=base;
    guide('Opening camera…','Allow camera and motion access when prompted.');
    if(!navigator.mediaDevices?.getUserMedia){
      cameraFailure(s,'camera-unsupported');
      guide('Camera unavailable','Use HTTPS or localhost in a browser with camera access.');
      return;
    }
    try{
      s.permission=window.DeviceMotionEvent?.requestPermission?'pending':window.DeviceMotionEvent?'no-prompt':'unsupported';
      const permission=window.DeviceMotionEvent?.requestPermission?.() ?? 'granted';
      Promise.resolve(permission).then(status=>{
        if(s.permission==='pending') s.permission=status==='granted'?'granted':'denied';
        if(s.captureStats) s.captureStats.motionPermission=s.permission;
        if(session===s && status==='granted') window.addEventListener('devicemotion',motion);
      }).catch(()=>{s.permission='error';if(s.captureStats) s.captureStats.motionPermission='error';});
    }catch{s.permission='error';}
    openCamera(s);
  });
}
async function openCamera(s){
  try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{
      facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1440},frameRate:{ideal:30}
    }});
    if(session!==s){stream.getTracks().forEach(t=>t.stop());return;}
    video.srcObject=s.stream=stream;
    const [cal]=await Promise.all([calibration(),video.play()]);
    if(session!==s) return;
    s.cal=cal;
    guide('Scan a room corner','Include where the wall meets the floor or ceiling. Walk a slow arc and return at a different height. Tap Build when you’re done.');
    if(!s.motion) $('sensor').textContent='Camera only · No scale';
    if(s.base){
      guide('Extend this scan','Begin at a previously scanned corner. Repeat several views before moving into the new area. A copy will be saved.');
      $('fillMode').value=s.base.fillMode||'wide';
      for(const key of ['high','ai']) $('options').querySelector('[name='+key+']').checked=!!s.base[key];
    }
    $('options').hidden=$('start').hidden=$('fillChoice').hidden=false;
    $('start').onclick=()=>start(s);
  }catch(error){
    if(session!==s) return;
    release(s);
    cameraFailure(s,error.name==='NotAllowedError'?'camera-denied':'camera-unavailable');
    guide('Camera unavailable',error.name==='NotAllowedError'?'Allow camera access for this site, then try again.':'Check that your camera is connected and available, then try again.');
  }
}
function canvas(w,h){
  const c=document.createElement('canvas');
  c.width=w;c.height=h;
  return c.getContext('2d',{willReadFrequently:true,alpha:false});
}
async function start(s){
  for(const key of ['high','ai']) s[key]=$('options').querySelector('[name='+key+']').checked;
  $('options').hidden=true;
  s.fillMode=$('fillMode').value;
  $('fillChoice').hidden=true;
  const W=video.videoWidth,H=video.videoHeight;
  if(!W||!H||!s.stream.active){
    release(s);$('start').hidden=true;
    cameraFailure(s,'camera-interrupted');
    guide('Camera interrupted','Close this screen and try recording again.');
    return;
  }
  s.angle=angle();
  const scale=Math.min(1,(s.high?1440:1024)/Math.max(W,H)),small=360/Math.max(W,H);
  s.width=Math.round(W*scale);s.height=Math.round(H*scale);
  Object.assign(s,{id:Date.now(),writes:Promise.resolve(),frameCount:0,clipCount:0,sampleCount:0,clips:[],offset:0,initial:0});
  if(s.base){
    const base=s.base;
    if(Math.abs((W/H)/(base.width/base.height)-1)>.035){
      release(s);$('start').hidden=true;
      guide('Match the original camera orientation','Use the same aspect ratio and lens as the earlier scan. Close and try again.');
      return;
    }
    $('start').hidden=true;guide('Preparing a copy','The original stays in Library.');
    try{
      const [last]=await store.photos(base,store.count(base)-1,store.count(base));
      if(session!==s) return;
      const copy=await (s.writes=store.forkRecording(base,s.id));
      if(session!==s) return;
      s.saved=copy;
      s.initial=s.frameCount=copy.frameCount;
      s.width=copy.width;s.height=copy.height;s.thumb=copy.thumb;
      s.clipCount=copy.clipCount;s.sampleCount=copy.sampleCount;
      s.offset=Math.max(last.t,copy.duration||0)+2;
      s.breaks=[...(copy.breaks||[]),copy.frameCount];
      s.clipStarts=[...(copy.clipStarts||[0]),copy.clipCount];
    }catch{
      release(s);guide('Could not copy this scan','Check available storage. The original is unchanged.');return;
    }
  }
  s.map=coverageMap($('directionMap'));
  $('coverageBox').hidden=false;
  s.full=canvas(s.width,s.height);
  const w=marks.width=Math.round(W*small/2)*2,h=marks.height=Math.round(H*small/2)*2;
  const preview=canvas(w,h),overlay=marks.getContext('2d');
  overlay.clearRect(0,0,w,h);
  marks.hidden=false;
  $('start').hidden=true;
  $('finish').hidden=$('strip').hidden=false;
  $('finish').disabled=true;
  $('finish').onclick=()=>finish(s);

  s.captureStats=captureStats(s.cal,video,s.permission,s.angle);
  try{s.tracker=tracker(s,w,h);}catch{s.captureStats.tracking.workerFailed=true;}
  try{

    const recorder=s.recorder=new MediaRecorder(s.stream,{videoBitsPerSecond:2800000});
    s.clip=new Promise(resolve=>{
      recorder.ondataavailable=e=>{if(e.data.size) s.clips.push(e.data);};
      recorder.onstop=()=>resolve();
      recorder.onerror=()=>resolve(null);
    });
    recorder.start(4000);
  }catch{s.clip=null;}
  s.start=performance.now();s.recording=true;
  s.timer=setInterval(()=>flush(s),4000);
  function tick(now,meta){
    if(session!==s||s.finishing) return;
    const t=(time(meta?.captureTime??meta?.presentationTime??now)-s.start)/1000;
    if(angle()!==s.angle||!s.stream.active||video.videoWidth!==W||video.videoHeight!==H){
      finish(s,'Camera orientation or resolution changed.');return;
    }
    if(video.requestVideoFrameCallback) s.callback=video.requestVideoFrameCallback(tick);
    else s.raf=requestAnimationFrame(tick);
    if(video.readyState<2||t<.1||t-(s.lastTick??0)<.027) return;
    s.lastTick=t;
    rate(s.captureStats.preview,t);
    preview.drawImage(video,0,0,w,h);
    const rgba=preview.getImageData(0,0,w,h).data, gray=new Uint8Array(w*h);
    for(let i=0;i<gray.length;i++) gray[i]=.299*rgba[4*i]+.587*rgba[4*i+1]+.114*rgba[4*i+2];
    if(t-(s.lastInspection||0)>.16){
      s.lastInspection=t;
      const q=inspect(gray,w,h,s.previous);
      const live=s.tracking?.status==='track' && t-s.tracking.t/1e9<.25;
      const dots=live?s.tracking.trackXY:q.points;
      overlay.clearRect(0,0,w,h);
      overlay.fillStyle='#81efced9';
      for(let i=0;i<dots.length;i+=2) overlay.fillRect(dots[i]-1,dots[i+1]-1,2,2);
      const n=s.frameCount-s.initial;
      $('captureReport').hidden=n>=6||t<10;
      $('sensor').textContent=(live?'Tracking':performance.now()-s.lastMotion<700?'Motion on':'Camera only')+' · '+clock(t);
      const blur=q.sharpness<.13 || q.sharpness<(s.peak||0)*.53;
      s.peak=Math.max(q.sharpness,(s.peak||0)*.97);
      const elapsed=n?t-s.lastPhoto:Infinity;
      const shift=live?trackedShift(s.tracking,s.lastTracks):null;
      const turning=s.turn && Math.abs(t-s.turn.t)<.15 && s.turn.speed>45;
      const rating=assess(q,live?s.tracking:null,blur,turning,!n);
      q.quality=rating.quality;
      q.direction=s.map.show(t,q,w);
      $('trackingLevel').textContent=(live?'Tracking':'Visual match')+' · '+rating.confidence;
      $('trackingLevel').dataset.level=rating.confidence;
      $('frameScore').textContent='Quality '+Math.round(100*q.quality)+'%';
      $('mapKey').textContent=(q.direction.visual?'Image shift':'Viewing direction')+' · Mint = repeated views';
      const warning=rating.exposure<.15?'Check lighting and exposure':turning?'Turn more slowly':n?photoCue(q,shift,elapsed,blur):q.detail<6?'Aim at more visible detail':blur?'Slow down for a sharper photo':null;
      const cue=t<1?'Hold still to start':q.detail<10?'Include trim or a floor edge':warning||(rating.confidence==='Low'?'Return to the last clear view':q.direction.repeated&&n>12?'Move higher or lower':n<16?'Move in a slow arc':'Return a little higher or lower');
      const fast=(shift??q.shift*2)>16||q.overlap<.48;
      const selected=t>=1&&!warning&&!s.encoding&&elapsed>(fast ? .36 : .76)&&(q.quality>=.48||elapsed>1.4);
      previewStats(s.captureStats,q,warning,t,selected,live);
      if(selected){
        s.lastTracks=live?s.tracking:null;
        savePhoto(s,t,q);
      }
      guide(cue,n+' photos · '+(n<6?'Capture at least 6':n<20?'Aim for 20 or more':'Build when ready'));
    }
    s.tracker?.frame(t,gray);
  }
  tick(s.start);
}
function savePhoto(s,t,q){
  const ctx=s.full;
  ctx.drawImage(video,0,0,s.width,s.height);
  const thumb=canvas(96,96*s.height/s.width);
  thumb.drawImage(ctx.canvas,0,0,thumb.canvas.width,thumb.canvas.height);
  s.encoding=new Promise(resolve=>ctx.canvas.toBlob(resolve,'image/jpeg',.95)).then(photo=>{
    s.encoding=null;
    if(!photo||session!==s) return;
    photoStats(s.captureStats.photos,{t,quality:q.quality,sharpness:q.sharpness,overlap:q.overlap});
    s.map.accept(q.direction);
    s.previous=q.pixels;
    s.frameCount++;
    s.lastPhoto=t;
    s.frames.push({photo,t,quality:q.quality,sharpness:q.sharpness,overlap:q.overlap});
    if(!s.thumb) s.thumb=thumb.canvas.toDataURL();
    $('strip').append(thumb.canvas);
    if($('strip').children.length>6) $('strip').firstChild.remove();
    $('finish').disabled=s.frameCount-s.initial<6;
  });
}
function clock(t){
  return Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
}
function flush(s,interruption){
  if(s.discard||s.storageError) return;
  const frames=s.frames.splice(0),samples=s.samples.splice(0),poses=s.poses.splice(0),clips=s.clips.splice(0);
  if(s.offset){
    for(const batch of [frames,samples,poses]) for(const r of batch) r.t+=s.offset;
    for(const pose of poses) pose.reset+=s.breaks.length*1000000;
  }
  s.clipCount+=clips.length;
  s.sampleCount+=samples.length;
  const {id,width,height,thumb,frameCount,clipCount,sampleCount}=s;
  const name=s.base?s.base.name+' · Extended':'Scan '+new Date(id).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',hour12:false});
  const scan={id,source:id,captureStats:structuredClone(s.captureStats),name,width,height,thumb,frameCount,clipCount,sampleCount,
    breaks:s.breaks,clipStarts:s.clipStarts,high:s.high,ai:s.ai,
    duration:s.offset+((s.end??performance.now())-s.start)/1000,focal35:s.cal.focal35,
    version:2,fillMode:s.fillMode,error:interruption||'Processing was interrupted. Rebuild from the saved photos.'};
  s.writes=s.writes.then(async()=>{
    if(s.discard||s.storageError) return;
    await store.checkpoint(scan,frames,samples,poses,clips);
    s.saved=scan;
  }).catch(()=>{
    s.storageError='Recording stopped because browser storage is full or unavailable.';
    if(!s.finishing&&!s.discard) finish(s);
  });
}
async function finish(s,interruption){
  if(session!==s||s.finishing) return;
  s.finishing=true;
  s.end=performance.now();
  s.captureStats.end=s.storageError?'storage':interruption?.includes('orientation')?'camera-change':interruption?'interrupted':'manual';
  release(s);
  $('captureReport').hidden=$('finish').hidden=$('strip').hidden=$('cancel').hidden=true;
  guide('Saving photos…','Keep this tab open.');
  await s.encoding;
  await Promise.race([s.clip,new Promise(r=>setTimeout(r,3000))]);
  if(session!==s) return;
  flush(s,interruption);
  await s.writes;
  if(session!==s) return;
  const scan=s.saved;
  if(!scan) return close(s,{unsaved:true,captureStats:s.captureStats,duration:(s.end-s.start)/1000,error:s.storageError});
  if(s.storageError&&scan.captureStats) scan.captureStats.end='storage';
  if(s.storageError || scan.frameCount<6){
    scan.error=s.storageError?s.storageError+' '+scan.frameCount+' photos were saved before the interruption.':
      (interruption?interruption+' ':'')+'Only '+scan.frameCount+' usable photos. Move slowly sideways with more textured surfaces in view.';
    return close(s,scan);
  }
  processScan(s,scan);
}
export function rebuild(scan){
  return new Promise(resolve=>processScan(begin(resolve),scan));
}
async function processScan(s,scan){
  const total=store.count(scan);
  const buildStats={high:!!scan.high,ai:!!scan.ai,release:version,environment:environment(),fillMode:scan.fillMode||'wide'};
  const stage=timer(buildStats);
  stage('Preparing photos');
  $('cancel').hidden=false;
  $('sensor').textContent=total+' photos';
  $('capture').classList.add('processing');
  $('previews').hidden=false;
  const count=Math.min(9,total);
  guide('Starting reconstruction','Keep this tab open. Processing runs on this device.');
  function complete(result){
    if(session!==s) return;
    stage();
    if(result.sections) buildStats.sections=result.sections;
    close(s,{...scan,buildStats,scene:result.scene,error:result.error});
  }
  s.abort=()=>complete({error:'Processing stopped. You can rebuild from the saved photos.'});
  function watchdog(){
    clearTimeout(s.timeout);
    s.timeout=setTimeout(()=>complete({error:'Processing stalled. Try rebuilding from the library.'}),180000);
  }
  watchdog();
  try{
    for(let i=0;i<count;i++){
      const k=Math.round(i*(total-1)/(count-1));
      const [frame]=await store.photos(scan,k,k+1);
      if(session!==s) return;
      const img=new Image();
      img.src=URL.createObjectURL(frame.photo);
      $('previews').append(img);
    }
    const worker=s.worker=new Worker(new URL('./worker.js?v=9',import.meta.url),{type:'module'});
    worker.onerror=()=>complete({error:'The reconstruction worker stopped. Check available memory and retry.'});
    worker.onmessage=({data})=>{
      if(!data.label) return complete(data);
      watchdog();
      const label=data.label.replace(/^\d+\/\d+ · /,'').replace(/ \d+\/\d+$/,'');
      if(buildStats.lastStage!==label) stage(label);
      buildStats.lastSection=data.label.match(/^(\d+\/\d+) · /)?.[1];
      buildStats.lastProgress=[data.done,data.total];
      // Preserve the last stage if the OS closes the tab. Never overwrite
      // the original when rebuilding as a copy.
      if(scan.source && scan.source===scan.id && performance.now()-(s.checkpoint??-Infinity)>4000){
        s.checkpoint=performance.now();
        store.save({...scan,buildStats:structuredClone(buildStats)}).catch(()=>{});
      }
      $('progress').hidden=false;
      $('progress').max=Math.max(1,data.total);
      $('progress').value=data.done;
      const active=Math.floor(count*data.done/Math.max(1,data.total))%count;
      for(const [i,img] of Array.from($('previews').children).entries()) img.classList.toggle('active',i===active);
      const step=data.total>1?' · '+Math.min(data.done+1,data.total)+' of '+data.total:'';
      guide(data.label+step,'Keep this tab open. This may take a few minutes.');
    };
    const {source,frameCount,frames,poses,width,height,focal35}=scan;
    s.run=crypto.randomUUID();
    s.source=source||scan.id;
    try{sessionStorage.setItem('parallax-depth-'+s.run,s.source);}catch{}
    worker.postMessage({frames,poses,width,height,focal35,source,frameCount,run:s.run,fillMode:scan.fillMode,high:scan.high,ai:scan.ai,breaks:scan.breaks});
  }catch{complete({error:'Reconstruction is unavailable. Reload and retry from the library.'});}
}
