import * as T from "three";
import {prop} from "./props.js";
import {chapter} from "./terrain.js";
import {modeFor,altitude,course} from "./routes.js";
import {createFarm} from "./farm.js";
import {createHouse} from "./house.js";
import {createHollows} from "./hollows.js";
import {createAbyss} from "./abyss.js";
import {createCloudsea} from "./cloudsea.js";
import {createCityRide} from "./cityrides.js";
import {createWildRide} from "./wildrides.js";
import {createFunRide} from "./funrides.js";
import {createDreamRide} from "./dreamrides.js";
import {createLegends} from "./legends.js";

const story=[createFarm,createHouse,createHollows,createAbyss,createCloudsea];
const detours=[createCityRide,createWildRide,createFunRide,createDreamRide];
const floors=[0xe9ad61,0xc27a42,0x454065,0x44c7cd,0x8fc6ff,0x54627c,0x8b8480,0xdbe5ff,0x325796,0x23b6ce,0xad8b4d,0x80ad3b,0xbfeaff,0x57342e,0xd68955,0xff898a,0x924b29,0x56cbbb,0x5a333e,0x5879a3,0x566083,0x9298b1,0x8341ba,0xa7622e,0xe2b17e];
const sounds=[0,3,4,2,0,0,3,3,3,2,6,6,4,5,1,0,6,0,4,3,4,4,6,1,2];
const hazards=["barrier","barrier","crystal","buoy","crystal","barrier","barrier","barrier","buoy","buoy","boulder","stump","crystal","lavarock","cactus","barrier","barrier","barrier","puff","chimney","lavarock","lavarock","puff","barrier","buoy"];

// Matches the collision radii in main.js.
const reach={barrier:1.79,buoy:1.23,cactus:1.23,boulder:3.14,stump:3.14};
const smooth=T.MathUtils.smoothstep;

function roadMaterial(id,clock){
 const water=[3,8,9].includes(id);
 const planks=[1,14,18,23,24].includes(id);
 const rut=id===0||id===10||id===11;
 const variant=water?"water":planks?"planks":rut?"rut":"tile";
 const mat=new T.MeshStandardMaterial({color:floors[id],roughness:water?.25:id===12?.32:.72});
 mat.customProgramCacheKey=()=>"journey-"+variant;
 mat.onBeforeCompile=shader=>{
  shader.uniforms.jClock=clock;
  shader.vertexShader="varying vec2 jP;\n"+shader.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\n jP=position.xz;");
  shader.fragmentShader="varying vec2 jP; uniform float jClock;\n"+shader.fragmentShader.replace("#include <opaque_fragment>",`
   float x=jP.x,d=-jP.y, t=jClock;
   float a=abs(x);
   float fade=1.-smoothstep(9.,45.,length(vViewPosition));
   float grain=fract(52.982*fract(dot(floor(jP*vec2(16.,6.)),vec2(.0671,.00584))));
   outgoingLight*=1.+(grain-.5)*.115*fade;
   ${water?`
     vec2 q=jP*.95 + .38*vec2(cos(t+jP.y),sin(t*.6+jP.x));
     float line=sin(q.y+t*.94+sin(q.x*1.2))+.81*sin(q.x-t*.61+sin(q.y*.8));
     outgoingLight+=vec3(.19,.54,.51)*pow(max(0.,1.-abs(line)*.6),11.)*(.28+fade);
     outgoingLight*=.9+.12*cos(.66*x+.43*d+t);
   `:planks?`
     float board=floor(x*1.3);
     float seam=min(fract(1.3*x),fract((d+sin(board*12.3)*4.)/4.));
     outgoingLight*=.97+.046*sin(7.1*board)-.24*(1.-smoothstep(.0,.026,seam))*fade;
     outgoingLight+=.022*sin(66.*x+3.*sin(.77*d+board))*fade;
   `:id===0||id===10||id===11?`
     float u=abs(a+.22*sin(d*.31)-2.2);
     float rut=1.-smoothstep(.17,.56,u);
     outgoingLight*=1.-.18*rut+.067*sin(.54*d+3.*x);
     outgoingLight=mix(outgoingLight, vec3(.23,.46,.055),smoothstep(4.65,6.3,a+.27*sin(x*1.4+d*.95)+.25*grain));
     outgoingLight*=1.-.12*step(.6,sin(d*10.+u*7.))*rut*fade;
   `:`
     float seam=min(fract(d*.27),fract((x+1.)*.5));
     outgoingLight*=1.-.22*(1.-smoothstep(.0,.019,seam))*fade;
     outgoingLight+=vec3(.76,.81,.82)*(1.-smoothstep(.02,.09,abs(a-5.22)))*.48;
   `}
   outgoingLight*=1.-.29*smoothstep(4.75,6.08,a);
   #include <opaque_fragment>
   `);
 };
 return mat;
}
// Single continuous lane that weaves cleanly through obstacles and centers into the next world.
function singleLane(d,n,seed,id){
 let a=[4,0];
 for(const b of [...course(id,n,seed),[160,0],[208,0]]){
  if(d<b[0]){
   const k=Math.max(0,(d-a[0])/(b[0]-a[0]));
   return a[1]+(b[1]-a[1])*k*k*(3-2*k);
  }
  a=b;
 }
 return 0;
}

