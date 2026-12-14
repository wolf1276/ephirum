import "./ui/style.css";
import { LandingPreview } from "./ui/landing-preview";
import { mountAppearancePicker } from "./ui/appearance-picker";
import { readAppearance } from "./game/appearance";
import { mountRoomPanel } from "./ui/room-panel";
import {
  DEFAULT_PRACTICE_MAP_ID,
  PRACTICE_MAPS,
  getPracticeMap,
  practiceMapFromSearch,
  type PracticeMapSlug,
} from "./lib/map";
import { createPracticeScene, type PracticeSceneHandle } from "./game/scene";
import { OfflineArenaEngine, createSeededRng } from "./game/nightfall-rules";
import { BOT_NAMES, PracticeBot } from "./game/bot";
import { OfflineSession } from "./game/session";
import { SKINS } from "./game/character";
import { sfx } from "./game/sfx";

type AppScreen = "title" | "practice" | "multiplayer";

document.body.classList.add("ephirum-shell");
const root = document.querySelector<HTMLDivElement>("#app");
if (!root) throw new Error("Missing application root");

let selectedPracticeMapId: PracticeMapSlug =
  practiceMapFromSearch(window.location.search) ?? DEFAULT_PRACTICE_MAP_ID;
let selectedSkin = readAppearance().base ?? 0;
let playerName = readAppearance().name ?? "YOU";
let activeScreen: AppScreen = "title";

const LOGO_SVG = `<svg width="0" height="0" aria-hidden="true" style="position:absolute"><filter id="logo-cutout" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 -1 0 1"/><feComposite in2="SourceAlpha" operator="in"/></filter></svg><img class="brand-mark" style="filter:url(#logo-cutout)" src="/ephirum-logo.png" width="64" height="64" alt="Ephirum">`;

function renderPracticeCards(): string {
  return PRACTICE_MAPS.map((m) => {
    const selected = m.id === selectedPracticeMapId;
    return `
      <button
        type="button"
        class="picker-card${selected ? " is-selected" : ""}"
        data-practice-map-id="${m.id}"
        data-map-id="${m.id}"
        aria-pressed="${selected ? "true" : "false"}"
      >
        <div class="picker-thumb-wrap">
          <img
            class="picker-thumb"
            src="${m.fallbackImage}"
            alt="${m.name} voxel arena preview"
            loading="eager"
          />
          <span class="picker-badge" ${selected ? "" : "hidden"}>SELECTED</span>
        </div>
        <div class="picker-meta">
          <strong class="picker-name">${m.name}</strong>
          <span class="picker-diff">${m.blurb}</span>
        </div>
      </button>`;
  }).join("");
}

root.innerHTML = `
  <div id="hero-backdrop" class="hero-backdrop" data-map-id="${selectedPracticeMapId}">
    <div id="hero-stage" class="hero-stage" aria-hidden="true"></div>
    <img
      id="hero-fallback"
      class="hero-fallback"
      src="${getPracticeMap(selectedPracticeMapId).fallbackImage}"
      alt="${getPracticeMap(selectedPracticeMapId).name} voxel arena scene"
    />
    <div class="hero-vignette" aria-hidden="true"></div>
  </div>

  <!-- 1. TITLE SCREEN -->
  <section id="title-screen" class="ep-title-screen" aria-label="Ephirum title screen">
    <button
      id="sound-toggle"
      type="button"
      class="ep-mute-btn"
      aria-pressed="true"
      aria-label="Toggle audio"
    >Sound: Off</button>

    <div class="ep-title-center">
      <div class="ep-brand-lockup">
        ${LOGO_SVG}
        <h1 class="ep-logo-text">EPHIRUM</h1>
      </div>
      <p class="ep-tagline">Fog-of-war voxel arena combat — practice offline against blind-vision bots or join Sepolia FHE matches.</p>
      <div class="title-choices">
        <fieldset id="landing-appearance" aria-labelledby="appearance-title"></fieldset>
        <fieldset><legend>Map</legend><div id="inline-maps">${renderPracticeCards()}</div></fieldset>
      </div>
      <div class="ep-title-actions">
        <button id="open-picker-btn" type="button" class="ep-btn ep-btn-primary ep-play-btn">Play vs Bots</button>
        <div class="ep-title-subactions">

          <button id="open-sepolia-btn" type="button" class="ep-link-btn">Play with Code</button>
        </div>
      </div>
    </div>
  </section>

  <!-- 4. FULL-SCREEN OFFLINE PRACTICE MATCH SCREEN -->
  <section id="practice-screen" class="ep-match-screen" aria-label="Offline Practice match" hidden>
    <div id="practice-stage" class="ep-practice-stage" data-map-id="${selectedPracticeMapId}"></div>
    <div id="practice-ui" class="ep-practice-ui"></div>
  </section>

  <section id="multiplayer-screen" class="ep-room-screen" aria-label="Sepolia multiplayer match" hidden>
    <div id="arena-view" class="ep-room-canvas" data-map-id="six-arena" hidden></div>
    <button id="mp-back-btn" type="button" class="ep-room-back">Title</button>
    <section id="room-panel" class="ep-room-panel" aria-label="Room lobby"></section>
  </section>
`;

