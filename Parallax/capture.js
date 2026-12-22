import {angle,calibration,tracker,inspect,trackedShift,photoCue} from './tracker.js';
import * as store from './storage.js?v=2';
const $=id=>document.getElementById(id);
const video=$('camera'),marks=$('markers'),limit=36,seconds=60;
let session;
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
    if(!s.recording) $('sensor').textContent='Motion on';
  }
  if(!s.recording) return;
  s.samples.push(sample);
  s.tracker?.motion(sample);
}
function release(s){
  if(s.callback!=null) video.cancelVideoFrameCallback?.(s.callback);
  cancelAnimationFrame(s.raf);
  clearTimeout(s.timer);
  s.tracker?.stop();
  window.removeEventListener('devicemotion',motion);
  if(s.recorder?.state==='recording') s.recorder.stop();
  s.stream?.getTracks().forEach(track=>track.stop());
  video.srcObject=null;
  marks.hidden=true;
}
function close(s,result){
  if(session!==s) return;
  session=null;
  for(const img of $('previews').children) URL.revokeObjectURL(img.src);
  $('previews').replaceChildren();
  $('previews').hidden=true;
  $('capture').classList.remove('processing');
  s.worker?.terminate();
  clearTimeout(s.timeout);
  $('capture').hidden=true;
  $('home').hidden=false;
  s.resolve(result);
}
function cancel(){
  const s=session;
  if(!s) return;
  if(s.abort){s.abort();return;}
  release(s);
  close(s,null);
}
$('cancel').onclick=cancel;
window.addEventListener('pagehide',cancel);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden && session?.stream?.active){
    if(session.recording && session.frames.length) finish(session,'Recording interrupted.');
    else cancel();
  }
});
function begin(resolve){
  const s=session={resolve,frames:[],samples:[],poses:[],start:performance.now()};
  $('home').hidden=true;
  $('capture').hidden=false;
  $('progress').hidden=$('start').hidden=$('finish').hidden=$('strip').hidden=true;
  $('strip').replaceChildren();
  $('cancel').hidden=false;
  $('sensor').textContent='Camera only';
  return s;
}
export function capture(){
  return new Promise(resolve=>{
    const s=begin(resolve);
    guide('Opening camera…','Allow camera and motion access when prompted.');
    if(!navigator.mediaDevices?.getUserMedia){
      guide('Camera unavailable','Use HTTPS or localhost in a browser with camera access.');
      return;
    }
    try{
      const permission=window.DeviceMotionEvent?.requestPermission?.() ?? 'granted';
      Promise.resolve(permission).then(status=>{
        if(session===s && status==='granted') window.addEventListener('devicemotion',motion);
      }).catch(()=>{});
    }catch{}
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
    guide('Scan a room corner','Include where the wall meets the floor or ceiling. Walk a slow arc and return at a different height. Aim for 20–36 photos.');
    if(!s.motion) $('sensor').textContent='Camera only · No scale';
    $('start').hidden=false;
    $('start').onclick=()=>start(s);
  }catch(error){
    if(session!==s) return;
    release(s);
    guide('Camera unavailable',error.name==='NotAllowedError'?'Allow camera access for this site, then try again.':'Check that your camera is connected and available, then try again.');
  }
}
function canvas(w,h){
  const c=document.createElement('canvas');
  c.width=w;c.height=h;
  return c.getContext('2d',{willReadFrequently:true,alpha:false});
}
function start(s){
  const W=video.videoWidth,H=video.videoHeight;
  if(!W||!H||!s.stream.active){
    release(s);$('start').hidden=true;
    guide('Camera interrupted','Close this screen and try recording again.');
    return;
  }
  s.angle=angle();
  const scale=Math.min(1,1024/Math.max(W,H)),small=360/Math.max(W,H);
  s.width=Math.round(W*scale);s.height=Math.round(H*scale);
  s.full=canvas(s.width,s.height);
  const w=marks.width=Math.round(W*small/2)*2,h=marks.height=Math.round(H*small/2)*2;
  const preview=canvas(w,h),overlay=marks.getContext('2d');
  overlay.clearRect(0,0,w,h);
  marks.hidden=false;
  $('start').hidden=true;
  $('finish').hidden=$('strip').hidden=false;
  $('finish').disabled=true;
  $('finish').onclick=()=>finish(s);
  try{s.tracker=tracker(s,w,h);}catch{}
  try{
    const chunks=[];
    const recorder=s.recorder=new MediaRecorder(s.stream,{videoBitsPerSecond:2800000});
    s.clip=new Promise(resolve=>{
      recorder.ondataavailable=e=>{if(e.data.size) chunks.push(e.data);};
      recorder.onstop=()=>resolve(chunks.length?new Blob(chunks,{type:chunks[0].type}):null);
      recorder.onerror=()=>resolve(null);
    });
    recorder.start();
  }catch{s.clip=null;}
  s.start=performance.now();s.recording=true;
  s.timer=setTimeout(()=>finish(s),seconds*1000);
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
      const n=s.frames.length;
      $('sensor').textContent=(live?'Tracking':s.motion?'Motion on':'Camera only')+' · '+Math.ceil(seconds-t)+'s';
      const blur=q.sharpness<.13 || q.sharpness<(s.peak||0)*.53;
      s.peak=Math.max(q.sharpness,(s.peak||0)*.97);
      const elapsed=n?t-s.frames.at(-1).t:Infinity;
      const shift=live?trackedShift(s.tracking,s.lastTracks):null;
      const warning=n?photoCue(q,shift,elapsed,blur):q.detail<6?'Aim at more visible detail':blur?'Slow down for a sharper photo':null;
      const cue=t<1?'Hold still to start':q.detail<10?'Include trim or a floor edge':warning||(n<16?'Move in a slow arc':'Return a little higher or lower');
      const fast=(shift??q.shift*2)>16||q.overlap<.48;
      if(t>=1&&!warning&&!s.encoding&&elapsed>(fast ? .36 : .76)){
        s.lastTracks=live?s.tracking:null;
        savePhoto(s,t,q);
      }
      guide(cue,n+' / '+limit+' photos · '+(n<20?'Aim for 20 or more':'Ready to build'));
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
    s.previous=q.pixels;
    s.frames.push({photo,t,sharpness:q.sharpness,overlap:q.overlap});
    if(!s.thumb) s.thumb=thumb.canvas.toDataURL();
    $('strip').append(thumb.canvas);
    if($('strip').children.length>6) $('strip').firstChild.remove();
    $('finish').disabled=s.frames.length<6;
    if(s.frames.length>=limit) finish(s);
  });
}
async function finish(s,interruption){
  if(session!==s||s.finishing) return;
  s.finishing=true;
  clearTimeout(s.timer);
  const duration=(performance.now()-s.start)/1000;
  release(s);
  $('finish').hidden=$('strip').hidden=$('cancel').hidden=true;
  guide('Saving photos…','Keep this tab open.');
  await s.encoding;
  const clip=await Promise.race([s.clip,new Promise(r=>setTimeout(()=>r(null),3000))]);
  if(session!==s) return;
  const {frames,width,height,thumb,samples,poses}=s,id=Date.now();
  const name='Scan '+new Date(id).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',hour12:false});
  const scan={id,name,width,height,frames,samples,poses,thumb,clip,duration,focal35:s.cal.focal35,
    version:2,error:interruption||'Processing was interrupted. Rebuild from the saved photos.'};
  try{await store.save(scan);}catch{}
  if(session!==s) return;
  if(frames.length<6){
    scan.error=(interruption?interruption+' ':'')+'Only '+frames.length+' usable photos. Move slowly sideways with more textured surfaces in view.';
    return close(s,scan);
  }
  processScan(s,scan);
}
export function rebuild(scan){
  return new Promise(resolve=>processScan(begin(resolve),scan));
}
function processScan(s,scan){
  $('cancel').hidden=false;
  $('sensor').textContent=scan.frames.length+' photos';
  $('capture').classList.add('processing');
  $('previews').hidden=false;
  const count=Math.min(9,scan.frames.length);
  for(let i=0;i<count;i++){
    const img=new Image();
    img.src=URL.createObjectURL(scan.frames[Math.round(i*(scan.frames.length-1)/(count-1))].photo);
    $('previews').append(img);
  }
  guide('Starting reconstruction','Keep this tab open. Processing runs on this device.');
  function complete(result){
    if(session!==s) return;
    close(s,{...scan,scene:result.scene,error:result.error});
  }
  s.abort=()=>complete({error:'Processing stopped. You can rebuild from the saved photos.'});
  function watchdog(){
    clearTimeout(s.timeout);
    s.timeout=setTimeout(()=>complete({error:'Processing stalled. Try rebuilding from the library.'}),180000);
  }
  watchdog();
  try{
    const worker=s.worker=new Worker(new URL('./worker.js?v=3',import.meta.url),{type:'module'});
    worker.onerror=()=>complete({error:'The reconstruction worker stopped. Check available memory and retry.'});
    worker.onmessage=({data})=>{
      if(!data.label) return complete(data);
      watchdog();
      $('progress').hidden=false;
      $('progress').max=Math.max(1,data.total);
      $('progress').value=data.done;
      const active=Math.floor(count*data.done/Math.max(1,data.total))%count;
      for(const [i,img] of Array.from($('previews').children).entries()) img.classList.toggle('active',i===active);
      const step=data.total>1?' · '+Math.min(data.done+1,data.total)+' of '+data.total:'';
      guide(data.label+step,'Keep this tab open. This may take a few minutes.');
    };
    const {frames,poses,width,height,focal35}=scan;
    worker.postMessage({frames,poses,width,height,focal35});
  }catch{complete({error:'Reconstruction is unavailable. Reload and retry from the library.'});}
}
