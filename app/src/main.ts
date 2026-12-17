import "./ui/style.css";
import { mountMatchLobby } from "./ui/match-lobby";
import { RemoteMatchEngine, type MatchState } from "./lib/match/remote-engine";
import { LandingPreview } from "./ui/landing-preview";
import { mountAppearancePicker } from "./ui/appearance-picker";
import { readAppearance } from "./game/appearance";
import { arenaIdFromInvite, createArenaInvite, parseArenaId } from "./lib/zama/invite";
import { mountEscrowPanel } from "./ui/escrow-panel";
import { WalletSession, SEPOLIA_CHAIN_ID } from "./lib/zama/wallet-session";
import { readPublicConfig } from "./lib/zama/config";
import type { PublicConfig } from "./lib/zama/config";
import type { WalletProvider } from "./lib/zama/wallet-session";
import {
  ARENA_MAPS,
  DEFAULT_MAP_ID,
  getArenaMap,
  mapIdForArenaId,
  mapIdFromSearch,
  type ArenaMapId,
} from "./game/maps";
import {
  DEFAULT_PRACTICE_MAP_ID,
  PRACTICE_MAPS,
  getPracticeMap,
  practiceMapFromSearch,
  readSavedPracticeMap,
  savePracticeMap,
  type PracticeMapSlug,
} from "./lib/map";
import { createPracticeScene, type PracticeSceneHandle } from "./game/scene";
import { OfflineArenaEngine, createSeededRng } from "./game/practice-rules";
import { BOT_NAMES, PracticeBot } from "./game/bot";
import { OfflineSession } from "./game/session";
import { SKINS } from "./game/character";
import { sfx } from "./game/sfx";

type AppScreen = "title" | "practice" | "multiplayer";

document.body.classList.add("ephirum-shell");
const root = document.querySelector<HTMLDivElement>("#app");
if (!root) throw new Error("Missing application root");

let selectedPracticeMapId: PracticeMapSlug =
  practiceMapFromSearch(window.location.search) ??
  readSavedPracticeMap() ??
  DEFAULT_PRACTICE_MAP_ID;
let selectedSepoliaMapId: ArenaMapId = mapIdFromSearch(window.location.search) ?? DEFAULT_MAP_ID;
let selectedSkin = readAppearance().base ?? 0;
let selectedHat = readAppearance().hat;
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

