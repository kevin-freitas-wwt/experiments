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
    uniform vec2 scale, shift;
    uniform float size;
    varying lowp vec4 tint;
    void main(){
      float x = angles.x * position.x - angles.y * position.z;
      float z = angles.y * position.x + angles.x * position.z;
      float y = angles.z * position.y - angles.w * z;
      z = angles.w * position.y + angles.z * z;
      float w = 1.0 - .16 * z;
      gl_Position = vec4(vec2(x,y)*scale+shift*w, -z*.29, w);
      gl_PointSize = max(1.,size/w);
      coords=uv; tint = vec4(color,1.);
    }`);
  shader(gl.FRAGMENT_SHADER, `
    precision mediump float;
    uniform bool points, textured;
    uniform sampler2D atlas;
    varying highp vec2 coords;
    varying lowp vec4 tint;
    void main(){
      if(!points){ gl_FragColor=textured?texture2D(atlas,coords):tint; return; }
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
  const uniforms = Object.fromEntries(['angles','shift','scale','size','points','textured'].map(k=>[k,gl.getUniformLocation(program,k)]));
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
  function render() {
    queued = false;
    if (!cloud || !canvas.clientWidth) return;
    const ratio = Math.min(2.5,window.devicePixelRatio);
    const w = Math.round(canvas.clientWidth*ratio), h = Math.round(canvas.clientHeight*ratio);
    if (w!==canvas.width || h!==canvas.height) {
      canvas.width = w; canvas.height = h;
      gl.viewport(0,0,w,h);
    }
    const c=Math.cos(yaw), s=Math.sin(yaw), a=Math.cos(pitch), b=Math.sin(pitch);
    const mobile=matchMedia('(max-width:760px) and (min-height:601px)').matches;
    const offsetY=panY+(mobile?64*ratio/h:.07);
    const usableHeight=mobile ? h-163*ratio : h*.9;
    const unit = Math.min(w*cloud.fit[0], usableHeight*cloud.fit[1])*zoom;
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
      const q=s*x+c*z, d=1-.16*(b*y+a*q);
      return [((1+panX)*w+unit*(c*x-s*z)/d)/(2*ratio),
              ((1-offsetY)*h-unit*(a*y-b*q)/d)/(2*ratio),d];
    };
    const anchors=marks.map(mark=>project(...mark));
    overlay.replaceChildren();
    function shape(type,values){
      const item=document.createElementNS('http://www.w3.org/2000/svg',type);
      for(const [name,value] of Object.entries(values)) item.setAttribute(name,value);
      overlay.append(item);
    }
    if(anchors.length===2){
      const [[x1,y1],[x2,y2]]=anchors;
      shape('line',{x1,y1,x2,y2});
    }
    for(const [cx,cy] of anchors) shape('circle',{cx,cy,r:5});

    ctx.clearRect(0,0,180,180);
    ctx.font = 'bold 22px monospace';
    ctx.lineWidth = 3;
    ctx.textAlign='center'; ctx.textBaseline='middle';
    for (const [x,y,label,col] of [[c,b*s,'X','#ff847a'],[0,-a,'Y','#7fe6b2'],[-s,b*c,'Z','#79baff']]) {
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
    zoom=1; panX=panY=0; draw();
  }
  function scale(factor) { zoom=clamp(zoom*factor,.25,8); draw(); }
  function orbit(x,y) { yaw-=x; pitch=clamp(pitch+y,-1.55,1.55); draw(); }
  const touches = new Map();
  const distance = ([p,q]) => Math.hypot(q.clientX-p.clientX,q.clientY-p.clientY);
  canvas.onpointerdown = e=>{
    if (touches.size>=2 || e.button!==0) return;
    canvas.setPointerCapture(e.pointerId);
    touches.set(e.pointerId,e);
    tap=measuring && touches.size===1?e:null;
  };
  canvas.onpointerup=e=>{
    if(tap && tap.pointerId===e.pointerId && project) pick(e.offsetX,e.offsetY);
    tap=null;
    touches.delete(e.pointerId);
  };
  canvas.onlostpointercapture=canvas.onpointercancel=e=>touches.delete(e.pointerId);
  canvas.onpointermove=e=>{
    const old=touches.get(e.pointerId);
    if (!old) return;
    if(tap && Math.hypot(e.clientX-tap.clientX,e.clientY-tap.clientY)<5) return;
    tap=null;
    const dx=e.clientX-old.clientX, dy=e.clientY-old.clientY;
    const before=distanceIfPair();
    touches.set(e.pointerId,e);
    if (touches.size===2) {
      panX+=dx/canvas.clientWidth; panY-=dy/canvas.clientHeight;
      scale(distanceIfPair()/before);
    } else orbit(dx*.008,dy*.008);
  };
  function distanceIfPair() { return touches.size===2?Math.max(1,distance([...touches.values()])):1; }
  canvas.addEventListener('wheel',e=>{
    e.preventDefault(); scale(Math.exp(-e.deltaY*(e.ctrlKey ? .009 : .0015)));
  }, {passive:false});
  canvas.ondblclick=()=>{if(!measuring) reset();};
  canvas.onkeydown=e=>{
    const moves={ArrowUp:[0,-.1],ArrowDown:[0,.1],ArrowLeft:[.1,0],ArrowRight:[-.1,0]};
    if (moves[e.key]) { e.preventDefault(); orbit(...moves[e.key]); }
    if (e.key==='Home') reset();
    if (e.key==='+' || e.key==='=') scale(1.2);
    if (e.key==='-') scale(1/1.2);
  };
  new ResizeObserver(draw).observe(canvas);
  return {
    show(data) { cloud=data; loadTexture(data); vertices(data.xyz); colors(data.rgb); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,data.faces,gl.STATIC_DRAW); clear(); reset(); },
    measure(value){ measuring=value; clear(); },
    setPoints(value) { points=value; draw(); },
    scale,reset
  };
}
