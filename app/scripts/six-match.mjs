import { chooseDemoAction } from "./demo-action.ts";
import { retryDecryption } from "../src/lib/zama/decryption-retry.ts";
import { createRequire } from "node:module";
import { Contract, keccak256 } from "ethers";
import { ZamaSDK, MemoryStorage } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { node } from "@zama-fhe/sdk/node";
import { sepolia } from "@zama-fhe/sdk/chains";
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export async function runMatch({journal,save,send,wallets,provider,artifact}) {
 const arenaAddress=journal.contracts.EphirumArena.address, tokenAddress=journal.contracts.EphirumTestToken.address;
 if(!journal.sourceVerification?.startsWith("exact creation/runtime"))throw Error("Verify source before live gameplay");
 for(const name of ["EphirumArena","EphirumTestToken"])if(keccak256(await provider.getCode(journal.contracts[name].address))!==journal.contracts[name].runtimeCodeHash)throw Error("Runtime mismatch");
 const arena=new Contract(arenaAddress,artifact("EphirumArena").abi,provider),token=new Contract(tokenAddress,artifact("EphirumTestToken").abi,provider);
 if(await arena.BOARD_SIZE()!==6n || await arena.token()!==tokenAddress)throw Error("Wrong arena identity");
 const chain={...sepolia,network:"https://ethereum-sepolia-rpc.publicnode.com"};
 const players=wallets.slice(1);
 const sdks=players.map(signer=>new ZamaSDK(createConfig({chains:[chain],signer,relayers:{[chain.id]:node({timeout:45_000})},storage:new MemoryStorage(),permitStorage:new MemoryStorage(),telemetry:"off",permitTTL:1})));
 const act=async(label,contract,method,args=[],signer=(journal.browserViewsRequired ? players[0] : wallets[0]))=>send(label,signer,await contract.getFunction(method).populateTransaction(...args));
 const pub=handles=>retryDecryption(()=>sdks[0].decryption.decryptPublicValues([...new Set(handles)]));
 const uint=value=>typeof value==="boolean"?Number(value):Number(value);
 const decrypt=async(seat,handles)=>{
  try {
   const values=await retryDecryption(()=>sdks[seat].decryption.decryptValues(handles.map(encryptedValue=>({encryptedValue,contractAddress:arenaAddress}))));
   return handles.map(handle=>uint(values[handle]));
  } catch(error) { journal.decryptionFailure={seat,handleCount:handles.length,code:error?.code??null};save();throw error; }
 };
 try {
  // Prepare balances/operator grants before starting the finite lobby clock.
  await Promise.all(players.map(async(player,seat)=>{
   await act(`mint-seat-${seat}`,token,"faucet",[],player);
   await act(`authorize-seat-${seat}`,token,"setOperator",[arenaAddress,(await provider.getBlock("latest")).timestamp+86400],player);
  }));
  if(!journal.arenaId){
   const receipt=await act("create-live-lobby",arena,"createArena");
   const events=receipt.logs.filter(log=>log.address.toLowerCase()===arenaAddress.toLowerCase()).map(log=>{try{return arena.interface.parseLog(log);}catch{return null;}}).filter(log=>log?.name==="ArenaCreated");
   if(events.length!==1)throw Error("Ambiguous creation receipt");
   journal.arenaId=events[0].args.arenaId.toString();journal.inviteCode=`E6-${BigInt(journal.arenaId).toString(36).toUpperCase()}-${(BigInt(journal.arenaId)%97n).toString().padStart(2,"0")}`;save();
  }
  const id=BigInt(journal.arenaId);
  const snapshot=async()=>{
   const floor=Math.max(0,...Object.values(journal.transactions).filter(tx=>tx.status==="confirmed").map(tx=>tx.blockNumber??0));
   const head=Number(BigInt(await provider.send("eth_blockNumber",[])));
   const blockTag=Math.max(floor,head);
   const [state,planning]=await Promise.all([arena.getArena(id,{blockTag}),arena.getPlanningState(id,{blockTag})]);
   return {state,planning,blockTag};
  };
  // Join order determines seats. Never assume a parallel transaction's index.
  for(let seat=0;seat<6;seat++){
   const state=await arena.getArena(id);
   const existing=Array.from(state.players).findIndex(address=>address.toLowerCase()===players[seat].address.toLowerCase());
   if(existing<0)await act(`join-seat-${seat}`,arena,"requestJoin",[id],players[seat]);
   const joined=await arena.getArena(id);
   const index=Array.from(joined.players).findIndex(address=>address.toLowerCase()===players[seat].address.toLowerCase());
   if(index!==seat)throw Error("Unexpected seat order");
   if(!joined.confirmed[index]){
    const handle=await arena.getFundingHandle(id,index), proof=await pub([handle]);
    const value=proof.clearValues[handle];
    if(value!==true && value!==1n)throw Error("Seat funding predicate false");
    await act(`confirm-seat-${seat}`,arena,"confirmJoin",[id,index,true,proof.decryptionProof]);
   }
  }
  let state=await arena.getArena(id);
  if(Number(state.seats)!==6 || !Array.from(state.funded).every(Boolean) || !Array.from(state.confirmed).every(Boolean))throw Error("Six seats not confirmed funded");
  journal.fundedSeats=6;save();
  const warmInputs = journal.browserViewsRequired && Number(state.phase)===0
    ? await Promise.all(players.map((player,seat)=>sdks[seat].encrypt({contractAddress:arenaAddress,userAddress:player.address,values:[{type:"euint8",value:0n}]}))) : null;
  if(Number(state.phase)===0)await act("start-live-match",arena,"startArena",[id]);
  const authorizedViews=[];
  for(let iteration=0;iteration<11;iteration++){
   let current=await snapshot();state=current.state;
   let phase=Number(state.phase);
   if([7,8].includes(phase))break;
   if(phase===3){
    const preparation=await arena.getViewPreparation(id,{blockTag:current.blockTag});
    const nextRound=Number(current.planning.round)||1;
    await Promise.all(players.map((player,seat)=>preparation.prepared[seat]?undefined:act(`round-${nextRound}-prepare-${seat}`,arena,"prepareView",[id,seat],player)));
    current=await snapshot();state=current.state;phase=Number(state.phase);
   }
   const planning=current.planning,round=Number(planning.round);
   const deadlineExpired = BigInt((await provider.getBlock("latest")).timestamp) >= planning.deadline;
   if(phase===2 && deadlineExpired) {
    await act(`round-${round}-lock`,arena,"resolveRound",[id,round]);
    journal.deadlineWaitRounds ??= []; if(!journal.deadlineWaitRounds.includes(round)) journal.deadlineWaitRounds.push(round); save();
   }
   if(phase===2 && !deadlineExpired){
    // Each signer uses only its own current position to approach the center, then attacks.
    const inputs=await Promise.all(players.map(async(_player,seat)=>{
     if(planning.submitted[seat])return null;
     if(journal.browserViewsRequired && round===1 && warmInputs) return warmInputs[seat];
     const [snapshot]=await arena.connect(players[seat]).getView(id);
     const [x,y]=await decrypt(seat,[snapshot.ownX,snapshot.ownY]);
     const action=chooseDemoAction(seat,x,y,journal.winnerDemoSeat);
     const input=await sdks[seat].encrypt({contractAddress:arenaAddress,userAddress:players[seat].address,values:[{type:"euint8",value:BigInt(action)}]});
     return input;
    }));
    const latest=await provider.getBlock("latest");
    if(BigInt(latest.timestamp)>=planning.deadline)throw Error("Planning expired before six encrypted moves; do not claim a submitted round");
    await Promise.all(players.map((player,seat)=>inputs[seat]?act(`round-${round}-submit-${seat}`,arena,"submitAction",[id,BigInt(round),inputs[seat].encryptedValues[0],inputs[seat].inputProof],player):undefined));
    const submitted=await arena.getPlanningState(id);
    if(!Array.from(submitted.submitted).every(Boolean))throw Error("Missing encrypted submission");
    if(round===1 && !journal.privateViewEvidence && !journal.browserViewsRequired){
     for(const seat of [0,1]){
      const [snapshot]=await arena.connect(players[seat]).getView(id);
      const handles=[snapshot.ownX,snapshot.ownY,snapshot.ownHP];
      for(let i=0;i<5;i++)handles.push(snapshot.enemyVisible[i],snapshot.enemyXOr255[i],snapshot.enemyYOr255[i]);
      const values=await decrypt(seat,handles);
      if(values[0]>5 || values[1]>5 || values[2]>3)throw Error("Invalid authorized own state");
      const opponents=[];
      for(let i=0;i<5;i++){
       const [visible,x,y]=values.slice(3+i*3,6+i*3);
       if(!visible && (x!==255 || y!==255))throw Error("Unmasked opponent");
       if(visible && (x>5 || y>5))throw Error("Invalid visible coordinate");
       opponents.push(visible?{visible:true,x,y}:{visible:false});
      }
      authorizedViews.push({seat,account:players[seat].address,round,own:{x:values[0],y:values[1],hp:values[2]},opponents});
     }
     const own=(await arena.connect(players[0]).getView(id))[0];
     let opponentDecryptRejected=false;
     try{await decrypt(1,[own.ownX]);}catch{opponentDecryptRejected=true;}
     if(!opponentDecryptRejected)throw Error("Opponent could decrypt another player's own handle");
     journal.privateViewEvidence={authorizedViews,opponentDecryptRejected,note:"Only authorized masked snapshots; a rejection alone does not distinguish ACL denial from transport failure."};save();
    }
    if(journal.browserViewsRequired && !journal.browserViewsCaptured) {
     let captured=false;
     for(let attempt=0;attempt<30;attempt++) {
      const path="/tmp/ephirum-six-authorized-browser.json";
      if(existsSync(path)) { const views=JSON.parse(readFileSync(path,"utf8")); if(views.length===2 && views.every(view=>view.roomCode===journal.inviteCode)) { captured=true; break; } }
      if(BigInt((await provider.getBlock("latest")).timestamp)>=planning.deadline-2n) break;
      await new Promise(done=>setTimeout(done,2000));
     }
     if(!captured)throw Error("Browser views not captured before planning ended");
     journal.browserViewsCaptured=true;save();
    }
    await act(`round-${round}-lock`,arena,"resolveRound",[id,round]);
   }
   state=(await snapshot()).state;phase=Number(state.phase);
   for(const [stage,method] of [[4,"resolveMove"],[5,"resolveDamage"]]){
    if(phase===stage){
     console.log(`round ${round}: ${method} preflight`);
     const resolution=await arena.getResolutionState(id);
     await Promise.all(players.map((player,seat)=>resolution.done[seat]?undefined:act(`round-${round}-${method}-${seat}`,arena,method,[id,round,seat],player)));
     phase=Number((await snapshot()).state.phase);
    }
   }
   if(phase===6){
    const handle=await arena.getOutcomeHandle(id),proof=await pub([handle]);
    const finalized = await act(`round-${round}-finalize`,arena,"finalizeRound",[id,round,Number(proof.clearValues[handle]),proof.decryptionProof]);
    const next=await arena.getArena(id,{blockTag:finalized.blockNumber}), nextPlanning=await arena.getPlanningState(id,{blockTag:finalized.blockNumber});
    journal.roundsVerified??=[];if(!journal.roundsVerified.includes(round))journal.roundsVerified.push(round);
    journal.nextState={phase:Number(next.phase),round:nextPlanning.round.toString()};save();
    if(journal.browserViewsRequired && journal.browserViewsCaptured && !journal.finishMatch) { journal.liveMatch=`browser acceptance round completed; arena PreparingViews round ${nextPlanning.round}`;save();return; }
   }
  }
  state=(await snapshot()).state;
  if(![7,8].includes(Number(state.phase)))throw Error("Match did not finish");
  journal.liveMatch="terminal on Sepolia";journal.result=Number((await arena.getResult(id)).outcome);save();
  if(Number.isInteger(journal.winnerDemoSeat)) {
   if(Number(state.phase)!==7 || journal.result!==journal.winnerDemoSeat+1)throw Error("Winner demo did not produce the designated survivor");
   const seat=journal.winnerDemoSeat, winner=players[seat];
   const balance=async()=>{
    const handle=await token.confidentialBalanceOf(winner.address);
    const values=await retryDecryption(()=>sdks[seat].decryption.decryptValues([{encryptedValue:handle,contractAddress:tokenAddress}]));
    const value=values[handle];
    if(typeof value!=="bigint" && !(typeof value==="number"&&Number.isSafeInteger(value)) && !(typeof value==="string"&&/^[0-9]+$/.test(value)))throw Error("Invalid token balance plaintext");
    const amount=BigInt(value);if(amount<0n||amount>=(1n<<64n))throw Error("Invalid token balance range");return amount;
   };
   const result=await arena.getResult(id);
   if(!journal.payout) {
    if(result.prizeClaimed)throw Error("Prize already claimed without a pre-claim balance record");
    journal.payout={winner:winner.address,seat,before:(await balance()).toString()};save();
   }
   if(!result.prizeClaimed)await act("claim-winner-prize",arena,"claimPrize",[id],winner);
   const after=await balance(),delta=after-BigInt(journal.payout.before);
   if(delta!==60_000_000n || !(await arena.getResult(id)).prizeClaimed)throw Error("Winner payout delta or claimed flag mismatch");
   Object.assign(journal.payout,{after:after.toString(),delta:delta.toString(),verified:true});save();
   console.log(`Winner payout verified: 60 test tokens to ${winner.address}`);
  }
  if(journal.skipRepeatedReplay) return;

  for(let round=0;round<=Number((await arena.getPlanningState(id)).round);round++){
   const info=await arena.getTranscriptInfo(id,round);if(!info.exists)continue;
   const count=Number(info.handleCount),batches=[];
   for(let start=0;start<count;start+=12){
    const size=Math.min(12,count-start),mask=((1n<<BigInt(size))-1n)<<BigInt(start);
    if((info.revealedMask&mask)!==mask)batches.push({start,size});
   }
   const reveal=({start,size},index)=>act(`reveal-${round}-${start}`,arena,"requestReplayReveal",[id,round,start,size],journal.finishMatch?players[index]:undefined);
   if(journal.finishMatch)await Promise.all(batches.map(reveal));
   else for(const batch of batches)await reveal(batch,0);
  }
  const require = createRequire(import.meta.url);
  require("../../zama/node_modules/ts-node").register({project:fileURLToPath(new URL("../../zama/tsconfig.json",import.meta.url)),transpileOnly:true});
  const {createReplayReader,readVerifiedReplay}=require("../../zama/lib/replay-reader.ts");
  const replay=await readVerifiedReplay(createReplayReader(arena),id.toString(),pub);
  const path=fileURLToPath(new URL(id===1n?"../../zama/deployments/replay-six.json":`../../zama/deployments/replay-six-arena-${id}.json`,import.meta.url));
  writeFileSync(path,JSON.stringify(replay,(_,value)=>typeof value==="bigint"?value.toString():value,2)+"\n");
  journal.replay="proofs and 6×6 rules verified";save();
 } catch(error){
  const known = ["Invalid authorized own state", "Unmasked opponent", "Invalid visible coordinate", "Opponent could decrypt another player's own handle", "Planning expired before six encrypted moves; do not claim a submitted round", "Match did not finish", "Missing encrypted submission"];
  const reason = known.includes(error?.message) ? error.message : "SDK/RPC error; provider payload suppressed";
  console.error(reason);
  journal.liveBlocker={reason,name:error?.name,code:error?.code??null,at:new Date().toISOString(),note:"Inspect last journaled receipt and current phase; no automatic resend."};save();throw error;}
 finally{for(const sdk of sdks)sdk.dispose();}
}