function renderSepoliaCards(): string {
  return ARENA_MAPS.slice(0, 2)
    .map((m) => {
      const selected = m.id === selectedSepoliaMapId;
      return `
      <button
        type="button"
        class="picker-card${selected ? " is-selected" : ""}"
        data-sepolia-map-id="${m.id}"
        aria-pressed="${selected ? "true" : "false"}"
      >
        <div class="picker-thumb-wrap">
          <img
            class="picker-thumb"
            src="${m.fallbackImage}"
            alt="${m.name} Sepolia voxel arena preview"
            loading="eager"
          />
          <span class="picker-badge" ${selected ? "" : "hidden"}>SELECTED</span>
        </div>
        <div class="picker-meta">
          <strong class="picker-name">${m.name}</strong>
          <span class="picker-diff">${m.difference}</span>
        </div>
      </button>`;
    })
    .join("");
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
      <p class="ep-tagline">Six players. One survivor. Enter with Zama test tokens and earn rewards for your finishing position.</p>
      <div class="title-choices">
        <fieldset id="landing-appearance" aria-labelledby="appearance-title"></fieldset>
        <fieldset><legend>Map</legend><div id="inline-maps">${renderPracticeCards()}</div></fieldset>
      </div>
      <div class="ep-title-actions">
        <button id="open-picker-btn" type="button" class="ep-btn ep-btn-primary ep-play-btn">Play</button>
        <div class="ep-title-subactions">
          <button id="open-howto-btn" type="button" class="ep-link-btn">How to Play</button>
          <button id="open-sepolia-btn" type="button" class="ep-btn ep-btn-secondary">Play with Friends</button>
        </div>
      </div>
    </div>
  </section>

  <!-- 2. SEPOLIA ARENA PICKER -->
  <div id="picker-overlay" class="ep-overlay" role="dialog" aria-modal="true" aria-labelledby="picker-title" hidden>
    <div class="ep-dialog ep-picker-dialog">
      <div class="ep-dialog-head">
        <h2 id="picker-title">Choose Sepolia Arena</h2>
        <button id="close-picker-btn" type="button" class="ep-icon-btn" aria-label="Close arena picker">×</button>
      </div>
      <div id="picker-grid" class="picker-grid" role="group" aria-label="Playable Sepolia arenas"></div>
      <div class="ep-picker-actions">
        <button id="start-practice-btn" type="button" class="ep-btn ep-btn-primary">Offline Practice</button>
        <button id="enter-multiplayer-btn" type="button" class="ep-btn ep-btn-secondary">Join Sepolia Match</button>
      </div>
    </div>
  </div>

  <!-- 3. HOW TO PLAY -->
  <div id="howto-overlay" class="ep-overlay" role="dialog" aria-modal="true" aria-labelledby="howto-title" hidden>
    <div class="ep-dialog ep-howto-dialog">
      <div class="ep-dialog-head">
        <h2 id="howto-title">How to Play</h2>
        <button id="close-howto-btn" type="button" class="ep-icon-btn" aria-label="Close how to play">×</button>
      </div>
      <ol class="ep-howto-steps">
        <li>
          <span class="ep-step-num">1</span>
          <div>
            <strong>Roam the 24×24 arena</strong>
            <p>Move with <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>, arrow keys, touch D-pad, or click/tap any tile. Trees, stone walls, and water/lava block movement.</p>
          </div>
        </li>
        <li>
          <span class="ep-step-num">2</span>
          <div>
            <strong>Melee, bow, chests &amp; powers</strong>
            <p>Press <kbd>Space</kbd> to strike in melee (or auto-shoot a lined-up rival), <kbd>F</kbd> for bow, and <kbd>E</kbd> to use looted powers (Ender Pearl blink, Cloak, Flare).</p>
          </div>
        </li>
        <li>
          <span class="ep-step-num">3</span>
          <div>
            <strong>Survive the fog &amp; shrinking border</strong>
            <p>Tall grass and walls block sight; red compass arcs warn of unseen footsteps within 8 tiles. Offline Practice runs locally against vision-isolated bots (not live FHE).</p>
          </div>
        </li>
      </ol>
      <div class="ep-picker-actions">
        <button id="howto-play-btn" type="button" class="ep-btn ep-btn-primary">Try controls offline</button>
        <button id="howto-sepolia-btn" type="button" class="ep-btn ep-btn-secondary">Play with Friends</button>
      </div>
    </div>
  </div>

  <!-- 4. FULL-SCREEN OFFLINE PRACTICE MATCH SCREEN -->
  <section id="practice-screen" class="ep-match-screen" aria-label="Offline Practice match" hidden>
    <div id="practice-stage" class="ep-practice-stage" data-map-id="${selectedPracticeMapId}"></div>
    <div id="practice-ui" class="ep-practice-ui"></div>
  </section>

  <!-- 5. EXISTING SEPOLIA MULTIPLAYER GAME SCREEN (UNCHANGED) -->
  <section id="multiplayer-screen" class="ep-mp-screen" aria-label="Sepolia multiplayer match" hidden>
    <main class="ep-mp-main">
      <header class="ep-mp-header">
        <div class="ep-hud-left">
          <button id="mp-back-btn" type="button" class="ep-btn ep-btn-ghost ep-btn-sm">Title</button>
          <span id="mp-map-badge" class="ep-pill ep-pill-accent">Ember Quarry</span>
          <span class="ep-pill">Sepolia FHE Match</span>
        </div>
        <button id="mp-switch-arena-btn" type="button" class="ep-btn ep-btn-secondary ep-btn-sm">Change Arena</button>
      </header>

      <div class="ep-mp-intro">
        <div class="ep-brand-inline">
          ${LOGO_SVG}
          <h2>Ephirum — Sepolia Multiplayer</h2>
        </div>
        <p>Six-player simultaneous-turn fog-of-war arena on Ethereum Sepolia using Zama FHE encryption and ERC-7984 test tokens.</p>
      </div>

      <section class="ep-mp-card" aria-label="Wallet connection">
        <div class="ep-mp-row">
          <button id="connect-wallet" type="button" class="ep-btn ep-btn-primary">Connect wallet</button>
          <button id="switch-chain" type="button" class="ep-btn ep-btn-secondary" hidden>Switch to Sepolia</button>
        </div>
        <p id="wallet-status" role="status" aria-live="polite">Wallet disconnected. No transactions are enabled.</p>
      </section>

      <section class="ep-mp-card" aria-label="Authorized arena view">
        <h3>Authorized Planning View</h3>
        <p class="ep-muted-copy">Only your authorized snapshot is decrypted. Hidden opponents carry no coordinates into the renderer.</p>
        <div class="ep-mp-form-row">
          <label>Arena ID <input id="arena-id" inputmode="numeric" pattern="[0-9]+" value="1" maxlength="78"></label>
          <button id="load-view" type="button" class="ep-btn ep-btn-primary" disabled>View my planning snapshot</button>
          <button id="clear-view" type="button" class="ep-btn ep-btn-ghost">Clear private view</button>
          <button id="refresh-public" type="button" class="ep-btn ep-btn-secondary" disabled>Refresh public arena</button>
          <button id="share-arena" type="button" class="ep-btn ep-btn-ghost">Create arena invite link</button>
        </div>
        <label>Public invite <input id="arena-invite" type="text" readonly aria-describedby="invite-status"></label>
        <p id="invite-status" role="status">Share this public arena-only link so another player loads the same arena.</p>
        <pre id="public-arena" style="white-space:pre-wrap;overflow-wrap:anywhere" aria-live="polite">No public arena loaded.</pre>
        <p id="view-status" role="status" aria-live="polite">No deployment configured.</p>
        <div id="arena-view" class="ep-mp-arena-view" data-map-id="${selectedSepoliaMapId}"></div>
      </section>

      <section id="escrow-panel" class="ep-mp-card" aria-label="Test-token transactions"></section>

      <details id="game-tutorial" class="ep-mp-card">
        <summary>How Sepolia matches work — rules and stages</summary>
        <ol>
          <li>Connect an Ethereum wallet on Sepolia. Test tokens have no monetary value.</li>
          <li>Mint test tokens, read the permanent-reveal disclosure, authorize entry spending, request a seat with 10 test tokens, then verify your seat's funding proof.</li>
          <li>Six distinct confirmed, funded wallets are required to start. Prepare all six authorized views before planning opens.</li>
          <li>Load only your authorized planning snapshot. Hidden opponents have no displayed coordinates.</li>
          <li>Choose wait, one-tile move, or melee attack. Melee hits living opponents within Manhattan distance 1 after moves.</li>
          <li>Lock actions after six submissions or the 90-second deadline, resolve six moves then six damage stages, and verify the outcome proof. Round 8 onward adds 1 HP sudden death.</li>
          <li>A verified sole survivor claims the deposited prize; draws and cancellations refund actual receipts.</li>
        </ol>
      </details>
    </main>
  </section>
`;

// ───────────── Element refs ─────────────
const heroBackdrop = root.querySelector<HTMLDivElement>("#hero-backdrop")!;
const heroStage = root.querySelector<HTMLDivElement>("#hero-stage")!;
const heroFallback = root.querySelector<HTMLImageElement>("#hero-fallback")!;
const titleScreen = root.querySelector<HTMLElement>("#title-screen")!;
const pickerOverlay = root.querySelector<HTMLDivElement>("#picker-overlay")!;
const pickerGrid = root.querySelector<HTMLDivElement>("#picker-grid")!;
const howtoOverlay = root.querySelector<HTMLDivElement>("#howto-overlay")!;
const practiceScreen = root.querySelector<HTMLElement>("#practice-screen")!;
const practiceStage = root.querySelector<HTMLDivElement>("#practice-stage")!;
const practiceUi = root.querySelector<HTMLDivElement>("#practice-ui")!;
const soundToggle = root.querySelector<HTMLButtonElement>("#sound-toggle")!;

const mpScreen = root.querySelector<HTMLElement>("#multiplayer-screen")!;
const mpMapBadge = root.querySelector<HTMLSpanElement>("#mp-map-badge")!;
const connect = root.querySelector<HTMLButtonElement>("#connect-wallet")!;
const switchChain = root.querySelector<HTMLButtonElement>("#switch-chain")!;
const status = root.querySelector<HTMLParagraphElement>("#wallet-status")!;
const loadView = root.querySelector<HTMLButtonElement>("#load-view")!;
const clearView = root.querySelector<HTMLButtonElement>("#clear-view")!;
const arenaId = root.querySelector<HTMLInputElement>("#arena-id")!;
const viewStatus = root.querySelector<HTMLParagraphElement>("#view-status")!;
const arenaContainer = root.querySelector<HTMLDivElement>("#arena-view")!;
const inviteInput = root.querySelector<HTMLInputElement>("#arena-invite")!;
const inviteStatus = root.querySelector<HTMLParagraphElement>("#invite-status")!;
const refreshPublic = root.querySelector<HTMLButtonElement>("#refresh-public")!;
const publicState = root.querySelector<HTMLPreElement>("#public-arena")!;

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
  heroBackdrop.dataset.hat = String(selectedHat);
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
function setSelectedPracticeMap(mapId: PracticeMapSlug, persist = false): void {
  const map = getPracticeMap(mapId);
  selectedPracticeMapId = map.id;
  if (persist) savePracticeMap(map.id);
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

function setSelectedSepoliaMap(mapId: ArenaMapId): void {
  const map = getArenaMap(mapId);
  selectedSepoliaMapId = map.id;
  arenaContainer.dataset.mapId = map.id;
  mpMapBadge.textContent = map.name;

  for (const card of root!.querySelectorAll<HTMLButtonElement>("[data-sepolia-map-id]")) {
    const isSel = card.dataset.sepoliaMapId === selectedSepoliaMapId;
    card.classList.toggle("is-selected", isSel);
    card.setAttribute("aria-pressed", String(isSel));
    const badge = card.querySelector<HTMLElement>(".picker-badge");
    if (badge) badge.hidden = !isSel;
  }
}

function showScreen(screen: AppScreen): void {
  activeScreen = screen;
  titleScreen.hidden = screen !== "title";
  practiceScreen.hidden = screen !== "practice";
  mpScreen.hidden = screen !== "multiplayer";
  pickerOverlay.hidden = true;
  howtoOverlay.hidden = true;

  document.body.classList.toggle("ephirum-client", screen === "multiplayer");
  document.body.classList.toggle("ephirum-practice", screen === "practice");

  if (screen !== "practice") {
    disposePractice();
  }
  mountHeroScene();
}

// ───────────── Picker & How-to-Play Overlays ─────────────
function openPicker(): void {
  pickerGrid.innerHTML = renderSepoliaCards();
  howtoOverlay.hidden = true;
  pickerOverlay.hidden = false;
  if (!sfx.muted) sfx.click();
}

function openHowto(): void {
  pickerOverlay.hidden = true;
  howtoOverlay.hidden = false;
  if (!sfx.muted) sfx.click();
}

root.querySelector<HTMLButtonElement>("#open-picker-btn")!.addEventListener("click", () => {
  matchLobby.open("play");
});
root.querySelector<HTMLButtonElement>("#open-howto-btn")!.addEventListener("click", openHowto);
root.querySelector<HTMLButtonElement>("#open-sepolia-btn")!.addEventListener("click", () => {
  matchLobby.open("friends");
});
root.querySelector<HTMLButtonElement>("#close-picker-btn")!.addEventListener("click", () => {
  pickerOverlay.hidden = true;
});
root.querySelector<HTMLButtonElement>("#close-howto-btn")!.addEventListener("click", () => {
  howtoOverlay.hidden = true;
});
root.querySelector<HTMLButtonElement>("#howto-play-btn")!.addEventListener("click", () => {
  startPractice(selectedPracticeMapId);
});
root.querySelector<HTMLButtonElement>("#howto-sepolia-btn")!.addEventListener("click", () => {
  howtoOverlay.hidden = true;
  matchLobby.open("friends");
});

pickerOverlay.addEventListener("click", (e) => {
  if (e.target === pickerOverlay) pickerOverlay.hidden = true;
});
howtoOverlay.addEventListener("click", (e) => {
  if (e.target === howtoOverlay) howtoOverlay.hidden = true;
});

root.addEventListener("click", (e) => {
  const practiceCard = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-practice-map-id]");
  if (practiceCard?.dataset.practiceMapId) {
    setSelectedPracticeMap(practiceCard.dataset.practiceMapId as PracticeMapSlug, true);
    if (!sfx.muted) sfx.click();
    return;
  }
  const sepoliaCard = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-sepolia-map-id]");
  if (sepoliaCard?.dataset.sepoliaMapId) {
    setSelectedSepoliaMap(sepoliaCard.dataset.sepoliaMapId as ArenaMapId);
    if (!sfx.muted) sfx.click();
  }
});

mountAppearancePicker(root, () => {
  const look = readAppearance();
  selectedSkin = look.base ?? 0;
  selectedHat = look.hat;
  playerName = look.name ?? "YOU";
  mountHeroScene();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (!pickerOverlay.hidden) pickerOverlay.hidden = true;
    else if (!howtoOverlay.hidden) howtoOverlay.hidden = true;
  }
});

// ───────────── Offline Practice Mode Controller ─────────────
let practiceScene: PracticeSceneHandle | null = null;
let practiceSession: OfflineSession | null = null;
let remoteEngine: RemoteMatchEngine | null = null;
let remoteEntry: string | undefined;

type DebugWindow = Window & {
  __ephirumPractice?: {
    session: OfflineSession;
    engine: OfflineArenaEngine;
    scene: PracticeSceneHandle;
  } | null;
};

function disposePractice(): void {
  remoteEngine?.dispose();
  remoteEngine = null;
  remoteEntry = undefined;
  practiceSession?.dispose();
  practiceSession = null;
  practiceScene?.dispose();
  practiceScene = null;
  practiceUi.innerHTML = "";
  (window as DebugWindow).__ephirumPractice = null;
}

function startPractice(mapId: PracticeMapSlug): void {
  practiceScreen.setAttribute("aria-label", "Offline Practice match");
  setSelectedPracticeMap(mapId);
  showScreen("practice");
  disposePractice();
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }

  const map = getPracticeMap(selectedPracticeMapId);
  practiceStage.dataset.mapId = map.id;
  practiceStage.dataset.skin = String(selectedSkin);
  practiceStage.dataset.hat = String(selectedHat);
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

  const playerCount = 6; // One human plus five vision-isolated bots.
  const names = [playerName, ...BOT_NAMES.slice(0, playerCount - 1)];
  const skins = Array.from({ length: playerCount }, (_, i) => (selectedSkin + i) % SKINS.length);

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

root.querySelector<HTMLButtonElement>("#start-practice-btn")!.addEventListener("click", () => {
  startPractice(selectedPracticeMapId);
});


function startPaidMatch(state: MatchState, send: (action: number, dir: number) => Promise<void>): void {
  if (!state.arena || !state.vision || state.slot === undefined) return;
  disposePractice();
  showScreen("practice");
  const map = PRACTICE_MAPS.find(m => m.index === state.arena!.mapId);
  if (map) setSelectedPracticeMap(map.id);
  practiceStage.dataset.mapId = map?.id ?? String(state.arena.mapId);
  practiceStage.dataset.skin = String(state.arena.skins[state.slot]);
  practiceStage.dataset.name = state.arena.names[state.slot];
  practiceScene = createPracticeScene(practiceStage, state.arena.mapId);
  practiceScene.setCanvasMeta(state.arena.skins[state.slot], state.arena.names[state.slot]);
  practiceStage.dataset.renderer = practiceScene.isFallback ? "2d-fallback" : "webgl";
  remoteEngine = new RemoteMatchEngine(state, send);
  remoteEntry = state.entryId;
  practiceSession = new OfflineSession({
    scene: practiceScene, engine: remoteEngine, slot: state.slot, ui: practiceUi, bots: [], paid: true,
    modeLabel: state.mode === "friends" ? "Play with Friends" : "Play",
    onExit: () => { showScreen("title"); },
    onPlayAgain: () => { showScreen("title"); matchLobby.open(state.mode ?? "play"); },
    onSoundSync: syncSoundButtons,
  });
  practiceScreen.setAttribute("aria-label", state.mode === "friends" ? "Play with Friends match" : "Play match");
  practiceSession.start();
  updatePaidMatch(state);
}

function updatePaidMatch(state: MatchState): void {
  if (state.entryId !== remoteEntry) return;
  if (state.phase === "recovery" || (state.phase === "finished" && (!state.arena || !state.vision))) {
    showScreen("title");
    matchLobby.open(state.mode ?? "play");
    return;
  }
  remoteEngine?.update(state);
  const target = practiceUi.querySelector<HTMLElement>("[data-settlement]");
  if (target && state.result) {
    const result = state.result;
    target.replaceChildren(document.createTextNode(result.settlement === "confirmed" ? "Token payout confirmed." : result.settlement === "failed" ? "Settlement will retry. Reconnect with this wallet to check progress." : "Confirming your token payout…"));
    if (result.txHash && /^0x[0-9a-fA-F]{64}$/.test(result.txHash)) {
      const link = document.createElement("a");
      link.href = `https://sepolia.etherscan.io/tx/${result.txHash}`; link.textContent = " View transaction";
      link.target = "_blank"; link.rel = "noopener noreferrer"; target.append(link);
    }
  }
}

