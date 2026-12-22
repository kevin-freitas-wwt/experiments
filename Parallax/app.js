import {drawPlan,limits} from './room.js?v=9';
import {contributions,photoInfo} from './photos.js?v=9';
import {diagnosticFile} from './diagnostics.js?v=9';
import {modelFile,sources} from './export.js?v=9';
import {createViewer} from './viewer.js?v=10';
import {sample} from './sample.js';
import {distance} from './geometry.js';
import {capture,rebuild,captureSnapshot} from './capture.js?v=9';
import * as store from './storage.js?v=9';

const $=id=>document.getElementById(id);
const dialog=$('dialog'), body=$('body');
let current,viewer,measuring=false,points=false,timer;
const videoURLs=[];
const demo={name:'Living room',scene:sample()};
function notify(text){
  clearTimeout(timer);
  $('toast').textContent=text;
  $('toast').hidden=false;
  timer=setTimeout(()=>$('toast').hidden=true,4300);
}
function modal(title,html=''){
  $('dialogTitle').textContent=title;
  body.innerHTML=html;
  if(!dialog.open) dialog.showModal();
}
$('close').onclick=()=>dialog.close();
dialog.onclose=()=>{
  releaseDownload();
  for(const url of videoURLs.splice(0)) URL.revokeObjectURL(url);
  body.replaceChildren();
};
$('help').onclick=()=>modal('How to scan',`
  <p><strong>1 · Choose a corner.</strong> Use a well-lit, still scene with detail at several distances. Allow camera and motion access and hold the phone upright.</p>
  <p><strong>2 · Walk a shallow arc.</strong> Keep floor seams, trim or corners in view to locate plain walls. Move slowly enough that the mint dots stay on visible details. The strip shows the most recent photos. Return at a slightly different height to fill gaps.</p>
  <p><strong>3 · Build.</strong> Aim for at least 20 photos. Continue as long as you need, then tap Build 3D scan. Keep this tab visible and leave room in browser storage. Interrupted builds can be retried in Library.</p>
  <p><strong>4 · Explore.</strong> Drag to orbit around the surface at the center of the view, pinch to zoom, twist two fingers to roll, or move them together to pan. On a computer, hold Shift and drag sideways to roll. Reset restores the starting angle. The ruler estimates the distance between two taps when photo and motion tracking agree.</p>
  <p><strong>5 · Inspect photos.</strong> In Photos, tap a camera dot or move the slider. The mint outline shows where the camera looked. The triangle marks the top of the photo. Mint surfaces got their color from this photo. Depth means the app estimated distances for this view. Stereo means it helped estimate distances in other views. Tap the thumbnail to enlarge it.</p>
  <p>Tap the camera icon in Photos to move into that view. Reset returns to the path. Use Scene tools beside the ruler to walk through a model, inspect confidence, slice the scene, trim a copy or view a floor plan.</p>
  <p>During capture the grid estimates viewing directions. White marks the current view and mint marks repeat coverage. Quality considers exposure, sharpness, detail and overlap. A low match calls for a slower return to visible detail.</p>
  <p>High quality increases detail and memory use. Optional AI depth downloads a model and runs locally. Inferred surfaces may be wrong. To add photos open Library → ⓘ → Resume scanning, then revisit a previously captured corner.</p>
  <p>“Motion on” means the phone is sending sensor readings. “Tracking” means the camera and sensors are working together to estimate your position. “Camera only” can still produce a model without scale.</p>
  <p>Gap filling estimates missing areas between surfaces. Choose Balanced for smaller gaps or Off to keep only the original wall recovery. Export downloads the current model or source recording. Hidden surfaces and reflections may leave gaps. Verify important measurements independently.</p>
  <p>To troubleshoot a scan, choose Export → Diagnostics. The JSON report includes device and scan statistics without photos, video, model geometry or raw sensor readings. Attach it to a chat to share it.</p>
  <p>Recordings and motion data stay in this browser. Clearing site data or running out of browser storage can remove scans.</p>`);
