import * as T from "three";
import {prop} from "./props.js";
import {chapter} from "./terrain.js";
import {modeFor,altitude,course} from "./routes.js";
import {createFarm} from "./farm.js";

// Every world except the opening farm is a separate download on the hosted site (SPLIT).
// The single-file builds bundle the same modules and load them synchronously, because
// require() of a bundled module returns at once. Slots 0-4 are the story worlds, 5-8 the
// detour packs of five worlds each, and 9 the relics.
const LEGENDS=9;
const parts=SPLIT?[
 null,
 ()=>import("./house.js"),()=>import("./hollows.js"),()=>import("./abyss.js"),()=>import("./cloudsea.js"),
 ()=>import("./cityrides.js"),()=>import("./wildrides.js"),()=>import("./funrides.js"),()=>import("./dreamrides.js"),
 ()=>import("./legends.js")
]:[
 null,
 ()=>require("./house.js"),()=>require("./hollows.js"),()=>require("./abyss.js"),()=>require("./cloudsea.js"),
 ()=>require("./cityrides.js"),()=>require("./wildrides.js"),()=>require("./funrides.js"),()=>require("./dreamrides.js"),
 ()=>require("./legends.js")
];
const makers=[createFarm],pending=[];
// Each part exports one create function.
const install=(slot,m)=>{makers[slot]=Object.values(m).find(f=>typeof f==="function");};
const slotOf=id=>id<5?id:4+Math.floor(id/5);
// Returns null when the part is ready, or a promise while it downloads.
function load(slot){
 if(makers[slot])return null;
 if(!SPLIT){install(slot,parts[slot]());return null;}
 if(!pending[slot]){
  const job=pending[slot]=parts[slot]().then(m=>install(slot,m));
  // After a network error, wait a moment before the next request.
  job.catch(()=>setTimeout(()=>{pending[slot]=null;},1500));
 }
 return pending[slot];
}
function whenLoaded(slot,done,failed=()=>{}){
 const job=load(slot);
 if(job)job.then(done,failed);else done();
}
const floors=[0xe9ad61,0xc27a42,0x454065,0x44c7cd,0x8fc6ff,0x54627c,0x8b8480,0xdbe5ff,0x325796,0x23b6ce,0xad8b4d,0x80ad3b,0xbfeaff,0x57342e,0xd68955,0xff898a,0x924b29,0x56cbbb,0x5a333e,0x5879a3,0x566083,0x9298b1,0x8341ba,0xa7622e,0xe2b17e];
const sounds=[0,3,4,2,0,0,3,3,3,2,6,6,4,5,1,0,6,0,4,3,4,4,6,1,2];
const hazards=["barrier","barrier","crystal","buoy","crystal","barrier","barrier","barrier","buoy","buoy","boulder","stump","crystal","lavarock","cactus","barrier","barrier","barrier","puff","chimney","lavarock","lavarock","puff","barrier","buoy"];

// Matches the collision radii in main.js.
const reach={barrier:1.79,buoy:1.23,cactus:1.23,boulder:3.14,stump:3.14};
const smooth=T.MathUtils.smoothstep;
// How far ahead a relic is drawn, in metres. It must be less than the 92 m left when
// advance() prepares the relic system.
const RELIC_VIEW=80;
// Which worlds share each light mood.
const DARK=[2,8,13,18,20,21,22,23],SEA=[3],SKY_WORLDS=[4,5,24],HOME=[1,7,16,17],LAVA=[13],WOODS=[0,10,11],GLOW=[2,18,22],DUSK=[14,15,16,19],HOUSE=[1],HAZE=[7,16,17];
const scheduleIdle=fn=>{
 if(typeof window.requestIdleCallback==="function")window.requestIdleCallback(fn,{timeout:260});
 else requestAnimationFrame(()=>setTimeout(fn,0));
};