const matchLobby = mountMatchLobby({
  root,
  selection: () => ({ mapId: getPracticeMap(selectedPracticeMapId).index, name: playerName, skin: selectedSkin }),
  onMatch: startPaidMatch,
  onState: updatePaidMatch,
  onConnectionChange: connected => {
    remoteEngine?.setConnected(connected);
    const status = practiceUi.querySelector<HTMLElement>("[data-net]");
    if (status && remoteEngine) status.textContent = connected ? "Zama test tokens · server match" : "Connection lost · match continues · reconnecting…";
  },
  onIdentityChange: () => { if (remoteEngine) showScreen("title"); },
});
if (new URLSearchParams(window.location.search).has("friends")) matchLobby.open("friends");

// ───────────── Existing Sepolia Multiplayer Flow (Preserved Unchanged) ─────────────
root.querySelector<HTMLButtonElement>("#enter-multiplayer-btn")!.addEventListener("click", () => {
  showScreen("multiplayer");
  setSelectedSepoliaMap(selectedSepoliaMapId);
});

root.querySelector<HTMLButtonElement>("#mp-back-btn")!.addEventListener("click", () => {
  showScreen("title");
});

root.querySelector<HTMLButtonElement>("#mp-switch-arena-btn")!.addEventListener("click", openPicker);

