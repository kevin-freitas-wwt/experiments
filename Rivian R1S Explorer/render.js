// Small WebGL 2 studio renderer. Alpha stores a component ID for picking and outlines.
function renderer(canvas,refresh){
 const gl=canvas.getContext('webgl2',{alpha:true,antialias:false,premultipliedAlpha:false});
 if(!gl)throw Error('WebGL 2 is unavailable. Enable hardware acceleration or try another browser.');
 const {nodes,objects}=unpack();
 const landscape=`
 uniform sampler2D panorama;
 uniform float azimuthShift;
 vec3 envDirection(vec3 d){
  float a=cos(azimuthShift),b=sin(azimuthShift);
  return vec3(d.x*a+d.z*b,d.y,d.z*a-d.x*b);
 }
 uniform int room;
 vec3 horizon(vec3 ray,float blur){
  vec3 d=normalize(envDirection(ray));
  // Match the sun in the alpine panorama to the vehicle's key light.
  float elevation=asin(clamp(d.y,-1.,1.));
  float azimuth=dot(d.xz,d.xz)<1.e-10?0.:atan(d.z,d.x);
  vec2 uv=vec2(.385+azimuth/6.283185,(.5-elevation/3.14159)*(4096./2232.));
  vec3 backdrop=textureLod(panorama,uv,blur).rgb;
  return mix(vec3(.51,.493,.45),backdrop,smoothstep(-.14,-.057,d.y));
 }`;
 const sunCode=`
 uniform vec3 L;
 vec3 lightCoord(vec3 v){
  vec3 tangent=normalize(vec3(L.z,0.,-L.x));
  return vec3(dot(v,tangent),dot(v,cross(L,tangent)),-dot(v,L))/6.45;
 }`;
 const copies=`
 layout(location=3) in vec4 instance;
 mat3 turn(){
  float a=instance.w,c=cos(a),s=sin(a);
  return mat3(c,s,0.,-s,c,0.,0.,0.,1.);
 }`;
 const vert=`#version 300 es
 ${copies}
 layout(location=0) in vec3 position;
 layout(location=1) in vec3 normal;
 layout(location=2) in vec4 material;
 uniform mat3 rotation; uniform vec3 shift,eye,forward,right,up;
 uniform vec2 lens,offset;
 out vec3 p,n,base,local;
 flat out int kind;
 void main(){
 mat3 r=turn();local=r*position+instance.xyz;p=rotation*local+shift;n=rotation*r*normal;base=material.rgb;kind=int(material.a+.5);
 vec3 q=p-eye;
 float z=dot(q,forward);
 gl_Position=vec4(vec2(dot(q,right),dot(q,up))*lens+offset*z,1.0004*z-.030006,z);
 }`;
 const frag=`#version 300 es
 precision highp float;
 in vec3 p,n,base,local;
 precision highp sampler2DShadow;
 uniform sampler2DShadow shadow;
 uniform sampler2D atlas;
 uniform highp samplerCube lighting;
 uniform bool probeReady;
 uniform vec4 clipPlane,lights;
 uniform float charge,ghost;
 ${landscape}
 ${sunCode}
 float hash(vec2 p){
   vec3 v=fract(p.xyx*vec3(.1031,.103,.0973));
   v+=dot(v,v.yzx+33.33);
   return fract((v.x+v.y)*v.z);
 }
 float noise(vec2 p){
  vec2 q=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(q),hash(q+vec2(1,0)),f.x),mix(hash(q+vec2(0,1)),hash(q+1.),f.x),f.y);
 }
 float visibility(vec3 pos,float nl){
   vec3 coord=lightCoord(pos)*.5+.5;
   coord.z-=.0002+.0007*(1.-nl);
   float vis=0.;
   for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++)vis+=texture(shadow,coord+vec3(float(i),float(j),0.)*.00051);
   return vis/9.;
 }
 vec3 graphic(vec2 uv,float y,float height){
   return texture(atlas,vec2(.004+uv.x*.992,(y+(1.-uv.y)*height)/2048.)).rgb;
 }
 
 flat in int kind;
 uniform float id,cabin;
 uniform vec3 finish;
 uniform vec3 eye,color;
 out vec4 outColor;
 float band(float v,float a,float b,float e){return smoothstep(a-e,a+e,v)*(1.-smoothstep(b-e,b+e,v));}
 // Intersect the reflected ray with the same room used to capture the probe.
 // The outdoor terrain is close to the car. The surrounding ridges are at infinity.
 vec3 probeRay(vec3 R){
  const vec3 origin=vec3(0.,1.1,0.);
  if(room==2){
   if(R.y>=-.015||p.y<=0.)return R;
   vec3 ground=p-R*(p.y/R.y)-origin;
   return mix(R,normalize(ground),smoothstep(.015,.18,-R.y));
  }
  mat3 toRoom=mat3(.617,0.,.787,0.,1.,0.,.787,0.,-.617);
  vec3 dir=toRoom*R;
  vec3 bounds=mix(vec3(-7.,0.,-9.),vec3(7.,4.32,9.),step(vec3(0.),dir));
  vec3 t=(bounds-toRoom*p)/(dir+vec3(.000001));
  return normalize(p+R*max(1.,min(t.x,min(t.y,t.z)))-origin);
 }
 // Smooth highlight roll-off in linear light, followed by display encoding.
 vec3 displayRGB(vec3 x){
  vec3 extra=max(x-.52,0.);
  return pow(min(x,vec3(.52))+extra/(1.+extra/.48),vec3(1./2.2));
 }
 void main(){
 float cut=dot(vec4(p,1.),clipPlane);
 if(cut>0.)discard;
 vec3 V=normalize(eye-p),N=normalize(n);
 if(dot(V,N)<0.)N=-N;
 // Use local coordinates so the finish stays on the panel when it opens.
 vec2 enamel=vec2(local.x-.73*local.z,local.y+.31*local.z+.2*local.x);
 float span=max(length(dFdx(enamel)),length(dFdy(enamel)));
 float fleck=0.,flop=0.;
 if(kind==1){
  float resolved=1.-smoothstep(.00032,.0028,span);
  vec2 micro=enamel*1320.;
  float facet=hash(floor(micro));
  float facing=clamp(dot(V,N),0.,1.);
  flop=pow(1.-facing,1.75);
  float glint=pow(max(0.,cos(facet*83.+dot(V,vec3(9.,18.,6.)))),35.);
  fleck=finish.x*resolved*((facet-.5)*.115+.38*glint);
  // Two bands of orange peel tilt the clearcoat independently of the base.
  vec2 peel=enamel*204.;
  vec2 wav=vec2(noise(peel),noise(peel+39.))-.5;
  wav+=.46*(vec2(noise(peel*2.7),noise(peel*2.7+27.))-.5);
  N=normalize(N+vec3(wav.x,wav.y,wav.x-wav.y)*.0032*finish.z*(1.-smoothstep(.001,.006,span)));
 }
 vec3 R=reflect(-V,N);
 float h=R.y+.033*R.x-.024*p.y;
 float fres=pow(1.-max(dot(V,N),0.),4.);
 float nl=max(0.,dot(N,L)),sun=visibility(p,nl);
 float light=.59+.24*N.y+.4*nl*sun+.094*abs(N.z)+.065*max(0.,N.x);
 float sky=smoothstep(-.02,.65,h),floorLight=1.-smoothstep(-.8,-.23,h);
 vec3 direction=R,spec,energy=vec3(0.),illumination=vec3(1.);
 float env;
 if(probeReady){
  direction=probeRay(R);
  if(room==2)direction=envDirection(direction);
  float footprint=max(length(dFdx(direction)),length(dFdy(direction)));
  float lod=kind==2?.72:kind==1?1.32:kind==3?2.08:kind==6?1.92:kind==19?3.25:4.32;
  if(kind==1)lod+=1.3*(1.-finish.y);
  lod=clamp(max(lod,log2(max(.01,footprint*188.))),0.,5.);
  vec3 incident=textureLod(lighting,direction,lod).rgb*16.;
  vec3 indirect=textureLod(lighting,room==2?envDirection(N):N,6.).rgb*16.;
  if(room==2){
   // Integrated solar disk from the source HDR, aligned with the terrain shadow.
   vec3 solar=vec3(2.232,2.174,2.080);
   illumination=indirect*1.77+solar*.64*nl*sun;
   float width=.0009*exp2(1.78*(lod-1.));
   float lobe=width/pow(max(.0001,1.-max(dot(R,L),0.)+width),2.);
   energy=incident*(1.12+2.27*smoothstep(.15,.65,incident.g))+solar*.086*lobe*sun*step(.001,nl);
  }else{
   illumination=indirect*1.23+vec3(.25,.252,.26)*nl*sun;
   energy=incident;
  }
  energy*=.69+.31*sun;
  spec=displayRGB(energy*.97);
  env=dot(spec,vec3(.28,.54,.18));
  light=1.;
 }else{
 // Rays intersect an analytic studio cyclorama and rectangular diffusers.
 vec3 wall=p+R*(6.8/max(.2,length(R.xz)));
 float az=atan(wall.z,wall.x);
 float window=band(wall.y,1.65,4.78,.18)*band(wall.x,-6.7,2.65,.58);
 window*=.89+.11*smoothstep(0.,.05,abs(fract(wall.x*.48)-.5));
 float rail=band(wall.y,.01,.20,.08)*(.5+.5*cos(3.*az));
 float sweep=band(wall.y,-2.7,-.55,.74)*(.51+.46*sin(az*2.+.17));
 float ceiling=0.;
 if(R.y>.06){
  vec2 q=p.xz+R.xz*(5.4-p.y)/R.y;
  ceiling=band(q.x,-4.9,3.5,.74)*band(abs(q.y+.17*q.x),1.49,3.92,.47);
  ceiling+=band(q.x,-3.86,-3.24,.12)*band(q.y,-3.8,2.5,.76);
 }
 float panel=band(h+.18*R.z,.32,.6,.045)*smoothstep(-.35,.35,-R.x)
  +band(h-.21*R.x,.59,.94,.09)*smoothstep(-.25,.55,R.z)
  +band(h+.14*R.x,.04,.23,.025)*smoothstep(.65,.98,R.x);
 float strip=band(h,.08,.11,.018)*smoothstep(.28,.87,-R.z);
 float softbox=band(R.x+.19*R.z+.127*p.x+.12*p.y,-.63,-.155,.2)*smoothstep(.08,.48,h);
 env=.032+sky*.53+.29*floorLight+panel*.61+strip*.35;
 env+=.68*softbox+band(h,.06,.146,.075)*.19;
 env+=.41*band(h+.13*R.z,.78,.93,.116);
 float studio=band(wall.x-.6*wall.y,-6.7,-2.8,1.2)*band(wall.y,.25,5.2,.45);
 env=env*.65+.76*window+.23*rail+.5*sweep+.92*ceiling+.41*studio;
 float gradient=wall.y-.19*wall.x;
 env+=.22*band(gradient,-1.15,.51,.55)*band(wall.x,-5.7,4.5,.75);
 spec=mix(vec3(.94,.915,.887),vec3(.87,.942,1.),smoothstep(-.2,.6,h))*env;
 }
 float reflectance=room!=0?.6+.4*sun:.42+.58*sun;
 vec2 micro=vec2(local.x+local.z*.71,local.y+.39*local.z);
 float grain=hash(floor(micro*1480.))-.5;
 vec3 c=base*light;
 if(probeReady){
  vec3 bounce=pow(max(illumination,vec3(.001)),vec3(1./2.2));
  c=base*bounce;
  float grazing=pow(1.-clamp(dot(V,N),0.,1.),5.);
  float F=mix(.023,.049,finish.y)+(.93+.02*finish.y)*grazing;
  if(kind==1){
   float shoulder=smoothstep(.56,1.29,local.y);
   float flake=(.57+.54*shoulder+fleck+.019*grain);
   vec3 sheen=mix(vec3(1.),vec3(.91,1.035,1.16),flop*finish.x);
   vec3 pigment=pow(color,vec3(2.2))*flake*sheen*(1.+.23*flop*finish.x);
   vec3 coat=pigment*illumination*(1.-F);
   vec3 reflection=energy*(F+.203*finish.x*pigment);
   vec3 baseReflection=textureLod(lighting,direction,3.32).rgb*16.;
   reflection+=finish.x*baseReflection*(.081*pigment+.012)*(.54+flop+max(0.,fleck)*2.);
   c=displayRGB(coat+reflection);
  }else if(kind==2){
   c=displayRGB(vec3(.0015,.003,.005)+energy*(.067+.833*grazing));
  }else if(kind==6||kind==19){
   float brush=noise(vec2((local.x+local.z)*15.,local.y*1740.));
   vec3 metal=pow(base,vec3(2.2));
   c=displayRGB(metal*(.19*illumination+energy*(kind==6?1.42:.72))*(.96+.08*brush)+energy*.016);
  }else if(kind==3||kind==4){
   float k=kind==3?.021:.008;
   c=displayRGB(pow(base,vec3(2.2))*illumination+energy*(k+.15*grazing));
  }
 }
 if(kind==1&&!probeReady){
  float sparkle=max(0.,fleck);
  float flake=.78+.32*sky+.17*floorLight+.025*grain+.65*sparkle+.108*flop*finish.x;
  float shoulder=smoothstep(.64,1.275,local.y);
  float edge=exp(-pow(abs(local.y-1.248)*23.,2.))*abs(N.z);
  float arch=exp(-pow(abs(abs(local.x)-1.52)*1.62,2.))*abs(N.z);
  vec3 lacquer=color*light*flake*(.72+.48*shoulder+.19*arch);
  float gloss=exp(-pow(abs(h-.45)*3.7,2.));
  spec+=vec3(.85,.96,.84)*(gloss*arch*1.18+edge*.43);
  vec3 highlight=spec*(.119+.135*finish.y+.49*fres)*(.65+.42*shoulder)*reflectance;
  c=lacquer+highlight*(1.-.67*lacquer)+vec3(.02)*pow(max(0.,N.y),4.);
  c+=vec3(.015,.017,.018)*band(h,-.45,-.28,.105);
  c+=(room==2?.85:.35)*pow(max(0.,dot(R,L)),200.)*sun;
  c+=vec3(.94,.976,1.)*(.055+.15*fres)*pow(max(0.,dot(R,normalize(vec3(-.18,.26,.91)))),18.)*sun;
 }else if(kind==2&&!probeReady){
  float reflection=h+.12*R.x-.09*R.z+.085*p.x+.07*p.y;
  c=base*.18+spec*(.22+.49*fres)+vec3(.022,.039,.051)*sky;
  if(room!=1){
   float windshield=smoothstep(.48,.73,-N.x)*smoothstep(.25,.56,N.y);
   float wash=smoothstep(-.83,.41,-R.z+.26*R.x-.4*local.z);
   c+=vec3(.25,.26,.27)*windshield*(.28+.72*wash);
  }
  c+=vec3(.86,.93,1.)*(.113*band(reflection,.29,.485,.081)+.068*band(reflection,.63,.89,.24));
 }else if(kind==3&&!probeReady)c+=spec*(.14+.32*fres);
 else if(kind==4&&!probeReady)c+=spec*(.058+.13*fres);
 else if(kind==5)c+=.025*fres+.018*sky;
 else if(kind==6&&!probeReady){
  float brush=noise(vec2((local.x+local.z)*15.,local.y*1740.));
  c=base*(.20+env*.87+.23*light+.077*(brush-.5))+spec*.18;
 }
 else if(kind==19&&!probeReady)c=base*(.43+env*.42+.23*light)+spec*.17;
 else if(kind==7)c=base;
 else if(kind==8){
  float x=local.z+local.x*.69;
  float warp=local.y+.006*sin(11.*x)+.009*noise(vec2(x*4.,local.y*33.));
  float fiber=noise(vec2(x*15.,warp*740.));
  float knot=noise(vec2(x*2.5,warp*109.));
  c=base*(.62+.46*knot+.36*fiber+.05*grain)*light+.069*spec;
 }else if(kind==9||kind==18){
  float hide=noise(micro*633.)-.5;
  c=base*(.96*light+.067*grain+.106*hide)+spec*(.035+.15*fres);
  if(kind==18){
    vec2 q=vec2(local.z,local.y-.997*local.x);
    vec2 st=abs(fract(vec2(q.x,q.y)*vec2(14.,13.))-.5);
    float seam=min(st.x,st.y);
    float holes=1.-smoothstep(.11,.22,length(fract(q*209.)-.5));
    c*=.96+.064*smoothstep(0.,.25,seam)-.075*(1.-smoothstep(.01,.042,seam))-.16*holes;
  }
 }else if(kind==10||kind==11||kind==17){
  c=kind==10?graphic(base.xy,1.,572.):kind==11?graphic(base.xy,586.,408.):graphic(base.xy,1461.,555.);
  c+=spec*.033;
 }else if(kind==12||kind==13){
  vec2 d=local.xy-vec2(sign(local.x)*1.538,kind==12?.4169:.41665);
  float a=atan(d.y,d.x),r=length(d);
  vec2 uv=vec2(fract(.5+(1.5708-a*sign(local.z))/3.14159),(r-.316)/.056);
  float lettering=graphic(clamp(uv,0.,1.),kind==12?1001.:1100.,94.).r;
  c+=vec3(.015*sky+.036*fres+.015*grain+.081*lettering*abs(N.z));
 }else if(kind==14||kind==15){
  float glyph=kind==14?graphic(base.xy,1202.,117.).r:graphic(vec2(base.y,base.x),1320.,122.).r;
  c=kind==14?mix(base.zzz+.063,vec3(.83,.91,.99),glyph):mix(vec3(.049,.59,.79)*light,vec3(.027),glyph);
 }else if(kind==16){
  vec2 checks=fract(local.xz*19.);
  c*=.84+.09*step(.48,checks.x)+.11*step(.48,checks.y)+.32*grain;
  c+=.033*(1.-smoothstep(.01,.049,min(checks.x,checks.y)));
 }
 if(kind!=7&&kind!=10&&kind!=11&&kind!=17){
  if(probeReady){
   if(kind==8||kind==9||kind==18)c*=pow(illumination,vec3(1./2.2));
   c*=.89+.11*sun;
  }else c*=.77+.23*sun;
  if(cabin>.5){
   if(kind==2){
    c=.165*c+(room==1?vec3(.225,.217,.203):room==2?vec3(.105,.119,.126):vec3(.8,.835,.845));
   }else if(kind==6)c=c/(.84+.32*c);
   else c=c*1.23+.022+.025*max(N.y,0.);
  }
 }
 if(kind>=20){
  bool blink=local.z>0.?lights.y>.5:lights.z>.5;
  float edge=abs(local.z);
  bool front=kind==20;
  bool tail=kind==22||kind==23;
  if(front||tail){
   bool outside=edge>(front?.713:.727);
   if(outside&&blink)c=front?vec3(1.,.57,.014):vec3(1.,.07,.02);
   else if(tail&&lights.w>.5)c=vec3(1.,kind==23?.63:.14,.11);
   else if(!outside&&charge>=0.){
    float seg=clamp(floor((.5+local.z*.693)*12.),0.,11.);
    float fill=smoothstep(seg,seg+.76,charge);
    float seam=smoothstep(0.,.054,fract((.5+local.z*.693)*12.));
    c=mix(vec3(.039,.13,.095),vec3(.09,1.,.49),fill)*(.61+.39*seam);
   }else c=lights.x>.5?base:base*(front?.38:.27);
  }else if(kind==21)c=base*(lights.x>.5?1.:.32);
  else if(kind==24)c=base*(lights.w>.5?1.:.24);
  else if(kind==25)c=charge>=0.?vec3(.16,1.,.53):base*light;
  else if(kind==26&&blink)c=vec3(1.,.57,.014);
  else if(kind==27)c=lights.x>.5?vec3(.86,.96,1.):base*.47;
 }
 if(ghost>.5)c=mix(vec3(.125,.38,.49),vec3(.72,.94,1.),clamp(.14+fres*1.4+c.g*.83,0.,1.));
 if(-cut<min(.012,.002+fwidth(cut)*1.35))c=vec3(1.,.61,.085);
 outColor=vec4(c+grain*(kind==5?.026:.009),id/255.);
 }`;
 const full=`#version 300 es
 out vec2 uv;
 void main(){uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(uv*2.-1.,0.,1.);}`;
 const finish=`#version 300 es
 precision highp float;
 precision highp sampler2D;
 in vec2 uv;
 uniform sampler2D scene,depth,contactMap;
 // Depth viewed from below measures the clearance of real parts above each
 // patch of ground. Near contacts stay crisp, elevated panels cast softer shade.
 float contact(vec2 q){
  if(max(abs(q.x),abs(q.y))>3.8)return 0.;
  vec2 dir=vec2(.6235,.7818);
  float occlusion=0.;
  for(int i=0;i<20;i++){
   float t=(float(i)+.5)*.05;
   float h=texture(contactMap,.5+(q+dir*(.012+.42*t*t))/8.).r;
   occlusion+=exp(-h*mix(31.,5.8,t))*(1.-smoothstep(.55,.98,h));
   dir=mat2(-.737369,.675490,-.675490,-.737369)*dir;
  }
  return occlusion*.05;
 }
 uniform vec2 lens,px,offset;
 uniform vec3 eye,right,up,forward;
 uniform float chosen,spread,ground,halo;uniform vec4 lights; uniform vec4 clipPlane;
 ${landscape}
 out vec4 outColor;
 float dist(vec2 q){return .015003/(1.0002-texture(depth,q).r);}
 void main(){
 vec4 sample0=texture(scene,uv);
 vec3 c=sample0.rgb;
 float a=1.,obj=round(sample0.a*255.);
 if(obj<.5){
  vec2 u=(uv*2.-1.-offset)/lens;
  vec3 d=forward+right*u.x+up*u.y;
  vec2 q=(eye-d*(eye.y/(d.y==0.?.000001:d.y))).xz;
  vec2 b=max(abs(q)-vec2(1.72,.48),0.)/vec2(.78,.56);
  float shade=(.51*exp(-dot(b,b))+.19*exp(-dot(q,q)*.17))*(1.-spread*.86);
  vec2 wheel=(abs(q)-vec2(1.538+spread*.52,.85+spread*1.18))/vec2(.27,.16);
  shade+=.73*exp(-dot(wheel,wheel))*(1.-spread);
  shade*=1.-smoothstep(-.12,.3,dot(vec4(q.x,.03,q.y,1.),clipPlane));
  c=vec3(.055,.068,.078);
  a=d.y<0. && eye.y>0.?min(.94,shade)*ground*smoothstep(0.,.042,-d.y):0.;
  float touch=0.;
  if(ground>.5&&spread<.04&&eye.y>0.&&d.y<0.)
   touch=contact(q)*(1.-smoothstep(.0,.04,spread))*smoothstep(0.,.025,-d.y);
  a=1.-(1.-a)*(1.-.72*touch);
  vec3 studioFloor=sample0.rgb;
  if(room==1&&ground>.5&&eye.y>0.&&d.y<0.&&spread<.01){
   float x=-q.x-2.58,w=.21+.2*max(x,0.);
   float cone=smoothstep(.05,.88,x)*(1.-smoothstep(1.45,4.95,x))*exp(-pow(abs(abs(q.y)-.67)/w,2.));
   float brake=exp(-2.9*length(vec2(q.x-2.82,abs(q.y)-.66)));
   float glow=.32*cone*lights.x+.75*brake*lights.w;
   studioFloor+=glow*(x>0.?vec3(.36,.42,.46):vec3(.46,.012,0.));
  }
  if(room==1){
   c=studioFloor*(1.-a*.83);a=1.;
  }else if(room==2){c=sample0.rgb*(1.-.46*touch);a=1.;}
  else if(length(sample0.rgb)>.001){c=mix(c,sample0.rgb+.45*vec3(.36,.51,.56),.78);a=max(a,.56);}
 }else{
  float z=dist(uv),ao=0.;
  vec2 dir=vec2(.79,.612);
  vec2 radius=vec2(.064)*lens/z;
  for(int i=0;i<12;i++){
    vec2 o=dir*radius*(.05+.077*float(i));
    float dz=z-dist(uv+o);
    float other=z-dist(uv-o);
    float r=.128*(.05+.077*float(i));
    float nearA=dz*inversesqrt(dz*dz+r*r)*(1.-smoothstep(.04,.265,abs(dz)));
    float nearB=other*inversesqrt(other*other+r*r)*(1.-smoothstep(.04,.265,abs(other)));
    ao+=max(0.,nearA+nearB-.09);
    dir=mat2(-.737,.676,-.676,-.737)*dir;
  }
  c*=1.-min(.58,.049*ao)*(1.-smoothstep(.75,.97,c.g));
 }
 if(halo>.0){
  vec3 glow=vec3(0.);
  vec2 q=vec2(.51,.86);
  for(int j=0;j<12;j++){
   vec4 lit=texture(scene,uv+q*px*(2.+float(j)*1.54));
   float l=max(lit.g,lit.r);
   glow+=lit.rgb*smoothstep(.952,1.,l)*step(.001,lit.a);
   q=mat2(-.737,.676,-.676,-.737)*q;
  }
  c+=glow*halo*.046;
  a=max(a,min(.85,length(glow)*halo*.042));
 }
 if(chosen>.5){
  bool inside=obj==chosen;
  if(inside)c=mix(c,vec3(1.,.71,.08),.115);
  for(int i=0;i<8;i++){
    vec2 d=vec2(cos(.7854*float(i)),sin(.7854*float(i)))*px*2.3;
    if((round(texture(scene,uv+d).a*255.)==chosen)!=inside){c=vec3(1.,.69,.015);a=1.;break;}
  }
 }
 outColor=vec4(c*a,a);
 }`;
 function program(a,b){
  const prog=gl.createProgram();
  for(let [s,t] of [[a,gl.VERTEX_SHADER],[b,gl.FRAGMENT_SHADER]]){
   let shader=gl.createShader(t);gl.shaderSource(shader,s);gl.compileShader(shader);
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
   gl.attachShader(prog,shader);
  }
  gl.linkProgram(prog);if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog));
  return prog;
 }
 const model=program(vert,frag),post=program(full,finish);
 // Resolve the supersampled colour buffer separately from the full-resolution
 // component IDs. Filtering premultiplied colours avoids dark rims in Showroom.
 const resolve=program(full,`#version 300 es
 precision highp float;
 uniform highp sampler2D image;
 uniform vec2 pixel;
 uniform highp sampler2D zMap;
 uniform vec4 framing,grade;
 uniform vec3 focus;
 uniform vec2 photoLens,photoOffset;
 uniform vec3 look,horiz,vertical;
 uniform float height;
 float distanceAt(vec2 st){
  float z=texture(zMap,st).r;
  if(z<.999997)return .015003/(1.0002-z);
  vec2 p=(2.*st-1.-photoOffset)/photoLens;
  float slope=look.y+horiz.y*p.x+vertical.y*p.y;
  return slope<-.001&&height>.01?min(focus.z,-height/slope):focus.z;
 }
 in vec2 uv;
 out vec4 outColor;
 float luma(vec4 p){return dot(p.rgb,vec3(.299,.587,.114))+.94*(1.-p.a);}
 void main(){
  // Integrate the four quadrants of the destination pixel. At 2x resolution
  // these are exactly the four independent samples, with no browser rescaling.
  float scale=pixel.x*float(textureSize(image,0).x);
  vec2 d=pixel*min(.265,.32*max(0.,scale-1.));
  vec4 c=(texture(image,uv+d)+texture(image,uv-d)
         +texture(image,uv+vec2(d.x,-d.y))+texture(image,uv+vec2(-d.x,d.y)))*.25;
  vec2 halfPx=pixel*.61;
  float nw=luma(texture(image,uv-halfPx));
  float ne=luma(texture(image,uv+vec2(halfPx.x,-halfPx.y)));
  float sw=luma(texture(image,uv+vec2(-halfPx.x,halfPx.y)));
  float se=luma(texture(image,uv+halfPx));
  float high=max(max(nw,ne),max(sw,se)),low=min(min(nw,ne),min(sw,se));
  float contrast=high-low;
  if(contrast>max(.038,.105*high)){
   // Follow the edge for a short distance. Reject long taps that would smear
   // isolated details like the wheel lettering or a thin body panel gap.
   vec2 t=vec2((sw+se)-(nw+ne),(nw+sw)-(ne+se));
   t*=pixel/max(.12,max(abs(t.x),abs(t.y)));
   vec4 nearPair=(texture(image,uv+t*.43)+texture(image,uv-t*.43))*.5;
   vec4 farPair=(texture(image,uv+t*1.11)+texture(image,uv-t*1.11))*.5;
   float y=luma(farPair);
   vec4 filtered=(y<low||y>high)?nearPair:mix(nearPair,farPair,.38);
   c=mix(c,filtered,mix(.79,.48,smoothstep(1.,2.2,scale)));
  }
  if(grade.w>.5){
   // Thin-lens circle of confusion. Reject samples in front of an in-focus edge.
   float z=distanceAt(uv);
   float radius=min(24.,focus.y*abs(1./max(.12,z)-1./focus.x));
   if(radius>.41){
    vec4 sum=c;
    float w=1.;
    vec2 dir=vec2(.8,.6);
    for(int i=0;i<24;i++){
     vec2 at=uv+dir*sqrt((float(i)+.5)/24.)*radius*pixel;
     float sampleZ=distanceAt(at);
     float k=sampleZ<z-.11&&abs(sampleZ-focus.x)<abs(z-focus.x)?.028:1.;
     sum+=texture(image,at)*k;w+=k;
     dir=mat2(-.737369,.67549,-.67549,-.737369)*dir;
    }
    c=mix(c,sum/w,smoothstep(.41,1.5,radius));
   }
   vec2 frameUV=uv*framing.xy+framing.zw;
   vec3 rgb=c.rgb+(1.-c.a)*mix(vec3(.99),vec3(.887,.9,.91),smoothstep(.06,.96,length(frameUV-vec2(.51,.68))));
   rgb*=exp2(grade.x/2.2)*vec3(1.+grade.y*.14,1.+grade.y*.019,1.-grade.y*.16);
   rgb=(rgb-.42)*grade.z+.42;
   outColor=vec4(rgb,1.);
  }else outColor=vec4(c.rgb/max(.001,c.a),c.a);
 }`);

 const caster=program(`#version 300 es
 ${copies}
 layout(location=0) in vec3 position;
 uniform mat3 rotation; uniform vec3 shift;
 ${sunCode}
 out vec3 world;
 uniform bool floorPass;
 void main(){
  world=rotation*(turn()*position+instance.xyz)+shift;
  gl_Position=floorPass?vec4(world.xz/4.,world.y*2.-1.,1.):vec4(lightCoord(world),1.);
 }`,`#version 300 es
 precision highp float;
 uniform vec4 clipPlane;in vec3 world;void main(){if(dot(vec4(world,1.),clipPlane)>0.)discard;}`);
 const shadowBuffer=gl.createFramebuffer();
 gl.bindFramebuffer(gl.FRAMEBUFFER,shadowBuffer);gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
 function depthMap(size,compare){
  const tex=gl.createTexture();
  gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,tex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,size,size,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
  for(let k of [gl.TEXTURE_MAG_FILTER,gl.TEXTURE_MIN_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,compare?gl.LINEAR:gl.NEAREST);
  for(let k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
  if(compare)gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);
  return tex
 }
 const footprints=depthMap(1024,false),shadows=new Map();
 let contactKey='';
 gl.activeTexture(gl.TEXTURE3);
 gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,detailAtlas());
 gl.generateMipmap(gl.TEXTURE_2D);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 let outdoor,studio,lightScene;

 function keyLight(cam){
  const a=cam.sun||0;
  return cam.room===1?[.322,.8,.506]:cam.room===2?[.160061*cos(a)-.724759*sin(a),.670152,.160061*sin(a)+.724759*cos(a)]:[-.48,.8,.36]
 }
 // Index ranges and instance transforms share the owning part's transform and pick ID.
 const placements=[],instances=gl.createBuffer();
 function prepare(p){
  if(!p.runs?.length)return;
  let cursor=0;p.commands=[];
  for(const r of p.runs){
   if(r.start>cursor)p.commands.push({offset:p.offset+cursor*4,count:r.start-cursor});
   p.commands.push({offset:p.offset+r.start*4,count:r.count,instances:r.copies.length,base:placements.length*4});
   for(const a of r.copies)placements.push(...a);
   cursor=r.start+r.count
  }
  if(cursor<p.count)p.commands.push({offset:p.offset+cursor*4,count:p.count-cursor});
  delete p.runs
 }
 function submit(p,mode=0){
  if(mode===1){
   gl.drawElements(gl.TRIANGLES,p.glassCount,gl.UNSIGNED_INT,p.glassOffset);return
  }
  if(!p.commands){
   gl.drawElements(gl.TRIANGLES,p.count+(mode===2?p.glassCount:0),gl.UNSIGNED_INT,p.offset);return
  }
  gl.bindBuffer(gl.ARRAY_BUFFER,instances);
  for(const cmd of p.commands){
   if(cmd.instances){
    gl.enableVertexAttribArray(3);gl.vertexAttribPointer(3,4,gl.FLOAT,false,16,cmd.base);
    gl.drawElementsInstanced(gl.TRIANGLES,cmd.count,gl.UNSIGNED_INT,cmd.offset,cmd.instances);
    gl.disableVertexAttribArray(3)
   }else gl.drawElements(gl.TRIANGLES,cmd.count,gl.UNSIGNED_INT,cmd.offset)
  }
  if(mode===2&&p.glassCount)submit(p,1)
 }
 // Conservatively reject only boxes wholly outside a view or clip plane.
 function outside(p,cam){
  const v=sub(vadd(rotate(p.rotation,p.center),p.shift),cam.eye);
  const size=p.size,r=p.rotation;
  for(const plane of cam.planes){
   const [x,y,z,w]=plane;
   const span=abs(x*r[0]+y*r[1]+z*r[2])*size[0]+abs(x*r[3]+y*r[4]+z*r[5])*size[1]+abs(x*r[6]+y*r[7]+z*r[8])*size[2];
   if(dot(v,plane)+w+.5*span<-.0001)return true
  }
  return false
 }
 function viewPlanes(cam){
  const {forward,right,up,lens,offset,clip,eye}=cam;
  cam.planes=[[...forward,-.015],[-clip[0],-clip[1],-clip[2],-clip[3]-dot(clip,eye)]];
  for(let i=0;i<2;i++)for(let sign of [-1,1])
   cam.planes.push([...vadd(scale(forward,1+sign*offset[i]),scale(i?up:right,lens[i]*sign)),0])
 }
 // Enclosed internals stay available to part search, cuts, X-ray and disassembly.
 function assembled(cam,p){
  return cam.closed&&(p.name==='Battery cells'||p.name==='Stator and windings')
 }
 function updateLight(cam){
  // Cache the last pose per environment. Contact depth is independent of the sun.
  const poseKey=[cam.spread,!!cam.xray,...cam.clip,...Object.values(angles),...cam.visible.map(p=>p.id)].join(',');
  const light=keyLight(cam),key=poseKey+','+light.join(',');
  cam.poseKey=poseKey;
  if(!shadows.has(cam.room))shadows.set(cam.room,{texture:depthMap(2048,true)});
  const slot=shadows.get(cam.room);
  const contact=cam.ground&&cam.eye[1]>0&&cam.spread<.04&&contactKey!==poseKey;
  if(slot.key!==key||contact){
   gl.bindFramebuffer(gl.FRAMEBUFFER,shadowBuffer);gl.useProgram(caster);gl.enable(gl.DEPTH_TEST);
   const u=name=>gl.getUniformLocation(caster,name);
   const translation=u('shift'),rotation=u('rotation');
   gl.uniform3fv(u('L'),light);gl.uniform4fv(u('clipPlane'),cam.clip);
   function cast(map,size,floor){
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,map,0);
    gl.viewport(0,0,size,size);gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.uniform1i(u('floorPass'),floor);
    for(const p of cam.visible){
     if((cam.xray&&p.ghost)||assembled(cam,p))continue;
     if(floor&&p.lo[1]+p.shift[1]>.72&&p.rotation===identity)continue;
     gl.uniformMatrix3fv(rotation,false,p.rotation);
     gl.uniform3fv(translation,p.shift);submit(p)
    }
   }
   if(contact){cast(footprints,1024,1);contactKey=poseKey}
   if(slot.key!==key){
    gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(2.9,3);
    cast(slot.texture,2048,0);
    gl.disable(gl.POLYGON_OFFSET_FILL);slot.key=key
   }
  }
  gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,slot.texture)
 }
 let verts=new Float32Array(nodes.reduce((n,p)=>n+p.v.length,0));
 let idx=new Uint32Array(nodes.reduce((n,p)=>n+p.i.length,0));
 let vertex=0,index=0;
 for(let p of nodes){
  p.center=lerp(p.lo,p.hi,.5);p.size=sub(p.hi,p.lo);
  p.offset=index*4;
  for(let i of p.i)if(p.v[i*10+9]!==2)idx[index++]=vertex/10+i;
  p.count=index-p.offset/4;
  p.glassOffset=index*4;
  for(let i of p.i)if(p.v[i*10+9]===2)idx[index++]=vertex/10+i;
  p.glassCount=index-p.glassOffset/4;
  const step=max(1,Math.floor(p.v.length/1700))*10,corners=p.runs?.length?8:0;
  p.bounds=new Float32Array(3*(Math.ceil(p.v.length/step)+corners));
  let k=0;
  for(let j=0;j<corners;j++)for(let axis=0;axis<3;axis++)p.bounds[k++]=(j&(1<<axis)?p.hi:p.lo)[axis];
  for(let i=0;i<p.v.length;i+=step)for(let j=0;j<3;j++)p.bounds[k++]=p.v[i+j];
  prepare(p);p.occlusion={};
  verts.set(p.v,vertex);vertex+=p.v.length;
  delete p.v;delete p.i;
 }
 for(const p of parts)if(p.details)p.count=p.nodes.reduce((sum,n)=>sum+n.count,0);
 function buffer(t,data){gl.bindBuffer(t,gl.createBuffer());gl.bufferData(t,data,gl.STATIC_DRAW)}
 buffer(gl.ARRAY_BUFFER,verts);buffer(gl.ELEMENT_ARRAY_BUFFER,idx);
 for(let i=0;i<3;i++){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,i===2?4:3,gl.FLOAT,false,40,i*12)}
 gl.bindBuffer(gl.ARRAY_BUFFER,instances);
 gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(placements),gl.STATIC_DRAW);
 gl.vertexAttribDivisor(3,1);gl.vertexAttrib4f(3,0,0,0,0);
 verts=idx=null;
 const fb=gl.createFramebuffer(),tex=[gl.createTexture(),gl.createTexture()];
 const colorBuffer=gl.createFramebuffer(),resolved=gl.createTexture();
 let width=0,height=0;
 function draw(cam){
  const {w,h,eye,forward,right,up,lens}=cam;
  const screen=Math.min(devicePixelRatio,Math.sqrt(4800000/(cam.W*cam.H)),w/cam.W,h/cam.H);
  const dw=cam.output?.[0]||Math.round(cam.W*screen),dh=cam.output?.[1]||Math.round(cam.H*screen);
  if(dw!==canvas.width||dh!==canvas.height){canvas.width=dw;canvas.height=dh}
  viewPlanes(cam);updateLight(cam);
  gl.viewport(0,0,w,h);
  gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
  if(width!==w||height!==h){
   width=w;height=h;
   gl.bindFramebuffer(gl.FRAMEBUFFER,colorBuffer);
   gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,resolved);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
   for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.LINEAR);
   for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
   gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,resolved,0);
   gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
   tex.forEach((t,i)=>{
    gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,t);
    for(let prop of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,prop,gl.NEAREST);
    for(let prop of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,prop,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,i?gl.DEPTH_COMPONENT24:gl.RGBA8,w,h,0,i?gl.DEPTH_COMPONENT:gl.RGBA,i?gl.UNSIGNED_INT:gl.UNSIGNED_BYTE,null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,i?gl.DEPTH_ATTACHMENT:gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);
   });
  }
  function setup(prog){
   gl.useProgram(prog);
   const u=n=>gl.getUniformLocation(prog,n);
   for(let [name,v] of Object.entries({eye,forward,right,up}))gl.uniform3fv(u(name),v);
   gl.uniform3fv(u('L'),keyLight(cam));gl.uniform1f(u('azimuthShift'),cam.room===2?cam.sun||0:0);gl.uniform1i(u('room'),cam.room);gl.uniform1i(u('panorama'),4);gl.uniform2fv(u('lens'),lens);gl.uniform2fv(u('offset'),cam.offset);return u
  }
  gl.clearColor(0,0,0,0);
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  let lit=false;
  if(cam.room)lightScene??=makeLighting(gl,program,full);
  if(cam.room===1){
   studio??=makeStudio(gl,program,full,vert,sunCode,refresh);
   lit=studio(cam,setup,lightScene,submit)
  }
  if(cam.room===2){
   // Allocate the high-resolution maps and terrain only if this environment is used.
   outdoor??=makeOutdoor(gl,program,full,landscape,sunCode,refresh);
   lit=outdoor(cam,setup,lightScene)
  }
  gl.enable(gl.DEPTH_TEST);
  let u=setup(model);gl.uniform1i(u('lighting'),12);gl.uniform1i(u('probeReady'),lit?1:0);gl.uniform1i(u('shadow'),2);gl.uniform1i(u('atlas'),3);
  gl.uniform3fv(u('finish'),cam.finish);gl.uniform3fv(u('color'),cam.color);gl.uniform1f(u('cabin'),cam.cockpit?1:0);
  gl.uniform4fv(u('clipPlane'),cam.clip);gl.uniform4fv(u('lights'),cam.lights);
  gl.uniform1f(u('charge'),cam.charge);gl.uniform1f(u('ghost'),0);
  let shift=u('shift'),id=u('id'),rot=u('rotation');
  const solid=[],glass=[],ghost=[];
  for(let p of cam.visible){
   if(assembled(cam,p)||outside(p,cam))continue;
   if(cam.xray&&p.ghost)ghost.push(p);
   else {solid.push(p);if(p.glassCount)glass.push(p)}
  }
  function emit(p,mode=0){
   gl.uniformMatrix3fv(rot,false,p.rotation);
   gl.uniform3fv(shift,p.shift);gl.uniform1f(id,p.pickId);
   submit(p,mode);
  }
  // Opaque exterior and seats populate depth first. Cache proven occlusion only
  // for an identical camera and pose, never on the first frame of a new view.
  const viewKey=[cam.poseKey,...eye,...forward,...lens,...cam.offset,w,h].join(',');
  for(const p of solid)if(p.group<3)emit(p);
  for(const p of solid)if(p.group>=3){
   if(!cam.closed||cam.active){emit(p);continue}
   const q=p.occlusion;
   if(q.handle&&q.view===viewKey&&gl.getQueryParameter(q.handle,gl.QUERY_RESULT_AVAILABLE)){
    if(!gl.getQueryParameter(q.handle,gl.QUERY_RESULT))continue;
    emit(p);continue
   }
   q.handle??=gl.createQuery();q.view=viewKey;
   gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE,q.handle);emit(p);
   gl.endQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE)
  }
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.CONSTANT_ALPHA,gl.ONE_MINUS_CONSTANT_ALPHA,gl.ONE,gl.ZERO);
  for(const p of glass.sort((a,b)=>dot(sub(b.center,a.center),forward))){
   gl.blendColor(0,0,0,cam.cockpit?(cam.room!==0?.13:.95):p.name==='Windshield'?.745:p.name.includes('front door')?.82:.9);
   emit(p,1)
  }
  if(ghost.length){
   // Only blend the nearest shell surface. Preserve the assembly ID underneath it.
   gl.uniform1f(u('ghost'),1);
   gl.colorMask(false,false,false,false);
   for(const p of ghost)emit(p,2);
   gl.colorMask(true,true,true,false);gl.depthFunc(gl.EQUAL);
   gl.blendColor(0,0,0,cam.xray);
   for(const p of ghost)emit(p,2);
   gl.depthFunc(gl.LESS);gl.colorMask(true,true,true,true)
  }
  gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.FRAMEBUFFER,colorBuffer);gl.disable(gl.DEPTH_TEST);
  gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,footprints);
  u=setup(post);gl.uniform1i(u('contactMap'),2);gl.uniform1i(u('scene'),0);gl.uniform1i(u('depth'),1);
  gl.uniform4fv(u('lights'),cam.lights);gl.uniform4fv(u('clipPlane'),cam.clip);gl.uniform1f(u('halo'),cam.room===1?.4:.0);gl.uniform1f(u('chosen'),cam.chosen);gl.uniform1f(u('spread'),cam.spread);
  gl.uniform1f(u('ground'),cam.ground);gl.uniform2f(u('px'),1/w,1/h);
  gl.drawArrays(gl.TRIANGLES,0,3);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,dw,dh);
  gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,resolved);
  gl.useProgram(resolve);
  const loc=name=>gl.getUniformLocation(resolve,name),settings=cam.photo;
  gl.uniform1i(loc('zMap'),1);
  gl.uniform4f(loc('grade'),settings?.ev||0,settings?.temp||0,settings?.contrast||1,settings?1:0);
  if(settings){
   const f=settings.mm,focus=max(.15,settings.focus);
   const radius=cam.W*f*f/(72000*settings.aperture);
   gl.uniform3f(loc('focus'),focus,radius,cam.room===1?17:72);
   gl.uniform4fv(loc('framing'),cam.tile||[1,1,0,0]);
   gl.uniform2fv(loc('photoLens'),cam.lens);gl.uniform2fv(loc('photoOffset'),cam.offset);
   gl.uniform3fv(loc('look'),cam.forward);gl.uniform3fv(loc('horiz'),cam.right);gl.uniform3fv(loc('vertical'),cam.up);
   gl.uniform1f(loc('height'),cam.eye[1])
  }
  gl.uniform1i(gl.getUniformLocation(resolve,'image'),0);
  gl.uniform2f(gl.getUniformLocation(resolve,'pixel'),1/dw,1/dh);
  gl.drawArrays(gl.TRIANGLES,0,3);
  gl.bindTexture(gl.TEXTURE_2D,tex[0]);
  return !cam.room||lit
 }
 function pick(x,y){
  const pixel=new Uint8Array(4);gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
  gl.readPixels(Math.floor(x*width),Math.floor((1-y)*height),1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);return objects[pixel[3]-1];
 }
 return {draw,pick}
}
// Draw the screen graphics and embossed markings locally. No fonts or images are fetched.
function detailAtlas(){
 const c=document.createElement('canvas');c.width=1024;c.height=2048;
 const g=c.getContext('2d'),white='#edf4f7',muted='#9cabb4',mint='#a1d9ba',cyan='#6bc5fa';
 function fill(color,x,y,w,h,r=0){g.fillStyle=color;g.beginPath();g.roundRect(x,y,w,h,r);g.fill()}
 function text(t,x,y,s,color=white,weight=500,align='left'){
  g.fillStyle=color;g.textAlign=align;g.font=weight+' '+s+'px sans-serif';g.fillText(t,x,y)
 }
 function line(color,w,pts){
  g.beginPath();pts.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));
  g.strokeStyle=color;g.lineWidth=w;g.lineJoin='round';g.lineCap='round';g.stroke()
 }
 function circle(x,y,r,color){g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,tau);g.fill()}
 function climate(y){
  fill('#11161c',0,y,1024,76);text('72°',37,y+48,31);text('AUTO',116,y+45,16,muted);
  text('72°',941,y+48,31);
  for(let i=0;i<8;i++){
   const x=242+78*i;
   if(i===2)fill('#3a4853',x-26,y+11,52,52,15);
   g.strokeStyle=white;g.lineWidth=2;g.beginPath();g.arc(x,y+36,12,0,tau);g.stroke();
   if(i%3===0)line(white,2,[[x-5,y+36],[x+6,y+36],[x+1,y+31]]);
   if(i%3===1)circle(x,y+36,4,white);
   if(i%3===2)line(white,2,[[x-4,y+40],[x,y+29],[x+4,y+40],[x,y+38],[x-4,y+40]]);
  }
 }
 fill('#202c32',0,0,1024,576);
 g.save();g.beginPath();g.rect(0,0,1024,500);g.clip();
 g.save();g.translate(512,220);g.rotate(-.35);
 for(let i=-18;i<20;i++){
  for(let j=-10;j<10;j++){
   let w=47+sin(j)*3,h=32;
   fill(sin(i*19+j*3.8)>.88?'#314a40':'#2e373d',i*52,j*37,w,h,3)
  }
  line('#53616a',i%4===0?3:1,[[i*52-2,-400],[i*52-2,480]]);
  line('#465055',i%3===0?3:1,[[-680,i*37-2],[680,i*37-2]]);
 }
 g.restore();
 let coast=[[770,-10],[712,73],[733,161],[675,216],[681,313],[732,354],[757,445],[711,529],[1040,540],[1040,-10]];
 line('#427791',6,coast);g.fillStyle='#1d465e';g.fill();
 let road=[[652,-10],[608,88],[621,160],[567,242],[566,332],[611,411],[610,500]];
 line('#75848f',10,road);line('#424f59',6,road);
 line('#253e50',14,[[464,341],[566,303],[567,242],[621,160],[608,88],[537,114]]);
 line(cyan,7,[[464,341],[566,303],[567,242],[621,160],[608,88],[537,114]]);
 circle(464,341,21,'#356f8b');circle(464,341,12,white);circle(464,341,8,cyan);
 text('South Lake Tahoe',332,239,19,'#d1d8d8');text('Lake Tahoe',798,291,20,'#77a9bf');
 fill('#151e23',24,59,264,70,15);text('Search',77,102,24);circle(54,92,11,white);circle(54,92,8,'#151e23');
 line(white,3,[[61,99],[67,105]]);
 fill('#131b21',24,297,255,177,18);text('NOW PLAYING',46,331,14,muted,700);
 fill('#5a8574',44,351,59,59,6);line('#ece1ac',4,[[49,399],[68,371],[77,383],[86,375],[97,401]]);
 text('Evergreen',118,376,22);text('Road trip',118,401,17,muted);
 text('◀◀       II       ▶▶',85,451,20);
 fill('#11171b',0,0,1024,41);text('R1S    /    QUAD',28,28,18,white,600);text('68°F      10:24 AM',842,28,18);
 g.restore();climate(500);
 g.save();g.translate(0,584);g.beginPath();g.rect(0,0,1024,416);g.clip();
 fill('#e6e5e1',0,0,1024,416);
 fill('#c8d0c6',0,0,344,416);
 for(let i=0;i<18;i++)line('#d8ddd9',6,[[0,i*28],[344,i*28-99]]);
 for(let i=0;i<7;i++)line('#dde0db',7,[[i*68-135,0],[i*68,416]]);
 line('#f8f6ed',14,[[0,271],[85,234],[163,258],[211,197],[344,157]]);
 circle(164,256,22,'#3477b7');circle(164,256,9,'white');
 fill('#fff',18,16,304,51,9);text('N       Donner Summit',36,48,21,'#15191b',600);
 g.save();g.scale(1,.8);fill('#46494a',463,57,109,259,27);
 fill('#91948e',467,61,101,246,28);
 fill('#212429',473,118,89,163,19);
 fill('#24292b',457,128,121,11,5);
 fill('#ee6155',471,289,93,7,3);
 g.restore();text('P',777,182,114,'#181b1d',600,'center');
 text('68°F',876,45,20,'#151718',500);
 text('81%',843,364,22,'#304732',600);fill('#609971',698,349,129,12,6);
 g.restore();
 fill('#000',0,1000,1024,455);
 for(let i=0;i<2;i++){
  text('MICHELIN       PILOT SPORT  S 5       '+(i?'305/45 R22':'275/50 R22'),512,1070+99*i,45,'white',800,'center');
 }
 text('Q U A D',512,1288,94,'#d9e6ee',800,'center');
 text('R I V I A N',512,1417,110,'white',800,'center');
 g.save();g.translate(0,1460);fill('#14191d',0,0,1024,580);
 text('Rear climate',47,76,37);text('AUTO',858,72,24,mint);
 for(let i=0;i<2;i++){
  const x=290+i*444;
  circle(x,270,145,'#2b343d');circle(x,270,137,'#161d24');text('72°',x,302,90,white,500,'center');
  text('−',x-90,281,36,cyan);text('+',x+90,281,36,'#ed937d')
 }
 climate(481);g.restore();
 return c
}