export function createJourney(scene,opts={}){
 const isCoarse=opts.isCoarse??(typeof matchMedia==="function"&&matchMedia("(pointer: coarse)").matches);
 const warm=opts.warm??null;
 const root=new T.Group();scene.add(root);root.visible=false;
 const clock={value:0}, pool=new Map(), mats=new Map(), warmed=new Set();
 let legends=null;
 const ensureLegends=()=>legends||(legends=createLegends(root));
 const apron=new T.Mesh(new T.PlaneGeometry(12.2,12).rotateX(-Math.PI/2).translate(0,0,6),roadMaterial(0,clock));
 root.add(apron);
 const roadGeo=new T.PlaneGeometry(12.2,chapter,8,52).rotateX(-Math.PI/2).translate(0,0,-chapter/2);
 const warmFloor=new T.Mesh(roadGeo,null);
 warmFloor.receiveShadow=true;
 const glassGeo=new T.BoxGeometry(11.92,10,.047),glassMat=new T.MeshStandardMaterial({color:0x9bd6ff,roughness:.13,transparent:true,opacity:.29,depthWrite:false});
 const rings=[0x62f8ff,0xffbb2e].map(color=>new T.MeshStandardMaterial({color,emissive:color,emissiveIntensity:.65}));
 const hoopGeo=new T.TorusGeometry(1.94,.095,7,28);
 const shaft=new T.PointLight(0xffc182,0,15,1.8);root.add(shaft);
 const nextColor=new T.Color();
 const itemScratch={id:0,x:0,y:0,s:0,z:0};
 let seed=0,n=0,kit=-1,powerLeft=0,chain=0;
 let here=null,behind=null,next=null,lastDetour=-1;
 const maxSets=isCoarse?4:6;
 function getRoadMat(id){
   let m=mats.get(id);
   if(!m){m=roadMaterial(id,clock);mats.set(id,m);}
   return m;
 }
 function prepare(id,prewarm=false){
   if(!pool.has(id)){
     const place=id<5?story[id]():detours[Math.floor(id/5)-1](id%5);
     pool.set(id,place);
     for(const [key,p] of pool){
       if(pool.size<=maxSets)break;
       if(key>=5 && key!==id && !p.group.parent && key!==here?.nextId){
         p.dispose?.();pool.delete(key);warmed.delete(key);
       }
     }
   }
   if(id!==4 && id!==22)getRoadMat(id);
   if(prewarm && warm && !warmed.has(id)){
     warmed.add(id);
     warm(pool.get(id).group);
     if(id!==4 && id!==22){
       warmFloor.material=getRoadMat(id);
       warm(warmFloor);
     }
   }
 }
 function acquire(id){
   prepare(id,false);
   const place=pool.get(id);pool.delete(id);pool.set(id,place);
   place.reset?.();
   return place;
 }
 function nextWorld(id,index){
   // Story arc plays continuously first: 0 -> 1 -> 2 -> 3 -> 4
   if(index<4 && id===index)return index+1;
   // Then weave seamlessly through detours and story worlds (never repeating back-to-back).
   if(index>=4 && (index-4)%3===2){
     const s=(index+Math.floor(seed/7))%5;
     return s===id?(s+1)%5:s;
   }
   let r=5+(seed+index*7+Math.floor(index/20)*3)%20;
   if(r===id||r===lastDetour)r=5+(r-4)%20;
   if(r===id||r===lastDetour)r=5+(r-4)%20;
   return r;
 }
 function newSet(id,index){
   const place=acquire(id),group=new T.Group(),targets=[];
   const base=index*chapter;
   group.add(place.group);root.add(group);
   if(id!==4 && id!==22){
     const floor=new T.Mesh(roadGeo,getRoadMat(id));floor.receiveShadow=true;group.add(floor);
   }
   const mode=modeFor(id);
   const line=d=>singleLane(d,index,seed,id);
   function add(type,d,x,h=0,obj=null){
      const o=obj??prop(type);
      o.position.set(x,h,-d);group.add(o);
      const e={s:base+d,x,h,o,type};targets.push(e);
      return e;
   }
   if(id===1)for(const d of [8,92,197])add("glass",d,0,4.98,new T.Mesh(glassGeo,glassMat));
   const type=hazards[id],far=reach[type]>3,gap=(reach[type]??1.47)+(far?1.35:1.2);
   const plan=course(id,index,seed);
   function hazard(d,x,away){
     const e=add(type,d,x);
     if(far)e.o.scale.setScalar(.82);
     if(!far&&(id>=5||index>2)&&d>50){e.rest=x;e.away=away;e.phase=(seed%43+index*7+d)*.17;}
   }
   function shortcut(d,x){
     const pad=[1,11,15,17,21].includes(id);
     add(pad?"bouncer":"ramp",d,x);
     for(let k=5;k<26;k+=4){
       const air=(k-(pad?0:1.63))/22;
       add("coin",d+k,x,(pad?1.7:2.17)+(pad?13.4:12.65)*air-10*air*air);
     }
   }
   for(const [d,x,kind] of plan){
     // Leave the first flight clear while players learn to climb and dive.
     if(!kind||(mode&&index===0&&d<62))continue;
     const side=Math.sign(x),block=x-side*gap;
     if(kind===2&&!mode)shortcut(d-10,block);
     if(kind!==2||!far||mode)hazard(d,block,-side);
     if(index>2&&!far&&Math.abs(x)<2)hazard(d,x+side*gap,side);
   }
   if(!mode&&!plan.some(k=>k[2]===2))shortcut(172,0);
   if(mode){
     // Sea rings corkscrew around the trail. Sky rings alternate high and low.
     let i=0;
     for(let d=20;d<=138;d+=mode==="sea"?10:14){
       if(Math.abs(d-104)<6||plan.some(k=>k[2]&&Math.abs(k[0]-d)<4))continue;
       const turn=i*Math.PI/3;
       const x=line(d)+(mode==="sea"?1.35*Math.cos(turn):0);
       const height=mode==="sea"?2.7+1.35*Math.sin(turn):i%2?4.3:1.5;
       add("ring",d,x,height,new T.Mesh(hoopGeo,rings[i++%2]));
     }
   }
   const relic=index===0||index%3===1;
   for(let d=4;d<=204;d+=4){
     if(d===104&&relic)continue;
     const height=mode?altitude(d,index):.89;
     add("coin",d,line(d),height);
   }
   const nextId=nextWorld(id,index);
   const special=relic?{id:index===0?(id===0?0:id===3?2:id===4?1:id%8):(seed+Math.floor(index/3)*5)%8,x:line(104),y:mode?altitude(104,index):1.33,s:base+104}:null;
   return {group,place,id,index,base,targets,special,nextId,mode,prepped:false,prepLeg:false};
 }
 function release(set){
   if(!set)return;
   set.group.remove(set.place.group);
   root.remove(set.group);
   set.group.clear();
   set.targets.length=0;
 }
 function reset(id,runSeed){
   release(behind);release(here);release(next);
   behind=here=next=null;
   legends?.reset();root.visible=id>=0;
   kit=lastDetour=-1;
   n=powerLeft=chain=0;seed=runSeed;
   if(!root.visible)return;
   if(id>=5)lastDetour=id;
   here=newSet(id,0);
 }
 function advance(s,x,dt){
   for(const e of here.targets)if(e.rest!==undefined){
     e.o.position.x=e.x=e.rest+e.away*(.4+.4*Math.sin(e.phase+s*.091));
     e.o.rotation.y=.22*Math.cos(e.phase+s*.091);
   }
   if(powerLeft>0){
     powerLeft=Math.max(0,powerLeft-dt);
     if(!powerLeft)kit=-1;
   }
   const d=s-here.base;
   const scheduleIdle=fn=>{
     if(typeof window.requestIdleCallback==="function")window.requestIdleCallback(fn,{timeout:260});
     else requestAnimationFrame(()=>setTimeout(fn,0));
   };
   // Prepare and asynchronously compile the single upcoming world early.
   if(!here.prepped && !next && d>30){
     const active=here, target=here.nextId;
     here.prepped=true;
     scheduleIdle(()=>{if(here===active && !next)prepare(target,true);});
   }
   if(!legends && !here.prepLeg && d>48){
     const active=here;
     here.prepLeg=true;
     scheduleIdle(()=>{if(here===active)ensureLegends();});
   }
   if(behind&&d>13){release(behind);behind=null;}
   // Attach the already-warmed next world well ahead of the boundary for zero transition hitch.
   if(d>=120&&!next){
     next=newSet(here.nextId,n+1);
   }
   if(s>=here.base+chapter){
     if(!next)next=newSet(here.nextId,n+1);
     if(here.nextId>=5)lastDetour=here.nextId;
     behind=here;here=next;next=null;n++;chain=0;
     return true;
   }
   return false;
 }
 function take(s,x,h){
   const item=here.special;
   if(!item||Math.abs(s-item.s)>1.48||Math.abs(item.x-x)>1.72||Math.abs(item.y-h-.85)>2.55)return -1;
   kit=item.id;powerLeft=5.5;here.special=null;
   ensureLegends();
   return kit;
 }
 function animate(s,t,dt,x,y,menu,size){
   clock.value=t;
   apron.visible=here.index===0&&s<12&&here.id!==4&&here.id!==22;
   if(apron.visible){
     apron.material=getRoadMat(here.id);
     apron.position.z=s;
   }
   for(const set of [behind,here,next]){
     if(!set)continue;
     const d=s-set.base;
     set.group.position.z=d;
     set.place.update(d,t,dt,x,y);
     for(const e of set.targets){
       if(!e.o.visible||e.type!=="coin")continue;
       e.o.visible=e.s>s-1.8;
       e.o.rotation.y=.9*Math.sin(2.5*t+e.s*.24);
       e.o.position.y=e.h+.068*Math.sin(t*4+e.s*.28);
       e.o.scale.setScalar(menu&&e.s<18?0:smooth(e.s-s,-2,1)*(1-smooth(e.s-s,65,94)));
     }
   }
   const item=here.special;
   if(!legends && !menu && (kit>=0 || here.mode || (item && item.s-s<65 && item.s>s-2))){
     ensureLegends();
   }
   if(legends){
     let pass=null;
     if(item&&item.s>s-2){
       itemScratch.id=item.id;itemScratch.x=item.x;itemScratch.y=item.y;itemScratch.s=item.s;itemScratch.z=s-item.s;
       pass=itemScratch;
     }
     legends.update(s,t,dt,x,y,kit,powerLeft/5.5,pass,menu?"":here.mode,size);
   }
 }
 function lighting(s,t,scene,sun,fill,rim,weights,skyUpdate){
   const a=here.id,b=next?.id??a;
   const k=smooth(s-here.base,186,208);
   const inSet=ids=>Number(ids.includes(a))*(1-k)+Number(ids.includes(b))*k;
   const dark=inSet([2,8,13,18,20,21,22,23]),sea=inSet([3]),sky=inSet([4,5,24]),home=inSet([1,7,16,17]),lava=inSet([13]),woods=inSet([0,10,11]);
   const night=dark*.86,wet=sea+.47*sky,glow=inSet([2,18,22]);
   const dusk=inSet([14,15,16,19])*.58;
   Object.assign(weights,{night,bloom:glow,wet,hot:0,ember:lava,exposure:.9+.1*dark+.04*home-.07*sky+.12*sea});
   skyUpdate(t,night,dusk,0,wet,lava,glow);
   scene.fog.color.set(0xffecd1).lerp(nextColor.set(0x95daff),sky).lerp(nextColor.set(0x293259),dark).lerp(nextColor.set(0x137c9e),sea).lerp(nextColor.set(0xe95719),lava);
   scene.fog.density=.0068+.0095*dark+.013*sea-.002*inSet([1])+.002*inSet([7,16,17]);
   sun.color.set(0xffeed1).lerp(nextColor.set(0x809aff),dark).lerp(nextColor.set(0x80fff4),sea);
   sun.intensity=1.88-.74*dark-.4*home-.6*sea;
   rim.color.set(0xfff2db).lerp(nextColor.set(0x3baeff),sea).lerp(nextColor.set(0xc580ff),dark);
   rim.intensity=.9+.37*dark;
   fill.color.set(0xedf7ff).lerp(nextColor.set(0x92dfff),sea).lerp(nextColor.set(0xc1bdff),dark);
   fill.groundColor.set(0xffbf95).lerp(nextColor.set(0xaccf7c),woods).lerp(nextColor.set(0x165aa4),sea).lerp(nextColor.set(0x512d86),dark);
   fill.intensity=1.34-.12*dark;
   shaft.position.set(2*Math.sin(t*.9),4.4,-7);
   shaft.intensity=home*17+dark*30+sea*18;
   shaft.color.set(0xffb456).lerp(nextColor.set(0x52eaff),sea+dark);
 }
 return {reset,advance,animate,take,lighting,
  get id(){return here?.id??-1},get active(){return root.visible},get mode(){return here?.mode??""},get index(){return n},
  get nextId(){return here?.nextId??0},get choices(){return here?[here.nextId,here.nextId]:[]},get selected(){return -1},get power(){return kit},get life(){return powerLeft/5.5},
  get audio(){return sounds[here.id]},get targets(){return here.targets},get chain(){return chain},ring(){return ++chain},
  line(s){
   const at=Math.floor(s/chapter),set=at===here.index?here:next??here;
   return singleLane(s%chapter,at,seed,set.id);
  }
 };
}