let config: Readonly<PublicConfig> | undefined;
try {
  config = readPublicConfig(import.meta.env);
  viewStatus.textContent =
    "Sepolia configuration loaded. Connect a participating wallet to request its planning snapshot.";
} catch {
  /* Missing configuration must keep the viewer disabled, never fabricate a match. */
}

root.querySelector<HTMLButtonElement>("#share-arena")!.addEventListener("click", () => {
  try {
    inviteInput.value = createArenaInvite(window.location.href, arenaId.value);
    inviteInput.select();
    inviteStatus.textContent =
      "Select and copy this public arena-only link. Both players need the same independently trusted deployment.";
  } catch {
    inviteInput.value = "";
    inviteStatus.textContent = "Enter a valid arena ID before creating an invite.";
  }
});

let publicVersion = 0;
const clearPublic = () => {
  publicVersion++;
  publicState.textContent = "No public arena loaded.";
};

const applyInvite = () => {
  clearPublic();
  clearView.click();
  try {
    const invited = arenaIdFromInvite(window.location.hash);
    if (invited !== null) {
      arenaId.value = invited.toString();
      const explicitMap = mapIdFromSearch(window.location.search);
      setSelectedSepoliaMap(explicitMap ?? mapIdForArenaId(invited));
      showScreen("multiplayer");
    }
  } catch {
    inviteStatus.textContent =
      "Invalid invite. Only one public arena ID is accepted; RPC, contract and credential fields are rejected.";
  }
};
window.addEventListener("hashchange", applyInvite);

