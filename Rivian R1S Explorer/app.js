'use strict';
const $=id=>document.getElementById(id),canvas=$('car'),stage=$('stage');
const paths={
 camera:'M3 6.5h4L9 3h6l2 3.5h4a1 1 0 011 1V19a1 1 0 01-1 1H3a1 1 0 01-1-1V7.5a1 1 0 011-1M16.5 13a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0',
 grid:'M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18',
 bookmark:'M6 3h12v18l-6-4-6 4z',
 adjust:'M3 6h5m4 0h9M3 18h9m4 0h5M3 12h11m4 0h3M8 4v4h4V4zM14 10v4h4v-4zM12 16v4h4v-4z',
 layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
 explode:'M2 6l10-5 10 5-10 5zM5 10l-3 2 10 5 10-5-3-2M5 16l-3 2 10 5 10-5-3-2',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4.5 2.6Q12 12.5 12 14M12 17v.2',
 cube:'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
 down:'M6 9l6 6 6-6',full:'M8 3H3v5M16 3h5v5M3 16v5h5M16 21h5v-5',
 plus:'M5 12h14M12 5v14',minus:'M5 12h14',reset:'M3.5 10a8.5 8.5 0 1 1 2 8M3 4v6h6',
 pin:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 mouse:'M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0zM5 10h14M12 2v8',
 wheel:'M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0zM12 6v5',
 cursor:'M4 3l16 8-7 2-2 7zM13 13l7 7',orbit:'M8 7c-8 1-9 9 2 10h8M16 14l3 3-3 3M16 7c5 1 7 4 5 7M12 4v6',
 back:'M20 12H4m6-6-6 6 6 6',next:'M9 6l6 6-6 6',x:'M5 5l14 14M5 19 19 5',
 isolate:'M9 3H3v6M15 3h6v6M3 15v6h6M21 15v6h-6M8 8h8v8H8z'
};
const icon=k=>`<svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" fill="none" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
document.querySelectorAll('[data-icon]').forEach(el=>{el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon));if(el.title)el.setAttribute('aria-label',el.title)});
function button(parent,html,fn,cls=''){
 let b=document.createElement('button');b.innerHTML=html;b.onclick=fn;b.className=cls;parent.append(b);return b
}
const pressed=(el,on)=>el.setAttribute('aria-pressed',String(!!on));
function start(){
 const engine=renderer(canvas,invalidate),drawer=$('drawer'),slider=$('amount');
 const finishes={'Forest Green':'334e35','Esker Silver':'a3a8aa','Glacier White':'dadbd6','Storm Blue':'556978','Rivian Blue':'176594','Midnight':'1c2024','Canyon Red':'8e3127'};
 const finishesByColor=[[.81,.88,.86],[1,.92,.69],[.24,.86,.82],[.86,.91,.76],[.78,.93,.73],[.68,.97,.66],[.88,.92,.78]];
 let finish=finishesByColor[0];
 let color=material(finishes['Forest Green']).slice(0,3);
 let group=0,selected=null,solo=null,spread=0,target=0,zoom=1,yaw=-.906,pitch=.025,pan=[0,0,0],spinning=false,markers=true,cockpit=false;
 let room=0,opacity=27,xray=false,axis=-1,cut=50,flip=1,subpart=null,lightTimer=0,savedSpread=0;
 let place='Driver’s seat',toolTab='Inspect',hinging=false,animLights=false;
 let cam,frame,last=0,animation=0,settleTimer,moving=false;
 const views={'Perspective':[-.906,.025],'Front':[-PI/2,0],'Left side':[0,0],'Rear':[PI/2,0],'Right side':[PI,0],'Top':[0,PI/2-.001],'Underbody':[0,-PI/2+.001],...Object.fromEntries(Object.entries(stops).reverse().map(([k,v])=>[k,v.slice(1)]))};
 function invalidate(){if(!frame)frame=requestAnimationFrame(update)}
 function interactive(){
  moving=true;
  clearTimeout(settleTimer);
  settleTimer=setTimeout(()=>{moving=false;invalidate()},170);
 }
 function stop(){if(spinning)invalidate();spinning=false;pressed($('spin'),false)}
 function reset(name='Perspective'){
  moving=false;stop();cockpit=!!stops[name];
  [yaw,pitch]=views[name];zoom=1;pan=[0,0,0];
  if(name==='Perspective'&&!solo&&group>=2){pitch=group===2?.49:.67;yaw=group===2?-.82:-.64}
  if(cockpit){
   place=name;group=2;animation=target=spread=0;slider.value=0;closePanel();solo=null;subpart=null;
   if(name==='Second row')goals.Middle=0;
   if(name==='Third row')goals.Rear=0;
   $('station').textContent=name
  }
  $('view').querySelector('span').textContent=name;
  [...$('options').children].forEach(n=>pressed(n,n.textContent===name));
  invalidate()
 }
 function getCamera(){
  let W=stage.clientWidth,H=stage.clientHeight,small=W<=900&&!(W<=850&&innerHeight<=630),portrait=W<650;
  let dx=!drawer.hidden&&!small?(W<=850?W*.41:350):0,dy=!drawer.hidden&&small?drawer.offsetHeight:0;
  let width=W-dx,height=H-dy;
  const nested=!!solo?.details;
  const visible=parts.filter(p=>solo?p===solo:cockpit?p.group<=2:group===0||p.group===group).flatMap(p=>p.nodes);
  let panel=!!dx||!!dy;
  let focus=solo?[...solo.center]:[0,group===2?1.02:group>=3?.51:.925,0];
  const amount=solo&&!nested?0:spread;
  visible.forEach(p=>pose(p,amount,solo,nested));
  if(!solo&&group!==4)focus[1]+=amount*(group===2?.876:group===3?-.18:.51);
  const dir=[sin(yaw)*cos(pitch),sin(pitch),cos(yaw)*cos(pitch)],forward=scale(dir,-1),right=unit(cross(forward,axes[1])),up=cross(right,forward);
  // Fit the projected silhouette, including separated parts, in the space above the slider.
  const upper=H<550?25:portrait&&panel?65:portrait?120:solo?102:70;
  const lower=panel&&small?23:H<550?75:portrait?192:solo&&!nested?86:clamp(64,H*.1,114)+110;
  const maxH=max(135,height-upper-lower);
  const dist=solo?max(.25,Math.hypot(...solo.size)*2.55+amount*1.45):(room===1?7.75:room===2?8.35:12.1)+15*amount;
  let eye=vadd(focus,scale(dir,dist));
  let l=100,r=-100,b=100,t=-100;
  // Project packed bounds without making temporary arrays for each vertex.
  if(!cockpit)for(const p of visible){
   const q=sub(p.shift,eye),a=p.bounds,m=p.rotation;
   for(let i=0;i<a.length;i+=3){
    const X=a[i],Y=a[i+1],Z=a[i+2];
    const x0=q[0]+m[0]*X+m[3]*Y+m[6]*Z;
    const y0=q[1]+m[1]*X+m[4]*Y+m[7]*Z;
    const z0=q[2]+m[2]*X+m[5]*Y+m[8]*Z;
    const z=dist/(x0*forward[0]+y0*forward[1]+z0*forward[2]);
    const x=z*(x0*right[0]+y0*right[1]+z0*right[2]),y=z*(x0*up[0]+y0*up[1]+z0*up[2]);
    l=min(l,x);r=max(r,x);b=min(b,y);t=max(t,y)
   }
  }
  let fit=cockpit?1:min(width*(portrait?.913:solo?.74:panel?.82:.732)/(r-l),maxH/(t-b),solo?1e4:width/(5.04+3*amount))*zoom;
  if(room===2&&!solo&&!portrait&&!panel&&group===0)fit*=.91;
  if(room===1&&!solo&&!portrait&&!panel&&group===0)fit*=.84;
  let offset=[(-dx-(l+r)*fit)/W,(dy+lower-upper-(t+b)*fit)/H];
  if(room===1&&!solo&&!portrait&&!panel&&group===0)offset[1]-=.09;
  let focal=dist*fit;
  eye=vadd(eye,pan);
  if(cockpit){eye=stops[place][0];focal=min(width*(portrait?.94:.605),height*.79)*zoom;offset=[-dx/W,dy/H]}
  // Keep moving frames responsive. At rest, supersample even on high-density screens.
  const active=spinning||moving||animation||hinging||animLights;
  const res=active?min(1.45,Math.sqrt(2100000/(W*H))):min(max(devicePixelRatio*1.4,2.25),3,Math.sqrt(6300000/(W*H)));
  const clip=[0,0,0,-1];
  if(axis>=0&&!cockpit&&!solo){
   let span=[goals['Rear liftgate']?3.45:2.74,goals.Hood||goals['Rear liftgate']?1.61:1.08,entries.slice(0,4).some(k=>goals[k])?2.15:1.27][axis]+amount*[1.94,2.34,2.22][axis];
   clip[axis]=flip;clip[3]=-flip*((axis===1?.97:0)+span*(cut*.02-1))
  }
  const blink=last%860<430;
  const lights=[lampState.Headlights,lampState['Left signal']&&blink,lampState['Right signal']&&blink,lampState['Brake lights']].map(Number);
  const charge=lampState.Charging?(last%6000)/420:-1;
  return {W,H,dist,active,finish,closed:!solo&&!group&&!xray&&axis<0&&!amount&&!entries.some(k=>angles[k]),offset,cockpit,clip,room,lights,charge,xray:xray&&!group&&!solo&&!cockpit?opacity/100:0,w:Math.round(W*res),h:Math.round(H*res),eye,forward,right,up,fit,lens:[2*focal/W,2*focal/H],color,chosen:subpart?.id||(selected&&!solo?selected.id:0),visible,spread:amount,ground:solo||cockpit||group===2||group===4?0:1}
 }
 function update(time){
  frame=null;
  if(photos.open){photos.render(moving);return}
  const dt=min(.24,(time-last)/1000);last=time;
  hinging=moveHinges(dt);
  animLights=lampState.Charging||lampState['Left signal']||lampState['Right signal'];
  if(spinning)yaw+=dt*.235;
  if(animation){let t=clamp((time-animation.t)/540,0,1);spread=mix(animation.from,target,t*t*(3-2*t));if(t>=1)animation=0;slider.value=Math.round(spread*100)}
  if(solo&&$('nestedRange')){$('nestedRange').value=slider.value;$('nestedRange').style.setProperty('--value',slider.value+'%')}
  let value=slider.value+'%';slider.style.setProperty('--value',value);$('percent').value=value;
  stage.classList.toggle('panel',!drawer.hidden);stage.classList.toggle('cockpit',cockpit);stage.classList.toggle('focus',!!solo||cockpit);
  const nested=!!solo?.details;
  $('explode').hidden=!!solo&&!nested||cockpit;
  $('toggle').lastChild.textContent=nested?'Explode part':'Exploded view';
  $('walk').hidden=!cockpit||!drawer.hidden;
  $('explore').hidden=!!solo;
  $('explore').classList.toggle('engaged',xray||axis>=0||room!==0||entries.some(k=>goals[k])||animLights||lampState['Brake lights']||!lampState.Headlights);
  $('explore').setAttribute('aria-expanded',String(!drawer.hidden&&drawer.classList.contains('config')));
  stage.classList.toggle('nested',nested);
  $('return').hidden=!solo&&!cockpit;
  $('return').firstElementChild.innerHTML=icon('back')+(cockpit?'Exit cabin':'Back to '+(group?groups[group].toLowerCase():'vehicle'));
  [...$('tabs').children].forEach((b,i)=>pressed(b,i===group));
  cam=getCamera();engine.draw(cam);
  updatePins();
  if(spinning||animation||hinging)invalidate();
  else if(animLights){
   clearTimeout(lightTimer);
   lightTimer=setTimeout(invalidate,lampState.Charging?55:435-time%430)
  }
 }
 const pins=parts.filter(p=>p.pin);
 pins.forEach(p=>{
  p.el=button($('pins'),icon('plus'),()=>show(p),'pin');p.el.setAttribute('aria-label',p.name)
 });
 function updatePins(){
  const {W,H,eye,forward,lens,right,up}=cam,locations=[];
  for(let p of pins){
   p.el.hidden=true;
   if(spinning||moving||animLights||points.size||animation||hinging||!markers||solo||selected||cockpit||!cam.visible.includes(p.nodes[0])||(!group&&spread<.35&&p.group!==1&&p.group!==3))continue;
   let v=sub(vadd(rotate(p.nodes[0].rotation,p.pin),p.nodes[0].shift),eye),z=dot(v,forward),
   x=(1+cam.offset[0]+dot(v,right)*lens[0]/z)/2,y=(1-cam.offset[1]-dot(v,up)*lens[1]/z)/2;
   if(z<=0||x<.04||x>.96||y<.095||y>.84||locations.some(([a,b])=>Math.hypot((x-a)*W,(y-b)*H)<70))continue;
   if(locations.length>=(spread>.3?7:5)||engine.pick(x,y)!==p)continue;
   locations.push([x,y]);p.el.hidden=false;p.el.style.left=x*100+'%';p.el.style.top=y*100+'%';
  }
 }
 function closePanel(){selected=null;drawer.hidden=true;invalidate()}
 function restoreSpread(){
  if(!solo)return;
  spread=target=savedSpread;slider.value=Math.round(spread*100);animation=0;solo=subpart=null
 }
 function section(i){
  restoreSpread();group=i;closePanel();reset()
 }
 groups.forEach((name,i)=>button($('tabs'),name,()=>section(i)));
 function leave(){
  if(solo){restoreSpread();reset();closePanel()}
  else if(!drawer.hidden)closePanel();
  else if(cockpit)section(2);
  else section(0)
 }
 $('return').firstElementChild.onclick=()=>cockpit?section(2):leave();
 function panel(list=false){
  drawer.innerHTML='';drawer.scrollTop=0;drawer.className=list?'list':'';drawer.hidden=false;
  button(drawer,icon('x'),()=>solo?leave():closePanel(),'close').setAttribute('aria-label','Close');
  invalidate()
 }
 function show(p,isolate=false){
  stop();if(!p){closePanel();return}
  selected=p;panel();
  if(isolate){
   if(!solo)savedSpread=spread;
   if(solo!==p){spread=target=animation=0;slider.value=0;subpart=null}
   solo=p;reset();
   if(p.group===2)yaw=1.04;
   if(p.center[2]<-.33)yaw=-PI+.79;
   if(p.center[0]>1.6)yaw=p.center[2]<-.33?2.32:.86;
   if(/battery|cover|shield|roof|hood|frame/i.test(p.name))pitch=.76;
   if(/seat|bench/i.test(p.name)){yaw=p.center[2]<0?-2.16:-.98;pitch=.31}
   if(/Steering wheel|display/i.test(p.name)){yaw=1.31;pitch=.13}
   if(p.name==='Dashboard'){yaw=.84;pitch=.52}
   if(/ wheel$/.test(p.name)&&p.group===3){yaw=p.center[2]>0?1.02:2.12;pitch=.33}
   if(/ motor$/.test(p.name)) {yaw=p.center[2]>0?1.11:2.03;pitch=.35}
   if(/tire|brake|caliper/i.test(p.name)&&p.group===3){yaw=p.center[2]<0?-2.61:-.53;pitch=.18}
  }
  drawer.insertAdjacentHTML('beforeend',`<div class="eyebrow">${groups[p.group]}</div><h2>${p.name}</h2><p>${p.description}</p><div class="row"></div>`);
  let row=drawer.querySelector('.row');
  button(row,solo?icon('back')+'Back to section':icon('isolate')+'Isolate part',()=>solo?section(p.group):show(p,true),'control primary');
  button(row,icon('layers')+'Parts',index,'control');
  if(solo&&p.details){
   drawer.insertAdjacentHTML('beforeend','<h3 class="tiny">Assembly · '+p.details.length+' pieces</h3><div id="segments"></div><p class="fine" id="explain">Select a piece or use Explode part to see the assembly.</p>');
   for(const d of p.details)button($('segments'),d.name,()=>detail(d),'chip');
   button(drawer,'Separate assembly '+icon('explode'),()=>{target=1;animation={from:spread,t:performance.now()};invalidate()},'wide control');
   if(stage.clientWidth<=900){
    const input=range('Explode part',spread*100,n=>{slider.value=n;slider.oninput()});
    input.id='nestedRange';drawer.querySelector('h2').after(input)
   }
  }
  if(!solo){
   const key=aliases[p.name]||p.name;
   if(joints[key]){
    const b=button(drawer,'',()=>{setAction(key,!goals[key]);label()},'wide control');
    function label(){b.textContent=(key==='Middle'||key==='Rear'?goals[key]?'Raise seats':'Fold seats':goals[key]?'Close ':'Open ')+(key==='Middle'||key==='Rear'?'':actionNames[key].toLowerCase())}
    label()
   }
   if(p.details)button(drawer,'Explode part '+icon('explode'),()=>dive(p),'wide control')
  }
  if(!solo&&p.group!==group)button(drawer,'View '+groups[p.group].toLowerCase()+' '+icon('next'),()=>{section(p.group);show(p)}).id='allParts';
 }
 function detail(d){
  subpart=d;
  $('explain').textContent=d?d.description:'Select any piece to see its role in the assembly.';
  [...$('segments').children].forEach((b,i)=>pressed(b,solo.details[i]===d));invalidate()
 }
 function dive(p){show(p,true);target=.82;animation={from:0,t:performance.now()};invalidate()}
 function index(){
  stop();selected=null;
  if(solo){restoreSpread();reset()}
  panel(true);
  drawer.insertAdjacentHTML('beforeend','<div class="eyebrow">R1S · Gen 2</div><h2>Parts index</h2><input type="search" id="find" aria-label="Search parts" placeholder="Search '+parts.length+' parts"><div id="items"></div>');
  function filter(){
   let list=$('items');list.innerHTML='';
   for(let i=1;i<groups.length;i++){
    let matches=parts.filter(p=>p.group===i&&($('find').value.toLowerCase().trim().split(/\s+/).every(word=>(p.name+' '+groups[i]).toLowerCase().includes(word))));
    if(!matches.length)continue;
    list.insertAdjacentHTML('beforeend','<h3>'+groups[i]+' · '+matches.length+'</h3>');
    for(let p of matches)button(list,p.name+icon('next'),()=>{group=p.group;show(p,true)})
   }
   if(!list.children.length)list.innerHTML='<p>No matching parts.</p>';
  }
  $('find').oninput=filter;filter();$('find').focus()
 }
 $('index').onclick=()=>!drawer.hidden&&drawer.classList.contains('list')?closePanel():index();
 $('help').onclick=()=>$('guide').showModal();
 $('guide').querySelector('button').onclick=()=>$('guide').close();
 function menu(trigger,id,options,fn){
  let el=$(id),b=$(trigger);
  b.onclick=()=>{el.hidden=!el.hidden};
  for(let name of Object.keys(options)){
   let a=button(el,(id==='paints'?'<i style="--swatch:#'+options[name]+'"></i>':'')+name,()=>{
    el.hidden=true;fn(name);[...el.children].forEach(n=>pressed(n,n===a))
   });pressed(a,a===el.firstChild)
  }
  document.addEventListener('pointerdown',e=>{if(!b.contains(e.target)&&!el.contains(e.target))el.hidden=true});
 }
 menu('view','options',views,k=>{if(cockpit&&!stops[k])section(0);reset(k)});
 menu('color','paints',finishes,k=>{
  finish=finishesByColor[Object.keys(finishes).indexOf(k)];color=material(finishes[k]).slice(0,3);$('color').style.setProperty('--swatch','#'+finishes[k]);$('color').querySelector('span').textContent=k;invalidate()
 });
 $('spots').onclick=()=>{markers=!markers;pressed($('spots'),markers);invalidate()};
 $('spin').onclick=()=>{spinning=!spinning;pressed($('spin'),spinning);invalidate()};
 $('full').onclick=async()=>{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()};
 if(!document.fullscreenEnabled)$('full').hidden=true;
 function magnify(factor){interactive();if(photos.open){photos.zoom(factor);return}zoom=clamp(zoom*factor,cockpit?.6:.44,cockpit?3:solo?5:13);invalidate()}
 $('closer').onclick=()=>magnify(1.2);$('farther').onclick=()=>magnify(1/1.2);
 $('reset').onclick=()=>reset(cockpit?place:'Perspective');
 slider.oninput=()=>{interactive();animation=0;spread=target=slider.value/100;invalidate()};
 $('toggle').onclick=()=>{animation={from:spread,t:performance.now()};target=target>.5?0:1;invalidate()};
 canvas.onwheel=e=>{e.preventDefault();magnify(Math.exp(-clamp(e.deltaY,-150,150)*.002))};
 let points=new Map(),moved=false,startPoint;
 function orbit(a,b){
  interactive();if(photos.open){photos.orbit(a,b);return}yaw-=a;pitch=clamp(pitch+b,-1.569,1.569);
  if(!cockpit){
   $('view').querySelector('span').textContent='Perspective';
   [...$('options').children].forEach((n,i)=>pressed(n,!i));
  }
  invalidate()
 }
 function move(a,b){interactive();if(photos.open){photos.pan(a,b);return}if(!cockpit)pan=vadd(pan,vadd(scale(cam.right,-a/cam.fit),scale(cam.up,b/cam.fit)));invalidate()}
 canvas.onpointerdown=e=>{
  stop();canvas.setPointerCapture(e.pointerId);startPoint=[e.clientX,e.clientY];
  points.set(e.pointerId,startPoint);moved=points.size>1||e.button!==0
 };
 canvas.oncontextmenu=e=>e.preventDefault();
 canvas.onpointermove=e=>{
  let old=points.get(e.pointerId);if(!old)return;
  let x=e.clientX,y=e.clientY,a=x-old[0],b=y-old[1];
  if(!moved&&Math.hypot(x-startPoint[0],y-startPoint[1])<4)return;
  moved=true;points.set(e.pointerId,[x,y]);
  if(points.size===2){
   let [u,v]=[...points.entries()].find(([id])=>id!==e.pointerId)[1];
   magnify(Math.hypot(x-u,y-v)/max(1,Math.hypot(old[0]-u,old[1]-v)));move(a/2,b/2)
  }else if(e.shiftKey||e.buttons===2)move(a,b);
  else orbit(a*.006,b*.006)
 };
 canvas.onpointerup=e=>{
  points.delete(e.pointerId);invalidate();
  if(photos.open){if(!moved)photos.tap(e);return}
  if(!moved&&(!solo||solo.details)&&cam){
   let r=canvas.getBoundingClientRect();
   const hit=engine.pick((e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height);
   if(solo)detail(hit||null);else if(hit||!drawer.classList.contains("config"))show(hit)
  }
 };
 canvas.onpointercancel=e=>{points.delete(e.pointerId);moved=true;invalidate()};
 document.addEventListener('keydown',e=>{
  if($('guide').open)return;
  if(photos.open&&photos.key(e))return;
  if(e.key==='Escape'){
   if(!$('paints').hidden||!$('options').hidden){$('paints').hidden=$('options').hidden=true;return}
   leave();return
  }
  if(e.target.tagName==='INPUT'||e.metaKey||e.ctrlKey)return;
  let k=e.key;
  if(k==='Home')reset(cockpit?place:'Perspective');
  if(k==='+'||k==='=')magnify(1.2);
  if(k==='-')magnify(1/1.2);
  if(k.startsWith('Arrow')){e.preventDefault();stop();orbit(k==='ArrowLeft'?.1:k==='ArrowRight'?-.1:0,k==='ArrowUp'?.1:k==='ArrowDown'?-.1:0)}
 });
 function aim(a,b){
  yaw=a;pitch=b;pan=[0,0,0];zoom=1;
  $('view').querySelector('span').textContent='Perspective';
  [...$('options').children].forEach((n,i)=>pressed(n,i===0))
 }
 function setAction(key,on,focus=true){
  if(focus&&on&&!cockpit){
   if(key.includes('tailgate')||key==='Rear liftgate')aim(.965,.278);
   else if(key==='Hood')aim(-1.068,.542);
   else if(key==='Charge port door')aim(-.52,.124);
   else if(key==='Middle'||key==='Rear'){
    if(!group){xray=true;opacity=16}
    aim(-.3,.44)
   }else aim(key.startsWith('Right')?PI-.42:.42,.309)
  }
  goals[key]=+on;
  if(key==='Lower tailgate'&&on)goals['Rear liftgate']=1;
  if(key==='Rear liftgate'&&!on)goals['Lower tailgate']=0;
  invalidate()
 }
 function range(label,value,fn,min=0,max=100){
  let input=document.createElement('input');input.type='range';input.min=min;input.max=max;input.value=value;input.setAttribute('aria-label',label);
  const track=()=>input.style.setProperty('--value',(input.value-min)*100/(max-min)+'%');
  input.oninput=()=>{track();interactive();fn(+input.value);invalidate()};track();return input
 }
 function tools(tab=toolTab){
  const scroll=tab===toolTab&&drawer.classList.contains('config')&&!drawer.hidden?drawer.scrollTop:0;
  toolTab=tab;restoreSpread();selected=null;stop();panel();drawer.className='config';
  drawer.insertAdjacentHTML('beforeend','<div class="eyebrow">Explore R1S</div><div id="modes"></div><div id="settings"></div>');
  for(const name of ['Inspect','Open','Lights','Cabin'])pressed(button($('modes'),name,()=>tools(name)),name===tab);
  const body=$('settings');
  function caption(text){body.insertAdjacentHTML('beforeend','<h3 class="tiny">'+text+'</h3>')}
  function groupButtons(cols=2){let e=document.createElement('div');e.className='pills';e.style.setProperty('--cols',cols);body.append(e);return e}
  function choice(parent,text,active,fn){
   const b=button(parent,text,()=>{fn();tools(tab)},'chip');pressed(b,active);return b
  }
  function resetExterior(){
   if(cockpit||group!==0){group=0;reset()}
  }
  caption('Environment');
  const env=groupButtons(3);
  ['Showroom','Studio','Outdoor'].forEach((name,i)=>{
   const b=choice(env,name,room===i,()=>{room=i;stage.dataset.room=i});
   b.classList.add('scene','env'+i)
  });
  if(room===1)body.insertAdjacentHTML('beforeend','<p class="fine">Inspired by Rivian’s Meatpacking District space in New York.</p>');
  if(tab==='Inspect'){
   caption('Body visibility');
   const mode=groupButtons();
   choice(mode,'Solid',!xray,()=>{resetExterior();xray=false});
   choice(mode,'X-ray',xray,()=>{resetExterior();xray=true});
   if(xray){
    caption('Shell opacity');body.append(range('Shell opacity',opacity,n=>opacity=n,5,65));
   }
   caption('Cutaway');
   const cuts=groupButtons();
   ['Off','Horizontal','Crosswise','Lengthwise'].forEach((name,i)=>{
    const n=[-1,1,0,2][i];
    choice(cuts,name,axis===n,()=>{if(cockpit)resetExterior();axis=n;cut=50;flip=n===0?-1:1;if(n>=0)aim(...[[-1.13,.26],[-.576,1.055],[-.25,.155]][n])})
   });
   if(axis>=0){
    body.append(range('Cutaway position',cut,n=>{cut=n;$('sliceLabel').textContent=cut+'%'}));
    const b=button(body,'Reverse cut '+icon('next'),()=>{flip*=-1;if(axis===1)pitch=-pitch;else yaw+=PI;pressed(b,flip===(axis===0?1:-1));invalidate()},'chip');pressed(b,flip<0);
    body.insertAdjacentHTML('beforeend','<output id="sliceLabel">'+cut+'%</output>')
   }
   caption('Explore an assembly');
   const boxes=groupButtons();
   for(const [label,name] of [['Wheel','Front left wheel'],['Motor','Front left motor'],['Dashboard','Dashboard'],['Steering wheel','Steering wheel']]){
    button(boxes,label+icon('next'),()=>dive(parts.find(p=>p.name===name)),'chip')
   }
  }else if(tab==='Open'){
   caption('Doors and compartments');
   const all=groupButtons();
   for(const k of entries.slice(0,8))choice(all,actionNames[k],goals[k],()=>{if(!cockpit)resetExterior();setAction(k,!goals[k])});
   caption('Seats');
   const seats=groupButtons();
   for(const k of ['Middle','Rear'])choice(seats,actionNames[k],goals[k],()=>{if(group!==2)resetExterior();setAction(k,!goals[k])});
   const acts=groupButtons();
   button(acts,'Open all',()=>{resetExterior();entries.slice(0,8).forEach(k=>setAction(k,true,false));aim(.51,.456);tools(tab)},'control primary');
   button(acts,'Close all',()=>{entries.forEach(k=>setAction(k,false));tools(tab)},'control');
  }else if(tab==='Lights'){
   caption('Exterior lights');
   const lamps=groupButtons();
   for(let k of Object.keys(lampState))choice(lamps,k,lampState[k],()=>{resetExterior();lampState[k]=!lampState[k]});
   choice(lamps,'Hazards',lampState['Left signal']&&lampState['Right signal'],()=>{
    resetExterior();lampState['Left signal']=lampState['Right signal']=!(lampState['Left signal']&&lampState['Right signal'])
   });
   caption('Check the view');
   const views=groupButtons();
   for(const k of ['Front','Rear'])button(views,k+icon('next'),()=>{resetExterior();reset(k)},'chip');
   body.insertAdjacentHTML('beforeend','<p class="fine">Try Studio to see headlight and brake light reflections. Charging cycles the green segments across both light bars.</p>')
  }else{
   caption('Step inside');
   for(const name of Object.keys(stops)){
    const b=button(body,name+icon('next'),()=>reset(name),'stop');pressed(b,cockpit&&place===name)
   }
   body.insertAdjacentHTML('beforeend','<p class="fine">Drag to look around. Use the arrows below the view to move through the cabin.</p>')
  }
  button(body,'Reset vehicle',()=>{
   for(const k of entries)goals[k]=0;
   for(const k in lampState)lampState[k]=k==='Headlights';
   toolTab='Inspect';stage.dataset.room=room=0;xray=false;axis=-1;opacity=27;slider.value=0;target=animation=spread=0;
   section(0)
  },'resetAll');drawer.scrollTop=scroll
 }
 $('explore').onclick=()=>tools();
 function walk(delta){
  const places=Object.keys(stops);
  reset(places[(places.indexOf(place)+places.length+delta)%places.length])
 }
 $('prev').onclick=()=>walk(-1);$('next').onclick=()=>walk(1);

 const photos=photoMode(engine,canvas,invalidate,interactive,finishes,finishesByColor);
 $('photo').onclick=()=>{
  stop();animation=0;clearTimeout(lightTimer);moving=false;
  photos.enter(getCamera(),yaw,pitch,place,$('color').querySelector('span').textContent);
 };
 window.addEventListener('resize',invalidate);invalidate();
}
try{start()}catch(e){$('error').hidden=false;$('error').textContent=e.message;console.error(e)}
