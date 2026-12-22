const $=id=>document.getElementById(id);
const video=$('camera'), duration=4.8;
let session;
function guide(title,detail){
  $('prompt').textContent=title;
  $('instruction').textContent=detail;
}
function motion(event){
  const s=session;
  const a=event.acceleration, g=event.accelerationIncludingGravity, rate=event.rotationRate;
  const angle=screen.orientation?.angle ?? window.orientation ?? 0;
  const axis=angle%180?'y':'x', turnAxis=angle%180?'beta':'gamma';
  const x=a?.[axis]??null, turn=rate?.[turnAxis]??null;
  if(Number.isFinite(x) && !s?.motion){
    s.motion=true;
    $('sensor').textContent='Motion on';
  }
  if(!s?.start) return;
  const vector=v=>v?[v.x,v.y,v.z]:null;
  s.samples.push({t:(performance.now()-s.start)/1000,x,turn,angle,
    acceleration:vector(a),gravityIncluded:vector(g),rotation:rate?[rate.alpha,rate.beta,rate.gamma]:null});
}
function release(s){
  cancelAnimationFrame(s.raf);
  window.removeEventListener('devicemotion',motion);
  if(s.recorder?.state==='recording') s.recorder.stop();
  s.stream?.getTracks().forEach(track=>track.stop());
  video.srcObject=null;
}
function cancel(){
  if(!session) return;
  const s=session;
  session=null;
  release(s);
  s.worker?.terminate();
  $('capture').hidden=true;
  $('home').hidden=false;
  s.resolve(null);
}
$('cancel').onclick=cancel;
window.addEventListener('pagehide',cancel);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden && session?.stream?.active) cancel();
});
export function capture(){
  return new Promise(resolve=>{
    const s=session={resolve,frames:[],samples:[],duration};
    $('home').hidden=true;
    $('capture').hidden=false;
    $('progress').hidden=$('start').hidden=true;
    $('cancel').hidden=false;
    $('sensor').textContent='Camera only';
    guide('Opening camera…','Allow camera and motion access when prompted.');
    if(!navigator.mediaDevices?.getUserMedia){
      guide('Camera unavailable','Use HTTPS or localhost in a browser with camera access.');
      return;
    }
    const sensor=window.DeviceMotionEvent;
    // Both prompts originate in the user gesture, including on iOS.
    try{
      const permission=sensor?.requestPermission?.() ?? 'granted';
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
      facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:960},frameRate:{ideal:24}
    }});
    if(session!==s){stream.getTracks().forEach(t=>t.stop());return;}
    video.srcObject=s.stream=stream;
    await video.play();
    if(session!==s) return;
    guide('Frame a room corner','Start still. When prompted, slide your phone 30–50 cm to the right without turning it, then hold still again.');
    if(!s.motion) $('sensor').textContent='Camera only · No scale';
    $('start').hidden=false;
    $('start').onclick=()=>start(s);
  }catch(error){
    if(session!==s) return;
    release(s);
    guide('Camera unavailable',error.name==='NotAllowedError'?'Allow camera access for this site, then try again.':'Check that your camera is connected and available, then try again.');
  }
}
function start(s){
  if(!video.videoWidth || !video.videoHeight || !s.stream.active){
    release(s);
    $('start').hidden=true;
    guide('Camera interrupted','Close this screen and try recording again.');
    return;
  }
  const scale=320/Math.max(video.videoWidth,video.videoHeight);
  const canvas=document.createElement('canvas');
  s.width=canvas.width=Math.round(video.videoWidth*scale);
  s.height=canvas.height=Math.round(video.videoHeight*scale);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  $('start').hidden=true;
  $('progress').hidden=false;
  $('progress').value=0;
  // Keep sampled frames even when MediaRecorder isn't supported.
  try{
    const chunks=[];
    const recorder=s.recorder=new MediaRecorder(s.stream,{videoBitsPerSecond:2500000});
    s.clip=new Promise(resolve=>{
      recorder.ondataavailable=e=>{if(e.data.size) chunks.push(e.data);};
      recorder.onstop=()=>resolve(chunks.length?new Blob(chunks,{type:chunks[0].type}):null);
      recorder.onerror=()=>resolve(null);
    });
    recorder.start();
  }catch{s.clip=null;}
  s.start=performance.now();
  function tick(){
    if(s!==session) return;
    const t=(performance.now()-s.start)/1000;
    if(t>=duration){finish(s);return;}
    $('progress').value=t;
    const phase=t<1.2?0:t<3.6?1:2;
    if(s.phase!==phase){
      s.phase=phase;
      guide(['Hold still','Slide right →','Hold still'][phase],
        ['Keep the phone level.','Move smoothly and keep facing forward.','Stay here until the scan finishes.'][phase]);
    }
    if(video.readyState>=2 && (!s.frames.length || t-s.frames.at(-1).t>.19)){
      ctx.drawImage(video,0,0,s.width,s.height);
      const pixels=ctx.getImageData(0,0,s.width,s.height).data;
      let sharpness=0;
      for(let i=5;i<pixels.length;i+=16) sharpness+=Math.abs(pixels[i]-pixels[i-4]);
      s.frames.push({t,pixels,sharpness});
      if(!s.thumb) s.thumb=canvas.toDataURL('image/jpeg',.8);
    }
    s.raf=requestAnimationFrame(tick);
  }
  tick();
}
async function finish(s){
  s.start=null;
  release(s);
  $('sensor').textContent='Processing';
  $('progress').hidden=true;
  $('cancel').hidden=true;
  guide('Building surface…','Matching details and estimating depth on this device.');
  const {width,height,frames,samples,duration,thumb}=s;
  const data={width,height,frames,samples,duration};
  const result=await new Promise(resolve=>{
    const failed=()=>resolve({error:'The 3D processor could not start. Reload the page and try again.'});
    try{
      s.worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
      const timeout=setTimeout(failed,30000);
      s.worker.onmessage=e=>{clearTimeout(timeout);resolve(e.data);};
      s.worker.onerror=failed;
      s.worker.postMessage(data);
    }catch{failed();}
  });
  s.worker?.terminate();
  const clip=await Promise.race([s.clip,new Promise(r=>setTimeout(()=>r(null),2000))]);
  if(session!==s) return;
  session=null;
  $('capture').hidden=true;
  $('home').hidden=false;
  s.resolve({id:Date.now(),...data,...result,thumb,clip});
}
