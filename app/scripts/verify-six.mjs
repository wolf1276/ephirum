import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";
import { Contract, JsonRpcProvider, keccak256 } from "ethers";
const root=fileURLToPath(new URL("../../",import.meta.url));
const manifest=JSON.parse(readFileSync(`${root}zama/deployments/sepolia-six.json`,"utf8"));
const provider=new JsonRpcProvider("https://ethereum-sepolia-rpc.publicnode.com");
try {
 if((await provider.getNetwork()).chainId!==11155111n)throw Error("Wrong chain");
 for(const name of ["EphirumTestToken","EphirumArena"]){
  const entry=manifest.contracts[name];
  const receipt=await provider.getTransactionReceipt(entry.transactionHash);
  if(!receipt || receipt.status!==1 || receipt.contractAddress!==entry.address || keccak256(await provider.getCode(entry.address))!==entry.runtimeCodeHash)throw Error("Runtime identity mismatch");
  const dbgPath=`${root}zama/artifacts/contracts/${name}.sol/${name}.dbg.json`;
  const dbg=JSON.parse(readFileSync(dbgPath,"utf8"));
  const info=JSON.parse(readFileSync(resolve(dirname(dbgPath),dbg.buildInfo),"utf8"));
  const verification=await fetch(`https://sourcify.dev/server/v2/verify/11155111/${entry.address}`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({stdJsonInput:info.input,compilerVersion:info.solcLongVersion.replace(/\.Emscripten\.clang$/, ""),contractIdentifier:`contracts/${name}.sol:${name}`,creationTransactionHash:entry.transactionHash})});
  const response=await verification.json();
  if(!verification.ok || !response.verificationId)throw Error("Source verification submission failed");
  let status;
  for(let attempt=0;attempt<12;attempt++){
   status=await (await fetch(`https://sourcify.dev/server/v2/verify/${response.verificationId}`)).json();
   if(status.isJobCompleted)break;
   await new Promise(done=>setTimeout(done,2000));
  }
  const evidence={address:entry.address,chainId:11155111,response,status};
  writeFileSync(`${root}zama/deployments/verification-six-${name}.json`,JSON.stringify(evidence,null,2)+"\n");
  const lookup=await (await fetch(`https://sourcify.dev/server/v2/contract/11155111/${entry.address}?fields=all`)).json();
  if(lookup.creationMatch!=="exact_match" || lookup.runtimeMatch!=="exact_match")throw Error("Exact source match not established");
  entry.sourceVerification="exact creation/runtime match";entry.sourceUrl=`https://repo.sourcify.dev/contracts/full_match/11155111/${entry.address}/`;
  console.log(`${name}: ${entry.address} exact creation/runtime match`);
 }
 const arena=new Contract(manifest.contracts.EphirumArena.address,JSON.parse(readFileSync(`${root}zama/artifacts/contracts/EphirumArena.sol/EphirumArena.json`,"utf8")).abi,provider);
 if(await arena.BOARD_SIZE()!==6n || await arena.token()!==manifest.contracts.EphirumTestToken.address)throw Error("Arena identity mismatch");
 manifest.sourceVerification="exact creation/runtime matches for both contracts; review pending";
 writeFileSync(`${root}zama/deployments/sepolia-six.json`,JSON.stringify(manifest,null,2)+"\n");
} catch {console.error("Source verification incomplete. Inspect verification-six evidence; app remains gated.");process.exitCode=1;}
finally{provider.destroy();}
