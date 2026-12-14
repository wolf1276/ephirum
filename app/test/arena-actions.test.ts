import { test } from "node:test";
import assert from "node:assert/strict";
import { Interface, keccak256 } from "ethers";
import type { BaseContract } from "ethers";
import { createArenaActions } from "../src/lib/zama/arena-actions.ts";
import { WalletSession } from "../src/lib/zama/wallet-session.ts";
import { TransactionTracker } from "../src/lib/zama/transactions.ts";
async function fixture(trusted = true) {
  const account=`0x${"1".repeat(40)}`, arenaAddress=`0x${"2".repeat(40)}`, tokenAddress=`0x${"3".repeat(40)}`;
  const handle=`0x${"4".repeat(64)}` as const;
  const session=new WalletSession({request:async({method})=>method==="eth_chainId"?"0xaa36a7":[account],on(){},removeListener(){}},()=>{});
  await session.connect();
  let bound=tokenAddress,chainId=11155111n,signerAddress=account,success:unknown=true;
  const calls:{method:string;args:unknown[]}[]=[];
  const iface=new Interface(["event ArenaCreated(uint256 indexed arenaId, uint256 deadline)"]);
  let logs: {address:string;topics:string[];data:string}[]=[];
  const runner={getAddress:async()=>signerAddress,provider:{getNetwork:async()=>({chainId}),getBlock:async()=>({timestamp:1000}),getCode:async()=>"0x6000"}};
  const contract=(address:string)=>({runner,interface:iface,getAddress:async()=>address,getFunction:(method:string)=>Object.assign(async(...args:unknown[])=>{
    calls.push({method,args});return {hash:`0x${"5".repeat(64)}`,wait:async()=>({status:1,logs})};
  },{staticCall:async()=>method==="token"?bound:handle})}) as unknown as BaseContract;
  const tracker=new TransactionTracker();
  const actions=createArenaActions(contract(arenaAddress),contract(tokenAddress),session,tracker,async handles=>{
    assert.deepEqual(handles,[handle]);return {clearValues:{[handle]:success},decryptionProof:"0x1234"};
  }, trusted ? {chainId:11155111,arenaAddress,tokenAddress,arenaRuntimeCodeHash:keccak256("0x6000"),tokenRuntimeCodeHash:keccak256("0x6000"),
    arenaSourceUrl:`https://sepolia.etherscan.io/address/${arenaAddress}#code`,tokenSourceUrl:`https://sepolia.etherscan.io/address/${tokenAddress}#code`} : null);
  return {actions,calls,arenaAddress,tracker,iface,setLogs:(value:typeof logs)=>{logs=value;}, setBound:(value:string)=>{bound=value;},setChain:(value:bigint)=>{chainId=value;},
    setSigner:(value:string)=>{signerAddress=value;},setSuccess:(value:unknown)=>{success=value;}};
}
test("missing reviewed deployment prevents every wallet submission",async()=>{
  const f=await fixture(false);
  await assert.rejects(f.actions.mint(),/disabled/);
  await assert.rejects(f.actions.join(1n),/disabled/);
  assert.equal(f.calls.length,0);assert.equal(f.tracker.snapshot(),null);
});
test("operator revocation explicitly removes time-limited spending authorization",async()=>{
  const f=await fixture();await f.actions.revokeEntryAuthorization();
  assert.deepEqual(f.calls,[{method:"setOperator",args:[f.arenaAddress,0]}]);
});
test("mint, time-limited ERC7984 operator grant, create/join/start and claims map to exact methods",async()=>{
  const f=await fixture();await f.actions.mint();await f.actions.authorizeEntry();await f.actions.create();await f.actions.join(1n);
  await f.actions.start(1n);await f.actions.claimPrize(1n);await f.actions.claimRefund(1n);
  assert.deepEqual(f.calls.map(call=>call.method),["faucet","setOperator","createArena","requestJoin","startArena","claimPrize","claimRefund"]);
  assert.deepEqual(f.calls[1].args,[f.arenaAddress,4600]);
});
test("create returns only a unique arena-address-bound confirmed event ID",async()=>{
  const f=await fixture();
  const event=f.iface.encodeEventLog(f.iface.getEvent("ArenaCreated")!,[42n,1000n]);
  const valid={address:f.arenaAddress,...event};
  f.setLogs([{...valid,address:`0x${"9".repeat(40)}`}]);
  assert.equal(await f.actions.create(),null);
  f.setLogs([valid]);assert.equal(await f.actions.create(),42n);
  f.setLogs([valid,valid]);assert.equal(await f.actions.create(),null);
  f.setLogs([{address:f.arenaAddress,topics:[],data:"0x"}]);assert.equal(await f.actions.create(),null);
  assert.equal(f.tracker.snapshot(),null);
});
test("funding confirmation uses exact stored handle and boolean proof; false is not invented success",async()=>{
  const f=await fixture();await f.actions.confirmFunding(1n,2);
  assert.deepEqual(f.calls[0],{method:"confirmJoin",args:[1n,2,true,"0x1234"]});
  f.setSuccess(false);await f.actions.confirmFunding(1n,2);assert.equal(f.calls[1].args[2],false);
  f.setSuccess(1n);await assert.rejects(f.actions.confirmFunding(1n,2),/plaintext/);
});
test("binding, signer and chain mismatch prevent wallet submission",async()=>{
  for(const kind of ["binding","signer","chain"]) {
    const f=await fixture();
    if(kind==="binding")f.setBound(`0x${"9".repeat(40)}`);
    if(kind==="signer")f.setSigner(`0x${"9".repeat(40)}`);
    if(kind==="chain")f.setChain(1n);
    await assert.rejects(f.actions.join(1n),/mismatch/);assert.equal(f.calls.length,0);assert.equal(f.tracker.snapshot(),null);
  }
});
test("round stages and encrypted actions bind exact arena, round and seat",async()=>{
  const f=await fixture();const handle=`0x${"4".repeat(64)}` as const;
  await f.actions.prepareView(1n,3);
  await f.actions.submitAction(1n,2n,handle,"0x1234");
  await f.actions.resolveRound(1n,2n);await f.actions.resolveMove(1n,2n,3);await f.actions.resolveDamage(1n,2n,3);
  assert.deepEqual(f.calls,[{method:"prepareView",args:[1n,3]},{method:"submitAction",args:[1n,2n,handle,"0x1234"]},
    {method:"resolveRound",args:[1n,2n]},{method:"resolveMove",args:[1n,2n,3]},{method:"resolveDamage",args:[1n,2n,3,{gasLimit:8_000_000n}]}]);
  assert.throws(()=>f.actions.submitAction(1n,0n,handle,"0x1234"),/round/);
  assert.throws(()=>f.actions.submitAction(1n,1n,"0x00","0x1234"),/handle/);
  assert.throws(()=>f.actions.submitAction(1n,1n,handle,"0x"),/proof/);
});
test("outcome finalization requires exact integer domain and forwards proof for on-chain checks",async()=>{
  const f=await fixture();
  for(const value of [0n,1n,6n,7n,0,1,7,"0","7"]) {
    f.setSuccess(value);await f.actions.finalizeRound(1n,2n);
    assert.deepEqual(f.calls.at(-1),{method:"finalizeRound",args:[1n,2n,Number(value),"0x1234"]});
  }
  for(const value of [true,1.5,"01","8",NaN,-1n,8n]) {f.setSuccess(value);await assert.rejects(f.actions.finalizeRound(1n,2n),/outcome plaintext/);}
});
test("lobby and global recovery require explicit transactions",async()=>{
  const f=await fixture();await f.actions.cancelExpiredLobby(1n);await f.actions.recoverInactive(1n);
  assert.deepEqual(f.calls,[{method:"cancelExpiredLobby",args:[1n]},{method:"recoverInactiveArena",args:[1n]}]);
});
test("invalid arena IDs and seats fail before submission",async()=>{
  const f=await fixture();assert.throws(()=>f.actions.join(0n),/Invalid arena/);
  assert.throws(()=>f.actions.join(1n<<256n),/Invalid arena/);
  await assert.rejects(f.actions.confirmFunding(1n,6),/Invalid seat/);assert.equal(f.calls.length,0);
});
