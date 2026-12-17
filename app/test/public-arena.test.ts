import { test } from "node:test";
import assert from "node:assert/strict";
import type { BaseContract } from "ethers";
import { describePublicResult, readPublicArena } from "../src/lib/zama/public-arena.ts";
function fixture() {
  const state={phase:0n,seats:2n,deadline:1000n,players:[`0x${"1".repeat(40)}`,`0x${"2".repeat(40)}`,...Array(4).fill(`0x${"0".repeat(40)}`)],
    funded:[true,false,false,false,false,false],confirmed:[true,false,false,false,false,false],refunded:Array(6).fill(false)};
  const planning={round:0n,deadline:0n,submitted:Array(6).fill(false)};
  const result={outcome:0n,prizeClaimed:false};const calls:{name:string;tag:unknown}[]=[];
  const arena={runner:{provider:{getBlockNumber:async()=>123}},getFunction:(name:string)=>({staticCall:async(_id:bigint,options:{blockTag:number})=>{
    calls.push({name,tag:options.blockTag});return name==="getArena"?state:name==="getPlanningState"?planning:result;
  }})} as unknown as BaseContract;
  return {state,planning,result,calls,arena};
}
test("public lobby metadata is block-pinned and contains no encrypted handles or private state",async()=>{
  const f=fixture();const result=await readPublicArena(f.arena,1n);
  assert.deepEqual(f.calls.map(call=>call.tag),[123,123,123]);assert.equal(result.players.length,2);
  assert.equal(result.players[1].confirmed,false);assert.equal(result.round,0n);
  assert.ok(Object.isFrozen(result.players));
  assert.deepEqual(Object.keys(result.players[0]).sort(),["address","confirmed","funded","refunded","seat","submitted"]);
  assert.deepEqual(Object.keys(result).sort(),["block","lobbyDeadline","phase","planningDeadline","players","prizeClaimed","result","round"]);
});
test("public phase and result bounds reject malformed/duplicate metadata",async()=>{
  for(const kind of ["phase","result","duplicate","flag","shape"]) {
    const f=fixture();
    if(kind==="phase")f.state.phase=9n;
    if(kind==="result")f.result.outcome=8n;
    if(kind==="duplicate")f.state.players[1]=f.state.players[0];
    if(kind==="flag")f.state.funded[0]=1 as unknown as boolean;
    if(kind==="shape")f.planning.submitted=[];
    await assert.rejects(readPublicArena(f.arena,1n));
  }
});
test("public terminal outcomes agree with phase and prize status",async()=>{
  for(const [phase,outcome,claimed] of [[0n,1n,false],[1n,7n,false],[7n,0n,false],[7n,7n,false],[8n,1n,false],[8n,7n,true],[2n,0n,true]]) {
    const f=fixture();f.state.phase=phase as bigint;f.result.outcome=outcome as bigint;f.result.prizeClaimed=claimed as boolean;
    await assert.rejects(readPublicArena(f.arena,1n),/Inconsistent/);
  }
  for(let winner=1n;winner<=6n;winner++) {
    const f=fixture();f.state.phase=7n;f.result.outcome=winner;
    const state=await readPublicArena(f.arena,1n);
    assert.match(describePublicResult(state),new RegExp(`Winner: seat ${winner-1n}`));
    assert.match(describePublicResult({...state,prizeClaimed:true}),/already claimed/);
  }
  for(const [phase,outcome,description] of [[1n,0n,/Cancelled/],[8n,7n,/Draw/]]) {
    const f=fixture();f.state.phase=phase as bigint;f.result.outcome=outcome as bigint;
    assert.match(describePublicResult(await readPublicArena(f.arena,1n)),description as RegExp);
  }
  assert.match(describePublicResult(await readPublicArena(fixture().arena,1n)),/No terminal result/);
});
test("an arena ID that does not exist reports a missing arena; other RPC failures stay generic",async()=>{
  const f=fixture();
  const reverted={getFunction:(name:string)=>({staticCall:async()=>{
    if(name==="getArena") throw Object.assign(new Error("execution reverted: InvalidArena()"),{revert:{name:"InvalidArena"}});
    return {};
  }})} as unknown as BaseContract;
  await assert.rejects(readPublicArena({...f.arena,...reverted} as BaseContract,2n),(error:unknown)=>
    (error as {code?:unknown}).code==="ARENA_MISSING" && /Arena 2 does not exist/.test((error as Error).message));
  const network={runner:f.arena.runner,getFunction:(name:string)=>({staticCall:async()=>{
    if(name==="getArena") throw new Error("network down");
    return {};
  }})} as unknown as BaseContract;
  await assert.rejects(readPublicArena(network,2n),(error:unknown)=>(error as Error).message==="network down" && (error as {code?:unknown}).code===undefined);
});
test("invalid arena IDs and missing provider fail before RPC",async()=>{
  const f=fixture();await assert.rejects(readPublicArena(f.arena,0n),/ID/);
  await assert.rejects(readPublicArena({} as BaseContract,1n),/provider/);assert.equal(f.calls.length,0);
});
