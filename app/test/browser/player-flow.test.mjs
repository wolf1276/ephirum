import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview } from "vite";

let server, browser, base;

before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0, strictPort: true } });
  const address = server.httpServer.address();
  base = `http://127.0.0.1:${address.port}`;
  browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
});

after(async () => {
  await browser?.close();
  await new Promise((resolve) => (server ? server.httpServer.close(resolve) : resolve()));
});

const OUTFITS = ["Ember", "Moss", "Frost", "Gilded", "Shade", "Rose"];
async function selectOutfit(page, index) {
  for (let step = 0; step < OUTFITS.length; step++) {
    if (await page.locator("#look-base").textContent() === OUTFITS[index]) return;
    await page.getByRole("button", {name:"Next Outfit", exact:true}).click();
  }
  assert.fail("Outfit selection did not reach the requested character");
}

const PRACTICE_MAPS = ["moonlit-woods", "frostpeak-ruins", "ember-keep"];

for (const width of [1280, 390]) {
  for (const mapId of PRACTICE_MAPS) {
    for (const skin of [0, 1, 2]) {
      test(`Offline Practice fullscreen, camera follow & controls at ${width}px (${mapId}, skin ${skin})`, async () => {
        const height = width === 390 ? 844 : 900;
        const page = await browser.newPage({ viewport: { width, height } });
        try {
          await page.goto(`${base}/?seed=4242`);
          await page.locator(`#inline-maps [data-practice-map-id="${mapId}"]`).click();
          await selectOutfit(page, skin);
          const nextOutfit = page.getByRole("button", {name:"Next Outfit", exact:true});
          await nextOutfit.focus();
          await page.keyboard.press("Tab");
          await page.keyboard.press("Shift+Tab");
          assert.equal(await nextOutfit.evaluate((el) => el.matches(":focus-visible")), true);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

          await page.locator("#open-picker-btn").click();
          assert.equal(await page.locator("#practice-screen").isVisible(), true);
          assert.equal(await page.locator("#practice-stage").getAttribute("data-map-id"), mapId);
          assert.equal(await page.locator("#practice-stage").getAttribute("data-skin"), String(skin));
          assert.equal(await page.locator("#practice-stage canvas").getAttribute("data-skin"), String(skin));

          // Honest labeling: Offline Practice, no Solana/MagicBlock/TEE/FHE-proof claims in HUD
          const modeText = await page.locator("[data-mode-pill]").textContent();
          assert.match(modeText, /Offline Practice/);
          const hudText = await page.locator("#practice-ui .hud").textContent();
          assert.doesNotMatch(hudText, /Solana|MagicBlock|TEE|devnet|burner/i);

          // Fullscreen check: canvas covers the full viewport without horizontal overflow
          const full = await page.evaluate(() => {
            const c = document.querySelector("#practice-stage canvas").getBoundingClientRect();
            return {
              w: Math.round(c.width),
              h: Math.round(c.height),
              iw: window.innerWidth,
              ih: window.innerHeight,
              noOverflow: document.documentElement.scrollWidth <= window.innerWidth,
            };
          });
          assert.equal(full.w, full.iw);
          assert.equal(full.h, full.ih);
          assert.equal(full.noOverflow, true);

          // Verify initial spawn, movement collision, walkable step, camera follow, and bow shot
          const beforeMove = await page.evaluate(() => {
            const p = window.__ephirumPractice;
            p.scene.renderNow();
            return {
              pos: p.session.playerPosition,
              camX: p.scene.camera.position.x,
              camZ: p.scene.camera.position.z,
              arrows: Number(document.querySelector("[data-arrows]").textContent),
            };
          });
          assert.equal(beforeMove.arrows, 3);

          // Find an open direction and walk 2 tiles; camera must follow player position
          const chosenDir = await page.evaluate(() => {
            const p = window.__ephirumPractice;
            const { x, y } = p.session.playerPosition;
            const mapIdx = p.engine.getArena().mapId;
            const deltas = [
              { dir: 0, key: "ArrowUp", dx: 0, dy: -1 },
              { dir: 1, key: "ArrowRight", dx: 1, dy: 0 },
              { dir: 2, key: "ArrowDown", dx: 0, dy: 1 },
              { dir: 3, key: "ArrowLeft", dx: -1, dy: 0 },
            ];
            // Check rows from minimap/engine vision: pick a direction whose next tile isn't border tree (0 or 23)
            for (const d of deltas) {
              const nx = x + d.dx;
              const ny = y + d.dy;
              if (nx > 0 && ny > 0 && nx < 23 && ny < 23) {
                const before = p.engine.getVision(0).me;
                p.engine.act(0, 0, d.dir);
                const after = p.engine.getVision(0).me;
                if (after[0] !== before[0] || after[1] !== before[1]) {
                  return { ...d, movedTo: [after[0], after[1]], mapIdx };
                }
              }
            }
            return null;
          });
          assert.ok(chosenDir, `Expected at least one walkable neighbor from spawn on ${mapId}`);

          // Advance frames so camera lerp follows the new player tile
          await page.waitForTimeout(160);
          const afterMove = await page.evaluate(() => {
            const p = window.__ephirumPractice;
            p.scene.renderNow();
            return {
              pos: p.session.playerPosition,
              camX: p.scene.camera.position.x,
              camZ: p.scene.camera.position.z,
            };
          });
          assert.deepEqual([afterMove.pos.x, afterMove.pos.y], chosenDir.movedTo);
          assert.ok(
            Math.hypot(afterMove.camX - beforeMove.camX, afterMove.camZ - beforeMove.camZ) > 0.15,
            "Camera must follow player movement",
          );

          if (width === 390) {
            // Mobile 390px touch controls must be visible, non-overlapping, and functional
            assert.equal(await page.locator(".hud .touch").isVisible(), true);
            await page.locator("[data-act-bow]").click();
          } else {
            await page.keyboard.press("f");
          }
          assert.equal(await page.locator("[data-arrows]").textContent(), "2");
        } finally {
          await page.close();
        }
      });
    }
  }
}

