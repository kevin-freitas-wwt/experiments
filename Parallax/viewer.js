import {cameraBounds,drawCameras} from './photos.js?v=8';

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
    attribute float selected;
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
      gl_Position = vec4(rotated*scale+shift*w, -z*depthScale, w);
      highlight=selected;
      gl_PointSize = max(1.,size/w);
      coords=uv; tint = vec4(color,1.);
    }`);
  shader(gl.FRAGMENT_SHADER, `
    precision mediump float;
    uniform bool points, textured, inspecting;
    varying lowp float highlight;
    uniform sampler2D atlas;
    varying highp vec2 coords;
    varying lowp vec4 tint;
    void main(){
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
  const uniforms = Object.fromEntries(['angles','roll','pivot','depthScale','perspective','inspecting','shift','scale','size','points','textured'].map(k=>[k,gl.getUniformLocation(program,k)]));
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
  // Intersect the tap with the foremost projected triangle. Perspective
  // correction keeps the endpoints attached to the model during orbit.
  function pick(x,y){
    const {xyz,faces}=cloud;
    const projected=new Float32Array(xyz.length);
    for(let i=0;i<xyz.length;i+=3) projected.set(project(xyz[i],xyz[i+1],xyz[i+2]),i);
    let closest=Infinity, hit=null;
    for(let i=0;i<faces.length;i+=3){
      const a=3*faces[i], b=3*faces[i+1], c=3*faces[i+2], p=projected;
      const ex=p[b]-p[a], ey=p[b+1]-p[a+1], fx=p[c]-p[a], fy=p[c+1]-p[a+1];
      const det=ex*fy-ey*fx, dx=x-p[a], dy=y-p[a+1];
      if(Math.abs(det)<1e-6) continue;
      let u=(dx*fy-dy*fx)/det, v=(ex*dy-ey*dx)/det;
      if(u<0 || v<0 || u+v>1) continue;
      const t=(1-u-v)/p[a+2];
      u/=p[b+2]; v/=p[c+2];
      const z=1/(t+u+v);
      if(z>=closest) continue;
      closest=z;
      hit=[0,1,2].map(k=>z*(xyz[a+k]*t+xyz[b+k]*u+xyz[c+k]*v));
    }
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
    const {offset,reserve}=layout(),offsetY=panY+offset;
    const usableHeight=Math.max(h*.5,h-reserve*ratio);
    const {pivot,radius}=inspection??{pivot:[0,0,0]};
    const unit=zoom*(inspection ? .87*Math.min(w,usableHeight)/radius :
      Math.min(w*cloud.fit[0],usableHeight*cloud.fit[1]));
    const cr=Math.cos(roll),sr=Math.sin(roll),perspective=inspection?0:.16;
    gl.uniform1f(uniforms.depthScale,.29/(radius??1));
    gl.uniform1f(uniforms.perspective,perspective);
    gl.uniform3fv(uniforms.pivot,pivot);
    gl.uniform2f(uniforms.roll,cr,sr);
    gl.uniform1i(uniforms.inspecting,+highlight);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniform4f(uniforms.angles,c,s,a,b);
    gl.uniform2f(uniforms.scale,unit/w,unit/h);
    gl.uniform2f(uniforms.shift,panX,offsetY);
    gl.uniform1f(uniforms.size,Math.max(1.5,unit*cloud.dot));
    gl.uniform1i(uniforms.points,+points);
    gl.uniform1i(uniforms.textured,+textured);
    if(points) gl.drawArrays(gl.POINTS,0,cloud.xyz.length/3);
    else gl.drawElements(gl.TRIANGLES,cloud.faces.length,gl.UNSIGNED_INT,0);
    project=(x,y,z)=>{
      x-=pivot[0]; y-=pivot[1]; z-=pivot[2];
      const q=s*x+c*z, d=1-perspective*(b*y+a*q),u=c*x-s*z,v=a*y-b*q;
      return [((1+panX)*w+unit*(cr*u+sr*v)/d)/(2*ratio),
              ((1-offsetY)*h-unit*(cr*v-sr*u)/d)/(2*ratio),d];
    };
    const anchors=marks.map(mark=>project(...mark));
    overlay.replaceChildren();
    function shape(type,values){
      const item=document.createElementNS('http://www.w3.org/2000/svg',type);
      for(const [name,value] of Object.entries(values)) item.setAttribute(name,value);
      overlay.append(item);
    }
    targets=inspection?drawCameras(shape,project,inspection.cameras,inspection.index,radius):[];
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
  function reset(){
    yaw=cloud?.yaw ?? -.2; pitch=cloud?.pitch ?? .12;
    if(inspection){yaw=-.55; pitch=.34;}
    roll=0; zoom=1; panX=panY=0; draw();
  }
  function scale(factor) { zoom=clamp(zoom*factor,.25,8); draw(); }
  function orbit(x,y) { yaw-=x; pitch=clamp(pitch+y,-1.55,1.55); draw(); }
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
    canvas.setPointerCapture(e.pointerId);
    touches.set(e.pointerId,e);
    tap=(measuring||inspection) && touches.size===1?e:null;
  };
  canvas.onpointerup=e=>{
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
  canvas.onlostpointercapture=canvas.onpointercancel=e=>{touches.delete(e.pointerId);if(tap?.pointerId===e.pointerId) tap=null;};
  canvas.onpointermove=e=>{
    const old=touches.get(e.pointerId);
    if (!old) return;
    if(tap && Math.hypot(e.clientX-tap.clientX,e.clientY-tap.clientY)<5) return;
    tap=null;
    const dx=e.clientX-old.clientX, dy=e.clientY-old.clientY;
    const before=touches.size===2?pair():null;
    touches.set(e.pointerId,e);
    if(before) twist(before,pair());
    else if(e.shiftKey){roll+=dx*.01;draw();}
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
    const moves={ArrowUp:[0,-.1],ArrowDown:[0,.1],ArrowLeft:[.1,0],ArrowRight:[-.1,0]};
    if (moves[e.key]) { e.preventDefault(); orbit(...moves[e.key]); }
    if (e.key==='Home') reset();
    if (e.key==='q'||e.key==='e'){roll+=e.key==='q'?-.1:.1;draw();}
    if (e.key==='+' || e.key==='=') scale(1.2);
    if (e.key==='-') scale(1/1.2);
  };
  new ResizeObserver(draw).observe(canvas);
  return {
    inspect(select){
      if(!select&&!inspection) return;
      const cameras=cloud.alignment?.cameras??[];
      inspection=select?{select,cameras,...cameraBounds(cameras)}:null;
      highlight=false;
      reset();
    },
    photo(index,texture){
      inspection.index=index;
      highlight=!!texture?.counts.has(index);
      if(highlight){
        for(let i=0;i<mask.length;i++) mask[i]=texture.source[i]===index?255:0;
        selection(mask);
      }
      draw();
    },
    show(data) {
      inspection=null; highlight=false;
      mask=new Uint8Array(data.xyz.length/3); selection(mask);
      cloud=data; loadTexture(data); vertices(data.xyz); colors(data.rgb);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,data.faces,gl.STATIC_DRAW);
      clear(); reset();
    },
    measure(value){ measuring=value; clear(); },
    setPoints(value) { points=value; draw(); },
    scale,reset
  };
}