function hint(marks=[]){
  $('hint').classList.toggle('active',measuring);
  if(!measuring){
    $('hint').textContent=matchMedia('(pointer: coarse)').matches?'Drag to orbit  ·  Pinch to zoom  ·  Twist to roll':'Drag to orbit  ·  Scroll to zoom  ·  Shift-drag to roll';
  } else if(marks.length<2){
    $('hint').textContent=marks.length?'Tap the end point':'Tap a point on the surface';
  } else {
    const meters=distance(...marks)*current.scene.meters;
    $('hint').textContent=(current.id?'Estimate ≈ '+meters.toFixed(1):meters.toFixed(2))+' m  ·  Tap to restart';
  }
}
function measure(active){
  if(active&&!current.scene.meters){
    modal('Scale unavailable','<p></p><p>Allow motion access, start still, then move smoothly around the subject while keeping details in view.</p>');
    body.firstChild.textContent=current.scene.reason;
    return;
  }
  measuring=active;
  $('measure').setAttribute('aria-pressed',active);
  $('scene').style.cursor=active?'crosshair':'';
  viewer.measure(active);
}
let review,photoURL,previewTimer;
const preview=$('preview').querySelector('img');
function clearPreview(){
  clearTimeout(previewTimer);
  preview.removeAttribute('src');
  if(photoURL) URL.revokeObjectURL(photoURL);
  photoURL=null;
  $('preview').disabled=true;
}
function selectPhoto(index){
  const {texture,describe,total}=review;
  review.index=index;
  const camera=current.scene.alignment?.cameras.find(c=>c.index===index);
  $('fly').hidden=!camera;
  $('fly').onclick=()=>viewer.enter(camera);
  $('photoNumber').textContent='Photo '+(index+1)+' of '+total;
  $('photoIndex').value=index+1;
  $('previous').disabled=index===0;
  $('next').disabled=index===total-1;
  $('usage').textContent=describe(index,texture?.counts.get(index));
  viewer.photo(index,texture);
  clearPreview();
  preview.alt='';
  const selection=review;
  // Avoid decoding a backlog of full-resolution images during a scrub.
  previewTimer=setTimeout(async()=>{
    try{
      const [frame]=await store.photos(current,index,index+1);
      if(selection!==review||index!==review.index) return;
      preview.src=photoURL=URL.createObjectURL(frame.photo);
      $('preview').disabled=false;
    }catch{
      if(selection===review&&index===review.index) preview.alt='Unavailable';
    }
  },70);
}
$('preview').onclick=()=>{
  modal($('photoNumber').textContent);
  const img=new Image();
  img.src=photoURL;
  img.alt='Original photo '+(review.index+1);
  img.className='enlarged';
  const caption=document.createElement('p');
  caption.textContent=$('usage').textContent;
  body.append(img,caption);
};
$('legacy').onclick=()=>details(current.id);
$('previous').onclick=()=>selectPhoto(review.index-1);
$('next').onclick=()=>selectPhoto(review.index+1);
$('photoIndex').oninput=e=>selectPhoto(e.target.valueAsNumber-1);

