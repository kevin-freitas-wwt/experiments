// Render an alpine pullout in the vehicle's metre-based coordinate system.
// The backdrop supplies distant light and scenery only. Road, banks, rocks and
// grasses have world positions, so a camera move produces real parallax.
function makeOutdoor(gl,program,full,landscape,sunCode,refresh){
 let ready=0;
 const anisotropy=gl.getExtension('EXT_texture_filter_anisotropic');
 function load(unit,source,color,wrap){
  const texture=gl.createTexture();
  gl.activeTexture(gl.TEXTURE0+unit);
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([...color,255]));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,wrap?gl.REPEAT:gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  if(wrap&&anisotropy)gl.texParameterf(gl.TEXTURE_2D,anisotropy.TEXTURE_MAX_ANISOTROPY_EXT,
   Math.min(8,gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  const image=new Image();
  image.onload=()=>{
   const limit=gl.getParameter(gl.MAX_TEXTURE_SIZE);
   let pixels=image;
   if(image.width>limit){
    pixels=document.createElement('canvas');
    pixels.width=limit;pixels.height=Math.round(limit*image.height/image.width);
    pixels.getContext('2d').drawImage(image,0,0,pixels.width,pixels.height)
   }
   gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,texture);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
   gl.generateMipmap(gl.TEXTURE_2D);if(++ready===5)refresh()
  };
  image.src=source
 }
 load(12,alpineLight,[50,50,50],false);
 load(4,skySource,[188,209,225],false);
 load(5,gravelSource,[152,141,127],true);
 load(7,turfSource,[118,117,75],true);
 load(6,meadowSource,[117,124,75],true);

 const sky=program(full,`#version 300 es
 precision highp float;
 in vec2 uv;
 uniform vec2 lens,offset;
 uniform bool capture;
 uniform highp sampler2D radiance;
 uniform vec3 right,up,forward;
 ${landscape}
 out vec4 color;
 void main(){
  vec2 xy=(uv*2.-1.-offset)/lens;
  vec3 d=forward+right*xy.x+up*xy.y;
  if(capture){
   // The HDR and display panoramas share the same yaw. Leave the solar disk
   // to the direct-light calculation so a tiny bright spot cannot alias.
   vec3 ray=normalize(d);
   vec2 st=vec2(.385+atan(ray.z,ray.x)/6.283185,.5-asin(ray.y)/3.141593);
   vec3 hdr=(exp2(textureLod(radiance,st,0.).rgb*23.)-1.)/48.;
   color=vec4(min(hdr,vec3(12.))/16.,0.);
  }else color=vec4(horizon(d,.56),0.);
 }`);
 const terrain=program(`#version 300 es
 layout(location=0) in vec3 pos;
 layout(location=1) in vec3 attr;
 uniform vec3 eye,forward,right,up;
 uniform vec2 offset,lens;
 out vec3 world,data;
 void main(){
  world=pos;data=attr;
  vec3 v=pos-eye;
  float z=dot(v,forward);
  gl_Position=vec4(vec2(dot(v,right),dot(v,up))*lens+offset*z,1.00011*z-.030002,z);
 }`,`#version 300 es
 precision highp float;
 precision highp sampler2DShadow;
 uniform sampler2DShadow shadow;
 uniform sampler2D gravel,meadow,turf;
 uniform vec3 eye;
 uniform vec4 clipPlane;
 uniform float ground,spread;
 uniform bool capture;
 in vec3 world,data;
 out vec4 color;
 ${sunCode}
 float hash2(vec2 p){
  vec3 v=fract(p.xyx*vec3(.11369,.13787,.10987));
  v+=dot(v,v.yzx+19.19);
  return fract((v.x+v.y)*v.z);
 }
 float valueNoise(vec2 p){
  vec2 q=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash2(q),hash2(q+vec2(1,0)),f.x),mix(hash2(q+vec2(0,1)),hash2(q+1.),f.x),f.y);
 }
 float occlusion(vec2 q){
  vec2 b=max(abs(q)-vec2(1.72,.46),0.)/vec2(.73,.58);
  float ao=(.48*exp(-dot(b,b))+.11*exp(-dot(q,q)*.16))*(1.-spread*.95);
  vec2 tire=(abs(q)-vec2(1.538+spread*.52,.85+spread*1.18))/vec2(.25,.154);
  ao+=.81*exp(-dot(tire,tire))*(1.-spread);
  ao*=1.-smoothstep(-.12,.3,dot(vec4(q.x,.03,q.y,1.),clipPlane));
  return min(.91,ao)*ground;
 }
 float castShadow(){
  vec3 tc=lightCoord(world)*.5+.5;
  float sum=0.;
  for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)
   sum+=texture(shadow,tc+vec3(vec2(i,j)*.00089,-.00036));
  return (1.-sum/9.)*ground*(1.-smoothstep(.04,.76,spread));
 }
 void main(){
  vec2 q=world.xz;
  float distanceToEye=distance(eye,world);
  vec3 c;
  if(data.z<.5){
   // Blend differently oriented samples, retaining the stone size at every angle.
   float mottling=valueNoise(q*.72)+.35*valueNoise(q*2.9)-.675;
   vec2 uv=q/3.;
   vec3 g=texture(gravel,uv).rgb;
   vec3 g2=texture(gravel,mat2(.6,-.8,.8,.6)*uv+vec2(.15,.69)).rgb;
   g=mix(g,g2,smoothstep(-.23,.21,mottling));
   g=g*vec3(.97,.99,1.045)*(.94+.17*mottling);
   float track=abs(abs(q.y-.32*sin(.4*q.x))-.86);
   g*=1.-.048*(1.-smoothstep(.08,.28,track+.06*mottling));
   vec3 grass=texture(meadow,q/14.).rgb;
   vec3 growth=texture(meadow,mat2(.8,.6,-.6,.8)*q/25.).rgb;
   grass=mix(grass,growth,.39)*vec3(1.09,1.15,1.22)+vec3(.064,.068,.075);
   vec3 fine=texture(turf,q/2.85).rgb;
   grass*=mix(vec3(1.),fine/vec3(.46,.46,.292),.86);
   grass=mix(grass,vec3(.55,.595,.342),.14*smoothstep(4.,12.,distanceToEye));
   float blend=smoothstep(-.38,.42,data.x+mottling*.74+(g.g-.55)*.85);
   c=mix(g,grass,blend)*data.y;
   if(ground>.0&&dot(q,q)<25.){
    c*=1.-occlusion(q);
    c*=mix(vec3(1.),vec3(.47,.51,.59),castShadow());
   }
  }else if(data.z<1.5){
   vec2 st=q+vec2(world.y*.83,world.y*.31);
   float grain=texture(gravel,st*1.38).g;
   grain+=.33*valueNoise(st*22.)+.51*valueNoise(st*9.)-.48;
   c=vec3(.435,.415,.398)*data.x*(.57+grain*.82);
  }else{
   c=mix(vec3(.215,.236,.13),vec3(.706,.662,.43),data.y)*data.x;
  }
  float haze=smoothstep(10.,64.,distanceToEye);
  c=mix(c,vec3(.725,.799,.828),haze*.27);
  if(capture)c=pow(max(c,vec3(0.)),vec3(2.2))*.78/16.;
  color=vec4(c,(1.-smoothstep(44.,88.,length(q)))*smoothstep(.014,.46,eye.y));
 }`);

 const vao=gl.createVertexArray();
 gl.bindVertexArray(vao);
 const verts=[],indices=[];
 const add=(x,y,z,a,b,k)=>{verts.push(x,y,z,a,b,k);return verts.length/6-1};
 let seed=73213;
 function rand(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
 function edge(x,z){
  const track=.32*sin(.4*x)+.037*x*sin(.183*x);
  return abs(z-track)-3.21-1.45*Math.exp(-.045*x*x)+.24*sin(x*1.1+z)+.11*sin(3*x-1.9*z)
 }
 function elevation(x,z){
  const border=edge(x,z),r=Math.hypot(x,z);
  const ridge=.142+.112*cos(x*.43+z*.22)+.07*sin(z*.92+x*.61)+.032*sin(3.7*z+x*2.4);
  return smooth((border+.24)/2.45)*ridge+smooth((r-8)/21)*(.46*sin(z*.27)*cos(x*.19)+.22*cos(x*.39-z*.47))+
   .015*smooth((r-3)/3)*sin(x*2.1+z)*cos(z*3.3)
 }
 // Dense near the road. Larger triangles on the receding hills.
 const steps=184;
 function axis(i){
  const t=i*2/steps-1;
  return 13*t+81*t**7
 }
 for(let i=0;i<=steps;i++)for(let j=0;j<=steps;j++){
  const x=axis(i),z=axis(j),y=elevation(x,z);
  const dx=(elevation(x+.06,z)-y)/.06,dz=(elevation(x,z+.06)-y)/.06;
  const light=clamp((.67-.16*dx-.725*dz)/Math.hypot(1,dx,dz),0,1);
  const a=add(x,y,z,edge(x,z),.531+.7*light,0);
  if(i*j){const b=a-steps-1;indices.push(a-1,a,b,b,b-1,a-1)}
 }
 function rock(x,z,r){
  const y=elevation(x,z),n=7,base=verts.length/6,aspect=.57+.58*rand(),height=.45+.61*rand(),angle=rand()*tau;
  // Bake a soft footprint and a short down-sun shadow into nearby terrain vertices.
  const radius=2.7*r+.1;
  for(let i=0;i<=steps;i++){
   const a=axis(i)-x;
   if(abs(a)>radius)continue;
   for(let j=0;j<=steps;j++){
    const b=axis(j)-z;
    if(abs(b)>radius)continue;
    const dist=Math.hypot(a+.12*r,(b+.38*r)/aspect);
    verts[(i*(steps+1)+j)*6+4]*=.46+.54*smooth((dist-.74*r)/(.9*r+.09))
   }
  }
  for(let j=0;j<3;j++)for(let k=0;k<n;k++){
   let a=angle+k*tau/n,rad=r*(.77+.38*rand())*[1,.88,.54][j];
   let light=.48+.26*j+.16*rand()+.27*(.85*sin(a)+.19*cos(a));
   const q=add(x+rad*cos(a),y+r*height*([-.35,.38,.79][j]+.13*rand()),z+rad*sin(a)*aspect,light,0,1);
   const next=q+1-(k===n-1?n:0);
   if(j)indices.push(q,next,q-n,next,next-n,q-n)
  }
  for(let j=1;j<n-1;j++)indices.push(base+2*n,base+2*n+j,base+2*n+j+1)
 }
 for(let i=0;i<400;i++){
  let x=rand()*35-17.5,z=(rand()<.5?1:-1)*(2.3+rand()**2*9);
  let b=edge(x,z);
  if(b<-.38)continue;
  rock(x,z,(.024+.38*rand()**6)*(.26+.74*smooth(b/1.5)))
 }
 for(let i=0;i<7300;i++){
  let x=rand()*24-12,z=(rand()<.5?1:-1)*(3+rand()**1.1*6);
  if(edge(x,z)<-.26)continue;
  let y=elevation(x,z),h=(.034+.092*rand()**3),tint=.77+.36*rand();
  for(let j=0;j<7;j++){
   const angle=tau*rand(),dx=cos(angle),dz=sin(angle),w=.0015+.0026*rand(),a=rand()*.055,b=a+h*.43;
   let q=add(x+dx*a-w*dz,y-.009,z+dz*a+w*dx,tint,.26,2);
   add(x+dx*a+w*dz,y-.009,z+dz*a-w*dx,tint,.26,2);
   add(x+dx*b+.012,y+h*(.46+.54*rand()),z+dz*b,tint,rand()*.42+.58,2);
   indices.push(q,q+1,q+2)
  }
 }
 const count=indices.length;
 for(const [target,data] of [[gl.ARRAY_BUFFER,new Float32Array(verts)],[gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(indices)]]){
  gl.bindBuffer(target,gl.createBuffer());gl.bufferData(target,data,gl.STATIC_DRAW)
 }
 for(let i=0;i<2;i++){
  gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,3,gl.FLOAT,false,24,i*12)
 }
 gl.bindVertexArray(null);
 function render(cam,setup,probe){
  function view(program){
   const u=setup(program);
   gl.uniform1i(u('capture'),probe?1:0);
   if(probe){
    for(let k of ['eye','right','up','forward'])gl.uniform3fv(u(k),probe[k]);
    gl.uniform2f(u('lens'),1,1);gl.uniform2f(u('offset'),0,0)
   }
   return u
  }
  // Keep environment pixels unselectable. The subsequent vehicle pass has
  // its own depth range so cutaways, exploded parts and underside views work.
  gl.disable(gl.DEPTH_TEST);gl.uniform1i(view(sky)('radiance'),12);gl.drawArrays(gl.TRIANGLES,0,3);
  if(!probe&&cam.eye[1]<=.014)return;
  const u=view(terrain);
  gl.uniform4fv(u('clipPlane'),cam.clip);
  gl.uniform1i(u('shadow'),2);gl.uniform1i(u('gravel'),5);gl.uniform1i(u('meadow'),6);gl.uniform1i(u('turf'),7);
  gl.uniform1f(u('ground'),probe?0:cam.ground);gl.uniform1f(u('spread'),cam.spread);
  gl.bindVertexArray(vao);
  gl.enable(gl.DEPTH_TEST);gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ZERO);
  gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,0);
  gl.bindVertexArray(null);gl.disable(gl.BLEND);gl.clear(gl.DEPTH_BUFFER_BIT)
 }
 return (cam,setup,lightScene)=>{
  const lit=lightScene(2,ready===5,probe=>render(cam,setup,probe));
  render(cam,setup,null);
  return lit
 }
}