// ───────────── Element refs ─────────────
const heroBackdrop = root.querySelector<HTMLDivElement>("#hero-backdrop")!;
const heroStage = root.querySelector<HTMLDivElement>("#hero-stage")!;
const heroFallback = root.querySelector<HTMLImageElement>("#hero-fallback")!;
const titleScreen = root.querySelector<HTMLElement>("#title-screen")!;
const practiceScreen = root.querySelector<HTMLElement>("#practice-screen")!;
const practiceStage = root.querySelector<HTMLDivElement>("#practice-stage")!;
const practiceUi = root.querySelector<HTMLDivElement>("#practice-ui")!;
const soundToggle = root.querySelector<HTMLButtonElement>("#sound-toggle")!;

const mpScreen = root.querySelector<HTMLElement>("#multiplayer-screen")!;
// ───────────── Hero scene + fallback management ─────────────
let heroScene: LandingPreview | null = null;
let heroFade = 0;

function shouldUseHeroFallback(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function showHeroFallback(mapId: PracticeMapSlug): void {
  cancelAnimationFrame(heroFade);
  heroScene?.dispose();
  heroScene = null;
  const map = getPracticeMap(mapId);
  heroStage.hidden = true;
  heroFallback.src = map.fallbackImage;
  heroFallback.alt = `${map.name} voxel arena scene`;
  heroFallback.hidden = false;
  heroFallback.style.opacity = "1";
  heroBackdrop.dataset.mode = "fallback";
}

function fadeHeroPoster(): void {
  cancelAnimationFrame(heroFade);
  heroFade = requestAnimationFrame(() => {
    heroFallback.style.opacity = "0";
  });
}

function mountHeroScene(): void {
  const map = getPracticeMap(selectedPracticeMapId);
  heroBackdrop.dataset.mapId = map.id;
  heroFallback.src = map.fallbackImage;
  heroFallback.alt = `${map.name} voxel arena scene`;

  if (activeScreen !== "title") {
    heroScene?.dispose();
    heroScene = null;
    heroBackdrop.hidden = true;
    return;
  }

  heroBackdrop.hidden = false;
  if (shouldUseHeroFallback()) {
    showHeroFallback(map.id);
    return;
  }

  if (heroScene) {
    heroFallback.src = heroScene.captureDataUrl();
    heroFallback.hidden = false;
    heroFallback.style.opacity = "1";
    heroStage.hidden = false;
    heroScene.stageHero(map.index, selectedSkin, playerName);
    fadeHeroPoster();
    heroBackdrop.dataset.mode = "webgl";
    return;
  }

  heroStage.hidden = false;
  try {
    heroScene = new LandingPreview(heroStage, { initialMap: map.index });
    heroScene.stageHero(map.index, selectedSkin, playerName);
    fadeHeroPoster();
    heroBackdrop.dataset.mode = "webgl";
  } catch {
    showHeroFallback(map.id);
  }
}

window.matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", () => mountHeroScene());

window.addEventListener("resize", () => {
  if (activeScreen === "title") {
    const wantFallback = shouldUseHeroFallback();
    if (wantFallback && heroScene) showHeroFallback(selectedPracticeMapId);
    else if (!wantFallback && !heroScene && heroBackdrop.dataset.mode !== "webgl") {
      mountHeroScene();
    }
  }
});

// ───────────── Sound toggle (muted by default) ─────────────
function syncSoundButtons(): void {
  const isMuted = sfx.muted;
  soundToggle.textContent = isMuted ? "Sound: Off" : "Sound: On";
  soundToggle.setAttribute("aria-pressed", String(isMuted));
}

function toggleSound(): void {
  sfx.toggle();
  syncSoundButtons();
  if (!sfx.muted) sfx.click();
}

soundToggle.addEventListener("click", toggleSound);
syncSoundButtons();

// ───────────── Map Selection & Screen Switching ─────────────
function setSelectedPracticeMap(mapId: PracticeMapSlug): void {
  const map = getPracticeMap(mapId);
  selectedPracticeMapId = map.id;
  heroBackdrop.dataset.mapId = map.id;
  practiceStage.dataset.mapId = map.id;

  for (const card of root!.querySelectorAll<HTMLButtonElement>("[data-practice-map-id]")) {
    const isSel = card.dataset.practiceMapId === selectedPracticeMapId;
    card.classList.toggle("is-selected", isSel);
    card.setAttribute("aria-pressed", String(isSel));
    const badge = card.querySelector<HTMLElement>(".picker-badge");
    if (badge) badge.hidden = !isSel;
  }

  if (activeScreen === "title") {
    mountHeroScene();
  }
}

function showScreen(screen: AppScreen): void {
  activeScreen = screen;
  titleScreen.hidden = screen !== "title";
  practiceScreen.hidden = screen !== "practice";
  mpScreen.hidden = screen !== "multiplayer";
  room?.setActive(screen === "multiplayer");

  document.body.classList.toggle("ephirum-client", screen === "multiplayer");
  document.body.classList.toggle("ephirum-practice", screen === "practice");

  if (screen !== "practice") {
    disposePractice();
  }
  mountHeroScene();
}

root.querySelector<HTMLButtonElement>("#open-picker-btn")!.addEventListener("click", () => startPractice(selectedPracticeMapId));
root.querySelector<HTMLButtonElement>("#open-sepolia-btn")!.addEventListener("click", () => showScreen("multiplayer"));
root.addEventListener("click", e => {
  const card = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-practice-map-id]");
  if (card?.dataset.practiceMapId) setSelectedPracticeMap(card.dataset.practiceMapId as PracticeMapSlug);
});

