import { chromium } from "playwright";
import { JsonRpcProvider, Wallet } from "ethers";
import { readFileSync, writeFileSync } from "node:fs";
const base=process.env.EPHIRUM_HOSTED_URL??"https://ephirum.vercel.app";
const arena="0x168339078Cb3A31196C732Db6252218836749f78";
const roomCode=process.env.EPHIRUM_TEST_ROOM_CODE??"E6-1-01";
const secrets=JSON.parse(readFileSync("/home/ahir/.local/share/ephirum/sepolia-six-player/signers.json","utf8"));
const provider=new JsonRpcProvider("https://ethereum-sepolia-rpc.publicnode.com");
const browser=await chromium.launch({args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const evidence=[];
const replayMode=process.env.EPHIRUM_REPLAY_CHECK==="1";
try {
 if((await provider.getNetwork()).chainId!==11155111n)throw Error("Wrong network");
 await Promise.all((replayMode?[4]:[4,5]).map(async seat=>{
  const wallet=new Wallet(secrets.wallets[seat+1].privateKey,provider), width=seat===4?1280:390;
  const page=await browser.newPage({viewport:{width,height:844}});let signatures=0, writesRejected=0, statusTimer;
  try {
   await page.exposeBinding("__approvedReadWallet",async(_source,{method,params=[]})=>{
    if(method==="eth_requestAccounts" || method==="eth_accounts")return [wallet.address];
    if(method==="eth_chainId")return "0xaa36a7";
    if(method==="eth_signTypedData_v4"){
     const data=typeof params[1]==="string"?JSON.parse(params[1]):params[1];
     if(String(params[0]).toLowerCase()!==wallet.address.toLowerCase() || BigInt(data.domain.chainId)!==11155111n || data.primaryType!=="UserDecryptRequestVerification" || !JSON.stringify(data.message).toLowerCase().includes(arena.toLowerCase()))throw Object.assign(Error("Decryption permit scope rejected"),{code:4001});
     const types={...data.types};delete types.EIP712Domain;
     console.log(JSON.stringify({seat,signing:"Sepolia decryption permit",primaryType:data.primaryType}));
     const signature=await wallet.signTypedData(data.domain,types,data.message);signatures++;console.log(JSON.stringify({seat,signature:"returned"}));return signature;
    }
    if(method==="eth_sendTransaction"){writesRejected++;return {__walletError:{code:4001,message:"Read-only browser verification"}};}
    if(!["eth_call","eth_getCode","eth_getBlockByNumber","eth_blockNumber","eth_getTransactionReceipt","eth_getBalance","eth_getTransactionCount","eth_estimateGas","eth_gasPrice","eth_maxPriorityFeePerGas","net_version"].includes(method))throw Object.assign(Error("Unsupported read-only wallet request"),{code:4001});
    return provider.send(method,params);
   });
   await page.addInitScript(({baseSkin})=>{
    const listeners={};window.ethereum={request:async args=>{const result=await window.__approvedReadWallet(args);if(result?.__walletError)throw Object.assign(Error(result.__walletError.message),{code:result.__walletError.code});return result;},on:(name,fn)=>(listeners[name]??=new Set()).add(fn),removeListener:(name,fn)=>listeners[name]?.delete(fn)};
    localStorage.setItem("ephirum.appearance.v1",JSON.stringify({base:baseSkin,hat:1,cape:0,tone:3}));
   },{baseSkin:seat});
   await page.goto(`${base}/#code=${roomCode}`);
   if(new URL(page.url()).origin!==new URL(base).origin)throw Error("Hosted origin changed unexpectedly");
   await page.locator("#join-room").click();await page.locator("#room-next").click();
   statusTimer=setInterval(async()=>{try{console.log(JSON.stringify({seat,status:await page.locator("#room-status").textContent(),errorCode:await page.locator("#room-status").getAttribute("data-error-code"),signatures}));const retry=page.locator("#room-retry");if(await retry.isVisible()&&await retry.isEnabled())await retry.click();}catch{}},15000);
   if(replayMode) {
    await page.locator("#room-replay").waitFor({state:"visible",timeout:60000});await page.locator("#room-replay").click();
    await page.locator("#room-replay-json").waitFor({state:"visible",timeout:240000});
    const replay=JSON.parse(await page.locator("#room-replay-json").inputValue());
    if(replay.report.roundsVerified!==5 || replay.report.proofBatchesVerified!==22)throw Error("Unexpected replay verification result");
    evidence.push({hostedUrl:page.url(),roomCode,seat,account:wallet.address,report:replay.report,writeTransactions:0,writesRejected});
    console.log(JSON.stringify(evidence.at(-1)));return;
   }
   await page.locator("#arena-view canvas").waitFor({state:"visible",timeout:480_000});
   const canvas=page.locator("#arena-view canvas");
   const label=await canvas.getAttribute("aria-label"), round=await page.locator("#room-round").textContent();
   if(!label.includes("6 by 6") || signatures<1)throw Error("Real authorized canvas not established");
   await page.screenshot({path:`/tmp/ephirum-six-live-view-${width}.png`});
   evidence.push({hostedUrl:page.url(),roomCode,seat,account:wallet.address,width,round,canvasLabel:label,decryptionSignatures:signatures,writeTransactions:0,writesRejected});
   console.log(JSON.stringify(evidence.at(-1)));
  }finally{clearInterval(statusTimer);console.log(JSON.stringify({seat,lastStatus:await page.locator("#room-status").textContent().catch(()=>"page unavailable"),signatures}));await page.close();}
 }));
 writeFileSync(replayMode?"/tmp/ephirum-six-browser-replay.json":"/tmp/ephirum-six-authorized-browser.json",JSON.stringify(evidence,null,2)+"\n");
}catch(error){console.error(`Live browser check incomplete (${error?.name ?? "error"}); no provider payload or credentials logged.`);process.exitCode=1;}
finally{await browser.close();provider.destroy();}
