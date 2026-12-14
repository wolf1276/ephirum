import { Contract, ContractFactory, JsonRpcProvider, Wallet, Transaction, keccak256, getCreateAddress, parseEther } from "ethers";
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const journalPath = `${root}zama/deployments/${process.env.EPHIRUM_SIX_BROWSER_ROUND === "2" ? "sepolia-six-browser.json" : "sepolia-six.json"}`;
const secretPath = "/home/ahir/.local/share/ephirum/sepolia-six-player/signers.json";
const expected = ["0x24E7777904e3170f5D79B99c10077674344b8E9B", "0xA74Cc57C711A862A53b19925FbBe5316cEABE66E", "0x5699aCD564459b72d5773E257F6d9498E1b158c9", "0x3bEDB46e747717F28668946AaA4DaAC5e6B244D8", "0xd2fDC02166C1961b375d538EeB94a46CBA197d1E", "0x1858DCFa0AEf758ed797d88d9622ddDCd5da10E0", "0xACDD6f4D9Bc382a9b46685180699bC2b870A4F1E"];
const provider = new JsonRpcProvider("https://ethereum-sepolia-rpc.publicnode.com", 11155111, { staticNetwork: true });
let journal;
const save = () => { const temp = `${journalPath}.tmp`; writeFileSync(temp, JSON.stringify(journal, null, 2) + "\n", { flag: "wx" }); renameSync(temp, journalPath); };
const artifact = name => JSON.parse(readFileSync(`${root}zama/artifacts/contracts/${name}.sol/${name}.json`, "utf8"));

