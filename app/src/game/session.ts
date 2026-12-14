/**
 * Offline Practice match session and full-screen HUD ported from:
 *   codeswithroh/nightfall (197957e935a3d89bf1b1428987a1e725dfc73462)
 *   app/src/game/{session,warmup}.ts
 * MIT License — Copyright (c) 2026 codeswithroh.
 *
 * Adapted for Ephirum Offline Practice: local sealed engine + vision-isolated bots,
 * with no Solana, MagicBlock, burner wallets, stakes, settlement, or live-FHE claims.
 */
import * as THREE from "three";
import {
  ACT_BOW,
  ACT_MOVE,
  ACT_POWER,
  ACT_SWORD,
  CAUSE_BORDER,
  CAUSE_BOW,
  CHEST_LOOT_NAMES,
  DAY_FLARE_R2,
  DAY_R2,
  FLARE_R2,
  MAX_HP,
  MODE_DAY,
  NONE,
  POWER_INFO,
  SPAWN_SAFE_SECS,
  STATUS_ENDED,
  STATUS_LIVE,
  VISION_R2,
  WEAPON_INFO,
  ZONE_GRACE_SECS,
  ZONE_MIN,
  ZONE_SHRINK_SECS,
  type Arena,
  type Broadcast,
  type OfflineArenaEngine,
  type Vision,
} from "./nightfall-rules";
import { DX, DY, MAPS, MAP_W, firstStepToward, inZone, tileAt, walkable } from "../lib/map";
import { Character, SKINS } from "./character";
import type { PracticeSceneHandle } from "./scene";
import { ICONS, LOOT_ICONS, THEMES } from "./textures";
import { sfx } from "./sfx";
import type { PracticeBot } from "./bot";

const MOVE_EVERY_MS = 125;
/** Client-side swing pacing per weapon (the engine enforces the real slot cooldown). */
const SWING_MS = [230, 230, 230, 520, 380, 320];
const BOW_EVERY_MS = 520;

const weaponIcon = (w: number) =>
  [ICONS.woodSword, ICONS.woodSword, ICONS.diamondSword, LOOT_ICONS.axe, LOOT_ICONS.hammer, LOOT_ICONS.spear][w] ??
  ICONS.woodSword;
const powerIcon = (p: number) =>
  ({ 7: LOOT_ICONS.pearl, 8: LOOT_ICONS.cloak, 9: LOOT_ICONS.flare } as Record<number, () => string>)[p];
const OCTANT_NAMES = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
const STREAKS = ["", "", "DOUBLE KILL", "TRIPLE KILL", "RAMPAGE", "UNSTOPPABLE"];
const key = (k: string) => `<kbd>${k}</kbd>`;

