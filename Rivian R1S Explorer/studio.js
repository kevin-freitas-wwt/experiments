// New York concept space. Room axes run across the storefront, up and into the gallery.
// Keep architecture in a separate mesh so it never acquires vehicle selection IDs.
function studioGeometry(){
 const prev=current;
 current={v:[],i:[],lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity]};
 let seed=1321;
 const rand=()=>((seed=seed*16807%2147483647)/2147483647);
 const m=material,oak=m('e4b687',2),edge=m('b97e4e',2),birch=m('f0c191',2),white=m('f3f0e9'),iron=m('34332f'),alum=m('989792',7),
 chalk=m('f0eee7',6),lamp=m('fff9e8',4),brass=m('a47b4a',7),pot=m('ebe6d6'),soil=m('423528');
 const bookColors=['30464a','f1eacf','b94e33','416e6e','e5af40','365270','e6dac2','262a28'];
 function plant(p,h,n){
  const pt=(...a)=>vadd(p,scale(a,h));
  const s=h<.65?.16:.119;
  lathe(pot,p,1,[[0,0],[0,h*s*.64],[.018*h,h*s*.85],[.08*h,h*s],[.195*h,h*s],[.196*h,h*s*.92],[.17*h,h*s*.92]],20);
  cyl(soil,pt(0,.18,0),s*h*.94,.01*h,1,18);
  for(let i=0;i<n;i++){
   const a=i*2.39996+rand()*.36,t=(i+.5)/n,b=.18+(.092+.72*t)*(.79+rand()*.21),
   r=(.26-t*.165)*(.7+rand()*.5),len=.115+rand()*.186,w=.031+rand()*.034;
   const at=(d,y,k=0)=>pt(d*sin(a)+k*cos(a),y,d*cos(a)-k*sin(a));
   tube(m('616335'),pt(0,.18,0),at(r*.62,b),.004*h,.0018*h,4,false);
   const leaf=m(['36572b','577537','304a28','74863c','496832','254424'][i%6],5);
   grid(leaf,4,7,(u,v)=>{
    const f=sin(PI*v),k=(u*2-1)*w*pow(max(0,f),.73);
    return at(r*.62+len*v*(1.15-.67*t),b+len*(v*(t*.73-.55)+f*.193)+abs(k)*.31+k*sin(12*a)*.62,k)
   });
  }
 }
 // Vertical fins, recessed screens, listening stations and book shelves.
 const cx=-1.85,cz=8.91,r=3.52,step=PI/13;
 function arcPoint(a,u,y,d){return [cx+sin(a)*(r-d)+u*cos(a),y,cz-cos(a)*(r-d)+u*sin(a)]}
 for(let j=-6;j<=6;j++){
  const a=j*step,pt=(...q)=>arcPoint(a,...q);
  const board=(mat,x,y,z,w,h,l)=>box(mat,pt(x,y,z),[w,h,l],0,-a,1);
  board(oak,0,1.49,.35,.79,2.98,.057);
  box(birch,arcPoint(a-step/2,0,1.49,.105),[.038,2.98,.55],0,-a+step/2,1);
  for(let y of [.542,2.35])board(birch,0,y,.104,.79,.035,.44);
  if((j+6)%3===0){
   for(let y of [1.13,1.76])board(oak,0,y,.105,.79,.034,.43);
   plant(pt(.18,1.78,.12),.39,17);
   plant(pt(-.195,1.15,.12),.32,15);
   for(let i=0;i<7;i++){
    let h=.18+rand()*.18;
    board(m(bookColors[i]),-.318+i*.043,.56+h/2,.11,.04,h,.21);
    board(white,-.318+i*.043,.6,.003,.03,.01,.002);
    board(m(bookColors[7-i]),.18,1.17+i*.032,.12,.26,.029,.19);
   }
   lathe(white,pt(.21,.56,.08),1,[[0,.055],[.09,.114],[.095,.11],[.022,.065]],18);
  }else{
   board(m('e7bc99'),0,1.71,.195,.777,1.25,.19);
   board(iron,0,1.737,.091,.659,1.105,.042);
   grid(m('ffffff',[10,11,14,15][(j+7)%4]),1,1,(u,v)=>pt((u-.5)*.622,2.27-v*1.064,.068));
   board(white,0,.825,.186,.766,.53,.19);
   for(let i=0;i<5;i++)board(alum,-.207,.996-.016*i,.089,.21-.08*rand(),.007,.002);
   pipe(iron,arc(0,PI,14,t=>pt(.16+.096*cos(t),.872+.103*sin(t),.025)),.011);
   for(let s of [-1,1])tube(iron,pt(.16+s*.098,.84,.026),pt(.16+s*.057,.84,.026),.049);
   if(j%2===0)for(let s of [-1,1])board(m('c7cace'),s*.102,.235,-.075,.199,.47,.35);
  }
  if(j%3!==2)plant(pt(-.12,2.37,.074),.325+rand()*.16,15);
  for(let i=0;i<4;i++)board(m(bookColors[(i+j+8)%8]),.18,2.39+i*.036,.1,.246,.033,.175);
  if(j%2===0)lathe(pot,pt(.18,2.515,.09),1,[[0,.05],[.06,.08],[.165,.034],[.22,.036]],20);
 }
 lathe(edge,[cx,0,cz],1,[[2.98,.03],[2.98,3.91],[3.09,3.91],[3.09,.03]],128);
 for(let rad of [4.08]){
  ring(brass,[cx,3.29,cz],1,rad,.031,144);
  ring(lamp,[cx,3.273,cz],1,rad+.019,.022,144);
  for(let a=-1.55;a<1.65;a+=.25)tube(alum,arcPoint(a,0,3.31,r-rad),arcPoint(a,0,4.4,r-rad),.004,.004,5);
 }
 // Street glazing and structural columns.
 streetBlock();
 for(let y of [.07,3.28,4,4.36]){
  box(white,[6.945,y,0],[.124,.094,18]);
  box(white,[0,y,8.945],[14,.094,.123]);
 }
 for(let z=-9;z<9;z+=1.5)box(white,[6.96,2.2,z],[.127,4.4,.065]);
 for(let x=-7;x<=7;x+=1.4)box(white,[x,2.2,8.96],[.065,4.4,.123]);
 for(let [x,z] of [[2.7,7.32],[-5.96,5.85],[6.61,3.35],[6.61,-3.35],[-6,-5.85]]){
  box(white,[x,2.2,z],[.305,4.4,.305]);
  for(let y of [.1,3.65,4.03])box(white,[x,y,z],[.36,.1,.36]);
 }
 // Painted ribbed deck, I-beams, ducts and individually aimed gallery lights.
 box(chalk,[0,4.46,0],[14.1,.14,18.1]);
 for(let x=-6.98;x<7;x+=.235)box(chalk,[x,4.35,0],[.115,.096,18.05]);
 for(let z=-8.9;z<9;z+=2.95){
  box(chalk,[0,4.125,z],[14,.35,.06]);
  for(let y of [3.946,4.292])box(chalk,[0,y,z],[14,.035,.264]);
 }
 for(let x of [-5.06,2.66]){
  cyl(chalk,[x,3.685,0],.256,18,2,40);
  for(let z=-8.5;z<9;z+=1.16)ring(chalk,[x,3.685,z],2,.255,.008,32);
 }
 for(let x of [-6.23,-3.69,-.51,1.55,4.03,6.16]){
  box(chalk,[x,3.71,0],[.048,.061,18]);
  for(let z=-8.65;z<9;z+=.895){
   const top=[x,3.628,z],end=[x+rand()*.17-.085,3.433,z-.081];
   tube(chalk,top,[x,4.35,z],.008,.008,6);
   tube(chalk,top,end,.058,.058,12);
   tube(lamp,end,vadd(end,scale(sub(end,top),.03)),.05,.05,12);
  }
 }
 // Opposite wall and material library. Letters are outlined in room coordinates.
 box(white,[0,9,-9.04],[14,18,.09]);
 box(m('e5e0d6'),[-7.05,9,0],[.11,18,18]);
 function sign(center,side,unitSize){
  const at=(u,y)=>vadd(center,scale(side?[0,y,u]:[-u,y,0],unitSize));
  const letters=[[[0,0],[0,1],[.59,1],[.75,.85],[.75,.61],[.59,.46],[0,.46],[.41,.46],[.79,0]],[[.39,1],[.39,0]],[[0,1],[.38,0],[.77,1]],[[.39,1],[.39,0]],[[0,0],[.39,1],[.78,0],null,[.11,.31],[.65,.31]],[[0,0],[0,1],[.78,0],[.78,1]]];
  letters.forEach((path,j)=>path.forEach((b,i)=>{
   const a=path[i-1];if(!a||!b)return;
   const point=p=>at(p[0]+(j-2.5)*1.37-.39,p[1]);
   const d=sub(point(b),point(a)),pos=lerp(point(a),point(b),.5);
   box(iron,pos,side?[.048,Math.hypot(...d)+.027,.14*unitSize]:[Math.hypot(...d)+.027,.14*unitSize,.048],0,side?Math.atan2(d[2],d[1]):Math.atan2(d[1],d[0]),side?0:2)
  }));
  badge(at(0,2.41),unitSize*.94,side?0:2,m('e9ab26',7));
 }
 sign([0,2.21,-8.949],false,.44);
 sign([-6.95,2.405,0],true,.384);
 for(let x of [-5.06,5.06]){
  box(edge,[x,1.63,-8.78],[3.83,3.26,.39]);
  for(let i=-3;i<=3;i++)box(oak,[x+i*.53,.425,-8.48],[.522,.85,.52]);
  for(let y of [.87,1.645,2.42,3.196]){
   box(oak,[x,y,-8.42],[3.78,.045,.55]);
   box(lamp,[x,y-.03,-8.3],[3.74,.017,.04]);
  }
  for(let i=-2;i<3;i++)for(let j=0;j<3;j++){
   if((i+j)%3===0)plant([x+i*.67,.894+j*.775,-8.35],.55,18);
   else box(m(bookColors[i+2+j]),[x+i*.67,1.09+j*.775,-8.46],[.44,.386,.13],.023)
  }
 }
 box(oak,[0,.466,-6.85],[4.17,.89,.775],.038);
 box(white,[0,.928,-6.85],[4.24,.065,.88],.015);
 plant([1.53,.962,-6.85],.56,19);
 for(let z of [-5.68,0,5.68]){
  box(edge,[-6.28,.395,z],[.9,.79,3.93]);
  box(birch,[-6.28,.81,z],[1.02,.059,3.98]);
  for(let i=-3;i<=3;i++){
   box(oak,[-5.81,.426,z+i*.555],[.066,.736,.548]);
   box(m(bookColors[i+3]),[-6.478,1.128,z+i*.55],[.09,.566,.441],.016,-.135);
   box(white,[-6.142,.845,z+i*.55],[.16,.007,.217]);
  }
 }
 // Consultation area and window plants.
 function table(x,z){
  cyl(m('706d64'),[x,.009,z],1.81,.018,1,80);
  cyl(edge,[x,.384,z],.205,.748,1);
  cyl(oak,[x,.771,z],.921,.073,1,64);
  plant([x,.811,z],.374,17);
  for(let a=0;a<6;a++){
   let b=a*PI/3;
   const pt=(u,y,d)=>[x+1.19*sin(b)+u*cos(b)+d*sin(b),y,z+1.19*cos(b)-u*sin(b)+d*cos(b)];
   box(m('a98767'),pt(0,.466,0),[.48,.093,.462],.042,b,1);
   box(oak,pt(0,.79,.215),[.49,.17,.07],.033,b,1);
   for(let i of [-1,1])for(let j of [-1,1])tube(edge,pt(.202*i,.02,.193*j),pt(.164*i,j===1?.79:.468,.176*j),.021,.026,8);
  }
 }
 table(4.37,5.282);table(-4.23,-5.217);
 for(let [x,z,h] of [[5.995,7,2.81],[5.71,6.32,1.13],[6.19,2.06,2.35],[5.56,2.17,.986],[6.02,-2.96,2.736],[4.5,-7,2.01],[-5.27,3.42,2.46],[-5.79,-3.635,1.78],[-2.74,-7.05,2.11]])plant([x,0,z],h,79);
 const floorStart=current.i.length;
 quad(m('bfbab3',1),[-40,0,-40],[40,0,-40],[40,0,40],[-40,0,40]);
 const mesh=current;current=prev;
 return {vertices:new Float32Array(mesh.v),indices:new Uint32Array(mesh.i),floorStart};
}

