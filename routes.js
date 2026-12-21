import {names} from "./terrain.js";
// Adventure ids are serialized into challenge links. Keep them stable.
export const titles = [
 "Harvest Hills","Farmhouse","Crystal Deep","Sunken Crown","Cloud Express",
 "Jet Run","Skyline Works","Supermarket","Monsoon City","Float Market",
 "Dino Valley","Giant Jungle","Icebreaker","Eruption","Wild West",
 "Coaster Park","Choco Works","Toy Workshop","Ghost Manor","Sakura Roofs",
 "Space Station","Moon Colony","Dream Spiral","Gear City","Ocean Liner"
];
export const allNames=[...names,...titles];
export const groups=["Impossible Journey","City escapes","Wild frontiers","Wonderlands","Beyond Earth","Classic slopes"];
export const sections=[7,12,17,22,27,0];
// Relic order is fixed: journey.js and legends.js use these indexes.
// fly: smashes at any height. reach: extra smash half-width. ahead: smash distance in front.
// pull: magnet half-width and length. double: coins count twice. surge: extra speed.
export const relics=[
 {name:"DRAGON RIDE",perk:"SMASH & FLY",smash:"DRAGON SMASH!",color:0xff6a1f,fly:true,reach:3.9,ahead:5,magnet:true,surge:2.5},
 {name:"GOLDEN WINGS",perk:"FLY & 2× COINS",color:0xffcf3d,magnet:true,double:true},
 {name:"TRIDENT SHIELD",perk:"INVINCIBLE",smash:"TIDAL SMASH!",color:0x3fe9ff,fly:true,magnet:true,shield:true},
 {name:"TIME CRYSTAL",perk:"SLOW-MO + SHIELD",color:0x9fe0ff,shield:true,double:true},
 {name:"THUNDER CROWN",perk:"LIGHTNING SMASH",smash:"THUNDER SMASH!",color:0xffee52,magnet:true,surge:2},
 {name:"VOID ORB",perk:"MEGA MAGNET",smash:"VOID SMASH!",color:0xa04dff,magnet:true,pull:[11,12]},
 {name:"GIANT MODE",perk:"CRUSH ALL",smash:"GIANT CRUSH!",color:0xff7a52,reach:2.6},
 {name:"COMET RUSH",perk:"TURBO SMASH",smash:"COMET SMASH!",color:0xff6be0,magnet:true,surge:4}
];
export const modeFor=id=>id===3?"sea":[4,20,22].includes(id)?"sky":"";
// Each rhythm lists [distance, safe line x, kind]: 0 turn, 1 hazard, 2 hazard with a ramp over it.
// Swings stay below 0.25 m sideways per metre, so steering alone works at 32 m/s.
const rhythms=[
 [[34,2.6,1],[60,-1.5,0],[72,-1.5,2],[117,1.5,1]],
 [[24,1.5,1],[42,-1.5,1],[60,1.5,1],[78,-1.5,1],[94,1.2,1],[117,-1.5,1]],
 [[30,1.5,1],[46,1.5,1],[68,-1.5,1],[84,-1.5,1],[117,1.5,1]],
 [[30,-1.5,1],[48,1.5,0],[60,1.5,2],[88,2.4,0],[117,-1.5,1]],
 [[17,1.5,0],[28,1.5,2],[72,-2.6,1],[90,-2.6,1],[117,1.5,1]],
 [[26,1.5,1],[43,-1.5,1],[73,2.6,1],[92,2.6,1],[117,-1.2,1]]
];
export const course=(id,n,seed)=>{
 const flip=(id||n)&&(seed%2+n*3+id)%2?-1:1;
 return rhythms[(id+Math.floor(n/5))%6].map(([d,x,kind])=>[d,x*flip,kind]);
};
// side: -1 follows the story gate, 1 follows the detour gate.
export const lanes=(d,n,seed,id=0,side=-1)=>{
 let a=[4,0];
 for(const b of [...course(id,n,seed),[146,side*2.67],[178,side*2.67],[206,0]]){
  if(d<b[0]){
   const k=Math.max(0,(d-a[0])/(b[0]-a[0]));
   return a[1]+(b[1]-a[1])*k*k*(3-2*k);
  }
  a=b;
 }
 return 0;
};
export const altitude=(d,n)=> 2.8+1.63*Math.sin((d-16)*.068+n*1.43);
export function atlas(pick,current){
 const dialog=document.getElementById("atlas");
 const list=document.getElementById("destinations");
 sections.forEach((base,j)=>{
  const h=document.createElement("h3");h.textContent=groups[j];list.append(h);
  const items=document.createElement("div");
  allNames.slice(base,base+(base?5:7)).forEach((name,i)=>{
   const button=document.createElement("button");
   button.textContent=name;
   button.dataset.map=base+i;
   button.onclick=()=>{dialog.close();pick(base+i);};
   items.append(button);
  });
  list.append(items);
 });
 document.getElementById("maps").onclick=()=>{
  dialog.querySelectorAll("[data-map]").forEach(btn=>btn.setAttribute("aria-pressed",String(+btn.dataset.map===current())));
  dialog.showModal();
  dialog.querySelector('[aria-pressed="true"]').scrollIntoView({block:"center"});
 };
 document.getElementById("done-maps").onclick=()=>dialog.close();
}