const coachSeen = (id: string) => {
  try {
    return Number(localStorage.getItem(`ephirum-coach-${id}`) ?? "0");
  } catch {
    return 2;
  }
};
const coachMark = (id: string) => {
  try {
    localStorage.setItem(`ephirum-coach-${id}`, String(coachSeen(id) + 1));
  } catch {
    /* ignore storage quota/privacy blocks */
  }
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const h = <T extends HTMLElement = HTMLElement>(root: HTMLElement, sel: string) => root.querySelector(sel) as T;

export interface OfflineSessionOptions {
  scene: PracticeSceneHandle;
  engine: OfflineArenaEngine;
  slot: number;
  ui: HTMLElement;
  bots: PracticeBot[];
  onExit: () => void;
  onPlayAgain: () => void;
  onSoundSync?: () => void;
}

export class OfflineSession {
  private arena: Arena | null = null;
  private vision: Vision | null = null;
  private stops: (() => void)[] = [];
  private timers: ReturnType<typeof setInterval>[] = [];
  private timeouts: ReturnType<typeof setTimeout>[] = [];
  private hud!: HTMLElement;
  private me: Character | null = null;
  private pred = new THREE.Vector2();
  private facing = 2;
  private lastMoveAt = 0;
  private lastSwordAt = 0;
  private lastBowAt = 0;
  private lastSentAt = 0;
  private held: number[] = [];
  private seenShots = new Set<number>();
  private lastFeedSeq = -1;
  private ghosts = new Map<number, { sprite: THREE.Sprite; born: number }>();
  private enemyHp = new Map<number, number>();
  private dyingUntil = new Map<number, number>();
  private placed = false;
  private ended = false;
  private deadShown = false;
  private revealed = false;
  private shake = 0;
  private pathTarget: { x: number; y: number } | null = null;
  private stepsTaken = 0;
  private coachId: string | null = null;
  private coachTimer: ReturnType<typeof setTimeout> | undefined;
  private myKillTimes: number[] = [];
  private lastHeartbeat = 0;
  private lastHeardSfx = 0;
  private lastBeep = -1;
  private aliveAtDeath = 0;
  private minimap!: HTMLCanvasElement;
  private minimapBase: HTMLCanvasElement | null = null;
  private lastSeenAt = new Map<number, { x: number; y: number; t: number }>();
  private watching = false;
  private broadcast: Broadcast | null = null;
  private followSlot = -1;
  private disposed = false;

  constructor(private readonly o: OfflineSessionOptions) {}

  get spectator(): boolean {
    return this.o.slot < 0;
  }

  get playerPosition(): { x: number; y: number } {
    return { x: Math.round(this.pred.x), y: Math.round(this.pred.y) };
  }

  get arenaState(): Arena | null {
    return this.arena;
  }

  get visionState(): Vision | null {
    return this.vision;
  }

  start(): void {
    const { scene, engine, slot } = this.o;
    scene.fullReveal = false;
    scene.follow = null;
    scene.cameraMode = "game";
    scene.resetMemory();
    sfx.ambience(true);
    this.buildHud();
    this.coach("first-controls", "Move with WASD, arrows or the touch pad. Attack with Space or the sword button. Stop moving to wait.", 10000);
    scene.setViewer(-100, -100, false);

    const syncAll = () => {
      if (this.disposed) return;
      this.onArena(engine.getArena());
      if (slot >= 0 && !this.watching) {
        this.onVision(engine.getVision(slot));
      }
      if (this.watching) {
        this.onBroadcast(engine.getBroadcast());
      }
    };

    syncAll();
    this.stops.push(engine.subscribe(syncAll));

    this.bindInput();
    scene.onFrame = (dt) => this.frame(dt);

    // Local border crank (idempotent; logic.tick applies border damage every 2s).
    this.timers.push(
      setInterval(() => {
        if (!this.disposed && this.arena?.status === STATUS_LIVE) {
          engine.tick();
        }
      }, 1000),
    );
    this.timers.push(setInterval(() => this.renderZoneTimer(), 250));
    this.timers.push(setInterval(() => this.drawMinimap(), 200));
    this.renderZoneTimer();
    this.drawMinimap();
    scene.domElement.addEventListener("pointerdown", this.onPointer);

    for (const bot of this.o.bots) bot.start();
  }

  private defer(fn: () => void, ms: number) {
    const id = setTimeout(() => {
      if (!this.disposed) fn();
    }, ms);
    this.timeouts.push(id);
    return id;
  }

  private onPointer = (e: PointerEvent) => {
    sfx.unlock();
    if (!this.canAct()) return;
    const t = this.o.scene.pickTile(e.clientX, e.clientY);
    if (!t) return;
    this.pathTarget = t;
    this.held = [];
    this.o.scene.burst(t.x, 0.1, t.y, 0xffe040, 5);
  };

  private get alive(): boolean {
    return !!this.vision?.me[6];
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stops.forEach((s) => s());
    this.stops = [];
    this.timers.forEach((t) => clearInterval(t));
    this.timers = [];
    this.timeouts.forEach((t) => clearTimeout(t));
    this.timeouts = [];
    this.o.bots.forEach((b) => b.dispose());
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("keydown", this.onWatchKey);
    this.o.scene.domElement.removeEventListener("pointerdown", this.onPointer);
    this.o.scene.setHeard(0, 0, 0);
    this.o.scene.setGuide(0, 0, null);
    sfx.ambience(false);
    clearTimeout(this.coachTimer);
    for (const c of this.o.scene.characters.values()) c.dispose();
    this.o.scene.characters.clear();
    for (const g of this.ghosts.values()) g.sprite.removeFromParent();
    this.ghosts.clear();
    this.o.scene.onFrame = () => {};
    this.o.scene.follow = null;
    this.o.scene.cameraMode = "game";
    this.hud?.remove();
  }

  // ───────────── state updates ─────────────

  private name(slot: number): string {
    if (!this.arena || slot === NONE) return "the border";
    return this.arena.names[slot] || `Player ${slot + 1}`;
  }

  private skinColor(slot: number): string {
    const c = new THREE.Color(SKINS[(this.arena?.skins[slot] ?? 0) % SKINS.length].shirt);
    const hsl = { h: 0, s: 0, l: 0 };
    c.getHSL(hsl);
    c.setHSL(hsl.h, Math.min(1, hsl.s + 0.1), Math.max(hsl.l, 0.68));
    return `#${c.getHexString()}`;
  }

  private onArena(a: Arena): void {
    const first = !this.arena;
    this.arena = a;
    if (first) {
      this.o.scene.setMap(a.mapId);
      this.o.scene.setDaylight(a.mode === MODE_DAY);
      this.minimapBase = null;
      const badge = this.hud.querySelector("#practice-map-badge");
      if (badge) badge.textContent = MAPS[a.mapId]?.name ?? "Moonlit Woods";
    }
    if (this.o.scene.zoneTarget !== a.zone && !first) {
      this.chat(`<span style="color:#9fd0ff">The world border is closing in…</span>`);
      sfx.border();
    }
    this.o.scene.zoneTarget = a.zone;

    if (this.lastFeedSeq < 0) this.lastFeedSeq = Math.max(0, a.feedSeq - 5);
    while (this.lastFeedSeq < a.feedSeq) {
      const [killer, victim, cause] = a.feed[this.lastFeedSeq % 5];
      this.lastFeedSeq++;
      const v = `<b style="color:${this.skinColor(victim)}">${esc(this.name(victim))}</b>`;
      const k = `<b style="color:${this.skinColor(killer)}">${esc(this.name(killer))}</b>`;
      const line =
        cause === CAUSE_BORDER
          ? `${v} went outside the world border`
          : cause === CAUSE_BOW
            ? `${v} was shot by ${k}`
            : `${v} was slain by ${k}`;
      this.feed(line);
      if (victim === this.o.slot) {
        sfx.death();
        this.aliveAtDeath =
          Array.from({ length: a.playerCount }, (_, i) => (a.alive >> i) & 1).reduce((s, b) => s + b, 0) + 1;
      } else if (killer === this.o.slot) {
        const now = this.o.engine.nowMs();
        this.myKillTimes = [...this.myKillTimes.filter((t) => now - t < 10_000), now];
        const n = this.myKillTimes.length;
        sfx.streak(n);
        this.banner(n >= 2 ? STREAKS[Math.min(n, STREAKS.length - 1)] : "ELIMINATED", esc(this.name(victim)), 1800);
        this.o.scene.hitStop(140);
      }
    }

    const alive = Array.from({ length: a.playerCount }, (_, i) => (a.alive >> i) & 1).reduce((s, b) => s + b, 0);
    h(this.hud, "[data-alive]").innerHTML =
      a.status === STATUS_LIVE ? `<b>${alive}</b> alive` : a.status >= STATUS_ENDED ? "match over" : "spawning…";
    h(this.hud, "[data-kills]").innerHTML =
      this.o.slot >= 0 ? `<b>${a.kills[this.o.slot]}</b> kills` : "spectating";

    if (a.status >= STATUS_ENDED && !this.ended) {
      this.ended = true;
      const d = this.hud.querySelector("[data-delay]");
      if (d) d.textContent = "· match over";
      this.defer(() => this.showEnd(), 350);
    }
  }

  private onVision(v: Vision): void {
    if (this.revealed) return;
    if (this.vision && v.version <= this.vision.version && v.status === this.vision.status) return;
    const prev = this.vision;
    this.vision = v;
    if (v.status !== STATUS_LIVE && v.status !== STATUS_ENDED) return;
    const { scene } = this.o;
    const [x, y, hp, facing, weapon, arrows, alive] = v.me;

    if (!this.placed && alive) {
      this.placed = true;
      this.pred.set(x, y);
      this.facing = facing;
      const mySkin = this.arena?.skins[this.o.slot] ?? 0;
      const myLabel = this.name(this.o.slot);
      scene.setCanvasMeta(mySkin, myLabel);
      this.me = new Character(mySkin, myLabel, "#ffff80");
      this.me.setRing(0xffe040);
      this.me.place(x, y, facing);
      scene.scene.add(this.me.root);
      scene.characters.set(this.o.slot, this.me);
      scene.follow = this.pred;
      scene.setTorch(x, y, true);
      scene.setViewer(x, y, true);
      scene.renderNow();
      this.banner(
        "OFFLINE PRACTICE",
        `Last one standing wins. ${SPAWN_SAFE_SECS}s of spawn protection, so get your bearings.`,
        2800,
      );
      this.defer(
        () =>
          this.coach(
            "move",
            `Move with ${key("W")}${key("A")}${key("S")}${key("D")} or arrow keys. Or <b>click the ground</b> to walk there.`,
            0,
          ),
        2500,
      );
      this.chat(`Offline Practice · local fog-of-war match on <b>${esc(MAPS[this.arena?.mapId ?? 0].name)}</b>.`);
    }
    if (!this.me) return;

    this.pred.set(x, y);
    if (this.o.engine.nowMs() - this.lastSentAt > 200) {
      this.facing = facing;
    }
    this.me.setWeapon(weapon);

    if (prev && prev.me[6]) {
      if (v.hitSeq !== prev.hitSeq && hp < prev.me[2]) {
        this.me.hurt();
        sfx.hurt();
        this.shake = 0.35;
        scene.hitStop(60);
        scene.floatText(x, y, `-${prev.me[2] - hp}`, "#ff5050");
        if (hp <= 6 && hp > 0) {
          this.coach("lowhp", `❤ Low health! A <b>Golden Apple</b> chest heals +8. Or run.`, 6000);
        }
        scene.burst(x, 0.8, y, 0xc02020, 10);
        const vig = h(this.hud, ".vignette");
        vig.style.opacity = "1";
        this.defer(() => (vig.style.opacity = "0"), 350);
        if (v.hitDir !== NONE) {
          const arrow = h(this.hud, ".hit-arrow");
          arrow.style.transform = `rotate(${[0, 90, 180, 270][v.hitDir]}deg)`;
          arrow.style.opacity = "1";
          this.defer(() => (arrow.style.opacity = "0"), 700);
        }
      }
      if (weapon !== prev.me[4]) {
        const w = WEAPON_INFO[weapon];
        this.loot(w.name, `${w.dmg} damage · ${w.note}`);
        scene.floatText(x, y, w.name, "#9ef5f0", 0.9);
      } else if (v.me[7] && v.me[7] !== prev.me[7]) {
        const pw = POWER_INFO[v.me[7]];
        if (pw) {
          this.loot(pw.name, `${pw.note}. Press ${key("E")} to use`);
          this.coach("power", `⚡ You found <b>${pw.name}</b>! Press ${key("E")} to use it: ${pw.note}.`, 7000);
        }
      } else if (hp > prev.me[2]) {
        this.loot("Golden Apple", "+8 health");
        scene.floatText(x, y, `+${hp - prev.me[2]}`, "#60ff70");
      } else if (arrows > prev.me[5]) {
        this.loot("Quiver", `+${arrows - prev.me[5]} arrows`);
        scene.floatText(x, y, `+${arrows - prev.me[5]} ➶`, "#ffffff");
      }
    }
    if (!alive && !this.deadShown) {
      this.deadShown = true;
      this.me.die();
      scene.burst(x, 0.6, y, 0xffffff, 18);
      this.defer(() => this.showDead(), 800);
    }

    // Enemies inside my sight radius and line of sight.
    const now = performance.now();
    const visible = new Set<number>();
    for (let i = 0; i < v.seenCount; i++) {
      const [slot, ex, ey, ehp, efacing, eweapon] = v.seen[i];
      visible.add(slot);
      let c = scene.characters.get(slot);
      if (!c) {
        c = new Character(this.arena?.skins[slot] ?? 0, this.name(slot), "#ff8080");
        c.setRing(0xff3030);
        c.place(ex, ey, efacing);
        scene.scene.add(c.root);
        scene.characters.set(slot, c);
        const lastSeen = this.lastSeenAt.get(slot);
        if (!lastSeen || now - lastSeen.t > 5000) {
          this.chat(`<span style="color:#ff9090">⚠ ${esc(this.name(slot))} spotted!</span>`);
          sfx.spotted();
          this.coach(
            "fight",
            `⚔ Enemy! Walk up next to them and press ${key("SPACE")}. Far away in a straight line? ${key("SPACE")} or ${key("F")} shoots your bow.`,
            7000,
          );
        }
      }
      c.target.set(ex, ey);
      c.facing = efacing;
      c.setWeapon(eweapon);
      const before = this.enemyHp.get(slot);
      if (before !== undefined && ehp < before) {
        c.hurt();
        sfx.hit();
        scene.burst(ex, 0.8, ey, 0xc02020, 8);
        scene.floatText(ex, ey, `-${before - ehp}`, "#ffe040", 1.2);
        scene.hitStop(70);
      }
      this.lastSeenAt.set(slot, { x: ex, y: ey, t: now });
      this.enemyHp.set(slot, ehp);
      this.ghosts.get(slot)?.sprite.removeFromParent();
      this.ghosts.delete(slot);
    }

    for (const [slot, c] of [...scene.characters]) {
      if (slot >= 100 || slot === this.o.slot || visible.has(slot) || this.ended || this.watching) continue;
      const diedNow = this.arena && !((this.arena.alive >> slot) & 1);
      if (diedNow && !this.dyingUntil.has(slot)) {
        c.die();
        scene.burst(c.pos.x, 0.6, c.pos.y, 0xffffff, 16);
        this.dyingUntil.set(slot, now + 1500);
        continue;
      }
      if (this.dyingUntil.has(slot) && now < this.dyingUntil.get(slot)!) continue;
      if (!diedNow) this.addGhost(slot, c.target.x, c.target.y);
      c.dispose();
      scene.characters.delete(slot);
      this.enemyHp.delete(slot);
    }

    scene.setChests(v.chests.slice(0, v.chestCount).map(([cx, cy, kind]) => ({ x: cx, y: cy, kind })));
    if (v.chestCount > 0 && alive) {
      const k = v.chests[0][2];
      this.coach(
        "chest",
        `✨ A glowing chest. Walk into it: it holds a <b>${CHEST_LOOT_NAMES[k] ?? "surprise"}</b>.`,
        6000,
      );
    }
    if (v.heard && alive) {
      const ks = [0, 1, 2, 3, 4, 5, 6, 7].filter((k) => (v.heard >> k) & 1);
      this.coach(
        "hear",
        `👂 Red arcs are <b>footsteps you can't see</b>. Someone is to the ${OCTANT_NAMES[ks[0]]}.`,
        6500,
      );
    }
    for (const s of v.shots) {
      const [shooter, x0, y0, x1, y1, seq] = s;
      if (!seq || this.seenShots.has(seq)) continue;
      this.seenShots.add(seq);
      if (shooter !== this.o.slot) {
        scene.arrow(x0, y0, x1, y1);
        sfx.bow();
      }
    }
    this.renderStats();
    this.drawMinimap();
  }

  private loot(name: string, detail: string) {
    sfx.chest();
    this.chat(`✨ Chest: <b style="color:#ffd84a">${esc(name)}</b> <span class="muted">${detail}</span>`);
    this.banner(esc(name).toUpperCase(), detail, 1600);
  }

  private addGhost(slot: number, x: number, y: number) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext("2d")!;
    ctx.font = "bold 48px Silkscreen, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ff6060";
    ctx.fillText("?", 32, 34);
    const tex = new THREE.CanvasTexture(canvas);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sprite.scale.set(0.7, 0.7, 1);
    sprite.position.set(x, 0.9, y);
    this.o.scene.scene.add(sprite);
    this.ghosts.get(slot)?.sprite.removeFromParent();
    this.ghosts.set(slot, { sprite, born: performance.now() });
  }

  // ───────────── input ─────────────

  private keyDir = (k: string) =>
    ({ w: 0, arrowup: 0, d: 1, arrowright: 1, s: 2, arrowdown: 2, a: 3, arrowleft: 3 } as Record<string, number>)[
      k.toLowerCase()
    ] ?? -1;

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.disposed) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.isContentEditable ||
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT")
    ) {
      return;
    }
    sfx.unlock();
    const d = this.keyDir(e.key);
    if (d >= 0) {
      if (this.watching) return;
      e.preventDefault();
      this.pathTarget = null;
      if (!this.held.includes(d)) {
        this.held.unshift(d);
        if (!e.repeat) this.tryMove(d, true);
      }
      return;
    }
    const k = e.key.toLowerCase();
    if (e.key === " " || k === "j" || e.key === "Enter") {
      if ((e.key === " " || e.key === "Enter") && target?.closest("button,a")) return;
      e.preventDefault();
      this.smartAttack();
    } else if (k === "f" || k === "k") {
      e.preventDefault();
      this.attack(ACT_BOW);
    } else if (k === "e" || k === "q" || k === "l") {
      e.preventDefault();
      this.usePower();
    } else if (k === "h" || e.key === "?") {
      e.preventDefault();
      this.toggleHelp();
    } else if (e.key === "Escape") {
      this.hud.querySelector(".help")?.remove();
    } else if (k === "m") {
      e.preventDefault();
      this.toggleMute();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    const d = this.keyDir(e.key);
    if (d >= 0) this.held = this.held.filter((x) => x !== d);
  };

  private toggleMute() {
    const muted = sfx.toggle();
    if (muted) sfx.ambience(false);
    else sfx.ambience(true);
    h(this.hud, "[data-mute]").textContent = muted ? "🔇" : "🔊";
    h(this.hud, "[data-mute]").setAttribute("aria-pressed", String(muted));
    this.o.onSoundSync?.();
  }

  private bindInput() {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    this.hud.querySelectorAll<HTMLButtonElement>("[data-pad]").forEach((b) => {
      const d = Number(b.dataset.pad);
      const down = (e: Event) => {
        e.preventDefault();
        sfx.unlock();
        this.pathTarget = null;
        if (!this.held.includes(d)) {
          this.held.unshift(d);
          this.tryMove(d, true);
        }
      };
      const up = (e: Event) => {
        e.preventDefault();
        this.held = this.held.filter((x) => x !== d);
      };
      b.addEventListener("pointerdown", down);
      b.addEventListener("pointerup", up);
      b.addEventListener("pointerleave", up);
      b.addEventListener("pointercancel", up);
    });
    this.hud.querySelector("[data-act-sword]")?.addEventListener("click", () => this.smartAttack());
    this.hud.querySelector("[data-act-bow]")?.addEventListener("click", () => this.attack(ACT_BOW));
    this.hud.querySelector("[data-act-power]")?.addEventListener("click", () => this.usePower());
    this.hud.querySelector("[data-slot='0']")?.addEventListener("click", () => this.smartAttack());
    this.hud.querySelector("[data-slot='1']")?.addEventListener("click", () => this.attack(ACT_BOW));
    this.hud.querySelector("[data-slot='2']")?.addEventListener("click", () => this.usePower());
  }

  private canAct(): boolean {
    return !!this.me && this.alive && this.arena?.status === STATUS_LIVE && !this.ended;
  }

  private send(action: number, dir: number) {
    this.lastSentAt = this.o.engine.nowMs();
    return this.o.engine.act(this.o.slot, action, dir);
  }

  private enemyAt(x: number, y: number): boolean {
    const v = this.vision;
    if (!v) return false;
    return v.seen.slice(0, v.seenCount).some((s) => s[1] === x && s[2] === y);
  }

  private tryMove(d: number, tap = false) {
    if (!this.canAct()) return;
    const now = this.o.engine.nowMs();
    if (now - this.lastMoveAt < (tap ? 60 : MOVE_EVERY_MS)) return;
    this.lastMoveAt = now;
    this.facing = d;
    const mapIdx = this.arena?.mapId ?? 0;
    const nx = this.pred.x + DX[d];
    const ny = this.pred.y + DY[d];
    const moved = walkable(nx, ny, mapIdx) && !this.enemyAt(nx, ny);
    this.send(ACT_MOVE, d);
    if (moved && this.vision) {
      this.pred.set(this.vision.me[0], this.vision.me[1]);
      sfx.step();
      this.o.scene.dust(this.pred.x, this.pred.y);
      if (++this.stepsTaken === 5 && this.coachId === "move") this.coachDone();
    }
    if (this.me) {
      this.me.target.copy(this.pred);
      this.me.facing = this.facing;
      this.o.scene.setViewer(Math.round(this.pred.x), Math.round(this.pred.y), this.alive);
    }
  }

  /** SPACE: hit whoever is in melee reach, else shoot whoever is lined up, else swing ahead. */
  private smartAttack() {
    const v = this.vision;
    if (!v || !this.canAct()) return;
    const mapIdx = this.arena?.mapId ?? 0;
    const enemies = v.seen.slice(0, v.seenCount);
    const { x, y } = this.pred;
    const reach = WEAPON_INFO[v.me[4]]?.reach ?? 1;
    for (let r = 1; r <= reach; r++) {
      for (let d = 0; d < 4; d++) {
        if (
          enemies.some((e) => e[1] === x + DX[d] * r && e[2] === y + DY[d] * r) &&
          (r === 1 || tileAt(x + DX[d], y + DY[d], mapIdx) !== 1)
        ) {
          this.facing = d;
          this.attack(ACT_SWORD);
          return;
        }
      }
    }
    if (v.me[5] > 0) {
      for (const e of enemies) {
        if (e[1] !== x && e[2] !== y) continue;
        const d = e[1] === x ? (e[2] < y ? 0 : 2) : e[1] > x ? 1 : 3;
        if (this.clearShot(x, y, d, e[1], e[2])) {
          this.facing = d;
          this.attack(ACT_BOW);
          return;
        }
      }
    }
    this.attack(ACT_SWORD);
  }

  private usePower() {
    const v = this.vision;
    if (!v || !this.canAct()) return;
    const p = v.me[7];
    if (!p) {
      this.chat("<span class='muted'>No power yet. Chests can hold an Ender Pearl, Cloak or Flare.</span>");
      return;
    }
    const oldX = this.pred.x;
    const oldY = this.pred.y;
    const res = this.send(ACT_POWER, this.facing);
    if (!res.ok) return;
    if (p === 7) {
      const nx = this.vision?.me[0] ?? oldX;
      const ny = this.vision?.me[1] ?? oldY;
      this.o.scene.burst(oldX, 0.6, oldY, 0x5fe0c8, 14);
      this.o.scene.burst(nx, 0.6, ny, 0x5fe0c8, 14);
      this.pred.set(nx, ny);
      this.me?.place(nx, ny, this.facing);
      sfx.bow();
    } else {
      this.o.scene.burst(oldX, 1, oldY, p === 8 ? 0x9a60ff : 0xffd84a, 20);
      sfx.chest();
    }
    this.flashSlot(2, 600);
  }

  private clearShot(x: number, y: number, d: number, tx: number, ty: number): boolean {
    const mapIdx = this.arena?.mapId ?? 0;
    for (let i = 0; i < 7; i++) {
      x += DX[d];
      y += DY[d];
      if (tileAt(x, y, mapIdx) === 1) return false;
      if (x === tx && y === ty) return true;
    }
    return false;
  }

  private attack(kind: number) {
    if (!this.canAct()) return;
    const now = this.o.engine.nowMs();
    const mapIdx = this.arena?.mapId ?? 0;
    if (kind === ACT_SWORD) {
      const swing = SWING_MS[this.vision?.me[4] ?? 1] ?? 230;
      if (now - this.lastSwordAt < swing) return;
      const res = this.send(ACT_SWORD, this.facing);
      if (!res.ok) return;
      this.lastSwordAt = now;
      this.me!.facing = this.facing;
      this.me!.swing();
      sfx.swing();
      this.flashSlot(0, swing);
    } else {
      const arrows = this.vision?.me[5] ?? 0;
      if (arrows <= 0) {
        this.chat("<span class='muted'>Out of arrows — find a chest.</span>");
        return;
      }
      if (now - this.lastBowAt < BOW_EVERY_MS) return;
      const sx = this.pred.x;
      const sy = this.pred.y;
      let ex = sx;
      let ey = sy;
      for (let i = 0; i < 7; i++) {
        const nx = ex + DX[this.facing];
        const ny = ey + DY[this.facing];
        if (tileAt(nx, ny, mapIdx) === 1) break;
        ex = nx;
        ey = ny;
        if (this.enemyAt(ex, ey)) break;
      }
      const res = this.send(ACT_BOW, this.facing);
      if (!res.ok) return;
      this.lastBowAt = now;
      this.me!.facing = this.facing;
      this.me!.shoot();
      sfx.bow();
      this.flashSlot(1, BOW_EVERY_MS);
      this.o.scene.arrow(sx, sy, ex, ey);
    }
  }

  private flashSlot(i: number, ms: number) {
    const el = h(this.hud, `[data-slot='${i}']`);
    if (!el) return;
    el.classList.add("cool");
    this.defer(() => el.classList.remove("cool"), ms);
  }

  private frame(dt: number) {
    if (this.disposed) return;
    if (this.held.length) this.tryMove(this.held[0]);
    else if (this.pathTarget) this.followPath();
    this.senses();

    if (this.me && this.alive && this.vision) {
      const v = this.vision;
      this.me.setGhost(v.me[8] > 0);
      const day = this.arena?.mode === MODE_DAY;
      this.o.scene.viewR2 = v.me[9] > 0 ? (day ? DAY_FLARE_R2 : FLARE_R2) : day ? DAY_R2 : VISION_R2;
      this.me.target.copy(this.pred);
      this.me.facing = this.facing;
      this.o.scene.setTorch(this.me.pos.x, this.me.pos.y, true);
      this.o.scene.setViewer(Math.round(this.pred.x), Math.round(this.pred.y), true);
    } else if (this.watching) {
      const c = this.followSlot >= 0 ? this.o.scene.characters.get(300 + this.followSlot) : null;
      this.o.scene.follow = c ? c.pos : null;
      this.o.scene.cameraMode = c ? "game" : "overview";
    } else if (!this.revealed) {
      this.o.scene.setTorch(0, 0, false);
      this.o.scene.setViewer(-100, -100, false);
    }

    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      this.o.scene.shakeCamera(
        (Math.random() - 0.5) * this.shake * 0.6,
        (Math.random() - 0.5) * this.shake * 0.6,
      );
    }

    const now = performance.now();
    for (const [slot, g] of this.ghosts) {
      const age = (now - g.born) / 1000;
      (g.sprite.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - age / 5);
      g.sprite.position.y = 0.9 + Math.sin(age * 3) * 0.05;
      if (age > 5) {
        g.sprite.removeFromParent();
        this.ghosts.delete(slot);
      }
    }
    for (const [slot, until] of this.dyingUntil) {
      if (now > until) {
        this.o.scene.characters.get(slot)?.dispose();
        if (slot !== this.o.slot) this.o.scene.characters.delete(slot);
        this.dyingUntil.delete(slot);
      }
    }
  }

  private followPath() {
    const t = this.pathTarget!;
    const v = this.vision;
    const { x, y } = this.pred;
    const enemyThere = !!v && v.seen.slice(0, v.seenCount).some((e) => e[1] === t.x && e[2] === t.y);
    const dist = Math.abs(t.x - x) + Math.abs(t.y - y);
    if (dist === 0 || (enemyThere && dist === 1)) {
      if (enemyThere) this.smartAttack();
      this.pathTarget = null;
      return;
    }
    if (this.o.engine.nowMs() - this.lastMoveAt < MOVE_EVERY_MS) return;
    const d = firstStepToward(
      x,
      y,
      (a, b) => (enemyThere ? Math.abs(a - t.x) + Math.abs(b - t.y) === 1 : a === t.x && b === t.y),
      (a, b) => this.enemyAt(a, b),
      this.arena?.mapId ?? 0,
    );
    if (d < 0) {
      this.pathTarget = null;
      return;
    }
    this.tryMove(d);
  }

  private senses() {
    const v = this.vision;
    const a = this.arena;
    const { scene } = this.o;
    if (!v || !a || !this.alive || a.status !== STATUS_LIVE) {
      scene.setHeard(0, 0, 0);
      scene.setGuide(0, 0, null);
      return;
    }
    const me = this.me?.pos ?? this.pred;
    scene.setHeard(me.x, me.y, v.heard);
    const now = performance.now();
    if (v.heard && now - this.lastHeardSfx > 1300) {
      this.lastHeardSfx = now;
      const ks = [0, 1, 2, 3, 4, 5, 6, 7].filter((k) => (v.heard >> k) & 1);
      const k = ks[Math.floor(Math.random() * ks.length)];
      sfx.heard(Math.sin((k * Math.PI) / 4));
    }
    const hp = v.me[2];
    if (hp > 0 && hp <= 6 && now - this.lastHeartbeat > (hp <= 3 ? 650 : 950)) {
      this.lastHeartbeat = now;
      sfx.heartbeat();
      const vig = h(this.hud, ".vignette");
      vig.style.opacity = "0.55";
      this.defer(() => (vig.style.opacity = "0"), 220);
    }
    const elapsed = this.o.engine.nowSecs() - a.startTs;
    const nextZone = elapsed < ZONE_GRACE_SECS - 8 ? a.zone : Math.max(ZONE_MIN, a.zone - 1);
    const [mx, my] = [Math.round(this.pred.x), Math.round(this.pred.y)];
    const danger = !inZone(a.zone, mx, my) || !inZone(nextZone, mx, my);
    scene.setGuide(me.x, me.y, danger ? { x: 11.5, y: 11.5 } : null);
    if (danger) {
      this.coach(
        "border",
        `🧭 The border is coming for you. Follow the <b style="color:#8fd8ff">blue arrow</b> to the safe zone.`,
        6000,
      );
    }
    const untilShrink =
      elapsed < ZONE_GRACE_SECS
        ? ZONE_GRACE_SECS - elapsed
        : ZONE_SHRINK_SECS - ((elapsed - ZONE_GRACE_SECS) % ZONE_SHRINK_SECS);
    const sec = Math.ceil(untilShrink);
    if (a.zone > ZONE_MIN && sec <= 3 && sec !== this.lastBeep) {
      this.lastBeep = sec;
      sfx.beep(sec === 1);
    }
    if (sec > 3) this.lastBeep = -1;
  }

  private coach(id: string, html: string, autoHideMs: number) {
    if (this.coachId || coachSeen(id) >= 2) return;
    coachMark(id);
    this.coachId = id;
    const el = h(this.hud, "[data-coach]");
    el.innerHTML = html;
    el.classList.add("on");
    clearTimeout(this.coachTimer);
    if (autoHideMs) this.coachTimer = setTimeout(() => !this.disposed && this.coachDone(), autoHideMs);
  }

  private coachDone() {
    this.coachId = null;
    this.hud?.querySelector("[data-coach]")?.classList.remove("on");
  }

  private toggleHelp() {
    const existing = this.hud.querySelector(".help");
    if (existing) {
      existing.remove();
      return;
    }
    const el = document.createElement("div");
    el.className = "help panel";
    el.innerHTML = `
      <div class="label">Offline Practice · How to play · press ${key("H")} to close</div>
      <div class="help-grid">
        <div>${key("W")}${key("A")}${key("S")}${key("D")} / arrows</div><div>Move · or <b>click the ground</b></div>
        <div>${key("SPACE")}</div><div>Attack: melee if in reach, bow if lined up</div>
        <div>${key("F")}</div><div>Shoot your bow straight ahead</div>
        <div>${key("E")}</div><div>Use power: Ender Pearl blink · Cloak invisibility · Flare far sight</div>
        <div>${key("M")}</div><div>Mute / unmute audio</div>
      </div>
      <ul>
        <li><b>Offline Practice</b> runs Nightfall's fog-of-war rules locally against bots on their own visibility views (does not execute live FHE).</li>
        <li>You only see what your <b>torch</b> lights. Walls and <b>tall grass</b> block sight; tall grass hides you beyond 1 tile.</li>
        <li><b style="color:#ff6060">Red arcs</b> = footsteps you can hear within 8 tiles without seeing the rival's tile.</li>
        <li><b>Chests</b> hold Diamond Sword (6), <b>Battle Axe</b> (9, slow), <b>War Hammer</b> (5, 2-tile knockback), <b>Spear</b> (5, reach 2), Golden Apples (+8 HP), Quivers (+4 arrows), and powers.</li>
        <li>After ${ZONE_GRACE_SECS}s the <b style="color:#8fd8ff">world border</b> shrinks every ${ZONE_SHRINK_SECS}s. Outside it, you burn (-2 HP / 2s).</li>
        <li>Last survivor wins.</li>
      </ul>
      <button type="button" class="btn small" data-close>Got it</button>`;
    this.hud.appendChild(el);
    h(el, "[data-close]").addEventListener("click", () => el.remove());
  }

  // ───────────── minimap ─────────────

  private drawMinimap() {
    const c = this.minimap;
    const a = this.arena;
    if (!c || !a) return;
    const S = 5;
    const rows = MAPS[a.mapId]?.rows ?? MAPS[0].rows;
    if (!this.minimapBase) {
      const base = document.createElement("canvas");
      base.width = base.height = MAP_W * S;
      const b = base.getContext("2d")!;
      const th = THEMES[a.mapId % THEMES.length];
      rows.forEach((row, y) =>
        [...row].forEach((ch, x) => {
          b.fillStyle =
            ch === "T" ? th.leaves : ch === "#" ? th.wall : ch === "~" ? th.liquid : ch === '"' ? th.plant : th.top;
          if (ch === "." || ch === "S" || ch === "C") b.globalAlpha = 0.45;
          b.fillRect(x * S, y * S, S, S);
          b.globalAlpha = 1;
        }),
      );
      this.minimapBase = base;
    }
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(this.minimapBase, 0, 0);

    const lo = (11.5 - a.zone + 0.5) * S;
    const size = a.zone * 2 * S;
    ctx.strokeStyle = "#8fd8ff";
    ctx.lineWidth = 2;
    ctx.strokeRect(lo, lo, size, size);
    ctx.fillStyle = "rgba(60,120,255,0.18)";
    ctx.fillRect(0, 0, c.width, lo);
    ctx.fillRect(0, lo + size, c.width, c.height);
    ctx.fillRect(0, lo, lo, size);
    ctx.fillRect(lo + size, lo, c.width, size);

    const now = performance.now();
    for (const [, p] of this.lastSeenAt) {
      const age = (now - p.t) / 6000;
      if (age > 1) continue;
      ctx.fillStyle = `rgba(255,70,70,${1 - age})`;
      ctx.fillRect(p.x * S - 1, p.y * S - 1, S + 2, S + 2);
    }
    if (this.vision?.me[6]) {
      ctx.fillStyle = "#ffe040";
      ctx.fillRect(this.pred.x * S - 1, this.pred.y * S - 1, S + 2, S + 2);
    }
  }

  // ───────────── spectating (delayed broadcast) ─────────────

  private startWatching() {
    if (this.watching) return;
    this.watching = true;
    const { scene, engine } = this.o;
    scene.clearFog();
    scene.setTorch(0, 0, false);
    scene.spectatorLight();
    for (const [slot, c] of [...scene.characters]) {
      if (slot < 100 && slot !== this.o.slot) {
        c.dispose();
        scene.characters.delete(slot);
      }
    }
    if (this.me && !this.alive) {
      this.me.dispose();
      scene.characters.delete(this.o.slot);
      this.me = null;
    }
    this.hud.querySelector<HTMLElement>(".bottom")?.style.setProperty("display", "none");
    this.hud.querySelector<HTMLElement>(".touch")?.style.setProperty("display", "none");
    const bar = document.createElement("div");
    bar.className = "spectate-bar panel";
    bar.innerHTML = `<div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:6px">
        <span><span class="live-dot"></span><b>SPECTATING</b> <span class="muted" data-delay>· delayed feed…</span></span>
        <span class="muted hide-touch">${key("←")}${key("→")} follow player · ${key("0")} overview</span>
      </div>
      <div class="spec-players" data-players></div>`;
    this.hud.appendChild(bar);
    bar.querySelector("[data-players]")!.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-follow]");
      if (b) this.followSlot = Number(b.dataset.follow);
    });
    window.addEventListener("keydown", this.onWatchKey);
    this.onBroadcast(engine.getBroadcast());
  }

  private onWatchKey = (e: KeyboardEvent) => {
    const a = this.arena;
    if (!a || !this.watching) return;
    const alive = Array.from({ length: a.playerCount }, (_, i) => i).filter((i) => (this.broadcast?.hp[i] ?? 0) > 0);
    if (e.key === "0") this.followSlot = -1;
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      if (!alive.length) return;
      const idx = alive.indexOf(this.followSlot);
      const step = e.key === "ArrowRight" ? 1 : -1;
      this.followSlot = alive[(idx + step + alive.length) % alive.length];
    } else if (/^[1-6]$/.test(e.key)) {
      this.followSlot = Number(e.key) - 1;
    }
  };

  private onBroadcast(b: Broadcast) {
    const a = this.arena;
    if (!a || this.revealed) return;
    this.broadcast = b;
    const { scene } = this.o;
    const ts = b.snapshotTs;
    const delayEl = this.hud.querySelector<HTMLElement>("[data-delay]");
    if (delayEl && !this.ended) {
      delayEl.textContent = ts
        ? `· ${Math.max(0, this.o.engine.nowSecs() - ts)}s delay`
        : "· broadcast starts after first border ticks";
    }
    if (!ts) return;
    for (let i = 0; i < a.playerCount; i++) {
      const key = 300 + i;
      let c = scene.characters.get(key);
      const hp = b.hp[i];
      if (!c && hp > 0) {
        c = new Character(a.skins[i], this.name(i), this.skinColor(i));
        c.setRing(0x8fd8ff);
        c.setTagScale(1.6);
        c.place(b.x[i], b.y[i], b.facing[i]);
        scene.scene.add(c.root);
        scene.characters.set(key, c);
      }
      if (!c) continue;
      if (hp === 0 && !c.dead) {
        c.die();
        scene.burst(c.pos.x, 0.6, c.pos.y, 0xffffff, 14);
        continue;
      }
      c.target.set(b.x[i], b.y[i]);
      c.facing = b.facing[i];
    }
    if (this.followSlot >= 0 && b.hp[this.followSlot] === 0) this.followSlot = -1;
    const list = this.hud.querySelector("[data-players]");
    if (list) {
      list.innerHTML = Array.from({ length: a.playerCount }, (_, i) => {
        const hp = b.hp[i];
        return `<button type="button" class="spec-p ${this.followSlot === i ? "on" : ""} ${hp ? "" : "dead"}" data-follow="${i}">
          <b style="color:${this.skinColor(i)}">${esc(this.name(i))}</b>
          <span class="spec-hp"><span style="width:${(hp / MAX_HP) * 100}%"></span></span>
          <span class="muted">${a.kills[i]}⚔</span></button>`;
      }).join("");
    }
  }

  // ───────────── HUD ─────────────

  private buildHud() {
    const mapName = MAPS[this.o.engine.getArena().mapId]?.name ?? "Moonlit Woods";
    const el = document.createElement("div");
    el.className = "hud";
    el.innerHTML = `
      <div class="vignette"></div>
      <div class="hit-arrow"></div>
      <div class="top-left">
        <div class="pill" data-mode-pill><b>Offline Practice</b> · <span id="practice-map-badge">${esc(mapName)}</span></div>
        <div class="pill" data-alive>waiting</div>
        <div class="pill" data-kills><b>0</b> kills</div>
        <div class="pill border-warn" data-zone>Border: —</div>
        <div class="pill muted" data-xy style="font-size:11px">XY —</div>
      </div>
      <div class="top-right">
        <div class="row">
          <button type="button" class="btn small" data-help aria-label="How to play" title="How to play (H)">?</button>
          <button type="button" class="btn small" data-mute aria-label="Toggle audio" aria-pressed="${sfx.muted}" title="Mute (M)">${sfx.muted ? "🔇" : "🔊"}</button>
          <button type="button" id="practice-back-btn" class="btn small" data-leave aria-label="Return to title screen" title="Return to title screen">Title ✕</button>
        </div>
        <canvas class="minimap" data-minimap width="120" height="120" aria-label="Arena minimap"></canvas>
        <div class="pill muted" data-net style="font-size:11px">Offline Practice · local fog</div>
        <div class="feed" data-feed></div>
      </div>
      <div class="chat" data-chat></div>
      <div class="center-banner" data-banner></div>
      <div class="coach" data-coach></div>
      <div class="bottom">
        <div class="keys hide-touch">${key("WASD")} move · ${key("SPACE")} attack · release keys to wait · ${key("F")} bow · ${key("E")} power · ${key("H")} help</div>
        <div class="hearts" data-hearts></div>
        <div class="hotbar" role="group" aria-label="Equipment hotbar">
          <button type="button" class="slot" data-slot="0" aria-label="Melee weapon (Space)"><span class="key">␣</span><img data-sword-icon src="${ICONS.woodSword()}" alt="sword"/></button>
          <button type="button" class="slot" data-slot="1" aria-label="Shoot bow (F)"><span class="key">F</span><img src="${ICONS.bow()}" alt="bow"/><span class="count" data-arrows>0</span></button>
          <button type="button" class="slot" data-slot="2" aria-label="Use power (E)"><span class="key">E</span><img data-power-icon alt="" style="visibility:hidden"/><span class="count" data-power-timer></span></button>
        </div>
      </div>
      <div class="touch" role="group" aria-label="Touch controls">
        <div class="pad">
          <span></span><button type="button" data-pad="0" aria-label="Move North">▲</button><span></span>
          <button type="button" data-pad="3" aria-label="Move West">◀</button><span></span><button type="button" data-pad="1" aria-label="Move East">▶</button>
          <span></span><button type="button" data-pad="2" aria-label="Move South">▼</button><span></span>
        </div>
        <div class="acts">
          <button type="button" data-act-power aria-label="Use Power">POWER</button>
          <button type="button" data-act-bow aria-label="Shoot Bow">BOW</button>
          <button type="button" data-act-sword aria-label="Attack">ATTACK</button>
        </div>
      </div>`;
    this.o.ui.appendChild(el);
    this.hud = el;
    h(el, "[data-help]").addEventListener("click", () => this.toggleHelp());
    this.minimap = h<HTMLCanvasElement>(el, "[data-minimap]");
    h(el, "[data-mute]").addEventListener("click", () => this.toggleMute());
    h(el, "[data-leave]").addEventListener("click", () => this.o.onExit());
    this.renderStats();
  }

  private renderStats() {
    const v = this.vision;
    const hp = v?.me[2] ?? MAX_HP;
    const hearts = h(this.hud, "[data-hearts]");
    const icons: string[] = [];
    for (let i = 0; i < MAX_HP / 2; i++) {
      const left = hp - i * 2;
      icons.push(`<img src="${ICONS.heart(left >= 2 ? "full" : left === 1 ? "half" : "empty")}" alt=""/>`);
    }
    hearts.innerHTML = icons.join("");
    hearts.classList.toggle("low", hp > 0 && hp <= 6);
    h<HTMLImageElement>(this.hud, "[data-sword-icon]").src = weaponIcon(v?.me[4] ?? 1)();
    const pi = h<HTMLImageElement>(this.hud, "[data-power-icon]");
    const pIcon = v?.me[7] ? powerIcon(v.me[7]) : undefined;
    pi.style.visibility = pIcon ? "visible" : "hidden";
    if (pIcon) pi.src = pIcon();
    const active = v ? Math.max(v.me[8], v.me[9]) : 0;
    h(this.hud, "[data-power-timer]").textContent = active ? `${active}s` : "";
    h(this.hud, "[data-arrows]").textContent = String(v?.me[5] ?? 0);
    if (v) {
      h(this.hud, "[data-xy]").textContent = `XY ${v.me[0]}, ${v.me[1]} · seen ${v.seenCount}`;
    }
  }

  private renderZoneTimer() {
    const a = this.arena;
    const el = h(this.hud, "[data-zone]");
    if (!a || !el) return;
    if (a.status !== STATUS_LIVE) {
      if (a.status >= STATUS_ENDED) el.style.display = "none";
      return;
    }
    const now = this.o.engine.nowSecs();
    const elapsed = Math.max(0, now - a.startTs);
    let label: string;
    let urgent = false;
    if (elapsed < SPAWN_SAFE_SECS) {
      label = `🛡 Spawn protection <b>${Math.ceil(SPAWN_SAFE_SECS - elapsed)}s</b>`;
    } else if (elapsed < ZONE_GRACE_SECS) {
      const s = Math.ceil(ZONE_GRACE_SECS - elapsed);
      label = `Border moves in <b>${s}s</b>`;
      urgent = s <= 5;
    } else if (a.zone > ZONE_MIN) {
      const into = (elapsed - ZONE_GRACE_SECS) % ZONE_SHRINK_SECS;
      label = `Border shrinks in <b>${Math.ceil(ZONE_SHRINK_SECS - into)}s</b>`;
      urgent = true;
    } else {
      label = `<b>Final circle</b>`;
    }
    const me = this.vision?.me;
    if (me && me[6] && !this.spectator && !inZone(a.zone, me[0], me[1])) {
      label = `<b>OUTSIDE THE BORDER</b> — move!`;
      urgent = true;
    }
    el.innerHTML = label;
    el.classList.toggle("urgent", urgent);
  }

  private chat(html: string) {
    const box = h(this.hud, "[data-chat]");
    if (!box) return;
    const line = document.createElement("div");
    line.innerHTML = html;
    box.appendChild(line);
    while (box.children.length > 6) box.firstElementChild?.remove();
    this.defer(() => (line.style.opacity = "0"), 7000);
    this.defer(() => line.remove(), 8200);
  }

  private feed(html: string) {
    const box = h(this.hud, "[data-feed]");
    if (!box) return;
    const line = document.createElement("div");
    line.innerHTML = html;
    box.prepend(line);
    while (box.children.length > 5) box.lastElementChild?.remove();
    this.chat(html);
  }

  private banner(title: string, sub: string, ms: number) {
    const el = h(this.hud, "[data-banner]");
    if (!el) return;
    el.innerHTML = `<h2>${title}</h2><p>${sub}</p>`;
    el.style.opacity = "1";
    this.defer(() => (el.style.opacity = "0"), ms);
  }

  // ───────────── death & endgame ─────────────

  private showDead() {
    if (this.ended || this.hud.querySelector(".dead-screen")) return;
    const el = document.createElement("div");
    el.className = "dead-screen";
    const place = this.aliveAtDeath || (this.arena ? this.arena.playerCount : 0);
    el.innerHTML = `<h2>You died!</h2>
      <p>You placed <b style="color:#ffcf40">#${place}</b> of ${this.arena?.playerCount ?? "?"} · ${this.arena?.kills[this.o.slot] ?? 0} kills</p>
      <p class="muted">Dead players see nothing until the match ends.</p>
      <div class="row" style="flex-wrap:wrap;justify-content:center">
        <button type="button" class="btn primary" data-again>▶ Play again</button>
        <button type="button" class="btn" data-spec>Spectate</button>
        <button type="button" class="btn" data-menu>Title screen</button>
      </div>`;
    this.hud.appendChild(el);
    el.querySelector("[data-again]")?.addEventListener("click", () => this.o.onPlayAgain());
    h(el, "[data-spec]").addEventListener("click", () => {
      el.remove();
      this.startWatching();
    });
    h(el, "[data-menu]").addEventListener("click", () => this.o.onExit());
  }

  private showEnd() {
    const a = this.arena!;
    this.hud.querySelector(".dead-screen")?.remove();
    this.hud.querySelector<HTMLElement>(".bottom")?.style.setProperty("display", "none");
    this.hud.querySelector<HTMLElement>(".touch")?.style.setProperty("display", "none");
    this.coachDone();
    const won = a.winner === this.o.slot;
    if (won) sfx.win();
    const ranking = Array.from({ length: a.playerCount }, (_, i) => i).sort(
      (x, y) => (y === a.winner ? 1 : 0) - (x === a.winner ? 1 : 0) || a.kills[y] - a.kills[x],
    );
    const el = document.createElement("div");
    el.id = "practice-round-end";
    el.className = `dead-screen ${won ? "win" : ""}`;
    el.innerHTML = `
      <h2 id="practice-end-title">${won ? "You survived the night!" : a.winner === NONE ? "Nobody survived" : `${esc(this.name(a.winner))} survived the night`}</h2>
      <div class="panel" style="min-width:min(420px,92vw)">
        <div class="label">Offline Practice Results · ${esc(MAPS[a.mapId]?.name ?? "Arena")}</div>
        ${ranking
          .map((i) => {
            const label = this.name(i);
            const youTag = i === this.o.slot && label.toUpperCase() !== "YOU" ? " (you)" : "";
            return `<div class="res row" style="justify-content:space-between;padding:4px 0"><span style="color:${this.skinColor(i)}">${i === a.winner ? "👑 " : ""}${esc(label)}${youTag}</span><span>${a.kills[i]} kills</span></div>`;
          })
          .join("")}
      </div>
      <div class="row" style="flex-wrap:wrap;justify-content:center">
        <button type="button" class="btn primary" data-reveal>☀ Reveal arena</button>
        <button type="button" id="rematch-btn" class="btn primary" data-again>▶ Play again</button>
        <button type="button" id="switch-arena-btn" class="btn" data-menu>Title screen</button>
      </div>`;
    this.hud.appendChild(el);
    h(el, "[data-again]").addEventListener("click", () => this.o.onPlayAgain());
    h(el, "[data-menu]").addEventListener("click", () => this.o.onExit());
    h<HTMLButtonElement>(el, "[data-reveal]").addEventListener("click", (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      this.revealWorld();
      el.classList.add("collapsed");
    });
  }

  private revealWorld() {
    const a = this.arena!;
    const w = this.o.engine.revealWorld();
    const { scene } = this.o;
    this.revealed = true;
    scene.spectatorLight();
    for (const k of [...scene.characters.keys()]) {
      if (k >= 300) {
        scene.characters.get(k)!.dispose();
        scene.characters.delete(k);
      }
    }
    this.hud.querySelector(".spectate-bar")?.remove();
    scene.clearFog();
    scene.setTorch(0, 0, false);
    for (let s = 0; s < a.playerCount; s++) {
      let c = scene.characters.get(s);
      if (!c) {
        c = new Character(a.skins[s], this.name(s), s === a.winner ? "#ffcf40" : "#ffffff");
        scene.scene.add(c.root);
        scene.characters.set(s, c);
      }
      c.place(w.x[s], w.y[s], w.facing[s]);
      c.setWeapon(w.weapon[s]);
      if (!((a.alive >> s) & 1)) c.die();
    }
    scene.setChests(w.chests.filter((c) => !c[3]).map(([x, y, kind]) => ({ x, y, kind })));
    scene.follow = null;
    scene.cameraMode = "overview";
    for (const c of scene.characters.values()) c.setTagScale(2.2);
    this.chat("☀ Arena revealed. Every final position and unopened chest is now visible.");
  }
}
