import { chromium } from "playwright";
import assert from "node:assert/strict";
const base=process.argv[2]??"https://ephirum-six-player.vercel.app";
const browser=await chromium.launch({args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try{
 for(const width of [1280,390]){
  const page=await browser.newPage({viewport:{width,height:844}});
  try{
   const response=await page.goto(base);assert.equal(response.status(),200);
   assert.equal(await page.getByRole("button",{name:"Play vs Bots",exact:true}).count(),1);
   assert.equal(await page.getByRole("button",{name:"Play with Code",exact:true}).count(),1);
   await page.getByRole("button",{name:"Play vs Bots",exact:true}).click();
   await page.locator("#practice-stage canvas").waitFor();
   const evidence=await page.evaluate(()=>{
    const p=window.__ephirumPractice;
    const original=p.engine.nowSecs.bind(p.engine);let elapsed=0;p.engine.nowSecs=()=>original()+elapsed;
    for(let i=0;i<300&&p.engine.getArena().status===2;i++){elapsed+=2;p.engine.tick();}
    const r=document.querySelector("#practice-stage canvas").getBoundingClientRect();
    return {width:r.width,height:r.height,overflow:document.documentElement.scrollWidth>innerWidth};
   });
   assert.equal(evidence.width,width);assert.equal(evidence.height,844);assert.equal(evidence.overflow,false);
   await page.locator("#practice-round-end").waitFor({state:"visible"});
   await page.screenshot({path:`/tmp/ephirum-six-hosted-results-${width}.png`});
   await page.goto(`${base}/#code=E6-1-01`);
   assert.equal(await page.locator("#room-code").inputValue(),"E6-1-01");
   await page.locator("#room-code").fill("bad");await page.locator("#join-room").click();
   assert.match(await page.locator("#room-status").textContent(),/Invalid code/);
   assert.equal(await page.locator("#arena-id").count(),0);
   await page.screenshot({path:`/tmp/ephirum-six-hosted-code-${width}.png`});
   console.log(JSON.stringify({width,http:200,botResults:"pass",invitePrefill:"pass",inlineInvalid:"pass",overflow:false}));
  }finally{await page.close();}
 }
}finally{await browser.close();}
