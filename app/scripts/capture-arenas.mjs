import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build, preview } from "vite";
import { chromium } from "playwright";

const APP_DIR = resolve(import.meta.dirname, "..");
const OUT_DIR = resolve(APP_DIR, "public/arenas");
const PRACTICE_MAPS = [
  { id: "winter-ridge", index: 3 },
  { id: "christmas-village", index: 4 },
];

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const tempDir = await mkdtemp(join(tmpdir(), "ephirum-capture-"));
  let server;
  let browser;
  try {
    await build({
      root: APP_DIR,
      configFile: false,
      logLevel: "error",
      build: {
        outDir: tempDir,
        emptyOutDir: true,
        lib: {
          entry: { scene: resolve(APP_DIR, "src/game/scene.ts") },
          formats: ["es"],
          fileName: (_format, name) => `${name}.js`,
        },
      },
    });

    server = await preview({
      configFile: false,
      build: { outDir: tempDir },
      preview: { host: "127.0.0.1", port: 0, strictPort: true },
    });
    const base = `http://127.0.0.1:${server.httpServer.address().port}`;
    try {
      browser = await chromium.launch({
        headless: true,
        args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
      });
    } catch (error) {
      if (/Executable doesn't exist/.test(String(error?.message))) {
        throw new Error(
          "Playwright Chromium is not installed. Run `npx playwright install chromium` in the app folder, then run `npm run capture:arenas` again.",
          { cause: error },
        );
      }
      throw error;
    }

    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(`${base}/scene.js`);

    for (const m of PRACTICE_MAPS) {
      const dataUrl = await page.evaluate(async ({ index }) => {
        const { ArenaScene } = await import("/scene.js");
        document.body.style.margin = "0";
        document.body.innerHTML = '<div id="cap" style="width:1280px;height:800px"></div>';
        const container = document.querySelector("#cap");
        const scene = new ArenaScene(container, { initialMap: index, reducedMotion: true });
        scene.clearFog();
        scene.cameraMode = "overview";
        if (index === 4) {
          scene.setChests([
            { x: 9, y: 10, kind: 1 },
            { x: 14, y: 10, kind: 2 },
            { x: 9, y: 13, kind: 3 },
            { x: 14, y: 13, kind: 7 },
            { x: 10, y: 6, kind: 1 },
            { x: 13, y: 6, kind: 2 },
            { x: 10, y: 17, kind: 3 },
            { x: 13, y: 17, kind: 7 },
          ]);
        }
        scene.setTorch(11.5, 12, true);
        scene.spectatorLight();
        const url = scene.captureDataUrl();
        scene.dispose();
        return url;
      }, m);

      const base64 = dataUrl.replace(/^data:image\/png;base64,/, "");
      const target = join(OUT_DIR, `${m.id}.png`);
      await writeFile(target, Buffer.from(base64, "base64"));
      console.log(`Captured ${target}`);
    }
    await page.close();
  } finally {
    await browser?.close();
    await new Promise((done) => (server ? server.httpServer.close(done) : done()));
    await rm(tempDir, { recursive: true, force: true });
  }
}

await main().catch((error) => {
  if (error instanceof Error && error.cause && /Executable doesn't exist/.test(String(error.cause.message))) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }
  throw error;
});
