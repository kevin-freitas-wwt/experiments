import {rate,poseStats,observe} from './diagnostics.js?v=9';
import {IMU_DEFAULT,defaultCalibration,detectDevice,intrinsics} from './vendor/profiles.js';

const rad=Math.PI/180;
export const angle=()=>screen.orientation?.angle ?? window.orientation ?? 0;
export async function calibration(){
  const device=await detectDevice();
  return {...defaultCalibration(device),matched:device.matched};
}

// Some browsers dispatch a burst of IMU events with a single timestamp.
// Keep distinct timestamps intact. For a burst, use the sensor cadence,
// anchored at the newest event, without stretching across a long pause.
// Never alter the raw samples saved to the recording.
export function motionTimes(batch,previous){
  const times=batch.map(s=>s.t);
  if(times.every((t,i)=>t>(i?times[i-1]:previous))) return times;
  const end=Math.max(...times);
  if(end<=previous) return [];
  const interval=batch.at(-1).interval;
  const nominal=interval>=.002&&interval<=.1?interval:1/60;
  const step=Math.min(nominal,(end-Math.max(0,previous))/batch.length);
  if(!(step>1e-8)) return [];
  return times.map((_,i)=>end-step*(times.length-1-i));
}

// The tracker consumes every available frame, independently of which
// full-resolution photos are retained. Keep both clocks in nanoseconds
// relative to the same scan start, including pre-roll for gravity.
export function tracker(s,w,h){
  const worker=new Worker(new URL('./vendor/tracking.worker.js',import.meta.url),{type:'module'});
  const {cal,captureStats:stats}=s;
  const tracking=stats?.tracking;
  let ready=false,started=false,sign,offset=cal.timeOffsetMs;
  let lastFrame=-Infinity,lastMotion=-Infinity;
  const pending=[],batch=[];
  // The estimator timestamps frames on the IMU clock. Remember each
  // exposure on the original video clock even as the offset adapts.
  const exposures=new Map();
  const send=msg=>worker.postMessage(msg);
  const flush=()=>{
    if(!started||!pending.length) return;
    const samples=new Float64Array(pending);
    pending.length=0;
    worker.postMessage({type:'imu',samples:samples.buffer},[samples.buffer]);
  };
  const disable=()=>{if(tracking) tracking.workerFailed=true;s.tracking=null;worker.terminate();s.tracker=null;};
  worker.onerror=disable;
  worker.onmessage=({data:m})=>{
    if(m.type==='ready') ready=true;
    if(m.type==='started'){started=true;flush();}
    if(m.type==='error') disable();
    if(m.type!=='result') return;
    const exposure=exposures.get(m.t)??(m.t/1e9-offset/1000);
    s.tracking=m;
    if(tracking){
      rate(tracking,exposure);
      if(m.loopClosed) tracking.loopsClosed=(tracking.loopsClosed||0)+1;
      observe(tracking,'processingMs',m.ms);
      observe(tracking,'syncCorrelation',m.sync?.correlation);
      tracking.offsetMs=offset;
    }
    if(m.status==='track'){
      s.poses.push({t:exposure,orientation:Array.from(m.camera.slice(0,4)),position:Array.from(m.camera.slice(4,7)),connected:m.connected,reset:m.resets});
      if(stats) poseStats(stats.poses,s.poses.at(-1));
    }
    if(m.sync?.correlation>.94 && m.sync.intervals>220 && m.sync.rateRadS>.15){
      offset=Math.max(-95,Math.min(30,offset+Math.max(-2,Math.min(2,m.sync.offsetMs))));
    }
  };
  send({type:'init',threads:false});
  function accept(sample,t){
    const {rotation:r,gravityIncluded:g}=sample;
    const a=s.angle*rad;
    if(sign===undefined){
      if(!ready||Math.abs(Math.hypot(...g)-9.81)>2) return;
      const up=g[0]*Math.sin(a)+g[1]*Math.cos(a);
      sign=Math.sign(Math.abs(up)>2?up:g[2])||1;
      const rig={width:w,height:h,...intrinsics(w,h,cal.focal35),...IMU_DEFAULT,
        imuFromCamera:[0,Math.cos(a/2),-Math.sin(a/2),0,...cal.cameraOffset],
        distortion:[0,0,0,0],imuRateHz:Math.max(20,Math.round(1/(sample.interval||.01667))),frameRateHz:30};
      if(tracking) Object.assign(tracking,{accelSign:sign,configuredImuHz:rig.imuRateHz});
      send({type:'start',rig,loops:true,watchdog:{enabled:true,stillStart:false,stillHold:true}});
    }
    lastMotion=t;
    const gyro=cal.gyroAxes==='w3c'?[r[1],r[2],r[0]]:r;
    pending.push(Math.round(t*1e9),...gyro.map(v=>v*rad),...g.map(v=>v*sign));
    if(tracking) tracking.imuQueued=(tracking.imuQueued||0)+1;
  }
  return {
    motion(sample){
      if(!sample.gravityIncluded?.every(Number.isFinite)||!sample.rotation?.every(Number.isFinite)) return;
      if(batch.length>=256) batch.shift();
      batch.push(sample);
    },
    frame(seconds,gray){
      const times=motionTimes(batch,lastMotion);
      for(let i=0;i<times.length;i++){
        if(tracking&&times[i]!==batch[i].t) tracking.retimed=(tracking.retimed||0)+1;
        accept(batch[i],times[i]);
      }
      if(times.length) batch.length=0;
      flush();
      const t=Math.round((seconds+offset/1000)*1e9);
      if(!started||t<=lastFrame||seconds-lastMotion>.18) return;
      if(tracking) tracking.framesSent=(tracking.framesSent||0)+1;
      lastFrame=t;
      exposures.set(t,seconds);
      if(exposures.size>120) exposures.delete(exposures.keys().next().value);
      worker.postMessage({type:'frame',t,gray:gray.buffer,width:w,height:h},[gray.buffer]);
    },
    stop:()=>worker.terminate()
  };
}