function mode(value,photos=false){
  const {scene,id}=current,total=store.count(current);
  if(photos&&(!total||current.version!==2)){
    return modal('No source photos','<p>Record a scan or open a photo scan in Library to see its camera positions and source photos.</p>');
  }
  if(photos&&measuring) measure(false);
  points=value;
  $('home').classList.toggle('reviewing',photos);
  $('photoPanel').hidden=!photos;
  $('surface').setAttribute('aria-pressed',!value&&!photos);
  $('points').setAttribute('aria-pressed',value);
  $('photos').setAttribute('aria-pressed',photos);
  viewer.setPoints(value);
  const previousIndex=review?.index;
  clearPreview();
  review=null;
  viewer.inspect(photos?selectPhoto:null);
  if(photos){
    const {info,describe}=photoInfo(current,currentPart);
    review={total,describe,texture:contributions(scene)};
    $('stats').textContent=scene.alignment?info.size+' aligned · Mint shows photo color':'Camera positions unavailable';
    $('legacy').hidden=!!scene.alignment;
    $('photoIndex').max=total;
    selectPhoto(info.has(previousIndex)?previousIndex:(info.keys().next().value??0));
    return;
  }
  const count=points?scene.xyz.length/3:scene.faces.length/3;
  $('stats').textContent=count.toLocaleString()+(points?' points':' triangles')+
    (id?' · '+(scene.meters?'Estimated scale':'Unscaled'):'');
}
let rootScan,currentPart;
function show(scan,part=0){
  if(tool) exitTool();
  const keepPhotos=!!review&&scan.id===rootScan?.id;
  if(!part) rootScan=scan;
  current=scan;
  currentPart=part;
  const menu=$('parts'),parts=rootScan.scene.parts;
  menu.hidden=!parts;
  menu.replaceChildren();
  if(parts) parts.forEach(({registered},i)=>{
    menu.add(new Option('Part '+(i+1)+' of '+parts.length+' · '+registered+' photos',i));
  });
  menu.value=part;
  menu.disabled=false;
  $('title').textContent=scan.name;
  $('sampleTag').hidden=!!scan.id;
  measure(false);
  viewer.show(scan.scene);
  mode(points,keepPhotos);
}
$('parts').onchange=async()=>{
  const menu=$('parts'),index=Number(menu.value),scan=rootScan;
  if(!index) return show(scan);
  menu.disabled=true;
  try{
    const scene=await store.loadPart(scan.scene.partRun,index);
    if(rootScan===scan) show({...scan,name:scan.name+' · Part '+(index+1),scene},index);
  }catch{
    if(rootScan===scan){show(scan);notify('That part could not be opened.');}
  }
};
$('measure').onclick=()=>measure(!measuring);
$('surface').onclick=()=>mode(false);
$('points').onclick=()=>mode(true);
$('photos').onclick=()=>{if(!review) mode(false,true);};
$('plus').onclick=()=>viewer.scale(1.25);
$('minus').onclick=()=>viewer.scale(.8);
$('reset').onclick=()=>viewer.reset();
let tool,working;
const toolNames={walk:'Walkthrough',heat:'Confidence',slice:'Clipping plane',erase:'Clean up',plan:'Floor plan'};
const panel=$('toolContent');
function exitTool(){
  const previous=tool;
  $('reset').onclick=()=>viewer.reset();
  tool=null;
  $('home').classList.remove('usingTool');
  $('toolPanel').hidden=true;
  panel.replaceChildren();
  viewer.heat(false);viewer.clip([0,0,0,1]);viewer.erase(null);
  if(previous==='walk') viewer.reset();
  if(previous==='erase') viewer.show(current.scene);
  working=null;
}
$('done').onclick=exitTool;
$('tools').onclick=()=>{
  modal('Scene tools','<div class="toolMenu"></div>');
  for(const [key,label] of Object.entries(toolNames)){
    const button=document.createElement('button');
    button.id='use-'+key;
    button.textContent=label;
    button.onclick=()=>{
      if(key==='plan'){
        modal(label,'<canvas id="plan"></canvas><p>Top view of the captured area. Mint shows vertical surfaces. Dark gaps are unknown. Dimensions show the extent of the scan.</p><p></p>');
        drawPlan($('plan'),current.scene);
        body.lastChild.textContent=current.scene.meters?'Distances are approximate.':'Scale unavailable. Percentages are relative to the longest side.';
        return;
      }
      if(key==='heat'&&!current.scene.confidence){
        modal(label,'<p>Confidence needs a new scan or a rebuilt copy from saved photos. The sample has no depth readings.</p>');
        return;
      }
      dialog.close();
      openTool(key);
    };
    body.firstChild.append(button);
  }
};
function openTool(key){
  tool=key;
  measure(false);mode(false);
  $('home').classList.add('usingTool');
  $('toolPanel').hidden=false;
  $('toolTitle').textContent=toolNames[key];
  const guide=$('toolHint');
  $('done').textContent=key==='erase'?'Cancel':'Done';
  if(key==='heat'){
    panel.innerHTML='<span class="stereo">● Stereo</span><span class="filled">● Interpolated</span><span class="inferred">● Inferred</span>';
    guide.textContent='Best available depth source per surface. Mixed colors mark boundaries.';
    viewer.heat(true);
  }else if(key==='slice'){
    panel.innerHTML='<select id="axis" aria-label="Clip direction"><option value="1">Height</option><option value="2">Depth</option><option value="0">Width</option></select><input id="cut" aria-label="Cut position" type="range" value="70"><button id="flip">Flip</button>';
    guide.textContent='Drag to slice the view. Exports keep the full model.';
    const {min,max}=limits(current.scene.xyz);
    let sign=-1;
    function clip(){
      const k=Number($('axis').value);
      const d=min[k]+(max[k]-min[k])*$('cut').valueAsNumber/100;
      const plane=[0,0,0,-sign*d];plane[k]=sign;
      viewer.clip(plane);
    }
    $('flip').onclick=()=>{sign*=-1;clip();};
    $('cut').oninput=$('axis').onchange=clip;
    clip();
  }else if(key==='walk'){
    const start=()=>viewer.enter(current.scene.alignment?.cameras[0]);
    start();
    guide.textContent='Drag to look around. Hold arrows to move or use WASD.';
    for(const [name,label,...delta] of [['Left','←',-1,0],['Forward','↑',0,1],['Back','↓',0,-1],['Right','→',1,0],['Rise','＋',0,0,1],['Lower','−',0,0,-1]]){
      const b=document.createElement('button');
      b.setAttribute('aria-label',name);b.textContent=label;
      let timer;
      const stop=()=>clearInterval(timer);
      b.onpointerdown=e=>{
        stop();b.setPointerCapture(e.pointerId);viewer.walk(...delta);
        timer=setInterval(()=>{if(!b.isConnected) stop();else viewer.walk(...delta);},85);
      };
      b.onpointerup=b.onpointercancel=b.onlostpointercapture=stop;
      b.onclick=e=>{if(!e.detail) viewer.walk(...delta);};
      panel.append(b);
    }
    $('reset').onclick=start;
  }else if(key==='erase'){
    panel.innerHTML='<button id="boxMode" aria-pressed="true">Erase</button><button id="undo" disabled>Undo</button><button id="saveEdit" disabled>Save copy</button>';
    working=current.scene;
    let previous;
    function update(scene){
      working=scene;
      viewer.show(scene,true);
      $('undo').disabled=!previous;
      $('saveEdit').disabled=working===current.scene;
      guide.textContent='Drag a box to remove everything through the model. Tap Erase to switch to orbit.';
    }
    function remove(scene){
      if(!scene){guide.textContent='Select a smaller area containing some of the model.';return;}
      previous=working;
      update(scene);
      guide.textContent=((previous.faces.length-working.faces.length)/3).toLocaleString()+' triangles removed. Save a copy to keep changes.';
    }
    $('undo').onclick=()=>{const scene=previous;previous=null;update(scene);};
    $('boxMode').onclick=()=>{
      const active=$('boxMode').getAttribute('aria-pressed')!=='true';
      $('boxMode').setAttribute('aria-pressed',active);
      viewer.erase(active?remove:null);
      guide.textContent=active?'Drag a box to remove everything through the model.':'Drag to orbit. Tap Erase to select again.';
    };
    $('saveEdit').onclick=async()=>{
      const copy={...current,id:Date.now(),name:current.name+' · Trimmed',scene:working};
      $('saveEdit').disabled=true;
      try{
        await store.save(copy);
        if(tool==='erase'&&working===copy.scene){show(copy);notify('Trimmed copy saved. The original is unchanged.');}
      }catch{if($('saveEdit')) $('saveEdit').disabled=false;notify('Copy could not be saved. Check available storage.');}
    };
    update(working);viewer.erase(remove);
  }
}

