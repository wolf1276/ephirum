import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview } from "vite";

let server, browser, base;
before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0, strictPort: true } });
  const address = server.httpServer.address();
  base = `http://127.0.0.1:${address.port}`;
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
  await new Promise(resolve => server ? server.httpServer.close(resolve) : resolve());
});

async function walletPage(chain = "0xaa36a7") {
  const page = await browser.newPage();
  await page.addInitScript(({chain}) => {
    const listeners = {};
    window.mockWalletListeners = listeners;
    window.mockWalletEmit = (event, value) => listeners[event]?.forEach(listener => listener(value));
    window.mockWalletReject = false;
    window.mockWalletRequests = [];
    window.mockWalletChain = chain;
    window.ethereum = {
      async request({method,params}) {
        window.mockWalletRequests.push(method);
        if (window.mockWalletReject) throw Error("sensitive provider payload");
        if (method === "eth_requestAccounts") return ["0x1111111111111111111111111111111111111111"];
        if (method === "wallet_switchEthereumChain") {
          window.mockWalletChain = params[0].chainId;
          window.mockWalletEmit("chainChanged", window.mockWalletChain);
          return null;
        }
        return window.mockWalletChain;
      },
      on(event,listener) { (listeners[event] ??= new Set()).add(listener); },
      removeListener(event,listener) { listeners[event]?.delete(listener); },
    };
  }, {chain});
  await page.goto(base);
  return page;
}

async function openMultiplayer(page) { await page.goto(`${base}/#code=E6-1-01`); await page.locator("#join-room").click(); }
test("missing wallet is explained inline without a transaction",async()=>{
 const page=await browser.newPage();try{await openMultiplayer(page);await page.locator("#room-next").click();assert.match(await page.locator("#room-status").textContent(),/Install an Ethereum wallet/);assert.equal(await page.locator("#arena-view canvas").count(),0);}finally{await page.close();}
});
test("wallet errors never render provider payloads and configuration fails closed",async()=>{
 const page=await walletPage();try{await openMultiplayer(page);await page.evaluate(()=>window.mockWalletReject=true);await page.locator("#room-next").click();await page.waitForFunction(()=>document.querySelector("#room-status").textContent.includes("failed"));assert.doesNotMatch(await page.locator("#room-status").textContent(),/sensitive provider/);await page.evaluate(()=>window.mockWalletReject=false);await page.locator("#room-next").click();await page.waitForFunction(()=>document.querySelector("#room-status").textContent.includes("deployment unavailable"));assert.equal(await page.evaluate(()=>window.mockWalletRequests.includes("eth_sendTransaction")),false);}finally{await page.close();}
});
test("wrong network requires switch and explicit reconnect",async()=>{
 const page=await walletPage("0x1");try{await openMultiplayer(page);await page.locator("#room-next").click();await page.waitForFunction(()=>document.querySelector("#room-next").textContent.includes("Switch"));await page.locator("#room-next").click();await page.waitForFunction(()=>document.querySelector("#room-next").textContent.includes("Reconnect"));assert.equal(await page.evaluate(()=>window.mockWalletRequests.filter(x=>x==="eth_requestAccounts").length),1);}finally{await page.close();}
});
for(const width of [1280,390]) test(`both Play choices and inline invalid invite at ${width}px`,async()=>{
 const page=await browser.newPage({viewport:{width,height:844}});try{await page.goto(base);assert.equal(await page.getByRole("button",{name:"Play vs Bots",exact:true}).count(),1);await page.getByRole("button",{name:"Play with Code",exact:true}).click();await page.locator("#room-code").fill("oops");await page.locator("#join-room").click();assert.match(await page.locator("#room-status").textContent(),/Invalid code/);assert.equal(await page.locator("#arena-id").count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.goto(`${base}/#code=E6-1-01&rpc=secret`);assert.match(await page.locator("#room-status").textContent(),/Invalid invite/);}finally{await page.close();}
});