// All coins of a chapter are one instanced draw. Buffers are reused between chapters.
function createCoinPool(){
 let geometry=null,material=null;
 const free=[],all=new Set();
 function take(count){
  const fit=free.findIndex(m=>m.instanceMatrix.count>=count);
  if(fit>=0)return free.splice(fit,1)[0];
  if(!geometry){const coin=prop("coin");geometry=coin.geometry;material=coin.material;}
  // A bigger chapter replaces a spare mesh that is too small, so the pool never grows without end.
  const old=free.pop();
  if(old){all.delete(old);old.dispose();}
  const mesh=new T.InstancedMesh(geometry,material,Math.max(96,count));
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.instanceMatrix.array.fill(0);
  mesh.frustumCulled=mesh.castShadow=mesh.receiveShadow=false;
  mesh.count=0;mesh.visible=false;
  all.add(mesh);
  return mesh;
 }
 function give(mesh){
  mesh.count=0;mesh.visible=false;
  free.push(mesh);
 }
 function dispose(){
  for(const mesh of all){mesh.removeFromParent();mesh.dispose();}
  all.clear();free.length=0;
 }
 return {take,give,dispose};
}

function roadMaterial(id,clock){
 const water=[3,8,9].includes(id);
 const planks=[1,14,18,23,24].includes(id);
 const rut=id===0||id===10||id===11;
 const variant=water?"water":planks?"planks":rut?"rut":"tile";
 // The road fills half of a phone screen, so it uses the cheap diffuse shader.
 const mat=new T.MeshLambertMaterial({color:floors[id]});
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
 const plan=course(id,n,seed),anchor=modeFor(id)||plan.some(k=>k[2]===2)?184:172;
 for(const b of [...plan,[anchor,0],[208,0]]){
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
 // Tells the sky which extra panorama ("wet" or "hot") the next world needs.
 const wantSky=opts.wantSky??(()=>{});
 const root=new T.Group();scene.add(root);root.visible=false;
 const coinPool=createCoinPool();
 const clock={value:0}, pool=new Map(), mats=new Map(), warmed=new Set();
 let legends=null;
 const legendRoot=new T.Group();root.add(legendRoot);
 // Null until the relic code has arrived. The run goes on without the models until then.
 const ensureLegends=()=>{
   if(!legends&&!load(LEGENDS))legends=makers[LEGENDS](legendRoot);
   return legends;
 };
 // Builds one relic (or the wings / submersible of a flying world) in idle time and
 // starts its shaders. animate() then sets the real state before the next frame.
 function primeLegends(item,mode){
   ensureLegends()?.update(0,0,0,0,0,-1,0,item,mode);
   warm?.(legendRoot);
 }
 const apron=new T.Mesh(new T.PlaneGeometry(12.2,12).rotateX(-Math.PI/2).translate(0,0,6),roadMaterial(0,clock));
 root.add(apron);
 const roadGeo=new T.PlaneGeometry(12.2,chapter,8,52).rotateX(-Math.PI/2).translate(0,0,-chapter/2);
 const warmFloor=new T.Mesh(roadGeo,null);
 warmFloor.receiveShadow=true;
 const glassGeo=new T.BoxGeometry(11.92,10,.047),glassMat=new T.MeshStandardMaterial({color:0x9bd6ff,roughness:.13,transparent:true,opacity:.29,depthWrite:false});
 const rings=[0x62f8ff,0xffbb2e].map(color=>new T.MeshStandardMaterial({color,emissive:color,emissiveIntensity:.65}));
 const hoopGeo=new T.TorusGeometry(1.94,.095,7,28);
 const nextColor=new T.Color();
 const itemScratch={id:0,x:0,y:0,s:0,z:0};
 let seed=0,n=0,kit=-1,powerLeft=0,chain=0,late=0;
 let here=null,behind=null,next=null,lastDetour=-1;
 const maxSets=isCoarse?4:6;
 function getRoadMat(id){
   let m=mats.get(id);
   if(!m){m=roadMaterial(id,clock);mats.set(id,m);}
   return m;
 }
 function warmWorld(id){
   if(!warm || warmed.has(id) || !pool.has(id))return;
   warmed.add(id);
   warm(pool.get(id).group);
   if(id!==4 && id!==22){
     warmFloor.material=getRoadMat(id);
     warm(warmFloor);
   }
 }
 function prepare(id,prewarm=false){
   if(!pool.has(id)){
     load(slotOf(id));
     const place=makers[slotOf(id)](id%5);
     pool.set(id,place);
     for(const [key,p] of pool){
       if(pool.size<=maxSets)break;
       if(key>=5 && key!==id && !p.group.parent && key!==here?.nextId){
         p.dispose?.();pool.delete(key);warmed.delete(key);
       }
     }
   }
   if(id!==4 && id!==22)getRoadMat(id);
   if(prewarm)warmWorld(id);
 }
 function acquire(id){
   // A world that follows itself (see detain) needs a second copy. release() frees the first.
   if(here&&pool.get(id)===here.place)pool.delete(id);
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
   const place=acquire(id),group=new T.Group(),targets=[],coins=[];
   const base=index*chapter;
   group.add(place.group);root.add(group);
   if(id!==4 && id!==22){
     const floor=new T.Mesh(roadGeo,getRoadMat(id));
     floor.receiveShadow=true;
     floor.matrixAutoUpdate=false;
     floor.updateMatrix();
     group.add(floor);
   }
   const mode=modeFor(id);
   const line=d=>singleLane(d,index,seed,id);
   function add(type,d,x,h=0,obj=null){
      const o=obj??prop(type);
      o.position.set(x,h,-d);group.add(o);
      const e={s:base+d,x,h,o,type};targets.push(e);
      return e;
   }
   // A coin has no scene object. Its "o" only carries what the magnet and pickup code use.
   function coin(d,x,h){
      const e={s:base+d,x,h,o:{visible:true,position:new T.Vector3(x,h,-d)},type:"coin"};
      targets.push(e);coins.push(e);
   }
   if(id===1)for(const d of [8,92,197])add("glass",d,0,4.98,new T.Mesh(glassGeo,glassMat));
   const type=hazards[id],far=reach[type]>3,gap=(reach[type]??1.47)+(far?1.55:1.5);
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
       coin(d+k,x,(pad?1.7:2.17)+(pad?13.4:12.65)*air-10*air*air);
     }
   }
   for(const [d,x,kind] of plan){
     // Leave the first flight clear while players learn to climb and dive.
     if(!kind||(mode&&index===0&&d<62))continue;
     const side=Math.sign(x),block=x-side*gap;
     if(kind===2&&!mode)shortcut(d-10,block);
     if(kind!==2||!far||mode)hazard(d,block,-side);
     if(index>2&&!far&&Math.abs(x)<2)hazard(d,x+side*(gap+.45),side);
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
     coin(d,line(d),height);
   }
   // Freeze static chapter objects once their final transforms are set.
   for(const e of targets){
     if(e.type!=="coin" && e.rest===undefined && e.o.isObject3D){
       e.o.matrixAutoUpdate=false;
       e.o.updateMatrix();
     }
   }
   const nextId=nextWorld(id,index-late);
   const special=relic?{id:index===0?(id===0?0:id===3?2:id===4?1:id%8):(seed+Math.floor(index/3)*5)%8,x:line(104),y:mode?altitude(104,index):1.33,s:base+104}:null;
   const coinMesh=coinPool.take(coins.length);
   group.add(coinMesh);
   return {group,place,id,index,base,targets,coins,coinMesh,special,nextId,mode,prepped:false,prepLeg:false};
 }
 function release(set){
   if(!set)return;
   set.group.remove(set.place.group);
   root.remove(set.group);
   set.group.clear();
   coinPool.give(set.coinMesh);
   if(pool.get(set.id)!==set.place)set.place.dispose?.();
   set.targets.length=set.coins.length=0;
 }
 // Writes only the coins in view, packed from slot 0. Nothing is allocated here.
 function drawCoins(set,s,t,menu){
   const mesh=set.coinMesh,m=mesh.instanceMatrix.array;
   let i=0;
   for(const e of set.coins){
     const o=e.o,ahead=e.s-s;
     if(!o.visible)continue;
     if(ahead<=-1.8){o.visible=false;continue;}
     if(ahead>=94||(menu&&e.s<18))continue;
     const size=smooth(ahead,-2,1)*(1-smooth(ahead,65,94));
     const turn=.9*Math.sin(2.5*t+e.s*.24),c=Math.cos(turn)*size,k=Math.sin(turn)*size;
     o.position.y=e.h+.068*Math.sin(t*4+e.s*.28);
     m[i]=c;m[i+2]=-k;
     m[i+5]=size;
     m[i+8]=k;m[i+10]=c;
     m[i+12]=o.position.x;m[i+13]=o.position.y;m[i+14]=o.position.z;m[i+15]=1;
     i+=16;
   }
   mesh.count=i/16;
   mesh.visible=i>0;
   if(!i)return;
   mesh.instanceMatrix.clearUpdateRanges();
   mesh.instanceMatrix.addUpdateRange(0,i);
   mesh.instanceMatrix.needsUpdate=true;
 }
 function reset(id,runSeed){
   release(behind);release(here);release(next);
   behind=here=next=null;
   legends?.reset();root.visible=id>=0;
   kit=lastDetour=-1;
   n=powerLeft=chain=late=0;seed=runSeed;
   if(!root.visible)return;
   if(id>=5)lastDetour=id;
   here=newSet(id,0);
 }
 // Resolves when a run can start in this world. Null means it can start now.
 function ready(id){
   sky(id);
   const jobs=[load(slotOf(id)),modeFor(id)?load(LEGENDS):null].filter(Boolean);
   return jobs.length?Promise.all(jobs):null;
 }
 function sky(id){
   if(SEA.includes(id)||SKY_WORLDS.includes(id))wantSky("wet");
   if(LAVA.includes(id))wantSky("hot");
 }
 // 3-stage time-sliced streaming: download async -> construct in 1st idle frame ->
 // compile shaders in next idle frame -> attach pre-built world at d >= 96.
 function prefetch(set){
   const target=set.nextId,mode=modeFor(target);
   const waiting=()=>here===set&&!next&&set.nextId===target;
   set.prepped=true;
   sky(target);
   whenLoaded(slotOf(target),()=>scheduleIdle(()=>{
     if(!waiting())return;
     prepare(target,false);
     scheduleIdle(()=>{if(waiting())warmWorld(target);});
   }),
     ()=>setTimeout(()=>{set.prepped=false;},1600));
   if(mode)whenLoaded(LEGENDS,()=>scheduleIdle(()=>{if(here===set)primeLegends(null,mode);}));
 }
 // The connection was too slow. Ride one more world that is already here, then go on to
 // the planned one. The run never stops to wait.
 function detain(set){
   const owed=set.nextId;
   const ids=floors.map((_,id)=>id).filter(id=>id!==set.id&&makers[slotOf(id)]&&(!modeFor(id)||makers[LEGENDS]));
   set.nextId=ids.length?ids[(seed+n)%ids.length]:set.id;
   late++;
   return owed;
 }
 function addNext(){
   const owed=load(slotOf(here.nextId))?detain(here):-1;
   next=newSet(here.nextId,n+1);
   next.group.scale.y=1;
   if(owed>=0)next.nextId=owed;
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
   // Fetch, prepare and asynchronously compile the single upcoming world early.
   if(!here.prepped && !next && d>6)prefetch(here);
   // Build only this chapter's relic, just before it comes into view at d=24.
   if(!here.prepLeg && here.special && d>16){
     const active=here;
     here.prepLeg=true;
     whenLoaded(LEGENDS,()=>scheduleIdle(()=>{if(here===active&&here.special)primeLegends({...here.special,z:-RELIC_VIEW},"");}));
   }
   // Keep the next world attached well ahead so the road never ends in empty sky.
   if(behind&&d>4){release(behind);behind=null;}
   if(d>=96&&!next)addNext();
   if(s>=here.base+chapter){
     if(!next)addNext();
     if(here.nextId>=5)lastDetour=here.nextId;
     behind=here;here=next;next=null;n++;chain=0;
     here.group.scale.y=1;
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
   // Covers the ground behind the sled, where there is no previous world to draw.
   const start=s-here.base;
   apron.visible=!behind&&start<12&&here.id!==4&&here.id!==22;
   if(apron.visible){
     apron.material=getRoadMat(here.id);
     apron.position.z=start;
   }
   for(let leg=0;leg<3;leg++){
     const set=leg===0?behind:leg===1?here:next;
     if(!set)continue;
     const d=s-set.base;
     set.group.position.z=d;
     set.place.update(d,t,dt,x,y);
     drawCoins(set,s,t,menu);
   }
   const item=here.special;
   // Only a relic in view is handed over, so nothing else gets built.
   const near=item&&item.s>s-2&&item.s-s<RELIC_VIEW;
   if(!menu&&(near||kit>=0||here.mode))ensureLegends();
   if(legends){
     let pass=null;
     if(near){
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
   const dark=inSet(DARK),sea=inSet(SEA),sky=inSet(SKY_WORLDS),home=inSet(HOME),lava=inSet(LAVA),woods=inSet(WOODS);
   const night=dark*.86,wet=sea+.47*sky,glow=inSet(GLOW);
   const dusk=inSet(DUSK)*.58;
   weights.night=night;weights.bloom=glow;weights.wet=wet;weights.hot=0;weights.ember=lava;
   weights.exposure=.9+.1*dark+.04*home-.07*sky+.12*sea;
   skyUpdate(t,night,dusk,0,wet,lava,glow);
   scene.fog.color.set(0xffecd1).lerp(nextColor.set(0x95daff),sky).lerp(nextColor.set(0x293259),dark).lerp(nextColor.set(0x137c9e),sea).lerp(nextColor.set(0xe95719),lava);
   scene.fog.density=.0068+.0095*dark+.013*sea-.002*inSet(HOUSE)+.002*inSet(HAZE);
   sun.color.set(0xffeed1).lerp(nextColor.set(0x809aff),dark).lerp(nextColor.set(0x80fff4),sea);
   sun.intensity=1.88-.74*dark-.4*home-.6*sea;
   rim.color.set(0xfff2db).lerp(nextColor.set(0x3baeff),sea).lerp(nextColor.set(0xc580ff),dark);
   // Extra lift for indoor, dark and sea worlds. A point light here would cost every material.
   const lift=.35*(home+dark+sea);
   rim.intensity=.9+.37*dark+lift;
   fill.color.set(0xedf7ff).lerp(nextColor.set(0x92dfff),sea).lerp(nextColor.set(0xc1bdff),dark);
   fill.groundColor.set(0xffbf95).lerp(nextColor.set(0xaccf7c),woods).lerp(nextColor.set(0x165aa4),sea).lerp(nextColor.set(0x512d86),dark);
   fill.intensity=1.34-.12*dark+.28*home+.35*dark+.25*sea;
 }
 function dispose(){
   release(behind);release(here);release(next);
   behind=here=next=null;root.visible=false;
   coinPool.dispose();
 }
 return {ready,reset,advance,animate,take,lighting,dispose,
  get id(){return here?.id??-1},get active(){return root.visible},get mode(){return here?.mode??""},get index(){return n},
  get nextId(){return here?.nextId??0},get choices(){return here?[here.nextId,here.nextId]:[]},get selected(){return -1},get power(){return kit},get life(){return powerLeft/5.5},
  get audio(){return sounds[here.id]},get targets(){return here.targets},get chain(){return chain},ring(){return ++chain},
  line(s){
   const at=Math.floor(s/chapter),set=at===here.index?here:next??here;
   return singleLane(s%chapter,at,seed,set.id);
  }
 };
}