function exportOptions(scan){
  const {scene}=scan;
  modal(scan.snapshot||scan.unsaved?'Export diagnostics':'Export scan');
  const note=document.createElement('p');
  note.textContent=scene?(scene.meters?(scan.id?'Estimated dimensions in meters.':'Sample dimensions in meters.'):'Unscaled model. Set the scale in your 3D editor.'):'Download the recording for processing elsewhere.';
  if(scan.snapshot||scan.unsaved) note.textContent='Download a local report to attach to a chat. Nothing is sent automatically.';
  if(scene&&rootScan?.id===scan.id&&rootScan?.scene.parts) note.textContent+=' Model exports include the selected part.';
  if(scene?.atlas) note.textContent+=' Textured files include the source views used for color.';
  body.append(note);
  const result=document.createElement('p');
  result.id='exportResult';
  result.setAttribute('role','status');
  const buttons=[];
  function option(title,description,extension,build){
    const button=document.createElement('button');
    button.className='exportItem';
    button.innerHTML='<span><strong></strong><small></small></span><svg><use href="#i-export"/></svg>';
    button.querySelector('strong').textContent=title;
    button.querySelector('small').textContent=description;
    buttons.push(button);
    body.append(button);
    button.onclick=async()=>{
      for(const b of buttons) b.disabled=true;
      result.textContent='Preparing download…';
      try{
        await new Promise(r=>setTimeout(r,25));
        const blob=await build((i,n)=>{
          if(!result.isConnected) throw Error('Canceled');
          result.textContent=i<n?'Packaging photo '+i+' of '+n+'…':'Packaging motion data…';
        });
        if(!result.isConnected) return;
        const name=extension==='.json'?'parallax-diagnostics.json':scan.name.replace(/[^a-z0-9]+/gi,'-').replace(/-$/,'')+(extension||(blob.type.includes('mp4')?'.mp4':'.webm'));
        const link=document.createElement('a');
        link.href=URL.createObjectURL(blob);
        link.download=name;
        link.textContent='Download again · '+(blob.size<1048576?Math.ceil(blob.size/1024)+' KB':(blob.size/1048576).toFixed(1)+' MB');
        releaseDownload();
        downloadURL=link.href;
        result.replaceChildren(link);
        link.click();
        const files=[new File([blob],name,{type:blob.type})];
        if(navigator.canShare?.({files})){
          const share=document.createElement('button');
          share.textContent='Share…';
          share.onclick=()=>navigator.share({files}).catch(()=>{});
          result.append(share);
        }
      }catch(e){
        result.textContent='Export failed. '+e.message;
      }finally{
        for(const b of buttons) b.disabled=false;
      }
    };
  }
  if(scene){
    const appearance=scene.atlas?'photo texture':'vertex colors';
    option('GLB · 3D model','Single file with '+appearance,'.glb',()=>modelFile(scene,'glb'));
    option('OBJ · Mesh','ZIP with geometry and '+appearance,'-obj.zip',()=>modelFile(scene,'obj'));
    option('PLY · Point cloud','Binary file with RGB color','.ply',()=>modelFile(scene,'ply'));
  }
  if(scan.id||scan.captureStats){
    option('Diagnostics · JSON','Device and scan stats only. No images, video or raw sensor data.','.json',()=>diagnosticFile(scan,store));
  }
  if(scan.version===2 && store.count(scan)>0){
    option('Source photos · ZIP','JPEGs, timing and available motion data','-photos.zip',progress=>sources(scan,store,progress));
  }
  store.videos(scan).forEach((video,i,all)=>{
    option('Video'+(all.length>1?' '+(i+1):''),'Original camera recording','',()=>store.replay(video));
  });
  body.append(result);
}
let downloadURL;
function releaseDownload(){
  if(downloadURL){
    const url=downloadURL;
    setTimeout(()=>URL.revokeObjectURL(url),30000);
    downloadURL=null;
  }
}
$('export').onclick=()=>exportOptions(current);
$('captureReport').onclick=()=>{
  const snapshot=captureSnapshot();
  if(snapshot) exportOptions(snapshot);
};

