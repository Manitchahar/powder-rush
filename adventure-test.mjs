import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const browser=await chromium.launch({channel:"chrome",args:["--ignore-gpu-blocklist","--use-angle=d3d11","--enable-unsafe-swiftshader"]});
const p=await browser.newPage({viewport:{width:800,height:500},hasTouch:true});
let errors=[];
p.on("pageerror",e=>{errors.push(e.stack);console.error(e.stack.slice(0,800))});
p.on("console",m=>{if(m.type()==="error"){errors.push(m.text());console.error(m.text().slice(0,1300))}});
try{
 await p.goto(new URL("test.html?manual",import.meta.url).href);
 await p.waitForFunction(()=>window.game!==undefined,null,{timeout:12000});
 await p.evaluate(()=>{window.skipDraw=true; game.frame(.02);window.skipDraw=false;});
 await p.screenshot({path:"qa/start.jpg"});
 const go=async id=>{
   await p.evaluate(id=>{
     if(game.state.state!=="menu"){
       if(game.state.state==="play")game.pause();
       document.querySelector("#home").click();
     }
     game.pick(id);
     window.skipDraw=true;
     game.start();game.simulate(1.9);
     window.skipDraw=false;
   },id);
 };
 const render=async (name,d)=>{
    const state=await p.evaluate(d=>{game.warp(d,true);game.frame(.016);return game.state;},d);
    console.log(name, state.stage,state.state,state.render.calls,state.render.triangles);
    assert.equal(state.state,"play");
    await p.screenshot({path:"qa/j"+name+".jpg",quality:88});
    assert.equal(errors.length,0);
 };
 if(!process.argv.includes("--logic")){
   for(let id=7;id<=31;id++){
     await go(id);
     await render(id, id===8?19:36);
     if(id===8||id===7){await render(id+'b',103);await render(id+'c',140);await render(id+'d',189)}
   }
 }
 {
   for(const start of [7,11]){
    await go(start);
    const tour=await p.evaluate(start=>{
     window.skipDraw=true;
     const seen=[], powers=[];
     function key(code,on){dispatchEvent(new KeyboardEvent(on?"keydown":"keyup",{code}))}
     for(let i=0;i<2800 && game.state.s<208*12+20 &&game.state.state==="play";i++){
       const {s,x,stage,power}=game.state;
       if(stage!==seen.at(-1))seen.push(stage);
       if(power!==-1&&power!==powers.at(-1))powers.push(power);
       const d=s%208;
       const dx=(start===11&&d>128&&d<174?2.8:game.path(s+2.2))-x;
       key("KeyD",dx>.28);key("KeyA",dx<-.28);
       game.simulate(.05);
       if(i%120===0)game.frame(0);
     }
     return {seen,powers,s:game.state.s,state:game.state.state};
    },start);
    console.log("tour",tour);
    assert.equal(tour.state,"play");assert.ok(tour.s>=2496);
    if(start===7){
      assert.deepEqual(tour.seen.slice(0,5),[0,1,2,3,4]);
      assert.ok(tour.seen[5]>=5,"expected detour world after Cloud Express");
      for(let k=1;k<tour.seen.length;k++)assert.notEqual(tour.seen[k],tour.seen[k-1],"no back-to-back repeat");
    } else assert.ok(tour.seen.slice(1).every((n,k)=>k===0||n!==tour.seen[k]));
   }
   for(const id of [10,11]){
     await go(id);
     await p.keyboard.down("ArrowUp");await p.evaluate(()=>game.simulate(.8));await p.keyboard.up("ArrowUp");
     assert.ok(await p.evaluate(()=>game.state.h>4));
     await p.keyboard.down("ArrowDown");await p.evaluate(()=>game.simulate(.95));await p.keyboard.up("ArrowDown");
     assert.ok(await p.evaluate(()=>game.state.h<.7));
   }
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close()}
