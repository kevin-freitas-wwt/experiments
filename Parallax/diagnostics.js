// Only store measurements and fixed categories here. Never include device
// IDs, user agent strings, absolute timestamps, sensor vectors, camera
// poses, pixels, model arrays or raw exception text in the report.
export const release='Parallax 9';
export function environment(nav=navigator){
  const ua=nav.userAgent||'';
  const os=/Android/.test(ua)?'Android':/iPhone|iPad|iPod/.test(ua)||
    (/Macintosh/.test(ua)&&nav.maxTouchPoints>1)?'iOS':'other';
  const match=ua.match(/(EdgA|EdgiOS|Edg|CriOS|FxiOS|Firefox|Chrome|Version)\/(\d+)/);
  const browser=({Version:/Safari/.test(ua)?'Safari':'other',CriOS:'Chrome',FxiOS:'Firefox',
    Chrome:'Chrome',Firefox:'Firefox',EdgA:'Edge',Edg:'Edge',EdgiOS:'Edge'})[match?.[1]]||'other';
  return {os,browser,major:match?Number(match[2]):null};
}
export function observe(group,key,value){
  if(!Number.isFinite(value)) return;
  const stat=group[key]??={count:0,mean:0,min:value,max:value};
  stat.mean+=(value-stat.mean)/++stat.count;
  stat.min=Math.min(stat.min,value);
  stat.max=Math.max(stat.max,value);
}
export function rate(group,t){
  if(!Number.isFinite(t)) return;
  group.events=(group.events||0)+1;
  if(group.events===1) group.firstSec=t;
  else{
    const gap=(t-group.lastSec)*1000;
    if(gap<=0) group.outOfOrder=(group.outOfOrder||0)+1;
    if(gap>100) group.gapsOver100ms=(group.gapsOver100ms||0)+1;
    group.worstGapMs=Math.max(group.worstGapMs||0,gap);
    if(t>group.firstSec) group.hz=(group.events-1)/(t-group.firstSec);
  }
  group.lastSec=t;
}
export function motionStats(group,sample){
  rate(group,sample.t);
  const valid=v=>v?.length===3&&v.every(Number.isFinite);
  const a=sample.gravityIncluded,g=sample.rotation;
  if(valid(a)) observe(group,'accelIncludingGravityMps2',Math.hypot(...a));
  if(valid(g)) observe(group,'turnDegreesPerSec',Math.hypot(...g));
  if(valid(a)&&valid(g)) group.usable=(group.usable||0)+1;
}
export function poseStats(group,p){
  rate(group,p.t);
  observe(group,'connectedFeatures',p.connected);
  if(Number.isFinite(p.reset)) group.resets=Math.max(group.resets||0,p.reset);
}
export function photoStats(group,f){
  rate(group,f.t);
  observe(group,'sharpness',f.sharpness);
  observe(group,'overlapFraction',f.overlap);
  observe(group,'quality',f.quality);
}
export function captureStats(cal,video,permission,angle){
  const settings=video.srcObject?.getVideoTracks?.()[0]?.getSettings?.()||{};
  return {release,environment:environment(),motionPermission:permission,
    camera:{width:video.videoWidth,height:video.videoHeight,requestedFps:30,reportedFps:settings.frameRate,
      facing:['environment','user'].includes(settings.facingMode)?settings.facingMode:'unknown',
      angle,matchedProfile:cal.matched,gyroAxes:cal.gyroAxes,initialOffsetMs:cal.timeOffsetMs},
    preview:{},motion:{usable:0},tracking:{},poses:{},photos:{},checks:{},end:'interrupted'};
}
export function previewStats(stats,q,warning,t,selected,live){
  const checks=stats.checks;
  checks.total=(checks.total||0)+1;
  if(live) checks.tracking=(checks.tracking||0)+1;
  const reason=t<1?'starting':selected?'selected':!warning?'waiting':
    warning.startsWith('Turn')?'fastTurn':warning.startsWith('Aim')?'littleDetail':
    warning.startsWith('Slow')?'blur':warning.startsWith('Move')?'poorOverlap':'littleMovement';
  checks[reason]=(checks[reason]||0)+1;
  observe(checks,'detailPatches',q.detail);
  observe(checks,'sharpness',q.sharpness);
  observe(checks,'overlapFraction',q.overlap);
  let light=0,clipped=0,n=0;
  for(let i=0;i<q.pixels.length;i+=17){
    const v=q.pixels[i];
    light+=v;clipped+=+(v<6||v>249);n++;
  }
  observe(checks,'brightness0to255',light/n);
  observe(checks,'clippedFraction',clipped/n);
}
export function problem(message=''){
  for(const [pattern,reason] of [
    [/storage|quota/i,'storage'],[/stalled/i,'timeout'],[/processing stopped/i,'cancelled'],
    [/interrupted|orientation/i,'interrupted'],[/worker/i,'worker'],[/overlap/i,'matching'],
    [/too few shared/i,'section-alignment'],[/usable photos|six different/i,'too-few-photos'],
    [/depth|views with depth/i,'depth'],[/surfaces|surface cells/i,'mesh'],[/color/i,'texture'],
    [/tracked path/i,'tracking-fallback'],[/too few photos/i,'insufficient-tracking'],
    [/paths did not agree/i,'scale-disagreement']
  ]) if(pattern.test(message)) return reason;
  return 'unknown';
}

