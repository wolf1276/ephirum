import {chromium} from "playwright";
import {JsonRpcProvider,Wallet,Transaction,Interface} from "ethers";
import {readFileSync,writeFileSync,existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";
const base=process.env.EPHIRUM_HOSTED_URL??"https://ephirum.vercel.app",arena="0x168339078Cb3A31196C732Db6252218836749f78";
const root=fileURLToPath(new URL("../../",import.meta.url)),path=`${root}zama/deployments/browser-six-creation.json`;
const provider=new JsonRpcProvider("https://ethereum-sepolia-rpc.publicnode.com");
const wallet=new Wallet(JSON.parse(readFileSync("/home/ahir/.local/share/ephirum/sepolia-six-player/signers.json","utf8")).wallets[1].privateKey,provider);
const iface=new Interface(JSON.parse(readFileSync(`${root}zama/artifacts/contracts/EphirumArena.sol/EphirumArena.json`)).abi);
const browser=await chromium.launch({args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
let stage="network";
try {
 assert.equal(process.env.EPHIRUM_SIX_APPROVED,"sepolia-six-0.05");
 assert.equal((await provider.getNetwork()).chainId,11155111n);
 const context=await browser.newContext({viewport:{width:390,height:844},permissions:["clipboard-read","clipboard-write"]});const page=await context.newPage();
 await page.exposeBinding("__creationWallet",async(_source,{method,params=[]})=>{
  if(method==="eth_requestAccounts"||method==="eth_accounts")return[wallet.address];
  if(method==="eth_chainId")return"0xaa36a7";
  if(method==="eth_sendTransaction"){
   const request=params[0];
   if(request.from.toLowerCase()!==wallet.address.toLowerCase()||request.to.toLowerCase()!==arena.toLowerCase()||request.data!==iface.encodeFunctionData("createArena")||BigInt(request.value??0)!==0n)throw Object.assign(Error("Only reviewed room creation is authorized"),{code:4001});
   if(existsSync(path)){const previous=JSON.parse(readFileSync(path));const receipt=await provider.getTransactionReceipt(previous.hash);if(receipt?.status===1)return previous.hash;throw Object.assign(Error("Investigate existing creation receipt; no resend"),{code:4001});}
   const fee=await provider.getFeeData();if(!fee.maxFeePerGas||fee.maxFeePerGas>50_000_000n)throw Object.assign(Error("Fee cap exceeded"),{code:4001});
   const nonce=Number(BigInt(await provider.send("eth_getTransactionCount",[wallet.address,"pending"])));
   if(nonce!==Number(BigInt(await provider.send("eth_getTransactionCount",[wallet.address,"latest"]))))throw Object.assign(Error("Pending nonce; investigate"),{code:4001});
   const gas=await wallet.estimateGas({to:arena,data:request.data});
   const signed=await wallet.signTransaction({to:arena,data:request.data,value:0,nonce,chainId:11155111,gasLimit:gas*120n/100n,maxFeePerGas:fee.maxFeePerGas,maxPriorityFeePerGas:fee.maxPriorityFeePerGas});
   const hash=Transaction.from(signed).hash;
   writeFileSync(path,JSON.stringify({chainId:11155111,arena,account:wallet.address,hash,nonce,status:"prepared"},null,2)+"\n",{flag:"wx"});
   await provider.broadcastTransaction(signed);return hash;
  }
  if(!["eth_call","eth_getCode","eth_getBlockByNumber","eth_blockNumber","eth_getTransactionReceipt","eth_getTransactionByHash","eth_getBalance","eth_getTransactionCount","eth_estimateGas","eth_gasPrice","eth_maxPriorityFeePerGas","net_version"].includes(method))throw Object.assign(Error("Unsupported wallet operation"),{code:4001});
  return provider.send(method,params);
 });
 await page.addInitScript(()=>{window.ethereum={request:args=>window.__creationWallet(args),on(){},removeListener(){}};localStorage.setItem("ephirum.appearance.v1",JSON.stringify({base:5,hat:1,cape:0,tone:3}));});
 stage="create-or-recover";
 if(existsSync(path)) {
  const prior=JSON.parse(readFileSync(path)),receipt=await provider.getTransactionReceipt(prior.hash);assert.equal(receipt?.status,1);
  const event=receipt.logs.filter(log=>log.address.toLowerCase()===arena.toLowerCase()).map(log=>{try{return iface.parseLog(log);}catch{return null;}}).find(log=>log?.name==="ArenaCreated");assert.ok(event);
  const id=event.args.arenaId,code=`E6-${id.toString(36).toUpperCase()}-${(id%97n).toString().padStart(2,"0")}`;
  await page.goto(`${base}/#code=${code}`);await page.locator("#join-room").click();await page.locator("#room-next").click();
 } else {
  await page.goto(base);await page.getByRole("button",{name:"Play with Code",exact:true}).click();await page.locator("#create-room").click();await page.locator("#room-next").click();
 }
 await page.waitForFunction(()=>document.querySelector("#room-code-output").textContent.startsWith("E6-"),null,{timeout:120000});
 const code=await page.locator("#room-code-output").textContent();
 stage="copy-code";
 await page.locator("#copy-code").click();await page.waitForFunction(()=>document.querySelector("#room-status").textContent==="Code copied.");assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),code);
 stage="copy-invite";
 await page.locator("#copy-invite").click();await page.waitForFunction(()=>document.querySelector("#room-status").textContent==="Invite link copied.");const invite=await page.evaluate(()=>navigator.clipboard.readText());assert.equal(invite,`${base}/#code=${code}`);
 await page.screenshot({path:"/tmp/ephirum-six-created-room-390.png"});
 stage="friend-prefill";
 const friend=await browser.newPage({viewport:{width:390,height:844}});await friend.goto(invite);assert.equal(await friend.locator("#room-code").inputValue(),code);
 stage="receipt-read";
 const record=JSON.parse(readFileSync(path));const receipt=await provider.getTransactionReceipt(record.hash);assert.equal(receipt.status,1);
 stage="receipt-events";
 const ids=receipt.logs.map(log=>{try{return iface.parseLog(log);}catch{return null;}}).filter(log=>log?.name==="ArenaCreated");assert.equal(ids.length,1);
 Object.assign(record,{status:"confirmed",blockNumber:receipt.blockNumber,arenaId:ids[0].args.arenaId.toString(),code,invite,copyCode:true,copyInvite:true,friendPrefill:true,width:390});
 writeFileSync(path,JSON.stringify(record,null,2)+"\n");console.log(JSON.stringify(record));await friend.close();await context.close();
}catch(error){console.error(String(error?.message).replace(/0x[0-9a-fA-F]{64,}/g,"[hex]").replace(/https?:\/\/\S+/g,"[endpoint]").slice(0,180));console.error(`Hosted creation test incomplete at ${stage} (${error?.code??error?.name??"error"}); inspect browser-six-creation.json before retrying.`);process.exitCode=1;}
finally{await browser.close();provider.destroy();}
