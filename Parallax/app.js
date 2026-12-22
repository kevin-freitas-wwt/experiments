import {createViewer} from './viewer.js?v=2';
import {sample} from './sample.js';
import {distance} from './geometry.js';
import {capture,rebuild} from './capture.js?v=4';
import * as store from './storage.js?v=4';

const $=id=>document.getElementById(id);
const dialog=$('dialog'), body=$('body');
let current,viewer,measuring=false,points=false,timer,videoURL;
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
  if(videoURL) URL.revokeObjectURL(videoURL);
  videoURL=null;
  body.replaceChildren();
};
$('help').onclick=()=>modal('How to scan',`
  <p><strong>1 · Choose a corner.</strong> Use a well-lit, still scene with detail at several distances. Allow camera and motion access and hold the phone upright.</p>
  <p><strong>2 · Walk a shallow arc.</strong> Keep floor seams, trim or corners in view to locate plain walls. Move slowly enough that the mint dots stay on visible details. The strip shows the most recent photos. Return at a slightly different height to fill gaps.</p>
  <p><strong>3 · Build.</strong> Aim for at least 20 photos. Continue as long as you need, then tap Build 3D scan. Keep this tab visible and leave room in browser storage. Interrupted builds can be retried in Library.</p>
  <p><strong>4 · Explore.</strong> Drag to orbit, pinch to zoom, or move two fingers together to pan. The ruler estimates the distance between two taps when photo and motion tracking agree.</p>
  <p>“Motion on” means the phone is sending sensor readings. “Tracking” means the camera and sensors are working together to estimate your position. “Camera only” can still produce a model without scale.</p>
  <p>The scanner estimates blank wall areas from visible edges. Hidden surfaces and reflections may leave gaps. Verify important measurements independently.</p>
  <p>Recordings and motion data stay in this browser. Clearing site data or running out of browser storage can remove scans.</p>`);
function hint(marks=[]){
  $('hint').classList.toggle('active',measuring);
  if(!measuring){
    $('hint').textContent=matchMedia('(pointer: coarse)').matches?'Drag to rotate  ·  Pinch to zoom':'Drag to rotate  ·  Scroll to zoom';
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
function mode(value){
  points=value;
  $('surface').setAttribute('aria-pressed',!value);
  $('points').setAttribute('aria-pressed',value);
  viewer.setPoints(value);
  const {scene,id}=current;
  const count=points?scene.xyz.length/3:scene.faces.length/3;
  $('stats').textContent=count.toLocaleString()+(points?' points':' triangles')+
    (id?' · '+(scene.meters?'Estimated scale':'Unscaled'):'');
}
function show(scan){
  current=scan;
  $('title').textContent=scan.name;
  $('sampleTag').hidden=!!scan.id;
  measure(false);
  mode(points);
  viewer.show(scan.scene);
}
$('measure').onclick=()=>measure(!measuring);
$('surface').onclick=()=>mode(false);
$('points').onclick=()=>mode(true);
$('plus').onclick=()=>viewer.scale(1.25);
$('minus').onclick=()=>viewer.scale(.8);
$('reset').onclick=()=>viewer.reset();
function replay(scan){
  if(scan.clipCount){
    const play=document.createElement('button');
    play.textContent='Load recording';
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
  clip.src=videoURL=URL.createObjectURL(scan.clip);
  clip.controls=clip.playsInline=true;
  body.append(clip);
}
async function details(id){
  const scan=await store.load(id).catch(()=>null);
  if(!scan) return modal('Scan unavailable','<p>Check browser storage and try again.</p>');
  const {scene,frames,samples}=scan;
  modal(scan.name);
  replay(scan);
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
    if(scene.sections>1) tracking.textContent+=' · '+scene.joined+' of '+scene.sections+' sections joined';
    body.append(tracking);
  }
  if(scan.version===2 && count>=6 && (scan.source||frames.every(f=>f.photo))){
    const caption=document.createElement('p');
    caption.textContent=scene.wallSamples
      ? 'Includes flat areas inferred from nearby surfaces. Their positions are approximate.'
      : 'Rebuild with wall recovery from the saved photos. The original scan stays in your library.';
    body.append(caption);
    const row=document.createElement('div');
    row.className='row';
    const button=document.createElement('button');
    button.textContent='Rebuild as copy';
    button.onclick=async()=>{
      dialog.close();
      const id=Date.now();
      const result=await rebuild({...scan,id,name:scan.name.replace(/ · Rebuilt$/,'')+' · Rebuilt'});
      if(!result) return;
      if(result.error){
        modal('Original scan preserved','<p></p>');
        body.firstChild.textContent=result.error+' The original scan is still in Library.';
      }else await present(result);
    };
    row.append(button);
    body.append(row);
  }
}
function failed(scan){
  modal('Couldn’t build a surface','<p></p><div class="row"><button id="retry">New scan</button></div>');
  body.firstChild.textContent=scan.error;
  replay(scan);
  if(scan.version===2 && store.count(scan)>=6){
    const button=document.createElement('button');
    button.textContent='Rebuild';
    button.onclick=async()=>{dialog.close();await present(await rebuild(scan));};
    $('retry').before(button);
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
    modal('Recording could not be saved','<p></p>');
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
    if(scan.scene.joined<scan.scene.sections) notify('Partial model · '+scan.scene.joined+' of '+scan.scene.sections+' sections joined'+(saved?'':' · Not saved'));
    else notify(saved?(scan.scene.wallSamples?'Saved · Includes inferred surfaces':'Saved to Library'):'Storage unavailable. This scan is only open temporarily.');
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