// Metres from the corner of the two window walls. The two rectified photographs
// supply only the far vertical surfaces. Every horizontal surface has its own depth.
function streetBlock(){
 const asphalt=material('777677',8),concrete=material('d5d1c8',9),metal=material('414543',16);
 const image=material('ffffff',17),sky=material('f6fbff',18);
 const at=(x,y,z)=>[7+x,y,9+z];
 const walk=3.5,farCurb=13.75,front=17,extent=45;
 // Draw only the exposed road strips, leaving the studio's floor clear.
 function paving(mat,x0,z0,x1,z1,h){
  quad(mat,at(x0,h,z0),at(x1,h,z0),at(x1,h,z1),at(x0,h,z1))
 }
 paving(asphalt,walk,-extent,farCurb,extent,-.16);
 paving(asphalt,-extent,walk,walk,farCurb,-.16);
 paving(asphalt,farCurb,walk,extent,farCurb,-.16);
 // Four raised sidewalks with a 15 cm curb. Stop them at the outer walls.
 for(const [x0,x1] of [[-extent,walk],[farCurb,extent]])
  for(const [z0,z1] of [[-extent,walk],[farCurb,extent]]){
   if(x1===walk&&z1===walk){
    paving(concrete,0,z0,x1,z1,-.01);
    paving(concrete,x0,0,0,z1,-.01);
   }else paving(concrete,x0,z0,x1,z1,-.01);
   const x=x1===walk?walk:farCurb,z=z1===walk?walk:farCurb;
   quad(concrete,at(x,-.01,z0),at(x,-.01,z1),at(x,-.16,z1),at(x,-.16,z0));
   quad(concrete,at(x0,-.01,z),at(x1,-.01,z),at(x1,-.16,z),at(x0,-.16,z));
  }
 // The original panorama was levelled and sampled onto two vertical planes.
 // The ground-to-horizon spans are 101 and 90 source pixels at 1.45 m eye height.
 function wall(x,z,dx,dz,park=false){
  let span=park?22.8:14.65;
  grid(image,1,1,(u,v)=>at(x+dx*u,span*(1-v)-.015,z+dz*u));
 }
 // Texture placement uses each wall's real length, its normal and its position.
 // A recessed end to each cross street keeps the corner sightlines open.
 for(let swap of [false,true]){
  const pt=(x,y,z)=>swap?at(z,y,x):at(x,y,z);
  const row=(a,b,d,park)=>swap?wall(d,a,0,b-a,park):wall(a,d,b-a,0,park);
  row(-extent,0,front,swap);
  row(front,extent,front,false);
  row(0,front,40,false);
  row(front,extent,0,!swap);
  row(-extent,front,-41,false);
  for(let z of [-extent,extent]){
   quad(sky,pt(-extent,-1,z),pt(extent,-1,z),pt(extent,40,z),pt(-extent,40,z))
  }
  // Street furniture marks the near curb and gives the moving camera a nearby reference.
  for(let u of [-17,-13,-9,-5,-1,2.7]){
   const p=pt(u,-.01,2.88);
   lathe(metal,p,1,[[0,.108],[.08,.108],[.125,.076],[.76,.069],[.79,.08],[.815,.068],[.84,.055],[.855,0]],14);
   cyl(material('c8c8b8',16),vadd(p,[0,.703,0]),.072,.034,1,14);
  }
  for(let u of swap?[-14.9,.64]:[-11.3]){
   const p=pt(u,-.01,2.8);
   lathe(metal,p,1,[[0,.205],[.12,.205],[.17,.137],[.72,.128],[.83,.078],[5.16,.058],[5.23,.081],[5.25,0]],16);
   tube(metal,pt(u,4.78,2.8),pt(u,5.16,3.66),.041,.029,8);
   tube(metal,pt(u,5.16,2.8),pt(u,5.16,4.08),.044,.044,8);
   box(metal,pt(u,5.14,4.33),swap?[.79,.14,.31]:[.31,.14,.79]);
  }
 }
}

