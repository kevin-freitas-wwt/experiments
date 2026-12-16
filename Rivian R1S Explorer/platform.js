const graphite=material('40454b',6),machined=material('bfc2c4',6),tire=material('191a1d',5);
for(let x of axles)for(let s of sides){
 const dx=Math.sign(x),corner=endName(x)+(s>0?' left':' right');
 const front=x<0, tread=front?.275:.305, radius=.2794+tread*(front?.50:.45);
 const offset=front?.853:.841;
 const c=[x,radius,offset*s],P=(r,t,z)=>[x+r*cos(t),radius+r*sin(t),s*(offset+z)];
 const profile=(m,points,n=80)=>lathe(m,c,2,points.map(([z,r])=>[z*s,r]),n);
 const code=front?'275/50R22':'305/45R22';
 part(corner+' tire',3,code+' · The Quad’s staggered Super Sport setup pairs 275 mm front tires with 305 mm rear tires. Both have nearly the same outside diameter.',[dx*.52,0,s*1.18],s===1&&!front?P(.368,.8,tread*.5):null);
 const half=[[.108,.2794],[.123,.289],[.131,.304],[.136,.327],[.1375,.346],[.135,.367],[.131,.384],[.127,.394],[.121,.402],[.112,.411],[.101,.415],[.079,radius],[.076,.409],[.069,.409],[.067,radius],[.031,radius],[.029,.408],[.021,.408],[.019,radius],[0,radius]];
 const crossSection=[...half,...half.slice(0,-1).reverse().map(([a,b])=>[-a,b]),half[0]];
 const sidewall=material('222326',front?12:13);
 profile(sidewall,crossSection.map(([a,b])=>[a*tread/.275,b]),112);
 for(let r of [.298,.302,.308,.377,.381,.387]){
  let z=(r<.31?.132:.133)*tread/.275;
  profile(rubber,[[z-.002,r-.001],[z,r],[z-.002,r+.001]])
 }
 repeatMesh(80,k=>aroundZ(x,radius,k*tau/80+.003*sin(k*.93)),()=>{
  const t=0;
  for(let q of sides){
   grid(dark,1,7,(u,v)=>P(radius+.0001-.033*v**7,t+.007*u+.032*v+.006*sin(v*PI),q*tread*(.1+.368*v)));
   grid(rubber,1,2,(u,v)=>P(.384+.016*v,t+.025*u+.02*v,q*tread*(.482-.036*v)));
  }
 });
 part(corner+' wheel',3,'A forged 22-inch Super Sport–style wheel. Paired spokes leave room for airflow over the brake rotor and caliper.',[dx*.52,.025,s*1.76],dx<0&&s>0?P(.06,.3,.147):null);
 piece('Inner barrel','The cylindrical barrel holds the tire beads and leaves room for the brakes.',[0,0,-s*.28]);
 const barrel=front?.12:.147;
 profile(trim,[[-barrel,.267],[-barrel,.286],[.126,.286],[.139,.278],[.138,.26],[.12,.255],[.105,.267],[-barrel,.267]]);
 const polished=material('dad8d3',19),deep=material('121316',3);
 piece('Rim lip','A machined edge follows the outer circumference of the wheel.',[0,0,s*.24]);
 profile(deep,[[.134,.25],[.137,.26],[.14,.277],[.138,.288]]);
 profile(polished,[[.139,.28],[.141,.282],[.14,.286]]);
 piece('Spoke face','Five paired arms transfer load from the mounting flange to the rim.');
 // Each lug sits in the round end of a deep slot, framed by two tapered arms.
 repeatMesh(5,k=>aroundZ(x,radius,k*tau/5),()=>{
  const t=.164;
  const face=(r,w,z)=>[x+r*cos(t)-w*sin(t),radius+r*sin(t)+w*cos(t),s*(offset+z)];
  const spoke=(m,a,b,h,q)=>{
   grid(m,3,14,(u,v)=>{
    let r=.061+.209*v,w=mix(a,b,u)*(.83+.33*v);
    return face(r,q*w,h+.008*sin(PI*v)-.014*(1-v)**2)
   })
  };
  for(let q of sides){
   spoke(deep,.022,.052,.134,q);
   spoke(polished,.025,.038,.137,q);
   spoke(deep,.018,.024,.127,q);
   for(let w of [.051,.023])grid(deep,12,2,(u,v)=>face(.061+.209*u,q*w*(.83+.33*u),.135+.008*sin(PI*u)-.014*(1-u)**2-.046*v));
  }
  const web=(m,ra,rb,h,angle)=>{
   grid(m,30,1,(u,v)=>P(mix(ra,rb,v),t+mix(angle,tau/5-angle,u),h));
  };
  web(graphite,.206,.27,.126,.18);
  web(polished,.208,.224,.136,.192);
  web(deep,.222,.251,.136,.181);
  web(polished,.249,.266,.137,.19);
  for(let q of sides){
   grid(polished,1,4,(u,v)=>P(.21+.054*v,t+q*(mix(.22,.17,v)+.047*u),.138));
   grid(deep,1,4,(u,v)=>P(.21+.054*v,t+q*(mix(.22,.17,v)-.045*u),.138));
  }
  grid(polished,32,1,(u,v)=>face(.061-.027*sin(u*PI),(.022+v*.008)*cos(u*PI),.124));
 });
 cyl(graphite,P(0,0,.079),.101,.044);
 piece('Lug fasteners','Five fasteners secure the wheel at the hub.',[0,0,s*.43]);
 repeatMesh(5,k=>[.062*(cos(.164+k*tau/5)-cos(.164)),.062*(sin(.164+k*tau/5)-sin(.164)),0,0],()=>{
  const t=.164;
  const face=(r,w,z)=>P(r,t,z);
  cyl(deep,face(.062,0,.109),.026,.03);
  cyl(graphite,face(.062,0,.126),.014,.009,2,6);
  cyl(black,face(.062,0,.131),.011,.004,2,6);
 });
 piece('Center cap','The removable center cover carries the compass emblem.',[0,0,s*.56]);
 cyl(black,P(0,0,.108),.032,.034);
 badge(P(0,0,.128),.024,2,silver);
 ring(graphite,P(0,0,.125),2,.03,.002);
 piece('Valve stem','The valve provides access to the air inside the tire.',[.2,-.1,s*.14]);
 cyl(black,P(.219,-.94,.135),.006,.02);
 cyl(steel,P(.219,-.94,.146),.004,.009);
 if(!front)reshape(current,(a,b,z)=>[a,b,z+s*.011]);
 part(corner+' brake rotor',3,'The hub carries this disc with the wheel. Friction braking supplements the motors’ regenerative braking.',[dx*.52,.02,s*.8]);
 cyl(material('555253',4),P(0,0,.058),.209,.029,2,56);cyl(graphite,P(0,0,.074),.104,.041);
 for(let k=0;k<18;k++){
  let r=.109+k*.0056;
  profile(graphite,[[.0727,r],[.0727,r+.0008]]);
 }
 repeatMesh(36,k=>[.187*(cos(k*tau/36)-1),.187*sin(k*tau/36),0,0],()=>cyl(graphite,P(.187,0,.073),.004,.003,2,6));
 part(corner+' brake caliper',3,'The fixed caliper presses pads against the rotor. Laguna Beach Blue is a signature accent on the second-generation Quad.',[dx*.29,.23,s*.91]);
 box(blue,P(.182,dx<0?0:PI,.043),[.082,.232,.101],.038);
 for(let k of sides)cyl(blue,P(.177,dx<0?k*.28:PI+k*.28,.086),.036,.031);
 for(let h of sides)cyl(graphite,[x-dx*.178,radius+h*.087,s*(offset+.096)],.006,.004,2,8);
 plaque(material('071b29',15),.025,.121,.004,(u,v)=>[x-dx*.18+u,radius+v,s*(offset+.103)]);
 part(corner+' air suspension',3,'An air spring supports the corner while a damper controls movement. The independent suspension can vary ride height by more than 5.5 inches.',[dx*.53,.73,s*.604]);
 let A=[x,.336,.729*s],B=[x,.881,.533*s],at=t=>lerp(A,B,t);
 for(let [a,b,r,m] of [[0,.5,.038,alloy],[.36,.58,.026,steel],[.52,.96,.085,rubber],[.94,1,.093,steel],[.48,.56,.081,steel]])tube(m,at(a),at(b),r,r,24);
 for(let i=0;i<7;i++)tube(trim,at(.57+i*.051),at(.59+i*.051),.088,.088,20);
 part(corner+' suspension links',3,'Control links guide the wheel hub through its travel while allowing the half shaft to change angle.',[dx*.53,-.16,s*.4]);
 for(let y of [.31,.57])for(let k of sides){
  tube(alloy,[x+k*.22,y,.426*s],[x,y+.036,.757*s],.025,.041);
  cyl(trim,[x+k*.22,y,.426*s],.045,.104,0);
 }
 tube(graphite,[x,.312,s*.751],[x,.628,s*.731],.043,.038);
 part(corner+' half shaft',4,'A jointed drive shaft connects the reduction gearing to the hub and accommodates suspension travel.',[dx*.57,-.25,s*.67]);
 cyl(steel,[x,.43,s*.606],.026,.51);
 for(let z of [.437,.742])for(let i=-3;i<=3;i++)cyl(rubber,[x,.43,s*(z+i*.014)],.048+.004*(i%2),.014,2,16);
 part(corner+' motor',4,'One of four independently controlled motors. This unit drives the '+corner.toLowerCase()+' wheel through reduction gearing. Together the Quad motors produce up to 1,025 hp and 1,198 lb-ft of torque.',[dx*.97,.11,s*.37], [x,.598,s*.258]);
 piece('Inboard mount','Connects this motor to the adjacent drive-unit structure.',[0,0,-s*.88]);
 let C=[x,.473,s*.222];
 // Each side of the shared dual-motor drive housing remains independently selectable.
 box(graphite,[x+dx*.039,.485,s*.029],[.31,.292,.058],.027);
 cyl(alloy,[x,.471,s*.031],.154,.062,2,48);
 for(let y of [.36,.596])box(steel,[x,.0+y,s*.034],[.276,.019,.068],.006);
 piece('Cooling jacket','Ribs around the motor casing help conduct heat away from the windings.',[0,0,-s*.45]);
 lathe(alloy,C,2,[[-.158,.15],[-.158,.174],[.158,.174],[.158,.15],[-.158,.15]]);
 repeatMesh(13,j=>[0,0,(j-6)*.021,0],()=>ring(steel,C,2,.178,.005,40));
 piece('Stator and windings','The fixed copper windings produce a rotating magnetic field. Internal geometry is schematic.');
 lathe(graphite,C,2,[[-.13,.095],[-.13,.148],[.13,.148],[.13,.095],[-.13,.095]]);
 repeatMesh(32,j=>aroundZ(x,.473,j*tau/32),()=>box(material('bc692e',6),vadd(C,[.118,0,0]),[.036,.018,.288],.008));
 piece('Rotor and shaft','The rotating core delivers torque through a shaft to the reduction gears.',[0,0,s*.47]);
 cyl(machined,C,.091,.248,2,64);cyl(steel,C,.031,.376);
 repeatMesh(11,j=>[0,0,(j-5)*.02,0],()=>ring(graphite,C,2,.091,.0018));
 for(let z of [.058,.385]){
  piece(z<.2?'Inner end plate':'Outer end plate','The end plate supports the bearing and closes the motor casing.',[0,0,s*(z<.2?-.63:.69)]);
  cyl(machined,[x,.473,s*z],.19,.037);
  cyl(graphite,[x,.473,s*z],.123,.052);
  repeatMesh(10,j=>[.157*cos(j*tau/10),.157*sin(j*tau/10),0,0],()=>cyl(alloy,[x,.473,s*z],.012,.055,2,6));
 }
 piece('Reduction housing','Contains the reduction stage connecting the motor to its wheel.',[dx*.44,.38,0]);
 box(alloy,[x+dx*.152,.512,s*.216],[.278,.248,.324],.059);
 cyl(steel,[x+dx*.183,.5,s*.221],.096,.362);
 for(let z of [.032,.404]){
  ring(alloy,[x+dx*.183,.5,s*z],2,.085,.007,24);
  cyl(graphite,[x+dx*.183,.5,s*z],.055,.023);
  cyl(machined,[x+dx*.183,.5,s*z],.037,.027);
 }
 for(let t of [.1,.16,.22,.28,.34])box(steel,[x+dx*.269,.513,s*t],[.053,.179,.008]);
 for(let k of sides){
  let a=[x+dx*.154,.608,s*(.2+.123*k)];
  tube(graphite,a,vadd(a,[dx*.113,.043,0]),.019,.016);
  cyl(steel,vadd(a,[dx*.095,.038,0]),.019,.014,0,10)
 }
 part(corner+' inverter',4,'Power electronics convert the battery’s DC supply to controlled AC for this motor. During regeneration the energy flow reverses.',[dx*.95,.71,s*.44]);
 box(steel,[x,.688,s*.226],[.381,.122,.374],.024);
 box(alloy,[x,.753,s*.226],[.335,.018,.331],.008);
 for(let k=-4;k<=4;k++)box(steel,[x+k*.031,.768,s*.226],[.012,.018,.298]);
 for(let i of sides)for(let j of sides)cyl(graphite,[x+i*.171,.752,s*(.226+j*.168)],.009,.008,1,6);
 for(let k of [0,1])tube(orange,[x-dx*.18,.692,s*(.195+k*.062)],[x-dx*.227,.692,s*(.195+k*.062)],.021);
}
part('Structural frame',3,'Longitudinal rails and crossmembers support the cabin and connect the front and rear suspension structures.',[0,.44,0]);
for(let s of sides){
 box(graphite,[0,.425,s*.786],[2.165,.159,.12],.018);
 for(let x of axles){
  let d=Math.sign(x);
  box(graphite,[x+d*.105,.413,s*.441],[1.239,.12,.113],.018);
  tube(graphite,[d*.948,.414,s*.775],[d*1.214,.416,s*.445],.071);
  box(graphite,[x+d*.642,.435,0],[.112,.151,1.481],.016);
 }
}
part('Underbody shield',3,'The reinforced shield protects the high-voltage battery enclosure and other low-mounted components from road debris.',[0,-1.27,0],[0,.281,0]);
box(trim,[0,.275,0],[2.561,.039,1.45],.018);
for(let i=-5;i<=5;i++)box(trim,[0,.255,i*.126],[2.284,.014,.045],.006);
part('Battery enclosure',4,'The sealed floor-mounted enclosure carries the high-voltage pack between the axles. Its low position helps keep the center of mass close to the road.',[0,-.94,0]);
box(graphite,[0,.318,0],[2.465,.051,1.444],.019);
for(let s of sides){
 box(alloy,[0,.391,s*.708],[2.453,.161,.038],.012);
 box(alloy,[s*1.204,.391,0],[.051,.161,1.407],.013);
 repeatMesh(23,i=>[(i-11)*.102,0,0,0],()=>cyl(steel,[0,.475,s*.706],.011,.009,1,6));
}
part('Battery cells',4,'Rechargeable cells store energy for all four motors. The banks and internal layout shown here are illustrative, with the cover lifted in the exploded view.',[0,-.52,0],[0,.452,.35]);
repeatMesh(14,i=>[(Math.floor(i/2)-3)*.328,0,(i%2)*.684,0],()=>{
 box(trim,[0,.398,-.342],[.313,.108,.635],.016);
 for(let k=-5;k<=5;k++)box(alloy,[k*.026,.454,-.342],[.019,.015,.567]);
});
repeatMesh(14,i=>[(Math.floor(i/2)-3)*.328,0,(i%2)*.112,0],()=>{
 for(let k of sides)box(orange,[k*.121,.463,-.056],[.064,.018,.037]);
});
part('Battery cover',4,'The upper pack cover separates the battery assembly from the passenger floor above it.',[0,-.068,0]);
box(steel,[0,.483,0],[2.449,.024,1.416],.011);
for(let i=-5;i<=5;i++)box(alloy,[i*.207,.496,0],[.037,.009,1.321]);
 repeatMesh(42,j=>[(Math.floor(j/2)-10)*.113,0,(j%2)*1.366,0],()=>{
  cyl(steel,[0,.496,-.683],.013,.007,1,12);
  cyl(graphite,[0,.5,-.683],.007,.005,1,6)
 });
part('High-voltage cables',4,'Orange cabling represents the high-voltage connections between the battery and the front and rear power electronics.',[0,.185,0]);
for(let x of axles)for(let s of sides)for(let k of [0,1]){
 let z=s*(.195+k*.062),d=Math.sign(x);
 pipe(orange,[[d*1.184,.412,z],[d*1.259,.525,z],[d*1.264,.648,z],[x-d*.226,.69,z]],.014)
}
part('Cooling module',4,'Air entering the lower fascia passes across heat exchangers. Liquid cooling helps manage battery and drive unit temperatures.',[-1.246,.074,0]);
box(trim,[-2.234,.785,0],[.104,.429,1.327],.03);
for(let j=-13;j<=13;j++)box(steel,[-2.291,.785+.014*j,0],[.015,.006,1.243]);
for(let s of sides){
 ring(alloy,[-2.166,.782,s*.344],0,.188,.013);
 cyl(black,[-2.166,.782,s*.344],.051,.071,0);
 for(let j=0;j<7;j++)box(graphite,[-2.166,.782+.112*cos(tau*j/7),s*.344+.112*sin(tau*j/7)],[.029,.134,.045],.013,tau*j/7+.25,0);
}
