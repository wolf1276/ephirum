import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build, preview } from "vite";
import { chromium } from "playwright";

let directory, server, browser, base;
before(async () => {
  directory = await mkdtemp(join(tmpdir(), "ephirum-renderer-test-"));
  await build({ configFile: false, logLevel: "error", build: {
    outDir: directory, emptyOutDir: true,
    lib: { entry: { "arena-view": resolve("src/game/arena-view.ts"), "authorized-viewer": resolve("src/lib/zama/authorized-viewer.ts"), "landing-preview": resolve("src/ui/landing-preview.ts") },
      formats: ["es"], fileName: (_format, name) => `${name}.js` },
  } });
  server = await preview({ configFile: false, build: { outDir: directory }, preview: { host: "127.0.0.1", port: 0, strictPort: true } });
  base = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
});
after(async () => {
  await browser?.close();
  await new Promise(resolve => server ? server.httpServer.close(resolve) : resolve());
  if (directory) await rm(directory, { recursive: true, force: true });
});

test("integrated viewer rejects wrong-chain or missing-code RPC before wallet signing or canvas creation", async () => {
  for (const scenario of ["wrong-chain", "missing-code"]) {
    const page = await browser.newPage();
    try {
      await page.route("https://rpc.invalid/**", async route => {
        const request = JSON.parse(route.request().postData());
        const answer = item => ({jsonrpc:"2.0", id:item.id,
          result:item.method === "eth_chainId" ? (scenario === "wrong-chain" ? "0x1" : "0xaa36a7") : "0x"});
        await route.fulfill({status:200, contentType:"application/json", headers:{"access-control-allow-origin":"*"},
          body:JSON.stringify(Array.isArray(request) ? request.map(answer) : answer(request))});
      });
      await page.goto(`${base}/authorized-viewer.js`);
      const result = await page.evaluate(async () => {
        const {openAuthorizedViewer} = await import("/authorized-viewer.js");
        const listeners = new Map(); let walletRequests = 0;
        const ethereum = {request:async()=>{walletRequests++; throw Error("must not sign");},
          on:(event,fn)=>listeners.set(event,fn),removeListener:event=>listeners.delete(event)};
        const session = {runPrivate:operation=>operation({account:`0x${"1".repeat(40)}`,chainId:"0xaa36a7"})};
        let message = "";
        try { await openAuthorizedViewer(document.body,{rpcUrl:"https://rpc.invalid/",arenaAddress:`0x${"2".repeat(40)}`,tokenAddress:`0x${"3".repeat(40)}`},ethereum,session); }
        catch(error) {message=error.message;}
        return {message,walletRequests,listeners:listeners.size,canvases:document.querySelectorAll("canvas").length};
      });
      assert.match(result.message, scenario === "wrong-chain" ? /Sepolia/ : /bytecode/);
      assert.equal(result.walletRequests,0); assert.equal(result.listeners,0); assert.equal(result.canvases,0);
    } finally {await page.close();}
  }
});

test("real WebGL scene removes hidden opponents, clears private character state and disposes canvas", async () => {
  const page = await browser.newPage();
  try {
    await page.goto(`${base}/arena-view.js`);
    const evidence = await page.evaluate(async () => {
      const { ArenaView } = await import("/arena-view.js");
      document.body.innerHTML = '<div id="arena" style="width:640px;height:480px"></div>';
      const container = document.querySelector("#arena");
      const renderer = new ArenaView(container);
      const hidden = () => [1,2,3,4,5].map(seat => ({seat,visible:false}));
      const view = {seat:0,round:1n,own:{x:3,y:3,hp:3},opponents:hidden()};
      view.opponents[0] = {seat:1,visible:true,x:4,y:3};
      renderer.render(view);
      const first = renderer.charactersGroup.children.length;
      const removed = renderer.opponents.get(1);
      renderer.render({...view,opponents:hidden()});
      const second = renderer.charactersGroup.children.length;
      const detached = removed.root.parent === null && removed.pos.x === 0 && removed.pos.y === 0;
      renderer.clear();
      const cleared = renderer.charactersGroup.children.length === 0 && renderer.opponents.size === 0 && renderer.ownCharacter === null;
      const tiles = renderer.tiles.count;
      renderer.render({...view,own:{x:3,y:3,hp:0},opponents:hidden()});
      const dead = renderer.charactersGroup.children.length;
      renderer.render(view);
      let rejected = false;
      try { renderer.render({...view,own:{x:3,y:3,hp:0}}); } catch { rejected = true; }
      const invalidCleared = renderer.charactersGroup.children.length === 0;
      const label = container.querySelector("canvas").getAttribute("aria-label");
      renderer.dispose(); renderer.dispose();
      return {first,second,detached,cleared,tiles,dead,rejected,invalidCleared,label,canvasCount:container.querySelectorAll("canvas").length};
    });
    assert.equal(evidence.first,2); assert.equal(evidence.second,1);
    assert.equal(evidence.detached,true); assert.equal(evidence.cleared,true);
    assert.equal(evidence.tiles,64); assert.equal(evidence.dead,0);
    assert.equal(evidence.rejected,true); assert.equal(evidence.invalidCleared,true);
    assert.match(evidence.label,/8 by 8/); assert.equal(evidence.canvasCount,0);
  } finally { await page.close(); }
});