test("complete match end screen and post-match arena reveal work in browser", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    await page.goto(`${base}/?seed=777`);
    await page.locator("#open-picker-btn").click();
    // Drive the live engine to a natural finish via border/bot steps, then trigger end reveal
    await page.evaluate(() => {
      const { engine } = window.__ephirumPractice;
      // Elimination duel: move bots out or let engine resolve via normal actions
      const origNow = engine.nowSecs.bind(engine);
      let extraSecs = 0;
      engine.nowSecs = () => origNow() + extraSecs;
      for (let step = 0; step < 300 && engine.getArena().status === 2; step++) {
        extraSecs += 2;
        engine.tick();
      }
    });
    await page.locator("#practice-round-end").waitFor({ state: "visible", timeout: 3000 });
    await page.locator("[data-reveal]").click();
    const state = await page.evaluate(() => ({
      cameraMode: window.__ephirumPractice.scene.cameraMode,
      fullReveal: window.__ephirumPractice.scene.fullReveal,
      collapsed: document.querySelector("#practice-round-end").classList.contains("collapsed"),
    }));
    assert.equal(state.cameraMode, "overview");
    assert.equal(state.fullReveal, true);
    assert.equal(state.collapsed, true);
  } finally {
    await page.close();
  }
});

test("rapid picks and reduced motion preserve the latest selection", async () => {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  try {
    await page.goto(base);
    for (let i = 0; i < 9; i++) {
      const m = PRACTICE_MAPS[i % PRACTICE_MAPS.length];
      await page.locator(`#inline-maps [data-practice-map-id="${m}"]`).click();
    }
    await selectOutfit(page, 2);
    assert.equal(await page.locator("#hero-backdrop").getAttribute("data-mode"), "fallback");
    assert.match(await page.locator("#hero-fallback").getAttribute("src"), /ember-keep/);
    await page.locator("#open-picker-btn").click();
    assert.equal(await page.locator("#practice-stage").getAttribute("data-map-id"), "ember-keep");
    assert.equal(await page.locator("#practice-stage").getAttribute("data-skin"), "2");
  } finally {
    await page.close();
  }
});

