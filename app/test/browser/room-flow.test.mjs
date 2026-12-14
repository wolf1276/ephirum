import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build, preview } from "vite";
import { chromium } from "playwright";
let directory, server, browser, base;
before(async()=>{
 directory=await mkdtemp(join(tmpdir(),"ephirum-room-"));
 await build({configFile:false,logLevel:"error",plugins:[{
  name:"isolated-room-fixtures",
  transform(code,id){if(id.endsWith("/room-panel.ts"))return code.replace('readPublicConfig(import.meta.env)',`readPublicConfig({VITE_SEPOLIA_RPC_URL:"https://unused.invalid",VITE_ARENA_ADDRESS:"0x${"2".repeat(40)}",VITE_TOKEN_ADDRESS:"0x${"3".repeat(40)}"})`).replace('import("../lib/zama/game-client")','import("virtual:room-client")').replace('import("../game/arena-view")','import("virtual:room-renderer")');},
  resolveId(id){if(id.startsWith("virtual:room-"))return "\0"+id;},
  load(id){if(id==="\0virtual:room-client")return "export async function openGameClient(){return globalThis.mockClient}";if(id==="\0virtual:room-renderer")return "export class ArenaView {constructor(el){this.el=el;el.append(document.createElement('canvas'));} render(view,hints){globalThis.rendered={view,hints}} dispose(){this.el.replaceChildren()}}";}
 }],build:{outDir:directory,emptyOutDir:true,lib:{entry:resolve("src/ui/room-panel.ts"),formats:["es"],fileName:()=>"room.js"}}});
 server=await preview({configFile:false,build:{outDir:directory},preview:{host:"127.0.0.1",port:0}});base=`http://127.0.0.1:${server.httpServer.address().port}`;browser=await chromium.launch();
});
after(async()=>{await browser?.close();await new Promise(done=>server?server.httpServer.close(done):done());await rm(directory,{recursive:true,force:true});});
async function mount(page, scenario="normal") {
 await page.goto(`${base}/room.js`);
 await page.evaluate(async scenario=>{
  const {mountRoomPanel}=await import("/room.js");const account=`0x${"1".repeat(40)}`;
  globalThis.calls=[];globalThis.pending=null;const listeners={};
  window.ethereum={on:(name,fn)=>(listeners[name]??=new Set()).add(fn),removeListener:(name,fn)=>listeners[name]?.delete(fn),request:async({method})=>method==="eth_chainId"?"0xaa36a7":[account]};
  globalThis.emit=name=>listeners[name]?.forEach(fn=>fn());
  globalThis.state={phase:0,round:0n,lobbyDeadline:BigInt(Math.floor(Date.now()/1000)+600),planningDeadline:0n,players:[],prizeClaimed:false,result:0};
  globalThis.mockClient={requireSixBoard:async()=>{},dispose(){},operatorAuthorized:async()=>false,tracker:{snapshot:()=>globalThis.pending},reconcile:async()=>{calls.push("reconcile");globalThis.pending=null;},readState:async()=>globalThis.state,
   readView:async()=>({seat:0,round:1n,own:{x:0,y:0,hp:3},opponents:Array.from({length:5},(_,i)=>({seat:i+1,visible:false}))}),
   actions:{create:async()=>{calls.push("create");if(scenario==="ambiguous"){globalThis.pending={hash:`0x${"4".repeat(64)}`,label:"create"};throw Error("rpc secret");}return scenario==="unknown"?null:42n;},mint:async()=>calls.push("mint"),authorizeEntry:async()=>calls.push("authorize"),join:async()=>calls.push("join"),confirmFunding:async()=>calls.push("confirm"),start:async()=>{calls.push("start");globalThis.state={...state,phase:2,round:1n,planningDeadline:9999999999n};}},submitChosenAction:async()=>calls.push("action")};
  document.body.innerHTML='<div id="panel"></div><div id="canvas" hidden></div>';
  globalThis.panel=mountRoomPanel(document.querySelector("#panel"),document.querySelector("#canvas"),()=>{},()=>2);panel.setActive(true);
  Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>globalThis.copied=text}});
 },scenario);
}
async function create(page){await page.locator("#create-room").click();await page.locator("#room-next").click();await page.waitForFunction(()=>document.querySelector("#room-code-output").textContent==="E6-16-42");}
test("fresh room copies code and invite; selected skin reaches authorized view; starts once",async()=>{
 const page=await browser.newPage();try{await mount(page);await create(page);await page.locator("#copy-code").click();assert.equal(await page.evaluate(()=>copied),"E6-16-42");await page.locator("#copy-invite").click();assert.equal(await page.evaluate(()=>copied),`${base}/room.js#code=E6-16-42`);
 await page.evaluate(()=>{state.players=Array.from({length:6},(_,seat)=>({seat,address:seat===0?`0x${"1".repeat(40)}`:`p${seat}`,funded:true,confirmed:true,submitted:false}));});
 await page.waitForFunction(()=>globalThis.calls.includes("start"),{timeout:7000});await page.waitForFunction(()=>globalThis.rendered);assert.equal(await page.evaluate(()=>rendered.hints.ownSkin),2);assert.equal(await page.evaluate(()=>calls.filter(x=>x==="start").length),1);assert.equal(await page.locator("#room-seats").textContent(),"Confirmed seats 6/6");
 }finally{await page.close();}
});
for(const error of ["full","expired"]) test(`room ${error} stays inline without joining`,async()=>{
 const page=await browser.newPage();try{await mount(page);await create(page);await page.evaluate(error=>{if(error==="expired")state.lobbyDeadline=0n;else state.players=Array.from({length:6},(_,seat)=>({seat,address:`p${seat}`,funded:true,confirmed:true}));},error);await page.waitForFunction(error=>document.querySelector("#room-status").textContent.includes(error),error,{timeout:7000});assert.equal(await page.evaluate(()=>calls.includes("join")),false);}finally{await page.close();}
});
for(const scenario of ["ambiguous","unknown"]) test(`creation ${scenario} cannot be blindly resent`,async()=>{
 const page=await browser.newPage();try{await mount(page,scenario);await page.locator("#create-room").click();await page.locator("#room-next").click();await page.waitForFunction(()=>!document.querySelector("#room-retry").hidden);assert.doesNotMatch(await page.locator("#room-status").textContent(),/rpc secret/);await page.locator("#room-retry").click();await page.locator("#create-room").click();assert.equal(await page.evaluate(()=>calls.filter(x=>x==="create").length),1);}finally{await page.close();}
});
test("wallet identity changes clear authorized canvas",async()=>{
 const page=await browser.newPage();try{await mount(page);await create(page);await page.evaluate(()=>{state.phase=2;state.round=1n;state.planningDeadline=9999999999n;state.players=Array.from({length:6},(_,seat)=>({seat,address:seat===0?`0x${"1".repeat(40)}`:`p${seat}`,funded:true,confirmed:true,submitted:false}));});await page.waitForFunction(()=>globalThis.rendered,{timeout:7000});await page.evaluate(()=>emit("accountsChanged"));assert.equal(await page.locator("#canvas canvas").count(),0);assert.equal(await page.locator("#room-next").textContent(),"Connect wallet");}finally{await page.close();}
});