// Summarise a depth map without retaining depths or spatial coordinates.
export function coverage(maps){
  return maps.map(c=>{
    let n=0;
    for(let i=0;i<c.valid.length;i++) if(c.valid[i]>0) n++;
    return n;
  });
}
export function timer(stats){
  const start=performance.now();
  let last=start;
  stats.stageMs={};
  return label=>{
    const now=performance.now();
    if(stats.lastStage) stats.stageMs[stats.lastStage]=(stats.stageMs[stats.lastStage]||0)+now-last;
    stats.totalMs=now-start;
    last=now;
    if(label) stats.lastStage=label;
  };
}

// Older scans have no live instrumentation. Derive only what their saved
// records support, reading at most one batch of photos or samples at once.
async function legacy(scan,store){
  const motion={usable:0},poses={},photos={};
  if(scan.version===2){
    for await(const batch of store.readings(scan,'motion')) for(const s of batch) motionStats(motion,s);
    for await(const batch of store.readings(scan,'poses')) for(const p of batch) poseStats(poses,p);
    for(let i=0;i<store.count(scan);i+=8){
      const batch=await store.photos(scan,i,Math.min(i+8,store.count(scan)));
      for(const f of batch) photoStats(photos,f);
    }
  }
  return {derivedFromSavedData:true,motion,poses,photos};
}
export async function diagnosticFile(scan,store){
  const {scene:s}=scan;
  let capture=scan.captureStats;
  if(!capture){
    try{capture=await legacy(scan,store);}
    catch{capture={sourceRecordsUnavailable:true};}
  }
  const report={
    schema:'parallax-diagnostics/1',exportedBy:release,
    status:scan.snapshot?'capture-snapshot':scan.error?problem(scan.error):s?.joined<s?.sections?'partial':'complete',
    capture:{...capture,durationSec:scan.duration,photoWidth:scan.width,photoHeight:scan.height,
      focal35mm:scan.focal35,photoCount:scan.frameCount??store.count(scan),motionEvents:scan.sampleCount??scan.samples?.length},
    build:scan.buildStats??null,
    model:s?{high:s.high,aiSamples:s.aiSamples,aiFailed:s.aiFailed,edited:s.edited,parts:s.parts,registered:s.registered,trackedPhotos:s.trackedPhotos,sections:s.sections,joined:s.joined,
      pairs:s.pairs,landmarks:s.landmarks,depthMaps:s.views,fillMode:s.fillMode,wallSamples:s.wallSamples,
      interpolated:s.interpolated,filledVoxels:s.filledVoxels,planes:s.planes,
      vertices:s.xyz.length/3,triangles:s.faces.length/3,
      beforeComponentFilter:s.beforeComponentFilter,beforeTexture:s.beforeTexture,
      scale:s.meters?'estimated':problem(s.reason),scaleViews:s.scaleViews,relativeScaleSpread:s.spread}:null
  };
  const json=JSON.stringify(report,(_,v)=>typeof v==='number'?Math.round(v*10000)/10000:v,2);
  return new Blob([json],{type:'application/json'});
}
