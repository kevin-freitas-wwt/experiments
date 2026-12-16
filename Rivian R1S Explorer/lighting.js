// Static light probes, centred on the vehicle. Capture once after the scene's
// textures finish decoding. The vehicle is excluded to avoid self-reflections.
function makeLighting(gl,program,full){
 const cube=gl.TEXTURE_CUBE_MAP,side=gl.TEXTURE_CUBE_MAP_POSITIVE_X;
 const size=512,cache=new Map(),origin=[0,1.1,0];
 const faces=Array.from({length:6},(_,i)=>{
  const axis=i>>1,s=i%2?-1:1,forward=scale(axes[axis],s);
  const up=axis===1?[0,0,s]:[0,-1,0];
  return {eye:origin,forward,up,right:cross(forward,up)}
 });
 // Store 0..16 units of radiance in a portable sRGB render target. The hardware
 // performs the transfer on write/read, so filtering and blending stay linear.
 function texture(unit,levels){
  const t=gl.createTexture();
  gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(cube,t);
  gl.texStorage2D(cube,levels,gl.SRGB8_ALPHA8,size,size);
  gl.texParameteri(cube,gl.TEXTURE_MAX_LEVEL,levels-1);
  gl.texParameteri(cube,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  return t
 }
 const filter=program(full,`#version 300 es
 precision highp float;
 uniform highp samplerCube source;
 uniform vec3 right,up,forward;
 uniform int level;
 in vec2 uv;
 out vec4 result;
 void main(){
  vec2 xy=uv*2.-1.;
  vec3 n=normalize(forward+xy.x*right+xy.y*up);
  if(level<2){result=textureLod(source,n,float(level));return;}
  vec3 x=normalize(cross(up,n)),y=cross(n,x);
  // Levels 2..5 sample successively rougher GGX reflection lobes.
  // The last level stores cosine-weighted diffuse irradiance divided by pi.
  bool diffuse=level==6;
  int count=diffuse?192:level==2?20:48;
  float roughness=level==2?.125:level==3?.235:level==4?.4:.66;
  float a2=pow(roughness,4.);
  vec3 sum=vec3(0.);
  float weight=0.;
  vec2 spin=vec2(1.,0.);
  for(int i=0;i<count;i++){
   float r=(float(i)+.5)/float(count);
   float cosH=sqrt((1.-r)/(1.+(a2-1.)*r));
   float z=diffuse?sqrt(1.-r):2.*cosH*cosH-1.;
   if(z<=0.)break;
   vec3 d=n*z+(x*spin.x+y*spin.y)*sqrt(max(0.,1.-z*z));
   float pdf=diffuse?z/3.141593:a2/(12.56637*pow(cosH*cosH*(a2-1.)+1.,2.));
   float lod=.5*log2(512.*512.*6./(12.56637*float(count)*max(pdf,.0001)));
   float w=diffuse?1.:z;
   sum+=w*textureLod(source,d,clamp(lod,1.,6.)).rgb;
   weight+=w;
   spin=mat2(-.737369,.675490,-.675490,-.737369)*spin;
  }
  result=vec4(sum/weight,1.);
 }`);
 return function lightScene(scene,ready,drawFace){
  if(ready&&!cache.has(scene)){
   const previous=gl.getParameter(gl.FRAMEBUFFER_BINDING),viewport=gl.getParameter(gl.VIEWPORT);
   const fb=gl.createFramebuffer(),depth=gl.createRenderbuffer();
   const raw=texture(11,10),filtered=texture(12,7);
   gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
   gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,size,size);
   gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
   gl.viewport(0,0,size,size);
   faces.forEach((face,i)=>{
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,side+i,raw,0);
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    drawFace(face)
   });
   gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,null);
   gl.activeTexture(gl.TEXTURE11);gl.generateMipmap(cube);
   gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);gl.useProgram(filter);
   const u=k=>gl.getUniformLocation(filter,k);
   gl.uniform1i(u('source'),11);
   for(let level=0;level<=6;level++){
    gl.viewport(0,0,size>>level,size>>level);
    gl.uniform1i(u('level'),level);
    faces.forEach((f,i)=>{
     gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,side+i,filtered,level);
     for(let k of ['forward','up','right'])gl.uniform3fv(u(k),f[k]);
     gl.drawArrays(gl.TRIANGLES,0,3)
    })
   }
   gl.bindFramebuffer(gl.FRAMEBUFFER,previous);gl.viewport(...viewport);
   gl.deleteFramebuffer(fb);gl.deleteRenderbuffer(depth);gl.deleteTexture(raw);
   cache.set(scene,filtered)
  }
  gl.activeTexture(gl.TEXTURE12);gl.bindTexture(cube,cache.get(scene)||null);
  return cache.has(scene)
 }
}