// A small grid of textured patches checks overlap against the previous
// accepted photo even on devices that supply no motion events.
export function inspect(gray,w,h,previous){
  let energy=0,contrast=0;
  const pixels=new Uint8Array((w>>1)*(h>>1)),W=w>>1,H=h>>1;
  for(let y=0;y<H;y++) for(let x=0;x<W;x++){
    const p=y*2*w+x*2;
    pixels[y*W+x]=(gray[p]+gray[p+1]+gray[p+w]+gray[p+w+1])/4;
    if(x&&y){
      energy+=Math.abs(4*gray[p]-gray[p+w]-gray[p-w]-gray[p-1]-gray[p+1]);
      contrast+=Math.abs(gray[p]-gray[p-2])+Math.abs(gray[p]-gray[p-w*2]);
    }
  }
  const points=[],motion=[],horizontal=[],offsets=[];
  for(let j=-2;j<=2;j++) for(let i=-2;i<=2;i++) offsets.push(j*W+i);
  let tried=0;
  for(let y=6;y<H-6;y+=11) for(let x=6;x<W-6;x+=11){
    const p=y*W+x;
    let variance=0;
    for(const k of offsets) variance+=Math.abs(pixels[p+k]-pixels[p]);
    if(variance<245) continue;
    tried++;
    let dx=0,dy=0,best=Infinity;
    if(previous){
      for(let v=Math.max(-11,3-y);v<=Math.min(11,H-4-y);v++)
        for(let u=Math.max(-14,3-x);u<=Math.min(14,W-4-x);u++){
          const q=p+v*W+u;
          let sum=0;
          for(let j=0;j<25&&sum<best;j++){
            const k=offsets[j];
            sum+=Math.abs(pixels[p+k]-previous[q+k]);
          }
          if(sum<best){best=sum;dx=u;dy=v;}
        }
      if(best>Math.min(480,variance*.75)) continue;
    }
    points.push(2*x,2*y);
    motion.push(Math.hypot(dx,dy));horizontal.push(dx);
  }
  motion.sort((a,b)=>a-b);
  return {pixels,points,dx:horizontal.sort((a,b)=>a-b)[horizontal.length>>1]||0,shift:motion[motion.length>>1]||0,overlap:motion.length/Math.max(1,tried),
    detail:tried,sharpness:energy/Math.max(1,contrast)};
}

// Use persistent feature IDs when available. A local patch search by itself
// loses correspondence if a phone sweeps farther than its search window.
export function trackedShift(tracking,previous){
  if(!tracking||!previous) return null;
  const old=new Map();
  previous.trackIds.forEach((id,i)=>old.set(id,i));
  const delta=[];
  tracking.trackIds.forEach((id,i)=>{
    const j=old.get(id);
    if(j===undefined) return;
    delta.push(Math.hypot(tracking.trackXY[2*i]-previous.trackXY[2*j],
      tracking.trackXY[2*i+1]-previous.trackXY[2*j+1]));
  });
  if(delta.length<8) return null;
  return delta.sort((a,b)=>a-b)[delta.length>>1];
}
export function photoCue(q,shift,elapsed,blur){
  if(q.detail<6) return 'Aim at more visible detail';
  if(blur) return 'Slow down for a sharper photo';
  if(shift==null && q.overlap<.16){
    // Don't lock the entire capture to an interrupted or lost first view.
    return elapsed>2.1?null:'Move back toward the last view';
  }
  const motion=shift??(2*q.shift);
  if(motion<5) return 'Step sideways a little';
  return null;
}