async function main() {
  if (process.env.EPHIRUM_SIX_APPROVED !== "sepolia-six-0.05") throw Error("Approval required");
  if (BigInt(await provider.send("eth_chainId", [])) !== 11155111n) throw Error("Wrong chain");
  const secrets = JSON.parse(readFileSync(secretPath, "utf8"));
  if (secrets.chainId !== 11155111 || secrets.wallets.length !== 7) throw Error("Invalid signer store");
  const wallets = secrets.wallets.map((record, index) => {
    const wallet = new Wallet(record.privateKey, provider);
    if (wallet.address !== expected[index] || record.address !== wallet.address) throw Error("Unapproved signer");
    return wallet;
  });
  const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], {cwd:root,encoding:"utf8"}).trim();
  journal = existsSync(journalPath) ? JSON.parse(readFileSync(journalPath, "utf8")) : {
    chainId:11155111, boardSize:6, sourceCommit, approvedBudgetEth:"0.05", feeCeilingGwei:"0.05", review:"pending; public writes disabled", signers:expected,
    transactions:{}, contracts:{}, liveMatch:"unverified",
  };
  if (!existsSync(journalPath)) { writeFileSync(journalPath, JSON.stringify(journal, null, 2) + "\n", {flag:"wx"}); }
  const send = async (label, signer, request) => {
    const previous = journal.transactions[label];
    if (previous) {
      const receipt = await provider.getTransactionReceipt(previous.hash);
      if (!receipt) throw Error("Prior inclusion unknown; investigate, never resend");
      if (receipt.status === 1) {
        previous.status = "confirmed"; previous.blockNumber = receipt.blockNumber; save(); return receipt;
      }
      if (receipt.status !== 0 || process.env.EPHIRUM_SIX_RETRY_CONFIRMED_REVERT !== label) throw Error("Prior transaction reverted; investigate before an explicit retry");
      journal.transactions[`${label}:reverted:${previous.nonce}`] = {...previous,status:"reverted",blockNumber:receipt.blockNumber,gasUsed:receipt.gasUsed.toString()};
      delete journal.transactions[label]; save();
    }
    const fees = await provider.getFeeData();
    const ceiling = 50_000_000n;
    if (!fees.maxFeePerGas || fees.maxFeePerGas > ceiling) throw Error("Fee ceiling exceeded");
    let nonce = Number(BigInt(await provider.send("eth_getTransactionCount",[signer.address,"pending"])));
    let latestNonce = Number(BigInt(await provider.send("eth_getTransactionCount",[signer.address,"latest"])));
    for(let attempt=0;nonce!==latestNonce && attempt<3;attempt++) {
      await new Promise(done=>setTimeout(done,500));
      nonce=Number(BigInt(await provider.send("eth_getTransactionCount",[signer.address,"pending"])));
      latestNonce=Number(BigInt(await provider.send("eth_getTransactionCount",[signer.address,"latest"])));
    }
    if(nonce!==latestNonce)throw Error("Pending nonce requires reconciliation");
    let gas;
    try { gas = await signer.estimateGas(request); }
    catch (error) {
      journal.preflightFailures ??= [];
      journal.preflightFailures.push({label,code:error?.code ?? null,selector:typeof error?.data === "string" ? error.data.slice(0,10) : null,broadcast:false,at:new Date().toISOString()});
      save(); throw error;
    }
    // Concurrent damage estimates omit the final seat's encrypted outcome calculation.
    const estimatedLimit = gas * 120n / 100n;
    const gasLimit = label.includes("resolveDamage") && estimatedLimit < 8_000_000n ? 8_000_000n : estimatedLimit;
    if (await provider.getBalance(signer.address) < gasLimit * fees.maxFeePerGas + (request.value ?? 0n)) throw Error("Insufficient approved test funds");
    const populated = await signer.populateTransaction({...request,nonce,gasLimit,maxFeePerGas:fees.maxFeePerGas,maxPriorityFeePerGas:fees.maxPriorityFeePerGas,chainId:11155111});
    const signed = await signer.signTransaction(populated);
    const hash = Transaction.from(signed).hash;
    journal.transactions[label] = {hash,from:signer.address,nonce,status:"prepared",recordedAt:new Date().toISOString()}; save();
    // The signed payload stays in memory. Persist its hash before the single broadcast.
    const transaction = await provider.broadcastTransaction(signed);
    journal.transactions[label].status = "submitted"; save();
    const receipt = await transaction.wait(1, 120_000);
    if (!receipt || receipt.status !== 1) throw Error("Receipt unresolved/reverted; stop");
    Object.assign(journal.transactions[label],{status:"confirmed",blockNumber:receipt.blockNumber,gasUsed:receipt.gasUsed.toString()}); save();
    console.log(`${label}: https://sepolia.etherscan.io/tx/${hash}`);
    return receipt;
  };
  const command = process.argv[2];
  if (command === "fund") {
    for (let i = 1; i < 7; i++) await send(`fund-player-${i}`,wallets[0],{to:wallets[i].address,value:parseEther("0.002")});
  } else if (command === "deploy") {
    const dirty = execFileSync("git",["status","--porcelain","--","zama/contracts","zama/package-lock.json","zama/hardhat.config.ts"],{cwd:root,encoding:"utf8"});
    if (dirty.trim()) throw Error("Commit contract sources first");
    for (const name of ["EphirumTestToken","EphirumArena"]) {
      const item = artifact(name), args = name === "EphirumArena" ? [journal.contracts.EphirumTestToken.address] : [];
      if (!journal.contracts[name]) {
        journal.contracts[name] = {address:getCreateAddress({from:wallets[0].address,nonce:await provider.getTransactionCount(wallets[0].address,"pending")})}; save();
      }
      const request = await new ContractFactory(item.abi,item.bytecode,wallets[0]).getDeployTransaction(...args);
      const receipt = await send(`deploy-${name}`,wallets[0],request);
      if (receipt.contractAddress !== journal.contracts[name].address) throw Error("Deployment address mismatch");
      const code = await provider.getCode(receipt.contractAddress);
      if (code === "0x") throw Error("Missing runtime");
      Object.assign(journal.contracts[name],{transactionHash:receipt.hash,blockNumber:receipt.blockNumber,runtimeCodeHash:keccak256(code),sourceCommit}); save();
    }
    const arena = new Contract(journal.contracts.EphirumArena.address,artifact("EphirumArena").abi,provider);
    if (await arena.BOARD_SIZE() !== 6n || await arena.token() !== journal.contracts.EphirumTestToken.address) throw Error("Runtime identity mismatch");
    journal.runtimeIdentity = "verified chain 11155111, receipt addresses, code hashes, BOARD_SIZE=6, immutable token binding"; save();
    console.log(JSON.stringify(journal.contracts));
  } else if (command === "match") {
    const { runMatch } = await import("./six-match.mjs");
    await runMatch({journal,save,send,wallets,provider,artifact});
  } else throw Error("Use fund, deploy or match");
}
const keepAlive = setInterval(() => {}, 1000);
try { await main(); }
catch (error) {
 if(journal) { const allowed=["Pending nonce requires reconciliation","Prior inclusion unknown; investigate, never resend","Fee ceiling exceeded","Insufficient approved test funds"];
  journal.toolingBlocker=allowed.includes(error?.message)?error.message:error?.code??error?.name??"error";save(); }
 console.error(`Stopped safely (${error?.code ?? error?.name ?? "error"}). Inspect sepolia-six.json; no blind retry. Provider payloads suppressed.`); process.exitCode=1; }
finally { clearInterval(keepAlive); provider.destroy(); }
// Native SDK worker pools may retain handles after dispose; all awaited operations finished above.
process.exit(process.exitCode ?? 0);
