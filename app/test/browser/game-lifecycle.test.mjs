import {before,after,test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {build,preview} from "vite";
import {chromium} from "playwright";
import {keccak256} from "ethers";
let directory,server,browser,base;
const arena=`0x${"2".repeat(40)}`,token=`0x${"3".repeat(40)}`;
const reviewed={chainId:11155111,arenaAddress:arena,tokenAddress:token,arenaRuntimeCodeHash:keccak256("0x6000"),tokenRuntimeCodeHash:keccak256("0x6000"),
  arenaSourceUrl:`https://sepolia.etherscan.io/address/${arena}#code`,tokenSourceUrl:`https://sepolia.etherscan.io/address/${token}#code`};
before(async()=>{
  directory=await mkdtemp(join(tmpdir(),"ephirum-lifecycle-"));
  await build({configFile:false,logLevel:"error",plugins:[{
    name:"test-only-reviewed-fixture",
    transform(code,id){
      if(id.endsWith("/main.ts")) return code.replace("readPublicConfig(import.meta.env)", `readPublicConfig(${JSON.stringify({VITE_SEPOLIA_RPC_URL:"https://unused.invalid",VITE_ARENA_ADDRESS:arena,VITE_TOKEN_ADDRESS:token})})`).replace('import("./lib/zama/public-arena")','import("virtual:test-public-result")');
      if(id.endsWith("/trusted-deployment.ts"))return code.replace(/export const reviewedDeployment[^;]*;/,`export const reviewedDeployment = ${JSON.stringify(reviewed)};`);
      if(id.endsWith("/game-client.ts"))return code.replace('from "./fhe-client"','from "virtual:test-fhe-client"').replace('from "./public-arena"','from "virtual:test-public-state"').replace('from "./arena-actions"','from "virtual:test-arena-actions"');
      if(id.endsWith("/escrow-panel.ts"))return code.replace('import("../lib/zama/game-client")','import("virtual:test-game-client")');
    },
    resolveId(id){if(id.startsWith("virtual:test-"))return `\0${id}`;},
    load(id){
      if(id==="\0virtual:test-public-result")return 'export const PHASE_NAMES=["Lobby"]; export const describePublicResult=()=>"No terminal result"; export const loadPublicArena=()=>globalThis.publicRequest;';
      if(id==="\0virtual:test-game-client")return "export async function openGameClient(){ return globalThis.mockGameClient; }";
      if(id==="\0virtual:test-fhe-client")return "export function createFheClient(){ return globalThis.mockFheClient ?? {dispose(){}}; }";
      if(id==="\0virtual:test-public-state")return "export async function readPublicArena(){ return globalThis.mockReadState(); }";
      if(id==="\0virtual:test-arena-actions")return "export function createdArenaId(){ return null; } export function createArenaActions(){ return globalThis.mockActions ?? {}; }";
    },
  }],build:{outDir:directory,emptyOutDir:true,lib:{entry:{"main":resolve("src/main.ts"),"game-client":resolve("src/lib/zama/game-client.ts"),"escrow-panel":resolve("src/ui/escrow-panel.ts")},formats:["es"],fileName:(_format,name)=>`${name}.js`}}});
  server=await preview({configFile:false,build:{outDir:directory},preview:{host:"127.0.0.1",port:0,strictPort:true}});
  base=`http://127.0.0.1:${server.httpServer.address().port}`;browser=await chromium.launch({headless:true});
});
after(async()=>{await browser?.close();await new Promise(done=>server?server.httpServer.close(done):done());if(directory)await rm(directory,{recursive:true,force:true});});

for(const event of ["accountsChanged","chainChanged","disconnect"]){
  test(`initialization rejects ${event} during deployment preflight before signer lookup`,async()=>{
    const page=await browser.newPage();try{
      await page.goto(`${base}/game-client.js`);
      const result=await page.evaluate(async({event,arena,token})=>{
        const {openGameClient}=await import("/game-client.js");const listeners=new Map();let release,started,signerCalls=0;
        const ready=new Promise(done=>started=done);
        const ethereum={on:(event,fn)=>{if(!listeners.has(event))listeners.set(event,new Set());listeners.get(event).add(fn);},removeListener:(event,fn)=>listeners.get(event)?.delete(fn),
          request:async({method})=>{if(method==="eth_chainId")return "0xaa36a7";if(method==="eth_getCode"){if(!release){started();return new Promise(done=>release=done);}return "0x6000";}signerCalls++;return [`0x${"1".repeat(40)}`];}};
        const session={runPrivate:operation=>operation({account:`0x${"1".repeat(40)}`,chainId:"0xaa36a7"})};
        const pending=openGameClient({rpcUrl:"https://unused.invalid",arenaAddress:arena,tokenAddress:token},ethereum,session).then(()=>"unexpected success",error=>error.message);
        await ready;listeners.get(event).forEach(fn=>fn());release("0x6000");
        return {message:await pending,signerCalls,listeners:[...listeners.values()].reduce((n,set)=>n+set.size,0)};
      },{event,arena,token});
      assert.match(result.message,/Wallet changed/);assert.equal(result.signerCalls,0);assert.equal(result.listeners,0);
    }finally{await page.close();}
  });
}
for(const scenario of ["valid","stale","submitted"]){
  test(`encrypted action pipeline ${scenario}: rechecks planning and never sends plaintext action calldata`,async()=>{
    const page=await browser.newPage();try{
      await page.goto(`${base}/game-client.js`);
      const result=await page.evaluate(async({arena,token,scenario})=>{
        const {openGameClient}=await import("/game-client.js");const account=`0x${"1".repeat(40)}`;let encryptions=0,reads=0;const submissions=[];
        let currentRound=1n;
        globalThis.mockReadState=()=>{reads++;return {phase:2,round:currentRound,players:Array.from({length:6},(_,seat)=>({address:seat===0?account:`0x${String(seat+1).repeat(40)}`,funded:true,confirmed:true,submitted:scenario==="submitted"&&seat===0}))};};
        const handle=`0x${"4".repeat(64)}`;
        globalThis.mockFheClient={dispose(){},encryptAction:async action=>{encryptions++;if(action!==5)throw Error("Wrong chosen action");if(scenario==="stale")currentRound=2n;return {encryptedValues:[handle],inputProof:"0x1234"};}};
        globalThis.mockActions={submitAction:async(...args)=>submissions.push(args.map(value=>typeof value==="bigint"?value.toString():value))};
        const ethereum={on(){},removeListener(){},request:async({method})=>method==="eth_chainId"?"0xaa36a7":method==="eth_getCode"?"0x6000":[account]};
        const session={runPrivate:operation=>operation({account,chainId:"0xaa36a7"})};
        const client=await openGameClient({rpcUrl:"https://unused.invalid",arenaAddress:arena,tokenAddress:token},ethereum,session);
        let message="";try{await client.submitChosenAction(1n,1n,5);}catch(error){message=error.message;}finally{client.dispose();}
        return {encryptions,reads,submissions,message,handle};
      },{arena,token,scenario});
      if(scenario==="valid"){assert.equal(result.message,"");assert.equal(result.reads,2);assert.deepEqual(result.submissions,[["1","1",result.handle,"0x1234"]]);}
      else {assert.equal(result.submissions.length,0);assert.match(result.message,/Planning state/);}
      assert.equal(result.encryptions,scenario==="submitted"?0:1);
    }finally{await page.close();}
  });
}

test("disposed client refuses reconciliation before receipt RPC",async()=>{
  const page=await browser.newPage();try{
    await page.goto(`${base}/game-client.js`);
    const result=await page.evaluate(async({arena,token})=>{
      const {openGameClient}=await import("/game-client.js");const listeners=new Map();let receipts=0;
      const ethereum={on:(event,fn)=>{if(!listeners.has(event))listeners.set(event,new Set());listeners.get(event).add(fn);},removeListener:(event,fn)=>listeners.get(event)?.delete(fn),
        request:async({method})=>{if(method==="eth_chainId")return "0xaa36a7";if(method==="eth_getCode")return "0x6000";if(method==="eth_getTransactionReceipt")receipts++;return [`0x${"1".repeat(40)}`];}};
      const session={runPrivate:operation=>operation({account:`0x${"1".repeat(40)}`,chainId:"0xaa36a7"})};
      const client=await openGameClient({rpcUrl:"https://unused.invalid",arenaAddress:arena,tokenAddress:token},ethereum,session);client.dispose();
      let message="";try{await client.reconcile();}catch(error){message=error.message;}return {message,receipts};
    },{arena,token});
    assert.match(result.message,/disposed/);assert.equal(result.receipts,0);
  }finally{await page.close();}
});
test("opt-in keyboard dispatches one tactical choice and ignores repeat/editable events",async()=>{
  const page=await browser.newPage();try{
    await page.goto(`${base}/escrow-panel.js`);
    const choices=await page.evaluate(async({arena,token})=>{
      const {mountEscrowPanel}=await import("/escrow-panel.js");const choices=[];
      globalThis.mockGameClient={submitChosenAction:async(_id,_round,action)=>choices.push(action),tracker:{snapshot:()=>null},dispose(){}};
      const ethereum={on(){},removeListener(){}};const session={snapshot:()=>({account:`0x${"1".repeat(40)}`,chainId:"0xaa36a7"})};
      document.body.innerHTML="<div id='panel'></div>";
      const panel=mountEscrowPanel(document.querySelector("#panel"),{rpcUrl:"https://unused.invalid",arenaAddress:arena,tokenAddress:token},ethereum,session,()=>1n);
      const dispatch=(target,key,repeat=false)=>target.dispatchEvent(new KeyboardEvent("keydown",{key,repeat,bubbles:true,cancelable:true}));
      dispatch(document.body,"w");
      document.querySelector("#keyboard-planning").checked=true;
      for(const [key,expected] of [["w",1],[" ",2],["f",3]]){
        dispatch(document.body,key);
        const deadline=Date.now()+2000;while(choices.length<expected && Date.now()<deadline)await new Promise(done=>setTimeout(done,5));
        await new Promise(done=>setTimeout(done,0));
      }
      dispatch(document.body,"w",true);dispatch(document.querySelector("#action-round"),"w");
      panel.dispose();dispatch(document.body,"w");return choices;
    },{arena,token});
    assert.deepEqual(choices,[1,0,5]);
  }finally{await page.close();}
});

test("wallet change during pending join retains unresolved-hash warning",async()=>{
  const page=await browser.newPage();try{
    await page.goto(`${base}/escrow-panel.js`);
    const result=await page.evaluate(async({arena,token})=>{
      const {mountEscrowPanel}=await import("/escrow-panel.js");const listeners=new Map();let rejectJoin,started;
      const ready=new Promise(done=>started=done);const hash=`0x${"4".repeat(64)}`;
      globalThis.mockGameClient={actions:{join:()=>{started();return new Promise((_done,reject)=>rejectJoin=reject);}},tracker:{snapshot:()=>({hash,label:"join"})},dispose:()=>rejectJoin?.(Error("provider destroyed")),reconcile:async()=>{}};
      const ethereum={on:(event,fn)=>{if(!listeners.has(event))listeners.set(event,new Set());listeners.get(event).add(fn);},removeListener:(event,fn)=>listeners.get(event)?.delete(fn)};
      const session={snapshot:()=>({account:`0x${"1".repeat(40)}`,chainId:"0xaa36a7"})};
      document.body.innerHTML="<div id='panel'></div>";
      const panel=mountEscrowPanel(document.querySelector("#panel"),{rpcUrl:"https://unused.invalid",arenaAddress:arena,tokenAddress:token},ethereum,session,()=>1n);
      document.querySelector("#entry-consent").checked=true;document.querySelector('[data-action="join"]').click();
      await ready;listeners.get("accountsChanged").forEach(fn=>fn());await new Promise(done=>setTimeout(done,0));
      const message=document.querySelector("#escrow-status").textContent;panel.dispose();return {message,hash};
    },{arena,token});
    assert.match(result.message,/Inclusion unresolved/);assert.ok(result.message.includes(result.hash));
  }finally{await page.close();}
});

for (const action of ["cancel", "recover"]) {
  test(`${action} recovery requires reveal consent and targets only the selected arena`, async () => {
    const page = await browser.newPage();
    try {
      await page.goto(`${base}/escrow-panel.js`);
      const result = await page.evaluate(async ({arena, token, action}) => {
        const {mountEscrowPanel} = await import("/escrow-panel.js");
        const calls = [];
        globalThis.mockGameClient = {
          actions: {
            cancelExpiredLobby: async id => calls.push(["cancel", String(id)]),
            recoverInactive: async id => calls.push(["recover", String(id)]),
          }, tracker: {snapshot: () => null}, dispose() {},
        };
        document.body.innerHTML = "<div id='panel'></div>";
        const panel = mountEscrowPanel(document.querySelector("#panel"),
          {rpcUrl:"https://unused.invalid", arenaAddress:arena, tokenAddress:token},
          {on(){}, removeListener(){}}, {snapshot:()=>({chainId:"0xaa36a7"})}, () => 42n);
        const button = document.querySelector(`[data-action="${action}"]`);
        button.click();
        const blocked = document.querySelector("#escrow-status").textContent;
        const before = calls.length;
        document.querySelector("#entry-consent").checked = true;
        button.click();
        for(let i=0;i<100 && !document.querySelector("#escrow-status").textContent.startsWith("Request confirmed");i++)
          await new Promise(done => setTimeout(done, 10));
        const status = document.querySelector("#escrow-status").textContent;
        panel.dispose();
        return {before, blocked, calls, status};
      }, {arena, token, action});
      assert.equal(result.before, 0);
      assert.match(result.blocked, /accept.*reveal/);
      assert.deepEqual(result.calls, [[action, "42"]]);
      assert.match(result.status, /Request confirmed/);
    } finally { await page.close(); }
  });
}

for(const known of [true,false]) {
  test(`creation confirmation ${known ? "shows arena ID" : "warns against blind repeat"}`,async()=>{
    const page=await browser.newPage();
    try {
      await page.goto(`${base}/escrow-panel.js`);
      await page.evaluate(async({arena,token,known})=>{
        const {mountEscrowPanel}=await import("/escrow-panel.js");
        globalThis.mockGameClient={actions:{create:async()=>known?42n:null},tracker:{snapshot:()=>null},dispose(){}};
        document.body.innerHTML='<div id="panel"></div>';
        mountEscrowPanel(document.querySelector("#panel"),{rpcUrl:"https://unused.invalid",arenaAddress:arena,tokenAddress:token},
          {on(){},removeListener(){}},{snapshot:()=>({chainId:"0xaa36a7"})},()=>1n);
        document.querySelector('[data-action="create"]').click();
      },{arena,token,known});
      await page.waitForFunction(()=>!document.querySelector("#escrow-controls").disabled);
      const text=await page.locator("#escrow-status").textContent();
      assert.match(text,known?/Arena 42 created/:/Creation confirmed.*do not create again blindly/);
    } finally {await page.close();}
  });
}

for(const scenario of ["valid","failure","identity-change"]) {
  test(`replay panel ${scenario} publishes only a completed guarded result`,async()=>{
    const page=await browser.newPage();
    try {
      await page.goto(`${base}/escrow-panel.js`);
      const result=await page.evaluate(async({arena,token,scenario})=>{
        const {mountEscrowPanel}=await import("/escrow-panel.js");
        const listeners=new Map();let reads=0;
        const ethereum={on:(event,fn)=>listeners.set(event,fn),removeListener(){}};
        globalThis.mockGameClient={readReplay:async id=>{
          reads++;
          if(scenario==="failure")throw Error("Unrevealed or invalid proof");
          if(scenario==="identity-change")listeners.get("accountsChanged")();
          return {document:{arenaId:String(id),records:[]},report:{verified:true}};
        },tracker:{snapshot:()=>null},dispose(){}};
        document.body.innerHTML='<div id="panel"></div>';
        mountEscrowPanel(document.querySelector("#panel"),{rpcUrl:"https://unused.invalid",arenaAddress:arena,tokenAddress:token},
          ethereum,{snapshot:()=>({chainId:"0xaa36a7"})},()=>42n);
        document.querySelector('[data-action="replay"]').click();
        for(let i=0;i<100 && document.querySelector("#escrow-controls").disabled;i++)await new Promise(done=>setTimeout(done,10));
        return {reads,json:document.querySelector("#verified-replay").value,status:document.querySelector("#escrow-status").textContent};
      },{arena,token,scenario});
      assert.equal(result.reads,1);
      if(scenario==="valid") {assert.equal(JSON.parse(result.json).document.arenaId,"42");assert.match(result.status,/proofs and rules verified/);}
      else {assert.equal(result.json,"");assert.doesNotMatch(result.status,/proofs and rules verified/);}
    } finally {await page.close();}
  });
}