arenaId.addEventListener("input", () => {
  clearPublic();
  clearView.click();
  inviteInput.value = "";
  try {
    const parsed = parseArenaId(arenaId.value);
    if (!mapIdFromSearch(window.location.search)) {
      setSelectedSepoliaMap(mapIdForArenaId(parsed));
    }
  } catch {
    /* keep current map while editing */
  }
});

refreshPublic.disabled = !config;
refreshPublic.addEventListener("click", async () => {
  if (!config || refreshPublic.disabled) return;
  refreshPublic.disabled = true;
  const version = ++publicVersion;
  const selection = arenaId.value;
  publicState.textContent = "Loading public arena…";
  try {
    const id = parseArenaId(arenaId.value);
    const { loadPublicArena, PHASE_NAMES, describePublicResult } = await import(
      "./lib/zama/public-arena"
    );
    const state = await loadPublicArena(config, id);
    if (version !== publicVersion || selection !== arenaId.value) return;
    publicState.textContent = [
      `Arena ${id} (${getArenaMap(selectedSepoliaMapId).name}) — ${PHASE_NAMES[state.phase]} — round ${state.round} — block ${state.block}`,
      `Seats ${state.players.length}/6; lobby expiry ${state.lobbyDeadline}; planning deadline ${state.planningDeadline} (Unix seconds)`,
      `RPC-reported result (not replay-verified): ${describePublicResult(state)}`,
      ...state.players.map(
        (player) =>
          `Seat ${player.seat}: ${player.address} | funded ${player.funded} | confirmed ${player.confirmed} | submitted ${player.submitted} | refunded ${player.refunded}`,
      ),
    ].join("\n");
  } catch (error) {
    if (version === publicVersion && selection === arenaId.value)
      publicState.textContent =
        error instanceof Error && (error as Error & { code?: unknown }).code === "ARENA_MISSING"
          ? error.message
          : "Public arena unavailable. Check configuration, arena ID and RPC; no private fallback is shown.";
  } finally {
    refreshPublic.disabled = !config;
  }
});

