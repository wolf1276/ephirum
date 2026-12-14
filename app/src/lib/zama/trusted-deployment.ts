import { keccak256 } from "ethers";
import type { PublicConfig } from "./config";

export interface ReviewedDeployment {
  readonly chainId: 11155111;
  readonly arenaAddress: string;
  readonly tokenAddress: string;
  readonly arenaRuntimeCodeHash: string;
  readonly tokenRuntimeCodeHash: string;
  readonly arenaSourceUrl: string;
  readonly tokenSourceUrl: string;
}

// Set only after actual deployment and independent source review. Never populate from invite/RPC JSON.
// Owner reviewed this exact pair and approved activation after the real six-seat round passed.
export const reviewedDeployment: Readonly<ReviewedDeployment> | null = Object.freeze({
  "chainId": 11155111,
  "arenaAddress": "0x168339078Cb3A31196C732Db6252218836749f78",
  "arenaRuntimeCodeHash": "0x0e9a6b18e873f1e373a4729c9bcff705a2087f46a50ba9238d1f305083ebeb01",
  "arenaSourceUrl": "https://repo.sourcify.dev/contracts/full_match/11155111/0x168339078Cb3A31196C732Db6252218836749f78/",
  "tokenAddress": "0x211F010f2bC0A747b6387778366eC2Aa95984428",
  "tokenRuntimeCodeHash": "0xb21d543643634a478ca9b53036a611ac6d0f2b02e1f457ba1e6832d8000ce1ac",
  "tokenSourceUrl": "https://repo.sourcify.dev/contracts/full_match/11155111/0x211F010f2bC0A747b6387778366eC2Aa95984428/"
});

/** This checks a build-reviewed trust anchor; hashes alone do not establish source verification. */
export async function checkReviewedDeployment(config: Readonly<Pick<PublicConfig, "arenaAddress" | "tokenAddress">>, reviewed: Readonly<ReviewedDeployment> | null,
  rpc: { request(args: {method:string;params?:unknown[]}): Promise<unknown> }): Promise<void> {
  if (!reviewed) throw new Error("No source-reviewed deployment; financial actions disabled");
  if ([config.arenaAddress, config.tokenAddress].some(address => !/^0x[0-9a-fA-F]{40}$/.test(address) || /^0x0{40}$/i.test(address)) || config.arenaAddress.toLowerCase() === config.tokenAddress.toLowerCase()) throw new Error("Invalid reviewed contract identity");
  if (reviewed.chainId !== 11155111 || reviewed.arenaAddress.toLowerCase() !== config.arenaAddress.toLowerCase() ||
    reviewed.tokenAddress.toLowerCase() !== config.tokenAddress.toLowerCase()) throw new Error("Reviewed deployment identity mismatch");
  const entries = [
    [config.arenaAddress, reviewed.arenaRuntimeCodeHash, reviewed.arenaSourceUrl],
    [config.tokenAddress, reviewed.tokenRuntimeCodeHash, reviewed.tokenSourceUrl],
  ];
  for (const [address, hash, source] of entries) {
    if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Error("Invalid reviewed runtime hash");
    // Exact identity-bound links are review breadcrumbs, not proof of a security audit.
    const allowed = [`https://sepolia.etherscan.io/address/${address.toLowerCase()}#code`,
      `https://repo.sourcify.dev/contracts/full_match/11155111/${address.toLowerCase()}/`];
    if (!allowed.includes(source.toLowerCase())) throw new Error("Invalid reviewed source reference");
  }
  const chain = await rpc.request({method:"eth_chainId"});
  if (typeof chain !== "string" || !/^0x[0-9a-f]+$/i.test(chain) || BigInt(chain) !== 11155111n) throw new Error("RPC is not Sepolia");
  for (const [address, expectedHash] of entries) {
    const code = await rpc.request({method:"eth_getCode",params:[address,"latest"]});
    if (typeof code !== "string" || !/^0x(?:[0-9a-fA-F]{2})+$/.test(code) || keccak256(code).toLowerCase() !== expectedHash.toLowerCase()) {
      throw new Error("Runtime bytecode does not match reviewed deployment");
    }
  }
}
