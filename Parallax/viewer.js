import {axes,orbitPivot,surfaceAt} from './orbit.js?v=10';
import {crop,eyePose} from './edit.js?v=9';
import {cameraBounds,drawCameras} from './photos.js?v=9';

// Points use a right-handed frame, with Y up and the camera on +Z.
export function createViewer(canvas, compass, overlay, report) {
  const gl = canvas.getContext('webgl', { alpha:true, antialias:true });
  if (!gl || !gl.getExtension('OES_element_index_uint')) throw new Error('Enable WebGL to view 3D scans in this browser.');
  const program = gl.createProgram();
  function shader(type, source) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s);
  }
  shader(gl.VERTEX_SHADER, `
    attribute vec3 position, color;
    attribute vec2 uv;
    varying highp vec2 coords;
    uniform vec4 angles;
    uniform vec2 scale, shift, roll;
    uniform vec3 pivot;
    uniform float perspective, depthScale;
    uniform vec4 cut;
    uniform float inside;
    attribute float selected, confidence;
    varying lowp float level;
    varying mediump float clipDistance;
    varying lowp float highlight;
    uniform float size;
    varying lowp vec4 tint;
    void main(){
      vec3 p=position-pivot;
      float x = angles.x * p.x - angles.y * p.z;
      float z = angles.y * p.x + angles.x * p.z;
      float y = angles.z * p.y - angles.w * z;
      z = angles.w * p.y + angles.z * z;
      float w = 1.0 - perspective * z;
      vec2 rotated=vec2(roll.x*x+roll.y*y, roll.x*y-roll.y*x);
      clipDistance=dot(position,cut.xyz)+cut.w;
      level=confidence*255.;
      w=mix(w,-z,inside);
      gl_Position = vec4(rotated*scale+shift*w,mix(-z*depthScale,-1.0002*z-.008,inside),w);
      highlight=selected;
      gl_PointSize = max(1.,size/w);
      coords=uv; tint = vec4(color,1.);
    }`);
  shader(gl.FRAGMENT_SHADER, `
    precision mediump float;
    uniform bool points, textured, inspecting, heat;
    varying lowp float level;
    varying mediump float clipDistance;
    varying lowp float highlight;
    uniform sampler2D atlas;
    varying highp vec2 coords;
    varying lowp vec4 tint;
    void main(){
      if(clipDistance<0.) discard;
      if(heat){
        vec3 shade=level>2.5?vec3(.31,.92,.75):level>1.5?vec3(1.,.76,.31):vec3(.95,.43,.63);
        gl_FragColor=vec4(shade*(.7+.3*tint.g),1.);return;
      }
      if(!points){
        vec4 base=textured?texture2D(atlas,coords):tint;
        if(inspecting) base.rgb=mix(base.rgb*.43,base.rgb*.68+vec3(.14,.43,.34),highlight);
        gl_FragColor=base;
        return;
      }
      float r = length(gl_PointCoord - .5);
      if(r > .5) discard;
      gl_FragColor = vec4(tint.rgb, 1.-smoothstep(.32,.53,r));
    }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
  const uniforms = Object.fromEntries(['cut','heat','inside','angles','roll','pivot','depthScale','perspective','inspecting','shift','scale','size','points','textured'].map(k=>[k,gl.getUniformLocation(program,k)]));
  function buffer(name, type, dimensions=3) {
    const loc = gl.getAttribLocation(program,name);
    const buf = gl.createBuffer();
    gl.enableVertexAttribArray(loc);
    gl.bindBuffer(gl.ARRAY_BUFFER,buf);
    gl.vertexAttribPointer(loc,dimensions,type,true,0,0);
    return data => {
      gl.bindBuffer(gl.ARRAY_BUFFER,buf);
      gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
    };
  }
  const vertices = buffer('position',gl.FLOAT), colors = buffer('color',gl.UNSIGNED_BYTE);
  const coordinates=buffer('uv',gl.FLOAT,2);
  const evidence=buffer('confidence',gl.UNSIGNED_BYTE,1);
  let heat=false,cut=[0,0,0,1],eye,flight,erase,startBox,box;
  const selection=buffer('selected',gl.UNSIGNED_BYTE,1);
  let roll=0,inspection,targets=[],mask,highlight=false;
  const atlas=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,atlas);
  for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  let textured=false;
  function loadTexture(data){
    textured=false;
    coordinates(data.uv || new Float32Array(data.xyz.length/3*2));
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,1,1,0,gl.RGB,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0]));
    if(!data.atlas) return;
    const img=new Image(),url=URL.createObjectURL(data.atlas);
    img.onerror=()=>URL.revokeObjectURL(url);
    img.onload=()=>{
      URL.revokeObjectURL(url);
      if(cloud!==data || Math.max(img.width,img.height)>gl.getParameter(gl.MAX_TEXTURE_SIZE)) return;
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,img);
      textured=true;
      draw();
    };
    img.src=url;
  }
  const ctx = compass.getContext('2d');
  let yaw, pitch, zoom, panX, panY, cloud, queued = false, points = false;
  const indices=gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indices);
  let measuring=false, tap, marks=[], project;
  function clear(){
    marks=[];
    report(marks);
    draw();
  }
  let pivot=[0,0,0],focus,scratch;
  function surface(x=0,y=0,fallback=false){
    if(!scratch||scratch.length!==cloud.xyz.length) scratch=new Float32Array(cloud.xyz.length);
    return surfaceAt(cloud,view(),cut,scratch,x,y,fallback);
  }
  function pick(x,y){
    const hit=surface(x-canvas.clientWidth/2,y-canvas.clientHeight/2)?.world;
    if(!hit) return;
    if(marks.length===2) marks=[];
    marks.push(hit); report(marks); draw();
  }
  const clamp = (v, a, b) => Math.min(b,Math.max(a,v));
  function layout(){
    const mobile=matchMedia('(max-width:760px) and (min-height:601px)').matches;
    if(inspection){
      const short=canvas.clientHeight<320;
      return {offset:short?-.12:-76/canvas.clientHeight,reserve:short?36:110};
    }
    return mobile?{offset:64/canvas.clientHeight,reserve:163}:{offset:.07,reserve:canvas.clientHeight*.1};
  }
  // Compute from the current input state, including pinch/pan events
  // that may have arrived since the last animation frame.
  function view(){
    const width=canvas.clientWidth,height=canvas.clientHeight;
    const {offset,reserve}=layout(),usableHeight=Math.max(height*.5,height-reserve);
    const radius=inspection?.radius??1;
    const unit=zoom*(inspection ? .87*Math.min(width,usableHeight)/radius :
      Math.min(width*cloud.fit[0],usableHeight*cloud.fit[1]));
    return {width,height,unit,rows:axes(yaw,pitch,roll),pivot,shiftX:panX,shiftY:panY+offset,
      perspective:inspection?0:.16,depthScale:.29/radius};
  }
  function render() {
    queued = false;
    if (!cloud || !canvas.clientWidth || !canvas.clientHeight) return;
    const ratio = Math.min(2.5,window.devicePixelRatio);
    const w = Math.round(canvas.clientWidth*ratio), h = Math.round(canvas.clientHeight*ratio);
    if (w!==canvas.width || h!==canvas.height) {
      canvas.width = w; canvas.height = h;
      gl.viewport(0,0,w,h);
    }
    const c=Math.cos(yaw), s=Math.sin(yaw), a=Math.cos(pitch), b=Math.sin(pitch);
    const camera=view(),{perspective,depthScale}=camera;
    let origin=pivot,unit=camera.unit*ratio,shiftX=camera.shiftX,shiftY=camera.shiftY;
    gl.uniform4fv(uniforms.cut,cut);
    gl.uniform1i(uniforms.heat,+heat);
    gl.uniform1f(uniforms.inside,eye?.progress??0);
    const cr=Math.cos(roll),sr=Math.sin(roll);
    if(eye){
      const {span,center,offset,progress:t}=eye;
      const focal=zoom*2*Math.min(w/span[0],h/span[1]);
      unit=unit*(1-t)+focal*t;
      origin=center.map((v,i)=>pivot[i]*(1-t)+v*t);
      shiftX=panX*(1-t)+offset[0]*focal/w*t;
      shiftY=camera.shiftY*(1-t)+offset[1]*focal/h*t;
    }
    gl.uniform1f(uniforms.depthScale,depthScale);
    gl.uniform1f(uniforms.perspective,perspective);
    gl.uniform3fv(uniforms.pivot,origin);
    gl.uniform2f(uniforms.roll,cr,sr);
    gl.uniform1i(uniforms.inspecting,+highlight);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniform4f(uniforms.angles,c,s,a,b);
    gl.uniform2f(uniforms.scale,unit/w,unit/h);
    gl.uniform2f(uniforms.shift,shiftX,shiftY);
    gl.uniform1f(uniforms.size,Math.max(1.5,unit*cloud.dot));
    gl.uniform1i(uniforms.points,+points);
    gl.uniform1i(uniforms.textured,+textured);
    if(points) gl.drawArrays(gl.POINTS,0,cloud.xyz.length/3);
    else gl.drawElements(gl.TRIANGLES,cloud.faces.length,gl.UNSIGNED_INT,0);
    project=(x,y,z)=>{
      x-=pivot[0]; y-=pivot[1]; z-=pivot[2];
      const q=s*x+c*z, d=1-perspective*(b*y+a*q),u=c*x-s*z,v=a*y-b*q;
      return [((1+shiftX)*w+unit*(cr*u+sr*v)/d)/(2*ratio),
              ((1-shiftY)*h-unit*(cr*v-sr*u)/d)/(2*ratio),d];
    };
    const anchors=marks.map(mark=>project(...mark));
    overlay.replaceChildren();
    function shape(type,values){
      const item=document.createElementNS('http://www.w3.org/2000/svg',type);
      for(const [name,value] of Object.entries(values)) item.setAttribute(name,value);
      overlay.append(item);
    }
    if(box) shape('rect',{x:box.left,y:box.top,width:box.right-box.left,height:box.bottom-box.top,
      fill:'#ff6c6c44',stroke:'#ff9087','stroke-width':2});
    targets=inspection&&!eye?drawCameras(shape,project,inspection.cameras,inspection.index,inspection.radius):[];
    if(anchors.length===2){
      const [[x1,y1],[x2,y2]]=anchors;
      shape('line',{x1,y1,x2,y2});
    }
    for(const [cx,cy] of anchors) shape('circle',{cx,cy,r:5});

    ctx.clearRect(0,0,180,180);
    ctx.font = 'bold 22px monospace';
    ctx.lineWidth = 3;
    ctx.textAlign='center'; ctx.textBaseline='middle';
    for (const [u,v,label,col] of [[c,b*s,'X','#ff847a'],[0,-a,'Y','#7fe6b2'],[-s,b*c,'Z','#79baff']]) {
      const x=cr*u-sr*v,y=sr*u+cr*v;
      ctx.strokeStyle=ctx.fillStyle=col;
      ctx.beginPath(); ctx.moveTo(90,90); ctx.lineTo(90+x*49,90+y*49); ctx.stroke();
      ctx.fillText(label,90+x*70,90+y*70);
    }
    ctx.beginPath(); ctx.arc(90,90,6,0,Math.PI*2); ctx.fillStyle='#fff'; ctx.fill();
  }
  function draw(){
    if(!queued) { queued=true; requestAnimationFrame(render); }
  }
  function exitEye(){
    cancelAnimationFrame(flight);
    eye=null;
  }
  function enter(camera){
    exitEye();
    const target=camera?eyePose(camera):{center:[0,0,.74],yaw:0,pitch:.05,roll:0,span:[1.35,1.35],offset:[0,0]};
    eye={...target,progress:0};
    const start=performance.now(),from={yaw,pitch,roll,zoom};
    const duration=matchMedia('(prefers-reduced-motion: reduce)').matches?0:680;
    const delta=x=>Math.atan2(Math.sin(x),Math.cos(x));
    function frame(now){
      if(!eye) return;
      const f=duration?clamp((now-start)/duration,0,1):1,t=f*f*(3-2*f);
      eye.progress=t;
      yaw=from.yaw+delta(target.yaw-from.yaw)*t;
      roll=from.roll+delta(target.roll-from.roll)*t;
      pitch=from.pitch+(target.pitch-from.pitch)*t;
      zoom=from.zoom*(1-t)+t;
      draw();
      if(f<1) flight=requestAnimationFrame(frame);
    }
    frame(start);
  }
  function walk(right,forward,vertical=0){
    if(!eye) return;
    eye.center[0]+=(right*Math.cos(yaw)-forward*Math.sin(yaw))*.055;
    eye.center[1]+=vertical*.055;
    eye.center[2]+=(-right*Math.sin(yaw)-forward*Math.cos(yaw))*.055;
    draw();
  }
  function reset(){
    exitEye();box=null;startBox=null;
    yaw=cloud?.yaw ?? -.2; pitch=cloud?.pitch ?? .12;
    if(inspection){yaw=-.55; pitch=.34;}
    pivot=inspection?.pivot??[0,0,0];focus=null;
    roll=0; zoom=1; panX=panY=0; draw();
  }
  function scale(factor) { focus=null; zoom=clamp(zoom*factor,.25,8); draw(); }
  function orbit(x,y,twist=0){
    if(!cloud||!canvas.clientWidth||!canvas.clientHeight) return;
    // Lock once per drag, including when one finger remains after a
    // pinch. First-person views always turn in place at the camera.
    if(!eye&&!focus) focus=surface(0,0,true);
    yaw-=x;pitch=clamp(pitch+y,-1.55,1.55);roll+=twist;
    if(!eye) pivot=orbitPivot(focus,axes(yaw,pitch,roll));
    draw();
  }
  const touches = new Map();
  function pair(){
    const [p,q]=touches.values();
    const dx=q.clientX-p.clientX,dy=q.clientY-p.clientY;
    return {x:p.clientX+dx/2,y:p.clientY+dy/2,length:Math.hypot(dx,dy),angle:Math.atan2(dy,dx)};
  }
  function twist(before,after){
    if(Math.min(before.length,after.length)<8) return;
    const theta=after.angle-before.angle,c=Math.cos(theta),s=Math.sin(theta);
    const oldZoom=zoom;
    scale(after.length/before.length);
    roll+=theta;
    // Apply pinch and roll around the moving midpoint in screen space.
    const {left,top,width,height}=canvas.getBoundingClientRect(),{offset}=layout();
    const x=left+width*(1+panX)/2-before.x,y=top+height*(1-panY-offset)/2-before.y;
    panX=2*(after.x-left+(x*c-y*s)*zoom/oldZoom)/width-1;
    panY=1-offset-2*(after.y-top+(x*s+y*c)*zoom/oldZoom)/height;
  }
  canvas.onpointerdown = e=>{
    if (touches.size>=2 || e.button!==0) return;
    focus=null;
    canvas.setPointerCapture(e.pointerId);
    touches.set(e.pointerId,e);
    if(erase){
      startBox=touches.size===1?e:null;
      box=null;draw();return;
    }
    tap=(measuring||inspection&&!eye) && touches.size===1?e:null;
  };
  canvas.onpointerup=e=>{
    if(startBox?.pointerId===e.pointerId){
      startBox=null;
      if(box&&box.right-box.left>=4&&box.bottom-box.top>=4) erase(crop(cloud,project,box));
      box=null;draw();
    }
    if(tap && tap.pointerId===e.pointerId && project){
      if(measuring) pick(e.offsetX,e.offsetY);
      else if(inspection){
        let best=18,hit;
        for(const {x,y,index} of targets){
          const d=Math.hypot(x-e.offsetX,y-e.offsetY);
          if(d<best){best=d;hit=index;}
        }
        if(hit!=null) inspection.select(hit);
      }
    }
    tap=null;
    touches.delete(e.pointerId);
  };
  canvas.onlostpointercapture=canvas.onpointercancel=e=>{
    touches.delete(e.pointerId);
    if(tap?.pointerId===e.pointerId) tap=null;
    if(startBox?.pointerId===e.pointerId){startBox=box=null;draw();}
  };
  canvas.onpointermove=e=>{
    const old=touches.get(e.pointerId);
    if (!old) return;
    if(tap && Math.hypot(e.clientX-tap.clientX,e.clientY-tap.clientY)<5) return;
    tap=null;
    const dx=e.clientX-old.clientX, dy=e.clientY-old.clientY;
    const before=touches.size===2?pair():null;
    touches.set(e.pointerId,e);
    if(startBox){
      const x=startBox.offsetX,y=startBox.offsetY;
      box={left:Math.min(x,e.offsetX),right:Math.max(x,e.offsetX),top:Math.min(y,e.offsetY),bottom:Math.max(y,e.offsetY)};
      draw();
    }else if(before) twist(before,pair());
    else if(e.shiftKey) orbit(0,0,dx*.01);
    else {
      const c=Math.cos(roll),s=Math.sin(roll);
      orbit((dx*c+dy*s)*.008,(dy*c-dx*s)*.008);
    }
  };
  canvas.addEventListener('wheel',e=>{
    e.preventDefault(); scale(Math.exp(-e.deltaY*(e.ctrlKey ? .009 : .0015)));
  }, {passive:false});
  canvas.ondblclick=()=>{if(!measuring&&!inspection) reset();};
  canvas.onkeydown=e=>{
    if(!e.repeat) focus=null;
    if(eye){
      const key=e.key.toLowerCase();
      if(['a','d','w','s'].includes(key)) walk((key==='d')-(key==='a'),(key==='w')-(key==='s'));
    }
    const moves={ArrowUp:[0,-.1],ArrowDown:[0,.1],ArrowLeft:[.1,0],ArrowRight:[-.1,0]};
    if (moves[e.key]) { e.preventDefault(); orbit(...moves[e.key]); }
    if (e.key==='Home') reset();
    if (e.key==='q'||e.key==='e') orbit(0,0,e.key==='q'?-.1:.1);
    if (e.key==='+' || e.key==='=') scale(1.2);
    if (e.key==='-') scale(1/1.2);
  };
  new ResizeObserver(()=>{focus=null;draw();}).observe(canvas);
  return {
    enter,walk,
    erase(callback){erase=callback;startBox=box=null;draw();},
    heat(value){heat=value;draw();},
    clip(plane){focus=null;cut=plane;draw();},
    inspect(select){
      if(!select&&!inspection) return;
      const cameras=cloud.alignment?.cameras??[];
      inspection=select?{select,cameras,...cameraBounds(cameras)}:null;
      highlight=false;
      reset();
    },
    photo(index,texture){
      if(eye) reset();
      inspection.index=index;
      highlight=!!texture?.counts.has(index);
      if(highlight){
        for(let i=0;i<mask.length;i++) mask[i]=texture.source[i]===index?255:0;
        selection(mask);
      }
      draw();
    },
    show(data,keepView=false) {
      inspection=null; focus=null; scratch=null; highlight=false;
      evidence(data.confidence||new Uint8Array(data.xyz.length/3));
      mask=new Uint8Array(data.xyz.length/3); selection(mask);
      cloud=data; loadTexture(data); vertices(data.xyz); colors(data.rgb);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,data.faces,gl.STATIC_DRAW);
      clear(); if(!keepView) reset();
    },
    measure(value){ measuring=value; clear(); },
    setPoints(value) { points=value; draw(); },
    scale,reset
  };
}
