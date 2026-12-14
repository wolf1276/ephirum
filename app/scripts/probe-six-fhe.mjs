import { ZamaSDK, MemoryStorage } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { node } from "@zama-fhe/sdk/node";
import { sepolia } from "@zama-fhe/sdk/chains";
import { JsonRpcProvider, Wallet } from "ethers";
import { readFileSync } from "node:fs";
const provider=new JsonRpcProvider("https://ethereum-sepolia-rpc.publicnode.com");let sdk;
try{
 if((await provider.getNetwork()).chainId!==11155111n)throw Error("Wrong chain");
 const signer=new Wallet(JSON.parse(readFileSync("/home/ahir/.local/share/ephirum/sepolia-six-player/signers.json","utf8")).wallets[1].privateKey,provider);
 const chain={...sepolia,network:"https://ethereum-sepolia-rpc.publicnode.com"};
 sdk=new ZamaSDK(createConfig({chains:[chain],signer,relayers:{[chain.id]:node({timeout:30_000})},storage:new MemoryStorage(),permitStorage:new MemoryStorage(),telemetry:"off"}));
 const result=await sdk.encrypt({contractAddress:"0x62Ca20Db01ddC82Cb810d2060E5d07d30814c0d9",userAddress:signer.address,values:[{type:"euint8",value:0n}]});
 console.log(JSON.stringify({operation:"encryption only; no transaction",handles:result.encryptedValues.length,proofBytes:(result.inputProof.length-2)/2}));
}catch(error){console.log(JSON.stringify({operation:"read-only encryption probe",status:"blocked",name:error?.name,code:error?.code,message:String(error?.message).slice(0,180).replace(/https?:\/\/\S+/g,"[endpoint]")}));process.exitCode=1;}finally{sdk?.dispose();provider.destroy();}