mountAppearancePicker(root, () => {
  const look = readAppearance();
  selectedSkin = look.base ?? 0;
  playerName = look.name ?? "YOU";
  mountHeroScene();
}, false);

// ───────────── Offline Practice Mode Controller ─────────────
let practiceScene: PracticeSceneHandle | null = null;
let practiceSession: OfflineSession | null = null;

type DebugWindow = Window & {
  __ephirumPractice?: {
    session: OfflineSession;
    engine: OfflineArenaEngine;
    scene: PracticeSceneHandle;
  } | null;
};

function disposePractice(): void {
  practiceSession?.dispose();
  practiceSession = null;
  practiceScene?.dispose();
  practiceScene = null;
  practiceUi.innerHTML = "";
  (window as DebugWindow).__ephirumPractice = null;
}

function startPractice(mapId: PracticeMapSlug): void {
  setSelectedPracticeMap(mapId);
  showScreen("practice");
  disposePractice();
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }

  const map = getPracticeMap(selectedPracticeMapId);
  practiceStage.dataset.mapId = map.id;
  practiceStage.dataset.skin = String(selectedSkin);
  practiceStage.dataset.name = playerName;

  practiceScene = createPracticeScene(practiceStage, map.index);
  practiceScene.setCanvasMeta(selectedSkin, playerName);
  practiceStage.dataset.renderer = practiceScene.isFallback ? "2d-fallback" : "webgl";

  const seedParam = new URLSearchParams(window.location.search).get("seed");
  const numericSeed =
    seedParam !== null && /^-?\d+$/.test(seedParam)
      ? Number(seedParam) >>> 0
      : ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
  const botRng = createSeededRng(numericSeed ^ 0xa5a5a5a5);

  const playerCount = 4; // 1 human + 3 vision-isolated bots (matching Nightfall quickPlay)
  const names = [playerName, ...BOT_NAMES.slice(0, playerCount - 1)];
  const skins = [
    selectedSkin,
    (selectedSkin + 1) % SKINS.length,
    (selectedSkin + 2) % SKINS.length,
    (selectedSkin + 4) % SKINS.length,
  ];

  const engine = new OfflineArenaEngine({
    mapId: map.index,
    playerCount,
    names,
    skins,
    seed: numericSeed,
  });

  const bots = Array.from({ length: playerCount - 1 }, (_, idx) => {
    const slot = idx + 1;
    return new PracticeBot({
      slot,
      mapId: map.index,
      difficulty: "easy",
      rng: createSeededRng(Math.floor(botRng() * 0xffffffff)),
      readVision: () => engine.getVision(slot),
      submitAct: (action, dir) => engine.act(slot, action, dir),
    });
  });

  practiceSession = new OfflineSession({
    scene: practiceScene,
    engine,
    slot: 0,
    ui: practiceUi,
    bots,
    onExit: () => showScreen("title"),
    onPlayAgain: () => startPractice(selectedPracticeMapId),
    onSoundSync: syncSoundButtons,
  });
  practiceSession.start();
  (window as DebugWindow).__ephirumPractice = {
    session: practiceSession,
    engine,
    scene: practiceScene,
  };
}

const room = mountRoomPanel(root.querySelector<HTMLElement>("#room-panel")!, root.querySelector<HTMLElement>("#arena-view")!, () => showScreen("multiplayer"), () => selectedSkin);
root.querySelector<HTMLButtonElement>("#mp-back-btn")!.addEventListener("click", () => showScreen("title"));
window.addEventListener("pagehide", event => {
  disposePractice(); heroScene?.dispose(); heroScene = null;
  if (!event.persisted) room.dispose();
});
room.applyInvite();
if (activeScreen === "title") { setSelectedPracticeMap(selectedPracticeMapId); mountHeroScene(); }