test("WebGL unavailable retains posters and playable 24x24 Offline Practice fallback", async () => {
  const page = await browser.newPage();
  try {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type.includes("webgl") ? null : original.call(this, type, ...args);
      };
    });
    await page.goto(`${base}/?seed=99`);
    assert.equal(await page.locator("#hero-backdrop").getAttribute("data-mode"), "fallback");
    await selectOutfit(page, 1);
    await page.locator("#open-picker-btn").click();
    assert.equal(await page.locator("#practice-stage").getAttribute("data-renderer"), "2d-fallback");
    await page.keyboard.press("f");
    assert.equal(await page.locator("[data-arrows]").textContent(), "2");
  } finally {
    await page.close();
  }
});

test("invite opens the compact room panel in both clients", async () => {
  const pages = await Promise.all([browser.newPage(), browser.newPage()]);
  try { for (const page of pages) {
    await page.goto(`${base}/#code=E6-16-42`);
    assert.equal(await page.locator("#multiplayer-screen").isVisible(), true);
    assert.equal(await page.locator("#room-code").inputValue(), "E6-16-42");
    assert.equal(await page.locator("#arena-id").count(), 0);
  } } finally { await Promise.all(pages.map(page=>page.close())); }
});

test("live rapid switching keeps one canvas and the latest map and avatar", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    await page.goto(base);
    await page.evaluate((maps) => {
      for (let i = 0; i < 12; i++) {
        document.querySelector(`#inline-maps [data-practice-map-id="${maps[i % maps.length]}"]`).click();
        document.querySelector('[data-cycle="base"][data-step="1"]').click();
      }
    }, PRACTICE_MAPS);
    await selectOutfit(page, 2);
    assert.equal(await page.locator("#hero-stage canvas").count(), 1);
    assert.equal(await page.locator("#hero-stage canvas").getAttribute("data-skin"), "2");
    assert.equal(await page.locator("#hero-backdrop").getAttribute("data-map-id"), "ember-keep");
  } finally {
    await page.close();
  }
});

for (const width of [1440, 390]) {
  test(`title reference alignment at ${width}px`, async () => {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      await page.goto(base);
      const rects = await page.evaluate(() => {
        const rect = (selector) => {
          const r = document.querySelector(selector).getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        };
        return {
          character: rect("#landing-appearance"),
          maps: rect(".title-choices > fieldset:last-child"),
          play: rect("#open-picker-btn"),
          brand: rect(".ep-brand-lockup"),
        };
      });
      if (width > 900) {
        assert.ok(rects.character.right < rects.maps.left);
        assert.ok(rects.brand.left < 40);
        assert.ok(rects.brand.top < 50);
      } else {
        assert.ok(rects.character.bottom <= rects.maps.top);
        assert.ok(rects.maps.bottom <= rects.play.top);
      }
      assert.equal(await page.locator("#inline-maps .picker-card").count(), 3);
      await page.locator("#inline-maps img").evaluateAll(async (images) =>
        Promise.all(images.map((img) => img.decode())),
      );
    } finally {
      await page.close();
    }
  });
}


test("saved cosmetics reach the hero and player without changing engine skin IDs or rival looks", async () => {
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  try {
    await page.goto(`${base}/?seed=4242`);
    await page.getByRole("button", {name:"Next Hat",exact:true}).click();
    await page.getByRole("button", {name:"Next Cape",exact:true}).click();
    await page.getByRole("button", {name:"Ebony",exact:true}).click();
    await page.screenshot({path:"/tmp/ephirum-merged-landing.png"});
    await page.reload();
    assert.equal(await page.locator("#look-hat").textContent(),"Crown");
    assert.equal(await page.locator("#look-cape").textContent(),"Crimson cape");
    await page.locator("#open-picker-btn").click();
    const evidence = await page.evaluate(() => {
      const {engine,scene} = window.__ephirumPractice;
      const own = scene.characters.get(0);
      const image = own.head.material[4].map.image;
      const pixel = [...image.getContext("2d").getImageData(3,7,1,1).data];
      return {engineSkin:engine.getArena().skins[0],renderSkin:own.skin,pixel,slots:engine.getArena().playerCount};
    });
    assert.equal(evidence.engineSkin,0);
    assert.equal(evidence.renderSkin,36);
    assert.equal(evidence.slots,4);
    assert.ok(evidence.pixel[0]<100 && evidence.pixel[1]<70 && evidence.pixel[2]<60);
    await page.screenshot({path:"/tmp/ephirum-merged-game.png"});
  } finally {await page.close();}
});