function makeStudio(gl,program,full,vehicleVertex,sunCode,refresh){
 const {vertices,indices,floorStart}=studioGeometry(),vao=gl.createVertexArray();
 gl.bindVertexArray(vao);
 for(const [target,data] of [[gl.ARRAY_BUFFER,vertices],[gl.ELEMENT_ARRAY_BUFFER,indices]]){
  gl.bindBuffer(target,gl.createBuffer());gl.bufferData(target,data,gl.STATIC_DRAW)
 }
 for(let i=0;i<3;i++){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,i===2?4:3,gl.FLOAT,false,40,i*12)}
 gl.bindVertexArray(null);
 // Reflect the moving panels, wheels and paint into the same floor image as the room.
 const paintMirror=program(vehicleVertex,`#version 300 es
 precision highp float;
 in vec3 p,n,base;
 flat in int kind;
 uniform vec3 color;
 uniform vec4 clipPlane;
 out vec4 result;
 void main(){
  if(dot(vec4(p,1.),clipPlane)>0.||p.y<0.)discard;
  vec3 c=kind==1?color:base;
  if(kind==2)c=vec3(.135);
  if(kind>=10&&kind<20)c=vec3(.17);
  result=vec4(c*(.77+.19*n.y+.12*n.z),0.);
 }`);
 const roomProgram=program(`#version 300 es
 layout(location=0) in vec3 position;
 layout(location=1) in vec3 normal;
 layout(location=2) in vec4 material;
 uniform vec3 eye,right,up,forward;
 uniform vec2 lens,offset;
 out vec3 p,n,world;
 out vec4 mat;
 void main(){
  p=position;n=normal;mat=material;
  world=vec3(.617*p.x+.787*p.z,p.y,.787*p.x-.617*p.z);
  vec3 v=world-eye;
  float z=dot(v,forward);
  gl_Position=vec4(vec2(dot(v,right),dot(v,up))*lens+offset*z,1.0004*z-.030006,z);
 }`,`#version 300 es
 precision highp float;
 precision highp sampler2DShadow;
 precision highp sampler2D;
 uniform sampler2D cement,wood,street,prints,mirrorTex;
 uniform sampler2DShadow shadow;
 uniform int pass;
 uniform vec3 eye,mainEye,mainDir;
 uniform vec2 resolution;
 uniform vec4 tileView;
 uniform float ground;
 in vec3 p,n,world;in vec4 mat;
 out vec4 frag;
 ${sunCode}
 vec3 localDir(vec3 v){return vec3(.617*v.x+.787*v.z,v.y,.787*v.x-.617*v.z);}
 float spot(vec2 t){return exp(-dot(t,t));}
 float soft(vec2 c,vec2 size){return spot((p.xz-c)/size);}
 // Only show exterior fragments through the inside of one of the window openings.
 // This also applies to the virtual camera below the floor and to all six probe faces.
 vec3 city(int k,vec3 v,vec3 N){
  vec2 edge=vec2(7.,9.);
  vec2 d=p.xz-edge;
  vec2 t=vec2(-1.);
  if(d.x>0.&&v.x<-.00001)t.x=-d.x/v.x;
  if(d.y>0.&&v.z<-.00001)t.y=-d.y/v.z;
  float hit=max(t.x,t.y);
  vec3 w=p+v*hit;
  if(hit<0. || hit>distance(eye,world) || w.y<0. ||
     any(greaterThan(abs(w.xz),edge+.001)))discard;
  if(pass!=1&&dot(w-vec3(0.,1.,0.),localDir(mainDir))< -3.35)discard;
  vec3 c=mat.rgb;
  if(k==17){
   bool side=abs(N.x)>.5;
   float along=side?d.y:d.x,across=side?d.x:d.y;
   bool park=(side&&along<=0.&&abs(across-17.)<.1)||
             (!side&&along>=17.&&abs(across)<.1);
   float span=park?22.8:14.65;
   float x=along/span+(park?.969:.984);
   if(across>30.)x+=.47;
   if(along>16.9&&!park)x=(along-17.)/span+(side?.98:.82);
   float u=abs(fract(x*.5)*2.-1.);
   // Continue the brick bays around the far corner without mirroring the trees there.
   if(!park&&along>16.9&&side)u=.98-.206*abs(fract((along-17.)/6.04)*2.-1.);
   vec2 uv=vec2((u+float(park))*.5,1.-(p.y+.015)/span);
   vec2 low=vec2(float(park)*.5,0.);
   uv=clamp(uv,low+.003,low+vec2(.497,.997));
   c=texture(street,uv).rgb;
   if(along>16.9&&!park){
    float sky=smoothstep(.90,.99,min(c.r,min(c.g,c.b)))*smoothstep(7.,9.,p.y);
    c*=mix(side?vec3(.78,.774,.762):vec3(.98,.927,.877),vec3(1.),sky);
   }
   c*=.84+.16*smoothstep(0.,.36,p.y);
   c=mix(c,vec3(.976,.985,1.),smoothstep(span*.86,span,p.y));
  }else if(k==8||k==9){
   float grain=texture(cement,p.xz*.47).r-.34;
   float cloud=texture(cement,p.xz*.108).r-.34;
   vec2 curb=min(abs(d-3.5),abs(d-13.75));
   if(k==9){
    vec2 line=abs(fract(d/1.53+.5)-.5);
    float joint=1.-smoothstep(.002,.006+fwidth(line.x),min(line.x,line.y));
    c*=1.+grain*2.45+cloud*1.6-.21*joint;
    c*=.77+.23*smoothstep(.0,2.25,max(d.x,d.y));
    c*=.69+.31*max(N.y,0.);
    c*=1.-.39*exp(-max(0.,17.-max(d.x,d.y))*2.);
    vec2 foot=vec2(min(abs(d.x-2.7),abs(mod(d.x+3.,4.)-2.)),d.y-2.88);
    if(d.x>d.y)foot=vec2(min(abs(d.y-2.7),abs(mod(d.y+3.,4.)-2.)),d.x-2.88);
    c*=1.-.49*spot(foot*4.)-.15*spot((foot+vec2(.27,.08))*vec2(2.,6.));
    vec2 pole=d.x>d.y?vec2(min(abs(d.y+14.9),abs(d.y-.64)),d.x-2.8):vec2(abs(d.x+11.3),d.y-2.8);
    c*=1.-.56*spot(pole*2.5);
   }else{
    c*=.94+3.45*grain+1.92*cloud;
    float channel=abs(min(abs(d.x-8.625),abs(d.y-8.625))-2.55);
    c*=1.-.07*exp(-channel*channel*.83);
    c*=1.-.32*exp(-min(curb.x,curb.y)*5.);
    vec2 road=abs(d-8.625);
    float zebra=0.;
    if(road.x<4.88&&abs(road.y-6.85)<1.33)zebra=step(.55,fract(d.x*.94));
    if(road.y<4.88&&abs(road.x-6.85)<1.33)zebra=step(.55,fract(d.y*.94));
    c=mix(c,vec3(.85,.84,.8)+grain,zebra*.88);
    if(min(road.x,road.y)<.092&&max(road.x,road.y)>9.)c=vec3(.93,.71,.31)+grain;
   }
  }else if(k==16){
   c*=.82+.18*N.y+.23*N.z+.13*N.x;
   c+=.18*pow(max(0.,reflect(-v,N).y),6.);
  }
  float incidence=abs(t.x>t.y?v.x:v.z);
  c=mix(c,vec3(.87,.909,.96),.048+.18*pow(1.-incidence,3.)+.0028*hit);
  return c*vec3(1.012,1.015,1.021)+vec3(.102,.102,.097);
 }
 void main(){
  int k=int(mat.w+.5);
  vec3 v=normalize(localDir(eye-world)),N=normalize(n);
  if(dot(v,N)<0.)N=-N;
  if(k==8||k==9||k>=16){
   vec3 outside=city(k,v,N);
   // Window daylight has far greater radiance than the display-referred room.
   frag=vec4(pass==1?pow(outside,vec3(2.2))*vec3(3.1,3.27,3.48)/16.:outside,0.);
   return;
  }
  if(k==1&&((p.x>7.&&v.x<0.)||(p.z>9.&&v.z<0.)))discard;
  if(pass!=1){
   if(k==1){if(mainEye.y<.004)discard;}
   else{
    // Only lift off the ceiling. Keep upper window frames and transoms at high angles.
    if(mainEye.y>3.16&&mainDir.y<-.12&&
       (k==6||(p.y>3.36&&(k==4||k==7))))discard;
    if(dot(world-vec3(0.,1.,0.),mainDir)<-3.35)discard;
   }
  }
  vec3 R=reflect(-v,N);
  float h=p.y,day=smoothstep(-5.,7.,p.x);
  float a=.743+.144*day+.161*N.y+.136*N.x-.038*N.z;
  a*=.75+.25*smoothstep(0.,.32,h);
  vec3 c=mat.rgb;
  if(k==1){
   vec2 uv=p.xz*.432;
   float grit=texture(cement,uv).r-.34;
   float micro=texture(cement,uv*3.61).r-.34;
   vec2 tile=abs(fract(p.xz*.323+.35)-.5);
   float seam=1.-smoothstep(.0002,.0009+fwidth(p.x)*.2,min(tile.x,tile.y));
   float ao=.33*soft(vec2(-1.85,8.9),vec2(4.,3.97))+.32*soft(vec2(0.,-6.85),vec2(2.8,.8));
   ao+=.27*soft(vec2(5.94,2.),vec2(.68,.54))+.32*soft(vec2(6.,-3.),vec2(.5))+.29*soft(vec2(-5.3,3.4),vec2(.55));
   ao+=.22*exp(-max(0.,p.x+5.82)*4.);
   float vis=1.;
   if(pass==0 && ground>.5 && length(world.xz)<5.4){
    vec3 sc=lightCoord(world)*.5+.5;
    for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++)vis-=.04*(1.-texture(shadow,sc+vec3(vec2(i,j)*.00143,.00045)));
   }
   c*=.765+.215*day+.073*max(0.,sin(p.z*1.21))+.24*smoothstep(3.,6.9,p.x);
   c*=1.+1.93*grit+.91*micro-.09*seam;
   if(pass==0){
    vec2 st=gl_FragCoord.xy/resolution*tileView.xy+tileView.zw;
    vec3 reflection=textureLod(mirrorTex,st+vec2(grit,micro)*.106,3.12).rgb;
    c=mix(c,reflection,.07+.181*pow(1.-abs(v.y),4.));
   }
   c*=(1.-ao)*(.72+.28*vis);
  }else if(k==4){
   c=vec3(1.,.993,.937);
  }else if(k>=10){
   float frame=k==10?0.:k==11?1.:k==14?2.:3.;
   c=texture(prints,vec2((frame+c.x*.994+.003)*.25,c.y)).rgb*.89+.06;
   c+=.095*max(0.,R.x);
  }else{
   if(k==2){
    vec2 uv=vec2(p.x*.94+p.z,p.y);
    if(abs(N.y)>.56)uv=p.xz;
    float tex=texture(wood,uv*vec2(.89,.43)).r-.24;
    c*=1.+tex*.84+.039*sin(floor((p.x+p.z)*2.51));
   }
   float rad=length(p.xz-vec2(-1.85,8.91));
   if(rad<4.1 && p.z>4.9 && h<2.98){
    // Recess shadowing at shelf junctions and back panels.
    float angle=atan(p.x+1.85,8.91-p.z);
    float d=abs(fract(angle*4.13803)-.5);
    float occl=clamp((3.64-rad)*2.13,0.,1.);
    a*=1.-occl*(.145+.34*exp(-d*18.)+.225*exp(-12.*min(abs(h-.54),abs(h-2.35))));
    a+=.15*smoothstep(2.38,2.95,h)+.137*smoothstep(3.25,3.68,rad);
    a*=.97+.083*cos(angle*11.);
   }
   if(k==6){
    a*=.97-.198*smoothstep(3.58,4.39,h);
    a+=.069*sin(.9*p.z);
   }
   if(k==5){
    float veins=sin(129.*p.y+37.*p.x+57.*p.z);
    a*=.77+.47*max(0.,dot(N,vec3(.6,.8,0.)))+.061*veins;
    c+=.203*pow(max(0.,R.x),7.);
   }
   if(k==7)c+=.31*max(0.,R.x);
   if(p.z< -8.1||p.x< -6.72){
    vec2 q=vec2(p.z< -8.1?p.x:p.z,h);
    a*=.87+.28*spot(vec2(sin(q.x*1.52)*1.27,(h-2.46)*.85));
    if(abs(p.x)>3.2 && p.z< -8.125)a+=.34*exp(-abs(fract((h-.87)/.775)-.95)*5.);
   }
   c*=a*mix(vec3(1.01,.969,.927),vec3(1.,1.,1.),day);
  }
  if(pass==1){
   vec3 energy=pow(max(c,vec3(0.)),vec3(2.2));
   if(k==4)energy=vec3(15.8,13.9,10.8);
   if(k>=10)energy*=1.5;
   c=energy/16.;
  }
  frag=vec4(c,0.);
 }`);
 let ready=0;
 const maps={cement:studioFloor,wood:studioWood,street:studioFacades,prints:studioPrints};
 Object.values(maps).forEach((src,i)=>{
  const t=gl.createTexture(),im=new Image(),bind=()=>{gl.activeTexture(gl.TEXTURE8+i);gl.bindTexture(gl.TEXTURE_2D,t)};
  bind();
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  const l=[87,61,214,170][i];
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([l,l,l,255]));
  im.onload=()=>{
   bind();gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im);gl.generateMipmap(gl.TEXTURE_2D);
   if(++ready===4)refresh()
  };im.src=src
 });
 const mirror=gl.createTexture(),fb=gl.createFramebuffer(),depth=gl.createRenderbuffer();
 gl.activeTexture(gl.TEXTURE13);gl.bindTexture(gl.TEXTURE_2D,mirror);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 gl.texStorage2D(gl.TEXTURE_2D,10,gl.RGBA8,512,512);
 for(let k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
 gl.bindRenderbuffer(gl.RENDERBUFFER,depth);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,512,512);
 // Retain room depth for contact shadows. The car keeps an independent depth buffer
 // so pieces can be inspected beyond the physical boundaries of the room.
 const layer=gl.createFramebuffer(),targets=[gl.createTexture(),gl.createTexture()];
 let width=0,height=0;
 const finish=program(full,`#version 300 es
 precision highp float;
 precision highp sampler2D;
 uniform sampler2D interior,zmap;
 uniform vec2 lens,px;
 uniform vec3 eye,forward;
 in vec2 uv;
 out vec4 result;
 float depth(vec2 q){return .015003/(1.0002-texture(zmap,q).r);}
 float occlusion(float d,float radius){
  return d*inversesqrt(d*d+radius*radius)*(1.-smoothstep(.04,.48,abs(d)));
 }
 void main(){
  float z=depth(uv),ao=0.;
  float delta=clamp((z+dot(eye,forward))*.15,0.,1.);
  vec3 color=texture(interior,uv).rgb;
  vec2 dir=vec2(.49,.872);
  for(int i=0;i<8;i++){
   float radius=.022+.026*float(i);
   vec2 d=dir*radius*.5*lens/z;
   float a=occlusion(z-depth(uv+d),radius),b=occlusion(z-depth(uv-d),radius);
   ao+=max(0.,a+b-.09);
   vec2 blur=dir*px*(.53+.22*float(i))*delta;
   color+=texture(interior,uv+blur).rgb;
   dir=mat2(-.737,.676,-.676,-.737)*dir;
  }
  color/=9.;
  color*=1.-.053*ao*(1.-smoothstep(.79,1.,color.g));
  result=vec4(color,0.);
 }`);
 let mirrorKey;
 return function draw(cam,setup,lightScene,submit){
  const prev=gl.getParameter(gl.FRAMEBUFFER_BINDING),u=setup(roomProgram);
  Object.keys(maps).forEach((name,i)=>gl.uniform1i(u(name),8+i));
  gl.uniform1i(u('shadow'),2);
  gl.uniform1i(u('mirrorTex'),8); // No feedback while rendering the planar reflection.
  gl.uniform3fv(u('mainEye'),cam.eye);gl.uniform3fv(u('mainDir'),cam.forward);
  const ratio=Math.min(1,Math.sqrt(2380000/(cam.w*cam.h)));
  const w=Math.round(cam.w*ratio),h=Math.round(cam.h*ratio);
  gl.uniform4fv(u('tileView'),cam.tile||[1,1,0,0]);
  gl.uniform1f(u('ground'),cam.ground);gl.uniform2f(u('resolution'),w,h);
  gl.enable(gl.DEPTH_TEST);gl.bindVertexArray(vao);
  gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
  gl.viewport(0,0,512,512);
  function render(pass,eye,right,up,forward){
   gl.uniform1i(u('pass'),pass);
   for(let [name,v] of Object.entries({eye,right,up,forward}))gl.uniform3fv(u(name),v);
   gl.clearColor(.79,.774,.756,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
   gl.drawElements(gl.TRIANGLES,pass===2?floorStart:indices.length,gl.UNSIGNED_INT,0)
  }
  const lit=lightScene(1,ready===4,({eye,right,up,forward})=>{
   gl.uniform2f(u('lens'),1,1);gl.uniform2f(u('offset'),0,0);
   render(1,eye,right,up,forward)
  });
  gl.enable(gl.DEPTH_TEST);gl.useProgram(roomProgram);
  gl.uniform2fv(u('lens'),cam.lens);gl.uniform2fv(u('offset'),cam.offset);
  const view=cam.fullView||cam;
  const mirrorPose=[cam.poseKey,cam.ground,ready,...cam.color,...cam.eye,...cam.forward,...cam.up,...view.lens,...view.offset].join(',');
  if(cam.eye[1]>0&&mirrorKey!==mirrorPose){
   mirrorKey=mirrorPose;
   gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,mirror,0);
   const flip=([x,y,z])=>[x,-y,z];
   gl.uniform2fv(u('lens'),view.lens);gl.uniform2fv(u('offset'),view.offset);
   render(2,...[cam.eye,cam.right,cam.up,cam.forward].map(flip));
   if(cam.ground && cam.spread<.01){
    gl.bindVertexArray(null);
    const paint=setup(paintMirror);
    gl.uniform2fv(paint('lens'),view.lens);gl.uniform2fv(paint('offset'),view.offset);
    for(let k of ['eye','forward','right','up'])gl.uniform3fv(paint(k),flip(cam[k]));
    gl.uniform3fv(paint('color'),cam.color);gl.uniform4fv(paint('clipPlane'),cam.clip);
    const rotation=paint('rotation'),shift=paint('shift');
    for(let part of cam.visible){
     if((cam.xray&&part.ghost)||(part.parent||part).group===2)continue;
     gl.uniformMatrix3fv(rotation,false,part.rotation);gl.uniform3fv(shift,part.shift);
     submit(part,2);
    }
    gl.bindVertexArray(vao);gl.useProgram(roomProgram)
   }
   gl.activeTexture(gl.TEXTURE13);gl.generateMipmap(gl.TEXTURE_2D);
  }
  gl.uniform2fv(u('lens'),cam.lens);gl.uniform2fv(u('offset'),cam.offset);
  gl.uniform1i(u('mirrorTex'),13);
  gl.bindFramebuffer(gl.FRAMEBUFFER,layer);gl.viewport(0,0,w,h);
  if(w!==width||h!==height){
   width=w;height=h;
   targets.forEach((t,i)=>{
    gl.activeTexture(gl.TEXTURE14+i);gl.bindTexture(gl.TEXTURE_2D,t);
    for(let param of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,param,i?gl.NEAREST:gl.LINEAR);
    for(let param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,param,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,i?gl.DEPTH_COMPONENT24:gl.RGBA8,w,h,0,i?gl.DEPTH_COMPONENT:gl.RGBA,i?gl.UNSIGNED_INT:gl.UNSIGNED_BYTE,null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,i?gl.DEPTH_ATTACHMENT:gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);
   });
  }
  render(0,cam.eye,cam.right,cam.up,cam.forward);
  gl.bindVertexArray(null);gl.disable(gl.DEPTH_TEST);
  gl.bindFramebuffer(gl.FRAMEBUFFER,prev);gl.viewport(0,0,cam.w,cam.h);
  const post=setup(finish);
  gl.uniform1i(post('interior'),14);gl.uniform1i(post('zmap'),15);gl.uniform2f(post('px'),1/w,1/h);
  gl.drawArrays(gl.TRIANGLES,0,3);
  return lit
 }
}