function replay(scan,suffix=''){
  if(scan.clipCount){
    const play=document.createElement('button');
    play.textContent='Load recording'+suffix;
    play.onclick=async()=>{
      play.disabled=true;
      try{
        const clip=await store.replay(scan);
        if(!clip) throw Error();
        if(!play.isConnected) return;
        play.remove();
        replay({clip});
      }catch{play.textContent='Video unavailable';}
    };
    body.append(play);
    return;
  }
  if(!scan.clip) return;
  const clip=document.createElement('video');
  clip.src=URL.createObjectURL(scan.clip);
  videoURLs.push(clip.src);
  clip.controls=clip.playsInline=true;
  body.append(clip);
}
async function details(id){
  const scan=await store.load(id).catch(()=>null);
  if(!scan) return modal('Scan unavailable','<p>Check browser storage and try again.</p>');
  const {scene,frames,samples}=scan;
  modal(scan.name);
  store.videos(scan).forEach((v,i,all)=>replay(v,all.length>1?' '+(i+1):''));
  const meta=document.createElement('p');
  const count=store.count(scan),readings=scan.sampleCount??samples?.length??0;
  meta.textContent=count+' frames · '+readings+' motion readings';
  const note=document.createElement('p');
  if(scene.version===2){
    meta.textContent=scene.registered+' of '+count+' photos aligned · '+scene.views+' depth maps · '+scene.landmarks.toLocaleString()+' landmarks';
    note.textContent=scene.meters?'Scale estimated from '+scene.scaleViews+' tracked camera positions. Verify distances independently.':'Unscaled scan. '+scene.reason;
  }else note.textContent=scene.baseline
    ? 'Estimated camera travel was '+Math.round(scene.baseline*100)+' cm. The ruler uses this estimate. Small turns and sensor drift can change the result.'
    : 'Unscaled scan. '+scene.reason;
  body.append(meta,note);
  if(scan.version===2){
    const tracking=document.createElement('p');
    tracking.textContent=readings.toLocaleString()+' motion readings';
    if(scene.trackedPhotos!=null) tracking.textContent+=' · '+scene.trackedPhotos+' photos with motion tracking';
    if(scene.parts) tracking.textContent+=' · '+scene.parts.length+' separate parts. The largest opens first.';
    else if(scene.sections>1) tracking.textContent+=' · '+scene.joined+' of '+scene.sections+' sections joined';
    if(scene.high) tracking.textContent+=' · High quality';
    if(scene.ai) tracking.textContent+=scene.aiFailed?' · AI depth unavailable or incomplete':' · '+scene.aiSamples.toLocaleString()+' AI depth samples';
    body.append(tracking);
  }
  if(scan.version===2 && count>=6 && (scan.source||frames.every(f=>f.photo))){
    const caption=document.createElement('p');
    caption.textContent=scene.wallSamples||scene.interpolated
      ? 'Includes flat areas inferred from nearby surfaces. Their positions are approximate.'
      : 'Rebuild from the saved photos. The original stays in your library.';
    const choice=$('fillChoice').cloneNode(true);
    choice.removeAttribute('id');
    choice.hidden=false;
    const select=choice.querySelector('select');
    select.removeAttribute('id');
    select.value=scene.fillMode||'wide';
    const explanation=document.createElement('small');
    explanation.textContent='More coverage fills larger gaps and may bridge real openings. Off keeps the original wall recovery only.';
    const options=$('options').cloneNode(true);
    options.removeAttribute('id');options.hidden=false;
    const high=options.querySelector('[name=high]'),ai=options.querySelector('[name=ai]');
    high.checked=!!scan.high;ai.checked=!!scan.ai;
    const resume=document.createElement('button');
    resume.textContent='Resume scanning';
    resume.onclick=async()=>{dialog.close();await present(await capture(scan));};
    body.append(caption,choice,options,explanation);
    const row=document.createElement('div');
    row.className='row';
    const button=document.createElement('button');
    button.textContent='Rebuild as copy';
    button.onclick=async()=>{
      dialog.close();
      const id=Date.now();
      const result=await rebuild({...scan,id,high:high.checked,ai:ai.checked,fillMode:select.value,name:scan.name.replace(/ · Rebuilt$/,'')+' · Rebuilt'});
      if(!result) return;
      if(result.error){
        modal('Original scan preserved','<p></p>');
        body.firstChild.textContent=result.error+' The original scan is still in Library.';
        const download=document.createElement('button');
        download.textContent='Export diagnostics';
        download.onclick=()=>exportOptions(result);
        body.append(download);
      }else await present(result);
    };
    row.append(button,resume);
    body.append(row);
  }
}
function failed(scan){
  modal('Couldn’t build a surface','<p></p><div class="row"><button id="retry">New scan</button></div>');
  body.firstChild.textContent=scan.error;
  store.videos(scan).forEach((v,i,all)=>replay(v,all.length>1?' '+(i+1):''));
  if(scan.version===2 && store.count(scan)>=6){
    const button=document.createElement('button');
    button.textContent='Rebuild';
    button.onclick=async()=>{dialog.close();await present(await rebuild(scan));};
    $('retry').before(button);
  }
  if(scan.id||scan.captureStats){
    const download=document.createElement('button');
    download.textContent='Export recording or diagnostics';
    download.onclick=()=>exportOptions(scan);
    body.append(download);
  }
  $('retry').onclick=()=>{dialog.close();$('record').click();};
}
async function openScan(id){
  try{
    const scan=id?await store.load(id):demo;
    if(scan.error) return failed(scan);
    dialog.close();
    show(scan);
  }catch{modal('Scan unavailable','<p>This scan could not be opened. Check browser storage and try again.</p>');}
}
function confirmDelete(scan){
  modal('Delete scan?','<p></p><div class="row"><button id="back">Cancel</button><button id="delete" class="danger">Delete scan</button></div>');
  body.firstChild.textContent='This removes '+scan.name+' from this browser. Recording and motion data are removed when the last copy is deleted.';
  $('back').onclick=library;
  $('delete').onclick=async()=>{
    try{
      await store.remove(scan.id);
      if(current.id===scan.id) show(demo);
      library();
    }catch{modal('Couldn’t delete scan','<p>Check browser storage and try again.</p>');}
  };
}
async function library(){
  let scans;
  try{scans=await store.list();}catch{modal('Storage unavailable','<p>Allow browser storage to open saved scans.</p>');return;}
  modal('Scan library',scans.length?'':'<p>No saved scans yet. Record a room to save it here.</p>');
  for(const scan of [...scans.reverse(),demo]){
    const row=document.createElement('div');
    row.className='row';
    row.innerHTML='<button class="open"><span></span></button>';
    const open=row.firstChild, label=open.firstChild;
    label.textContent=scan.name;
    const detail=document.createElement('small');
    detail.textContent=scan.id?(scan.error?'Recording only · ':'')+new Date(scan.id).toLocaleString():'Sample scene';
    label.append(detail);
    if(scan.thumb){
      const image=new Image(); image.alt=''; image.src=scan.thumb;
      open.prepend(image);
    }
    open.onclick=()=>openScan(scan.id);
    if(scan.id){
      if(!scan.error){
        const info=document.createElement('button');
        info.setAttribute('aria-label','Recording details for '+scan.name);
        info.innerHTML='<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.5"/></svg>';
        info.onclick=()=>details(scan.id);
        row.append(info);
      }
      const del=document.createElement('button');
      del.setAttribute('aria-label','Delete '+scan.name);
      del.innerHTML='<svg><use href="#i-delete"/></svg>';
      del.onclick=()=>confirmDelete(scan);
      row.append(del);
    }
    body.append(row);
  }
  body.insertAdjacentHTML('beforeend','<p><small>Saved only in this browser on this device.</small></p>');
}
$('library').onclick=library;
$('record').onclick=async()=>{
  $('toast').hidden=true;
  await present(await capture());
};
async function present(scan){
  if(!scan) return;

  if(scan.unsaved) {
    modal('Recording could not be saved','<p></p><button id="unsavedStats">Export diagnostics</button>');
    $('unsavedStats').onclick=()=>exportOptions(scan);
    body.firstChild.textContent=scan.error;
    return;
  }
  let saved=false;
  try{await store.save(scan);saved=true;}catch{
    if(scan.error && scan.source) saved=!!(await store.load(scan.id).catch(()=>null));
  }
  if(scan.error){
    failed(scan);
    body.firstChild.after(document.createElement('p'));
    body.children[1].textContent=saved?'Recording saved in Library.':'Recording could not be saved. Check browser storage.';
  }else{
    show(scan);
    if(scan.scene.aiFailed) return notify("AI depth could not finish. The available reconstruction is shown.");
    if(scan.scene.parts) notify(scan.scene.parts.length+' separate parts · Switch parts under the scan name'+(saved?'':' · Not saved'));
    else if(scan.scene.joined<scan.scene.sections) notify('Partial model · '+scan.scene.joined+' of '+scan.scene.sections+' sections joined'+(saved?'':' · Not saved'));
    else notify(saved?((scan.scene.wallSamples||scan.scene.interpolated)?'Saved · Includes inferred surfaces':'Saved to Library'):'Storage unavailable. This scan is only open temporarily.');
  }
};
try{
  viewer=createViewer($('scene'),$('axes'),$('overlay'),hint);
  show(demo);
  store.list().then(scans=>{
    const latest=scans.reverse().find(s=>!s.error);
    if(latest && current===demo && !dialog.open) return store.load(latest.id).then(scan=>{
      if(current===demo && !dialog.open && scan) show(scan);
    });
  }).catch(()=>notify('Browser storage unavailable. Scans may not be saved.'));
}catch(error){
  modal('3D viewer unavailable','<p></p>');
  body.firstChild.textContent=error.message;
}