test("six by six WebGL scene has exactly 36 tiles and retains privacy cleanup", async () => {
  const page = await browser.newPage();
  try {
    await page.goto(`${base}/arena-view.js`);
    const evidence = await page.evaluate(async () => {
      const { ArenaView } = await import("/arena-view.js");
      document.body.innerHTML = '<div id="arena" style="width:640px;height:480px"></div>';
      const container = document.querySelector("#arena");
      const renderer = new ArenaView(container, {mapId:"six-arena"});
      const hidden = () => [1,2,3,4,5].map(seat => ({seat,visible:false}));
      const view = {seat:0,round:1n,own:{x:3,y:3,hp:3},opponents:hidden()};
      view.opponents[0] = {seat:1,visible:true,x:4,y:3};
      renderer.render(view, {ownSkin:5});
      const selectedSkin = renderer.ownCharacter.skin % 6;
      const first = renderer.charactersGroup.children.length;
      const removed = renderer.opponents.get(1);
      renderer.render({...view,opponents:hidden()});
      const second = renderer.charactersGroup.children.length;
      const detached = removed.root.parent === null && removed.pos.x === 0 && removed.pos.y === 0;
      renderer.clear();
      const cleared = renderer.charactersGroup.children.length === 0 && renderer.opponents.size === 0 && renderer.ownCharacter === null;
      const tiles = renderer.tiles.count;
      renderer.render({...view,own:{x:3,y:3,hp:0},opponents:hidden()});
      const dead = renderer.charactersGroup.children.length;
      renderer.render(view);
      let rejected = false;
      try { renderer.render({...view,own:{x:3,y:3,hp:0}}); } catch { rejected = true; }
      const invalidCleared = renderer.charactersGroup.children.length === 0;
      const label = container.querySelector("canvas").getAttribute("aria-label");
      renderer.dispose(); renderer.dispose();
      return {selectedSkin,first,second,detached,cleared,tiles,dead,rejected,invalidCleared,label,canvasCount:container.querySelectorAll("canvas").length};
    });
    assert.equal(evidence.first,2); assert.equal(evidence.second,1);
    assert.equal(evidence.detached,true); assert.equal(evidence.cleared,true);
    assert.equal(evidence.selectedSkin,5);
    assert.equal(evidence.tiles,36); assert.equal(evidence.dead,0);
    assert.equal(evidence.rejected,true); assert.equal(evidence.invalidCleared,true);
    assert.match(evidence.label,/6 by 6/); assert.equal(evidence.canvasCount,0);
  } finally { await page.close(); }
});



test("landing preview orbits each map around the selected hero on a full-page voxel summit", async () => {
  const page = await browser.newPage({viewport:{width:1280,height:800}});
  try {
    await page.goto(`${base}/landing-preview.js`);
    const evidence = await page.evaluate(async () => {
      const {LandingPreview} = await import("/landing-preview.js");
      let now = 0;
      Object.defineProperty(performance,"now",{value:()=>now,configurable:true});
      localStorage.setItem("ephirum.appearance.v1",JSON.stringify({hat:4,tone:5}));
      document.body.innerHTML = '<div id="preview" style="width:1280px;height:800px"></div>';
      const preview = new LandingPreview(document.querySelector("#preview"),{initialMap:0});
      const results=[];
      for (const map of [0,1,2]) {
        preview.stageHero(map,2,"Orbit Hero");
        const positions=[];
        for (const milliseconds of [0,12000,24000,36000,48000]) {
          now=milliseconds;
          preview.view.renderNow();
          positions.push(preview.view.camera.position.toArray());
        }
        const hero=preview.view.characters.get(150);
        const projected=hero.root.position.clone().project(preview.view.camera);
        results.push({map:preview.view.theme,positions,skin:hero.skin,height:hero.root.position.y,scale:hero.root.scale.x,projected:projected.toArray(),name:preview.view.domElement.dataset.name,mountainTiers:preview.mountain.children.length,groundTextured:Boolean(preview.ground.material.map)});
      }
      preview.dispose();
      return {results,canvases:document.querySelectorAll("canvas").length};
    });
    for(const result of evidence.results) {
      assert.equal(result.skin,26);
      assert.equal(result.name,"Orbit Hero");
      assert.equal(result.height,5);
      assert.equal(result.scale,2.4);
      assert.ok(result.projected.every(value=>Math.abs(value)<1));
      assert.equal(result.mountainTiers,5);
      assert.equal(result.groundTextured,true);
      const [start,quarter,half,threeQuarter,full]=result.positions;
      assert.ok(start[0]>11.5 && Math.abs(start[2]-11.5)<0.001);
      assert.ok(quarter[2]>11.5 && Math.abs(quarter[0]-11.5)<0.001);
      assert.ok(half[0]<11.5 && threeQuarter[2]<11.5);
      assert.ok(start.every((value,i)=>Math.abs(value-full[i])<0.001));
    }
    assert.equal(evidence.canvases,0);
  } finally {await page.close();}
});