test("stale decryption retries reads without a wallet write",async()=>{
 const page=await browser.newPage();try{
  await mount(page);await create(page);
  await page.evaluate(()=>{
   let count=0;const original=mockClient.readView;mockClient.readView=async(...args)=>{calls.push("read-view");if(count++===0)throw Error("Snapshot became stale; refresh");return original(...args);};
   state.phase=2;state.round=1n;state.planningDeadline=9999999999n;state.players=Array.from({length:6},(_,seat)=>({seat,address:seat===0?`0x${"1".repeat(40)}`:`p${seat}`,funded:true,confirmed:true,submitted:false}));
  });
  await page.waitForFunction(()=>globalThis.rendered,null,{timeout:10000});
  assert.equal(await page.evaluate(()=>calls.filter(x=>x==="read-view").length),2);
  assert.equal(await page.evaluate(()=>calls.includes("action")),false);
 }finally{await page.close();}
});

test("copy remains responsive while a background room read is pending",async()=>{
 const page=await browser.newPage();try{
  await mount(page);await create(page);
  await page.evaluate(()=>{mockClient.readState=()=>{globalThis.backgroundRead=true;return new Promise(resolve=>globalThis.finishRead=()=>resolve(state));};});
  await page.waitForFunction(()=>globalThis.backgroundRead,null,{timeout:7000});
  await page.locator("#copy-code").click();await page.waitForFunction(()=>globalThis.copied==="E6-16-42");
  assert.equal(await page.evaluate(()=>copied),"E6-16-42");
  await page.evaluate(()=>finishRead());
 }finally{await page.close();}
});

test("the authorized board stays visible while the last submitted round awaits resolution",async()=>{
 const page=await browser.newPage();try{
  await mount(page);await create(page);
  await page.evaluate(()=>{mockClient.actions.resolveRound=async()=>{calls.push("lock");return new Promise(()=>{});};state.phase=2;state.round=1n;state.planningDeadline=9999999999n;state.players=Array.from({length:6},(_,seat)=>({seat,address:seat===0?`0x${"1".repeat(40)}`:`p${seat}`,funded:true,confirmed:true,submitted:true}));});
  await page.waitForFunction(()=>globalThis.rendered&&calls.includes("lock"),null,{timeout:7000});
  assert.equal(await page.locator("#canvas canvas").isVisible(),true);
  assert.equal(await page.locator("[data-move]").first().isDisabled(),true);
 }finally{await page.close();}
});

for(const width of [1280,390]) test(`compact match HUD keeps every action visible at ${width}px`,async()=>{
 const page=await browser.newPage({viewport:{width,height:844}});try{
  await mount(page);await create(page);await page.addStyleTag({path:resolve("src/ui/style.css")});
  await page.evaluate(()=>{
   const shell=document.createElement("section");shell.className="ep-room-screen";
   const panel=document.querySelector("#panel"),canvas=document.querySelector("#canvas");panel.className="ep-room-panel";canvas.className="ep-room-canvas";shell.append(canvas,panel);document.body.append(shell);
   mockClient.actions.resolveRound=async()=>new Promise(()=>{});
   state.phase=2;state.round=1n;state.planningDeadline=9999999999n;state.players=Array.from({length:6},(_,seat)=>({seat,address:seat===0?`0x${"1".repeat(40)}`:`p${seat}`,funded:true,confirmed:true,submitted:true}));
  });
  await page.waitForFunction(()=>globalThis.rendered,null,{timeout:7000});
  const layout=await page.evaluate(()=>({height:document.querySelector("#panel").getBoundingClientRect().height,buttons:[...document.querySelectorAll("[data-move]")].map(button=>{const r=button.getBoundingClientRect();return{top:r.top,bottom:r.bottom,width:r.width,height:r.height};}),fits:document.documentElement.scrollWidth<=innerWidth}));
  assert.ok(layout.height<240);assert.equal(layout.fits,true);assert.equal(layout.buttons.length,6);
  for(const button of layout.buttons){assert.ok(button.height>=44&&button.width>=44);assert.ok(button.top>=0&&button.bottom<=844);}
  assert.equal(await page.locator("#copy-code").isVisible(),false);
 }finally{await page.close();}
});
