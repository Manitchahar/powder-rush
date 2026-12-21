import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const browser=await chromium.launch({channel:"chrome",args:["--ignore-gpu-blocklist","--use-angle=d3d11","--enable-unsafe-swiftshader"]});
const p=await browser.newPage({viewport:{width:850,height:540}});
const errors=[];
p.on("pageerror",e=>{errors.push(e.stack);console.error(e.stack.slice(0,800))});
p.on("console",m=>{if(m.type()==="error"){errors.push(m.text());console.error(m.text().slice(0,1200))}});
try{
 await p.goto(new URL("test.html?manual",import.meta.url).href);
 await p.waitForFunction(()=>window.game!==undefined,null,{timeout:12000});
 for(const [power,stage] of [16,9,10,11,12,13,14,15].entries()){
  const result=await p.evaluate(stage=>{
   if(game.state.state!=="menu"){
    if(game.state.state==="play")game.pause();
    document.querySelector("#home").click();
   }
   game.pick(stage+7);
   window.skipDraw=true;game.start();game.simulate(2);game.warp(102,true);
   game.simulate(.16);
   for(let j=0;j<12;j++)game.frame(.04);
   window.skipDraw=false;
   game.frame(.016);
   return game.state;
  },stage);
  console.log(stage,result.power, result.s.toFixed(1), result.state);
  assert.equal(result.power,power);
  await p.screenshot({path:"qa/power"+power+".jpg"});
  if(power===0){
   await p.evaluate(()=>{game.warp(133,true);game.frame(.016)});
   await p.screenshot({path:"qa/gates.jpg"});
   await p.evaluate(()=>{game.warp(184,true);game.frame(.016)});
   await p.screenshot({path:"qa/portal.jpg"});
  }
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close()}