const injected = (window as Window & { ethereum?: WalletProvider }).ethereum;
if (
  !injected ||
  typeof injected.request !== "function" ||
  typeof injected.on !== "function" ||
  typeof injected.removeListener !== "function"
) {
  connect.disabled = true;
  status.textContent =
    "No compatible wallet found. Install an Ethereum wallet to connect. No transactions are enabled.";
} else {
  let viewer: { refresh(id: bigint): Promise<bigint>; dispose(): void } | undefined;
  let viewerVersion = 0;
  let escrow: ReturnType<typeof mountEscrowPanel> | undefined;
  const session = new WalletSession(injected, () => {
    viewerVersion++;
    escrow?.reset();
    viewer?.dispose();
    viewer = undefined;
    loadView.disabled = true;
    viewStatus.textContent = config
      ? "Identity cleared. Reconnect before loading a view."
      : "No deployment configured.";
    status.textContent =
      "Wallet identity cleared. Reconnect to continue. No transactions are enabled.";
    switchChain.hidden = true;
  });
  escrow = mountEscrowPanel(
    root.querySelector<HTMLElement>("#escrow-panel")!,
    config,
    injected as Parameters<typeof mountEscrowPanel>[2],
    session,
    () => parseArenaId(arenaId.value),
  );
  let busy = false;
  const perform = async (operation: () => Promise<void>) => {
    if (busy) return;
    busy = true;
    connect.disabled = switchChain.disabled = true;
    try {
      await operation();
    } catch {
      status.textContent =
        "Wallet request failed, was rejected, or identity changed. Retry connecting. No transactions are enabled.";
    } finally {
      busy = false;
      connect.disabled = switchChain.disabled = false;
    }
  };
  connect.addEventListener("click", () =>
    void perform(async () => {
      const identity = await session.connect();
      switchChain.hidden = identity.chainId === SEPOLIA_CHAIN_ID;
      loadView.disabled = !config || identity.chainId !== SEPOLIA_CHAIN_ID;
      escrow?.refreshState();
      status.textContent =
        identity.chainId === SEPOLIA_CHAIN_ID
          ? `Connected ${identity.account} on Sepolia. Use the arena controls to create or join a test match.`
          : "Wrong network. Switch to Ethereum Sepolia, then reconnect. No transactions are enabled.";
    }),
  );
  switchChain.addEventListener("click", () =>
    void perform(async () => {
      await session.switchToSepolia();
      status.textContent =
        "Network switch requested. Reconnect to verify Sepolia. No transactions are enabled.";
    }),
  );
  loadView.addEventListener("click", () =>
    void perform(async () => {
      if (!config) return;
      loadView.disabled = true;
      const requestedVersion = ++viewerVersion;
      try {
        const requestedArenaId = parseArenaId(arenaId.value);
        viewStatus.textContent = "Checking deployment and requesting your authorized snapshot…";
        if (!viewer) {
          const { openAuthorizedViewer } = await import("./lib/zama/authorized-viewer");
          viewer = await openAuthorizedViewer(
            arenaContainer,
            config,
            injected as Parameters<typeof openAuthorizedViewer>[2],
            session,
            selectedSepoliaMapId,
          );
          if (requestedVersion !== viewerVersion) throw new Error("View cancelled");
        }
        const round = await viewer.refresh(requestedArenaId);
        viewStatus.textContent = `Historical authorized snapshot: round ${round}. Refresh to check current planning state.`;
      } catch {
        viewer?.dispose();
        viewer = undefined;
        viewStatus.textContent =
          "View unavailable: check configuration, membership, planning phase and wallet authorization. No private fallback is shown.";
      } finally {
        loadView.disabled = !config || session.snapshot().chainId !== SEPOLIA_CHAIN_ID;
      }
    }),
  );
  clearView.addEventListener("click", () => {
    viewerVersion++;
    viewer?.dispose();
    viewer = undefined;
    viewStatus.textContent = "Private view cleared.";
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      viewerVersion++;
      viewer?.dispose();
      viewer = undefined;
    }
  });
  window.addEventListener("pagehide", (event) => {
    viewerVersion++;
    viewer?.dispose();
    viewer = undefined;
    disposePractice();
    heroScene?.dispose();
    heroScene = null;
    if (!event.persisted) {
      escrow?.dispose();
      session.dispose();
    }
  });
}

// Boot initial route
applyInvite();
if (activeScreen === "title") {
  setSelectedPracticeMap(selectedPracticeMapId);
  mountHeroScene();
}
