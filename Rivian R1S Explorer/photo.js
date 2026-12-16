// An independent camera. Explorer poses and selection are restored on exit.
function photoMode(engine,canvas,invalidate,interactive,paints,materials){
 const panel=$('photoUI'),rail=$('shotRail'),tabs=$('filmTabs'),ranges=$('photoRanges');
 const names=Object.keys(paints),scene=$('location'),shade=$('photoPaint'),ratio=$('ratio'),size=$('size');
 const suggested=[
  ['Current view'],
  ['Studio cover',1,-.92,.034,9.65,49,4,.15,.10,[0,.95,0]],
  ['Alpine road',2,-.83,.095,8.92,42,5.6,.10,.08,[0,.92,0]],
  ['Profile',1,0,.014,8.95,42,8,.20,.04,[0,1.15,0]],
  ['Rear angle',2,.88,.105,10.9,54,4,.20,.18,[0,.93,0]],
  ['Wheel detail',1,-.36,.08,3.26,62,2.8,.30,.03,[-1.54,.442,.94]],
  ['Driver’s seat',2,1.44,.192,1.2,21,4,0,.12,stops['Driver’s seat'][0]]
 ];
 const storeKey='r1s.photo.cameras.v1';
 let saved=[];
 try{const list=JSON.parse(localStorage.getItem(storeKey));if(Array.isArray(list))saved=list}catch{}
 let state,base,frame,selected,initial,tab=0,open=false,busy=false,ready=false,preview=false,timer,video=null;
 let liveCamera,recordYaw=0;
 const clone=x=>JSON.parse(JSON.stringify(x));
 const wait=()=>new Promise(r=>requestAnimationFrame(r));
 const localDownload=(blob,name)=>{
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
 };
 function notify(text,duration=2400){
  const el=$('photoNote');clearTimeout(timer);el.hidden=!text;el.textContent=text;
  if(duration)timer=setTimeout(()=>el.hidden=true,duration)
 }
 function dimensions(longEdge){
  const [x,y]=ratio.value.split(':').map(Number),scale=longEdge/max(x,y);
  return [Math.round(x*scale),Math.round(y*scale)]
 }
 function status(){
  $('dims').textContent=dimensions(+size.value).join(' × ');
  $('snap').disabled=busy||!ready;
  $('movie').disabled=!video&&(busy||!ready||state.cabin);
  $('movie').hidden=state.cabin||!window.MediaRecorder||!canvas.captureStream;
  panel.classList.toggle('busy',busy)
 }
 function render(active=false){
  if(!open||busy)return;
  const bounds=$('viewfinder').getBoundingClientRect();
  const [a,b]=dimensions(1440),k=min(bounds.width/a,bounds.height/b);
  const W=max(1,Math.round(a*k)),H=max(1,Math.round(b*k));
  const css={width:W+'px',height:H+'px'};
  Object.assign($('pictureCorners').style,css);
  Object.assign(canvas.style,css,{left:Math.round(bounds.left+(bounds.width-W)/2)+'px',top:Math.round(bounds.top+(bounds.height-H)/2)+'px'});
  const sampling=active?min(1.5,sqrt(1900000/(W*H))):min(2.4,sqrt(5800000/(W*H)));
  liveCamera=camera(W,H,sampling,active);
  ready=engine.draw(liveCamera);status()
 }
 function camera(W,H,density,active=false){
  const {yaw,pitch,target,distance,mm,cabin,paint,room}=state;
  const dir=[sin(yaw)*cos(pitch),sin(pitch),cos(yaw)*cos(pitch)],forward=scale(dir,-1);
  const right=unit(cross(forward,axes[1])),up=cross(right,forward);
  const eye=cabin?target:vadd(target,scale(dir,distance));
  const lens=[mm/18,mm*W/(18*H)];
  return {...frame,room,W,H,w:Math.round(W*density),h:Math.round(H*density),active,eye,forward,right,up,
   lens,offset:[0,0],cockpit:cabin,chosen:0,photo:state,finish:state.finish,
   color:material(paints[paint]).slice(0,3),sun:room===2?state.sun*PI/180:0}
 }
 function updateSaved(){
  $('savedRow').hidden=!saved.length;
  const s=$('savedShots');s.replaceChildren(new Option('Saved cameras',''));
  saved.forEach((item,i)=>s.add(new Option(item.name,i)));
  $('forgetShot').disabled=true
 }
 function persist(){
  try{localStorage.setItem(storeKey,JSON.stringify(saved));return true}catch{return false}
 }
 function useFrame(){
  if(state.shot===0){frame=base;return}
  const visible=parts.filter(p=>!state.cabin||p.group<=2).flatMap(p=>p.nodes);
  for(const p of visible)pose(p,0,false,false);
  frame={visible,spread:0,ground:state.cabin?0:1,clip:[0,0,0,-1],closed:!state.cabin&&!entries.some(k=>angles[k]),
   charge:base.charge,xray:0,lights:base.lights}
 }
 function loadShot(value){
  state=clone(value);selected=state.shot;useFrame();
  [...rail.children].forEach((b,i)=>pressed(b,i===selected));
  $('shotTitle').textContent=suggested[selected][0];
  scene.selectedIndex=state.room;shade.value=state.paint;
  $('paintChoice').style.setProperty('--swatch','#'+paints[state.paint]);
  rangesFor(tab);ready=false;status();invalidate()
 }
 function preset(i){
  $('savedShots').selectedIndex=0;$('forgetShot').disabled=true;
  if(!i)return loadShot(initial);
  const [,room,yaw,pitch,distance,mm,aperture,ev,temp,target]=suggested[i];
  const cabin=i===6;
  loadShot({...initial,shot:i,room,yaw,pitch,distance,mm,aperture,ev,temp,target,cabin,focus:cabin?.86:i===5?3.16:distance-1.2,
   paint:state.paint,finish:state.finish,contrast:1.04,sun:i===4?-32:0})
 }
 function rangesFor(i){
  tab=i;ranges.replaceChildren();
  [...tabs.children].forEach((b,index)=>pressed(b,index===i));
  function field(key,label,lo,hi,step,fmt){
   const el=document.createElement('label'),out=document.createElement('output'),input=document.createElement('input');
   input.type='range';input.min=lo;input.max=hi;input.step=step;input.value=state[key];input.setAttribute('aria-label',label);
   function refresh(){
    input.style.setProperty('--value',(input.value-lo)*100/(hi-lo)+'%');out.textContent=fmt(+input.value)
   }
   input.oninput=()=>{state[key]=+input.value;refresh();interactive();invalidate()};
   refresh();el.append(label,out,input);ranges.append(el)
  }
  $('autoFocus').hidden=i!==0;
  if(i===0){
   field('mm','Focal length',14,160,1,v=>v+' mm');
   field('aperture','Aperture',1.4,22,.1,v=>'ƒ / '+v.toFixed(1));
   field('focus','Focus distance',.15,45,.05,v=>v.toFixed(2)+' m');
   field('ev','Exposure',-2,2,.05,v=>(v>0?'+':'')+v.toFixed(2)+' EV')
  }else if(i===1){
   field('ev','Exposure',-2,2,.05,v=>(v>0?'+':'')+v.toFixed(2)+' EV');
   field('temp','Warmth',-1,1,.01,v=>Math.round(v*100));
   field('contrast','Contrast',.6,1.5,.01,v=>Math.round(v*100)+'%');
   if(state.room===2)field('sun','Sun azimuth',-180,180,1,v=>v+'°')
  }else{
   const params=[['metal','Metallic flakes'],['coat','Clearcoat gloss'],['peel','Orange peel']];
   params.forEach(([key,label],index)=>{
    Object.defineProperty(state,key,{get(){return this.finish[index]},set(v){this.finish[index]=v},configurable:true});
    field(key,label,0,1,.01,v=>Math.round(v*100)+'%')
   })
  }
  const tips=['Drag to orbit. Shift-drag to pan. Scroll or pinch to move closer. Click a part to focus.',state.room===2?'The sky, reflections and sun rotate together.':'Choose Outdoor to rotate the sun and sky.','Zoom close to inspect metallic flakes and the fine texture of the clearcoat.'];
  const tip=document.createElement('p');tip.className='tip';tip.textContent=tips[i];ranges.append(tip)
 }
 function enter(cam,yaw,pitch,place,paint){
  open=true;panel.hidden=false;document.body.classList.add('shooting');
  base={...cam,visible:cam.visible.map(p=>({...p}))};
  const distance=cam.cockpit?1:cam.dist;
  const target=cam.cockpit?cam.eye:vadd(cam.eye,scale(cam.forward,distance));
  initial={paint,shot:0,room:cam.room,cabin:cam.cockpit,yaw,pitch,distance,target,finish:[...cam.finish],
   focus:cam.cockpit?.9:max(.15,distance-(cam.ground?1.1:0)),aperture:8,ev:0,contrast:1,temp:0,sun:0,
   mm:clamp(Math.round(cam.lens[0]*18),14,160)};
  tab=0;updateSaved();loadShot(initial);$('exitPhoto').focus()
 }
 function exit(){
  if(busy)return;
  open=false;preview=false;panel.hidden=true;panel.classList.remove('clean');canvas.removeAttribute('style');
  document.body.classList.remove('shooting');notify('');$('photo').focus();invalidate()
 }
 function clean(){
  if(busy)return;
  preview=!preview;panel.classList.toggle('clean',preview);notify(preview?'Tap or press Escape to return':'',1400);invalidate()
 }
 function key(e){
  if(e.key==='Escape'){if(video?.state==='recording')video.stop();else if(preview)clean();else exit();return true}
  if(busy||e.target.matches?.('select,input'))return true;
  if(e.key==='Home'){preset(selected);return true}
  return false
 }
 function orbit(a,b){
  if(busy)return;
  state.yaw-=a;state.pitch=clamp(state.pitch+b,-1.569,1.569);invalidate()
 }
 function pan(a,b){
  if(busy||!liveCamera)return;
  const k=state.distance*36/(liveCamera.W*state.mm);
  state.target=vadd(state.target,vadd(scale(liveCamera.right,-a*k),scale(liveCamera.up,b*k)));invalidate()
 }
 function zoom(factor){
  if(busy)return;
  if(state.cabin)state.mm=clamp(Math.round(state.mm*factor),14,160);
  else{
   const old=state.distance;
   state.distance=clamp(old/factor,.23,42);
   state.focus=clamp(state.focus+state.distance-old,.15,45)
  }
  if(!tab)rangesFor(tab);invalidate()
 }
 function tap(e){
  if(busy)return;
  if(preview){clean();return}
  const rect=canvas.getBoundingClientRect();
  const object=engine.pick((e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height);
  const part=frame.visible.find(n=>n.pickId===object?.id);
  if(!part)return;
  const aim=vadd(rotate(part.rotation,part.center),part.shift);
  state.focus=clamp(dot(sub(aim,liveCamera.eye),liveCamera.forward),.15,45);
  notify('Focus · '+state.focus.toFixed(2)+' m',1100);rangesFor(0);invalidate()
 }
 for(const name of names)shade.add(new Option(name,name));
 shade.onchange=()=>{
  state.paint=shade.value;state.finish=[...materials[shade.selectedIndex]];
  $('paintChoice').style.setProperty('--swatch','#'+paints[state.paint]);rangesFor(tab);invalidate()
 };
 scene.onchange=()=>{state.room=scene.selectedIndex;ready=false;status();rangesFor(tab);invalidate()};
 ratio.onchange=()=>{status();invalidate()};size.onchange=status;
 suggested.forEach(([name],i)=>{
  const image=i&&typeof shotImages!=='undefined'?'<img alt="" src="'+shotImages[i-1]+'">':icon(i?'cube':'camera');
  button(rail,image+'<span>'+name+'</span>',()=>preset(i))
 });
 [...tabs.children].forEach((el,i)=>el.onclick=()=>rangesFor(i));
 $('resetPhoto').onclick=()=>{preset(selected);state.finish=[...materials[names.indexOf(state.paint)]];rangesFor(tab)};
 $('autoFocus').onclick=()=>{state.focus=state.cabin?.86:max(.15,state.distance-1);rangesFor(0);invalidate()};
 $('exitPhoto').onclick=exit;$('previewPhoto').onclick=clean;
 $('gridLines').onclick=()=>{const g=$('thirds');g.hidden=!g.hidden;pressed($('gridLines'),!g.hidden)};
 $('saveShot').onclick=()=>{
  const name=suggested[selected][0]+' · '+state.mm+' mm · '+(saved.length+1);
  saved.push({name,settings:clone(state),ratio:ratio.value});
  notify(persist()?'Camera saved':'Camera saved for this session');updateSaved()
 };
 $('savedShots').onchange=e=>{
  const item=saved[e.target.value];$('forgetShot').disabled=!item;
  if(item){ratio.value=item.ratio;loadShot(item.settings)}
 };
 $('forgetShot').onclick=()=>{
  const i=$('savedShots').value;if(i==='')return;
  saved.splice(+i,1);persist();updateSaved();notify('Camera removed')
 };
 // Keep the preview still during tiled renders. Overlap covers the largest
 // blur kernel. Each tile uses the same full-frame camera and reflection pass.
 async function capture(){
  if(busy||!ready)return;
  const [W,H]=dimensions(+size.value);
  const photo=document.createElement('canvas'),still=document.createElement('canvas');
  const cols=Math.ceil(W/2048),rows=Math.ceil(H/2048);
  const tileW=Math.ceil(W/cols),tileH=Math.ceil(H/rows);
  const pad=cols*rows===1?0:56,w=tileW+2*pad,h=tileH+2*pad;
  try{
   busy=true;status();
   still.width=canvas.width;still.height=canvas.height;still.style.cssText=canvas.style.cssText;
   engine.draw(liveCamera);still.getContext('2d').drawImage(canvas,0,0);
   still.style.pointerEvents='none';panel.before(still);
   photo.width=W;photo.height=H;
   const ctx=photo.getContext('2d'),full=camera(W,H,1);
   const density=min(1.65,sqrt(6100000/(w*h)));
   for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
    const x=col*tileW-pad,y=row*tileH-pad;
    notify('Rendering · '+(row*cols+col+1)+' / '+(rows*cols),0);await wait();
    engine.draw({...full,fullView:full,output:[w,h],w:Math.round(w*density),h:Math.round(h*density),
     offset:[(W-2*x)/w-1,1-(H-2*y)/h],lens:[full.lens[0]*W/w,full.lens[1]*H/h],
     tile:[w/W,h/H,x/W,1-(y+h)/H]});
    ctx.drawImage(canvas,pad,pad,tileW,tileH,x+pad,y+pad,tileW,tileH)
   }
   notify('Encoding PNG…',0);
   const blob=await new Promise(done=>photo.toBlob(done,'image/png'));
   if(!blob)throw Error('PNG unavailable');
   localDownload(blob,'R1S-'+suggested[selected][0].replaceAll(' ','-')+'-'+W+'x'+H+'.png');
   notify('PNG ready · '+W+' × '+H)
  }catch(e){notify('Export failed. Try a smaller image.',4600);console.error(e)}
  finally{photo.width=0;still.remove();busy=false;status();invalidate()}
 }
 $('snap').onclick=capture;
 async function turntable(){
  if(video){if(video.state==='recording')video.stop();return}
  if(busy||!ready||state.cabin)return;
  let stream;
  const end=()=>{
   stream?.getTracks().forEach(t=>t.stop());state.yaw=recordYaw;
   busy=false;video=null;$('movie').innerHTML=icon('orbit')+'Record turntable';status();invalidate()
  };
  recordYaw=state.yaw;
  try{
   const types=['video/webm;codecs=vp9','video/webm','video/mp4'];
   const mimeType=types.find(t=>MediaRecorder.isTypeSupported(t));
   if(!mimeType)throw Error('No supported video format');
   const [W,H]=dimensions(1280).map(v=>Math.round(v/2)*2);
   const draw=()=>engine.draw({...camera(W,H,1,true),output:[W,H]});
   busy=true;draw();stream=canvas.captureStream(30);
   const recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:7000000}),chunks=[];
   video=recorder;status();$('movie').textContent='Stop recording';
   recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
   recorder.onstop=()=>{
    if(chunks.length){
     localDownload(new Blob(chunks,{type:mimeType}),'R1S-turntable.'+(mimeType.includes('mp4')?'mp4':'webm'));
     notify('Turntable ready')
    }else notify('No video frames captured');
    end()
   };
   recorder.onerror=()=>notify('Video capture unavailable',4000);
   recorder.start();const start=performance.now();
   while(recorder.state==='recording'){
    const t=min(1,(performance.now()-start)/14000);
    state.yaw=recordYaw+tau*t;draw();
    notify('Recording · '+Math.round(t*100)+'%',0);
    if(t>=1){recorder.stop();break}
    await wait()
   }
  }catch{notify('Recording is unavailable in this browser.');end()}
 }
 $('movie').onclick=turntable;
 return {get open(){return open},enter,render,key,tap,orbit,zoom,pan}
}
