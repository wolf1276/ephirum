import * as THREE from "three";
import { Character, SKINS } from "./character";
import { makeTexture, px } from "./textures";
import {
  DEFAULT_MAP_ID,
  getArenaMap,
  heroSpawnForMap,
  type ArenaMapDefinition,
  type ArenaMapId,
  type GridCoord,
  type VoxelKind,
} from "./maps";
import type { AuthorizedView } from "../lib/zama/view";

const MAX_SEATS = 6;
const VISIBILITY_RANGE = 2;
const MAX_PIXEL_RATIO = 2;
const FACING_CAMERA = 2;

const COLOR_RING_OWN = 0xffb347;
const COLOR_RING_OPPONENT = 0xe64848;

export interface ArenaViewOptions {
  mapId?: ArenaMapId;
  mode?: "tactical" | "hero";
  reducedMotion?: boolean;
  showObjective?: boolean;
}

export interface ArenaRenderHints {
  ownFacing?: number;
  ownSkin?: number;
  ownName?: string;
}

export interface ArenaRendererHandle {
  readonly mapId: ArenaMapId;
  readonly isFallback: boolean;
  setMap(mapId: ArenaMapId): void;
  setObjective(coord: GridCoord | null): void;
  render(view: AuthorizedView, hints?: ArenaRenderHints): void;
  clear(): void;
  dispose(): void;
}

function isGridCoord(value: number, size: number): boolean {
  return Number.isInteger(value) && value >= 0 && value < size;
}

function isSeat(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value < MAX_SEATS;
}

function getCappedPixelRatio(): number {
  const raw = typeof window !== "undefined" ? window.devicePixelRatio : 1;
  return Number.isFinite(raw) && raw > 0 ? Math.min(raw, MAX_PIXEL_RATIO) : 1;
}

function createCharacter(seat: number, isOwn: boolean, selectedSkin?: number, ownName = "YOU"): Character {
  const skin = selectedSkin ?? seat % MAX_SEATS;
  const label = isOwn ? ownName : `P${seat + 1}`;
  const tagColor = isOwn ? "#ffff80" : "#ff8a8a";
  const character = new Character(skin, label, tagColor);
  character.setRing(isOwn ? COLOR_RING_OWN : COLOR_RING_OPPONENT);
  return character;
}

function disposeCharacter(character: Character): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  character.root.traverse((obj) => {
    if (obj instanceof THREE.Sprite) {
      const material = obj.material;
      if (material.map) textures.add(material.map);
      materials.add(material);
      return;
    }
    if (obj instanceof THREE.Mesh) {
      geometries.add(obj.geometry);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const material of mats) {
        if (!("map" in material) || !material.map) materials.add(material);
      }
    }
  });

  character.place(0, 0, FACING_CAMERA);
  delete character.root.userData.character;
  character.dispose();

  for (const texture of textures) texture.dispose();
  for (const material of materials) material.dispose();
  for (const geometry of geometries) geometry.dispose();
}

function shadeHex(hex: string, amt: number): string {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, amt);
  return `#${c.getHexString()}`;
}

function voxelBlockTexture(map: ArenaMapDefinition, kind: VoxelKind): THREE.CanvasTexture {
  const p = map.palette;
  const key = `arena-${map.id}-${kind}`;
  const seedBase = map.id === "ember-quarry" ? 101 : 211;
  return makeTexture(
    key,
    (ctx, r, s) => {
      const base =
        kind === "rock"
          ? p.rockBase
          : kind === "rock-dark" || kind === "floor-trim"
            ? p.rockDark
            : kind === "rock-step"
              ? p.rockHi
              : kind === "timber"
                ? p.timberColor
                : kind === "bridge"
                  ? p.bridgeColor
                  : kind === "ice"
                    ? "#9edcff"
                    : p.accentColor;

      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const jitter = kind === "accent" ? 0.1 : 0.065;
          px(ctx, x, y, shadeHex(base, (r() - 0.5) * jitter * 2));
        }
      }

      if (kind === "rock" || kind === "rock-step" || kind === "rock-dark") {
        // Chunky stratified voxel rock mortar & bevel highlights.
        const dark = shadeHex(base, -0.14);
        const hi = shadeHex(base, 0.1);
        px(ctx, 0, 0, hi, s, 1);
        px(ctx, 0, s - 1, dark, s, 1);
        for (let row = 4; row < s; row += 5) {
          px(ctx, 0, row, dark, s, 1);
        }
        for (let i = 0; i < 6; i++) {
          px(ctx, Math.floor(r() * (s - 3)), Math.floor(r() * (s - 2)), hi, 3, 1);
        }
      } else if (kind === "timber") {
        const dark = shadeHex(base, -0.15);
        for (let x = 0; x < s; x += 4) px(ctx, x, 0, dark, 1, s);
        px(ctx, 0, 2, dark, s, 1);
        px(ctx, 0, s - 3, dark, s, 1);
      } else if (kind === "bridge") {
        const mortar = shadeHex(base, -0.18);
        const rim = shadeHex(base, 0.14);
        px(ctx, 0, 0, rim, s, 2);
        px(ctx, 0, 7, mortar, s, 1);
        px(ctx, 0, 14, mortar, s, 2);
        px(ctx, 7, 0, mortar, 1, 7);
        px(ctx, 3, 8, mortar, 1, 6);
        px(ctx, 11, 8, mortar, 1, 6);
      } else if (kind === "ice") {
        px(ctx, 1, 1, "#dff6ff", 5, 2);
        px(ctx, 9, 5, "#c5eeff", 5, 2);
        px(ctx, 3, 11, "#dff6ff", 6, 1);
      } else if (kind === "accent") {
        px(ctx, 3, 3, "#fff0c8", 4, 4);
        px(ctx, 9, 9, "#ffe09a", 3, 3);
      }
    },
    16,
    seedBase + kind.length * 13,
  );
}

export class ArenaView implements ArenaRendererHandle {
  private readonly container: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly mode: "tactical" | "hero";
  private readonly reducedMotion: boolean;
  private camera: THREE.OrthographicCamera | THREE.PerspectiveCamera;
  private readonly charactersGroup: THREE.Group;
  private readonly mapGroup: THREE.Group;
  private readonly tiles: THREE.InstancedMesh;
  private readonly arenaGeometries: THREE.BufferGeometry[] = [];
  private readonly arenaMaterials: THREE.Material[] = [];
  private readonly boardGeometries: THREE.BufferGeometry[] = [];
  private readonly boardMaterials: THREE.Material[] = [];

  private map: ArenaMapDefinition;
  private objectiveCoord: GridCoord | null = null;
  private boardObstacleMeshes = new Map<string, THREE.Object3D[]>();
  private torchLights: { light: THREE.PointLight; baseIntensity: number; phase: number }[] = [];
  private torchFlames: { mesh: THREE.Mesh; baseY: number; phase: number }[] = [];
  private objectiveBeacon: THREE.Group | null = null;
  private tileEven = new THREE.Color();
  private tileOdd = new THREE.Color();
  private tileSightEven = new THREE.Color();
  private tileSightOdd = new THREE.Color();
  private tileOwn = new THREE.Color();
  private tileObjective = new THREE.Color();

  private resizeObserver: ResizeObserver | null = null;
  private ownCharacter: Character | null = null;
  private ownName = "YOU";
  private readonly opponents = new Map<number, Character>();
  private width = 0;
  private height = 0;
  private pixelRatio = 0;
  private disposed = false;
  private rafId = 0;
  private animStart = 0;
  private readonly onVisibilityChange: () => void;

  readonly isFallback = false;

  constructor(container: HTMLElement, options: ArenaViewOptions = {}) {
    if (!container) {
      throw new Error("ArenaView requires a container element");
    }
    this.container = container;
    this.mode = options.mode ?? "tactical";
    this.reducedMotion = options.reducedMotion ?? false;
    this.map = getArenaMap(options.mapId ?? DEFAULT_MAP_ID);
    this.objectiveCoord = options.showObjective ? this.map.practiceEntry.objective : null;

    const canvas = document.createElement("canvas");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", `Ephirum ${this.map.gridSize} by ${this.map.gridSize} tactical arena view — ${this.map.name}`);
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    this.canvas = canvas;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: this.mode === "hero",
      });
    } catch (error) {
      throw new Error("Failed to create WebGL context for ArenaView", { cause: error });
    }
    if (!renderer.getContext()) {
      renderer.dispose();
      throw new Error("Failed to create WebGL context for ArenaView");
    }
    this.renderer = renderer;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = false;

    this.scene = new THREE.Scene();
    this.camera = this.createCameraForMode();

    this.mapGroup = new THREE.Group();
    this.scene.add(this.mapGroup);

    this.charactersGroup = new THREE.Group();
    this.scene.add(this.charactersGroup);

    this.onVisibilityChange = () => {
      if (this.disposed || this.mode !== "hero") return;
      if (document.hidden) {
        this.stopLoop();
      } else if (!this.reducedMotion) {
        this.startLoop();
      }
    };

    try {
      this.tiles = this.buildTileMesh();
      this.buildMapDiorama();
      this.resetTileColors();

      this.container.appendChild(this.canvas);
      this.resize(this.container.clientWidth, this.container.clientHeight);

      if (typeof ResizeObserver !== "undefined") {
        this.resizeObserver = new ResizeObserver((entries) => {
          if (this.disposed) return;
          const entry = entries[entries.length - 1];
          const nextWidth = entry ? entry.contentRect.width : this.container.clientWidth;
          const nextHeight = entry ? entry.contentRect.height : this.container.clientHeight;
          this.resize(nextWidth, nextHeight);
        });
        this.resizeObserver.observe(this.container);
      }

      if (this.mode === "hero") {
        document.addEventListener("visibilitychange", this.onVisibilityChange);
        if (!this.reducedMotion && !document.hidden) {
          this.startLoop();
        }
      }
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  get mapId(): ArenaMapId {
    return this.map.id;
  }

  setMap(mapId: ArenaMapId): void {
    if (this.disposed) return;
    const next = getArenaMap(mapId);
    if (next.id === this.map.id) return;
    this.map = next;
    if (this.objectiveCoord) {
      this.objectiveCoord = this.map.practiceEntry.objective;
    }
    this.canvas.setAttribute("aria-label", `Ephirum ${this.map.gridSize} by ${this.map.gridSize} tactical arena view — ${this.map.name}`);
    this.disposeMapDiorama();
    this.camera = this.createCameraForMode();
    this.buildMapDiorama();
    this.resetTileColors();
    const prevWidth = this.width;
    const prevHeight = this.height;
    this.width = 0;
    this.height = 0;
    this.resize(prevWidth || this.container.clientWidth, prevHeight || this.container.clientHeight);
  }

  setObjective(coord: GridCoord | null): void {
    if (this.disposed) return;
    this.objectiveCoord = coord;
    this.syncObjectiveBeacon();
    if (!this.ownCharacter) {
      this.resetTileColors();
    } else {
      this.highlightSightRange(Math.round(this.ownCharacter.pos.x), Math.round(this.ownCharacter.pos.y));
    }
    this.draw();
  }

  render(view: AuthorizedView, hints?: ArenaRenderHints): void {
    if (this.disposed) return;

    if (
      !isSeat(view.seat) ||
      !isGridCoord(view.own.x, this.map.gridSize) ||
      !isGridCoord(view.own.y, this.map.gridSize) ||
      !Number.isInteger(view.own.hp) ||
      view.own.hp < 0 ||
      view.own.hp > 3 ||
      typeof view.round !== "bigint" ||
      view.round < 1n ||
      view.opponents.length !== 5
    ) {
      this.clear();
      throw new Error("Invalid authorized view");
    }

    const nextVisible = new Map<number, { x: number; y: number }>();
    const seats = new Set<number>();
    for (const opponent of view.opponents) {
      if (!isSeat(opponent.seat) || opponent.seat === view.seat || seats.has(opponent.seat)) {
        this.clear();
        throw new Error("Invalid opponent seat in authorized view");
      }
      seats.add(opponent.seat);
      if (!opponent.visible) continue;
      if (
        !isSeat(opponent.seat) ||
        opponent.seat === view.seat ||
        !isGridCoord(opponent.x, this.map.gridSize) ||
        !isGridCoord(opponent.y, this.map.gridSize) ||
        view.own.hp === 0 ||
        Math.abs(opponent.x - view.own.x) + Math.abs(opponent.y - view.own.y) > VISIBILITY_RANGE
      ) {
        this.clear();
        throw new Error("Invalid visible opponent in authorized view");
      }
      nextVisible.set(opponent.seat, { x: opponent.x, y: opponent.y });
    }

    // Track occupied tiles so Sepolia open-grid snapshots never clip into obstacle props.
    const occupied = new Set<string>();

    if (view.own.hp === 0) {
      if (this.ownCharacter) {
        disposeCharacter(this.ownCharacter);
        this.ownCharacter = null;
      }
      this.resetTileColors();
    } else {
      const ownSkin = hints?.ownSkin !== undefined && Number.isInteger(hints.ownSkin) && hints.ownSkin >= 0 && hints.ownSkin < SKINS.length ? hints.ownSkin : view.seat % MAX_SEATS;
      const ownName = hints?.ownName?.trim().slice(0, 24) || "YOU";
      this.canvas.dataset.name = ownName;
      this.canvas.dataset.skin = String(ownSkin);
      if (this.ownCharacter && (this.ownCharacter.skin !== ownSkin || this.ownName !== ownName)) {
        disposeCharacter(this.ownCharacter);
        this.ownCharacter = null;
      }
      if (!this.ownCharacter) {
        this.ownCharacter = createCharacter(view.seat, true, ownSkin, ownName);
        this.ownName = ownName;
        this.charactersGroup.add(this.ownCharacter.root);
      }
      const facing =
        hints?.ownFacing !== undefined && Number.isInteger(hints.ownFacing)
          ? hints.ownFacing
          : FACING_CAMERA;
      const spawn = this.mode === "hero" ? heroSpawnForMap(this.map) : view.own;
      this.ownCharacter.place(spawn.x, spawn.y, facing);
      this.ownCharacter.root.scale.setScalar(1);
      if (this.mode === "hero") this.camera.lookAt(spawn.x, 0.8, spawn.y);
      this.canvas.dataset.avatarX = String(spawn.x);
      this.canvas.dataset.avatarY = String(spawn.y);
      occupied.add(`${view.own.x},${view.own.y}`);
      this.highlightSightRange(view.own.x, view.own.y);
    }

    for (const [seat, character] of this.opponents) {
      if (!nextVisible.has(seat)) {
        disposeCharacter(character);
        this.opponents.delete(seat);
      }
    }

    for (const [seat, pos] of nextVisible) {
      let character = this.opponents.get(seat);
      if (!character) {
        character = createCharacter(seat, false);
        this.charactersGroup.add(character.root);
        this.opponents.set(seat, character);
      }
      character.place(pos.x, pos.y, FACING_CAMERA);
      occupied.add(`${pos.x},${pos.y}`);
    }

    for (const [key, objects] of this.boardObstacleMeshes) {
      const show = !occupied.has(key);
      for (const obj of objects) obj.visible = show;
    }

    this.draw();
  }

  clear(): void {
    if (this.disposed) return;
    this.disposeAllCharacters();
    for (const objects of this.boardObstacleMeshes.values()) {
      for (const obj of objects) obj.visible = true;
    }
    this.resetTileColors();
    this.draw();
  }

  captureDataUrl(): string {
    if (this.disposed) return "";
    this.draw();
    return this.canvas.toDataURL("image/png");
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopLoop();
    document.removeEventListener("visibilitychange", this.onVisibilityChange);

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    this.disposeAllCharacters();
    this.disposeMapDiorama();

    if (this.tiles) {
      this.tiles.dispose();
    }
    for (const material of this.boardMaterials) material.dispose();
    for (const geometry of this.boardGeometries) geometry.dispose();
    this.boardMaterials.length = 0;
    this.boardGeometries.length = 0;
    this.scene.clear();

    const gl = this.renderer.getContext();
    if (gl && !gl.isContextLost()) {
      this.renderer.clear();
    }
    this.renderer.dispose();
    this.canvas.remove();
  }

  private createCameraForMode(): THREE.OrthographicCamera | THREE.PerspectiveCamera {
    if (this.mode === "hero") {
      const spec = this.map.previewCamera;
      const cam = new THREE.PerspectiveCamera(spec.fov, 16 / 9, 0.2, 80);
      cam.position.set(spec.position[0], spec.position[1], spec.position[2]);
      cam.lookAt(spec.target[0], spec.target[1], spec.target[2]);
      return cam;
    }
    const spec = this.map.matchCamera;
    const cam = new THREE.OrthographicCamera(
      -spec.halfExtent,
      spec.halfExtent,
      spec.halfExtent,
      -spec.halfExtent,
      0.1,
      60,
    );
    cam.position.set(spec.position[0], spec.position[1], spec.position[2]);
    cam.lookAt(spec.target[0], spec.target[1], spec.target[2]);
    return cam;
  }

  private buildTileMesh(): THREE.InstancedMesh {
    const tileGeometry = new THREE.BoxGeometry(0.95, 0.06, 0.95);
    const tileMaterial = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const tiles = new THREE.InstancedMesh(tileGeometry, tileMaterial, this.map.gridSize ** 2);
    const matrix = new THREE.Matrix4();
    for (let y = 0; y < this.map.gridSize; y++) {
      for (let x = 0; x < this.map.gridSize; x++) {
        matrix.makeTranslation(x, -0.03, y);
        tiles.setMatrixAt(y * this.map.gridSize + x, matrix);
      }
    }
    tiles.instanceMatrix.needsUpdate = true;
    this.scene.add(tiles);
    this.boardGeometries.push(tileGeometry);
    this.boardMaterials.push(tileMaterial);
    return tiles;
  }

  private buildMapDiorama(): void {
    const p = this.map.palette;
    this.scene.background = new THREE.Color(p.background);
    this.scene.fog = new THREE.FogExp2(p.fogColor, p.fogDensity);

    this.tileEven.setHex(p.tileEven);
    this.tileOdd.setHex(p.tileOdd);
    this.tileSightEven.setHex(p.tileSightEven);
    this.tileSightOdd.setHex(p.tileSightOdd);
    this.tileOwn.setHex(p.tileOwn);
    this.tileObjective.setHex(p.tileObjective);

    const hemi = new THREE.HemisphereLight(p.hemiSky, p.hemiGround, p.hemiIntensity);
    const key = new THREE.DirectionalLight(p.keyLight, p.keyIntensity);
    key.position.set(p.keyPos[0], p.keyPos[1], p.keyPos[2]);
    this.mapGroup.add(hemi, key);

    // Deep stepped plinth underneath the 6x6 arena
    const plinthGeo = new THREE.BoxGeometry(this.map.gridSize + 0.6, 0.55, this.map.gridSize + 0.6);
    const plinthMat = new THREE.MeshLambertMaterial({ color: p.plinth });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.set((this.map.gridSize - 1) / 2, -0.32, (this.map.gridSize - 1) / 2);
    this.mapGroup.add(plinth);
    this.arenaGeometries.push(plinthGeo);
    this.arenaMaterials.push(plinthMat);

    // Surrounding dark bedrock shelf
    const shelfGeo = new THREE.BoxGeometry(this.map.gridSize + 8.5, 0.6, this.map.gridSize + 8.5);
    const shelfMat = new THREE.MeshLambertMaterial({ color: p.background });
    const shelf = new THREE.Mesh(shelfGeo, shelfMat);
    shelf.position.set((this.map.gridSize - 1) / 2, -0.88, (this.map.gridSize - 1) / 2);
    this.mapGroup.add(shelf);
    this.arenaGeometries.push(shelfGeo);
    this.arenaMaterials.push(shelfMat);

    // Inner grid lines spanning [-0.5, 7.5]
    const gridPositions: number[] = [];
    const min = -0.5;
    const max = this.map.gridSize - 0.5;
    for (let i = 1; i < this.map.gridSize; i++) {
      const coord = min + i;
      gridPositions.push(coord, 0.008, min, coord, 0.008, max);
      gridPositions.push(min, 0.008, coord, max, 0.008, coord);
    }
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute("position", new THREE.Float32BufferAttribute(gridPositions, 3));
    const gridMat = new THREE.LineBasicMaterial({ color: p.gridLine, transparent: true, opacity: 0.45 });
    this.mapGroup.add(new THREE.LineSegments(gridGeo, gridMat));
    this.arenaGeometries.push(gridGeo);
    this.arenaMaterials.push(gridMat);

    // Outer 8x8 border
    const borderPositions = [
      min, 0.014, min, max, 0.014, min,
      max, 0.014, min, max, 0.014, max,
      max, 0.014, max, min, 0.014, max,
      min, 0.014, max, min, 0.014, min,
    ];
    const borderGeo = new THREE.BufferGeometry();
    borderGeo.setAttribute("position", new THREE.Float32BufferAttribute(borderPositions, 3));
    const borderMat = new THREE.LineBasicMaterial({ color: p.borderLine });
    this.mapGroup.add(new THREE.LineSegments(borderGeo, borderMat));
    this.arenaGeometries.push(borderGeo);
    this.arenaMaterials.push(borderMat);

    // Voxel terrain & architectural blocks
    const blockGeo = new THREE.BoxGeometry(0.98, 0.98, 0.98);
    const bridgeGeo = new THREE.BoxGeometry(0.98, 0.42, 0.98);
    this.arenaGeometries.push(blockGeo, bridgeGeo);

    const matByKind = new Map<VoxelKind, THREE.MeshLambertMaterial>();
    const getMaterial = (kind: VoxelKind) => {
      let mat = matByKind.get(kind);
      if (!mat) {
        const tex = voxelBlockTexture(this.map, kind);
        mat = new THREE.MeshLambertMaterial({
          map: tex,
          emissive:
            kind === "accent"
              ? new THREE.Color(p.accentColor).multiplyScalar(0.35)
              : kind === "ice"
                ? new THREE.Color(0x1f4f73)
                : new THREE.Color(0x000000),
          transparent: kind === "ice",
          opacity: kind === "ice" ? 0.88 : 1,
        });
        matByKind.set(kind, mat);
        this.arenaMaterials.push(mat);
      }
      return mat;
    };

    // Group non-board blocks by kind into InstancedMeshes for crisp performance;
    // keep boardTile obstacle blocks individually toggleable for contract-mode safety.
    const staticGroups = new Map<VoxelKind, { x: number; y: number; z: number }[]>();
    for (const block of this.map.voxels) {
      if (block.boardTile) {
        const geo = block.kind === "bridge" ? bridgeGeo : blockGeo;
        const mesh = new THREE.Mesh(geo, getMaterial(block.kind));
        const yPos = block.kind === "bridge" ? block.y + 0.35 : block.y + 0.49;
        mesh.position.set(block.x, yPos, block.z);
        this.mapGroup.add(mesh);
        const tileKey = `${block.boardTile.x},${block.boardTile.y}`;
        const list = this.boardObstacleMeshes.get(tileKey) ?? [];
        list.push(mesh);
        this.boardObstacleMeshes.set(tileKey, list);
      } else {
        const list = staticGroups.get(block.kind) ?? [];
        list.push(block);
        staticGroups.set(block.kind, list);
      }
    }

    const matrix = new THREE.Matrix4();
    for (const [kind, list] of staticGroups) {
      const geo = kind === "bridge" ? bridgeGeo : blockGeo;
      const inst = new THREE.InstancedMesh(geo, getMaterial(kind), list.length);
      list.forEach((b, i) => {
        const yPos = kind === "bridge" ? b.y + 0.35 : b.y + 0.49;
        matrix.makeTranslation(b.x, yPos, b.z);
        inst.setMatrixAt(i, matrix);
      });
      inst.instanceMatrix.needsUpdate = true;
      this.mapGroup.add(inst);
    }

    // Torches / lanterns with warm point lights + glowing voxel flame
    const postGeo = new THREE.BoxGeometry(0.16, 0.56, 0.16);
    const postMat = new THREE.MeshLambertMaterial({ color: p.timberColor });
    const flameGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
    this.arenaGeometries.push(postGeo, flameGeo);
    this.arenaMaterials.push(postMat);

    this.map.torches.forEach((spec, idx) => {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(spec.x, spec.y - 0.34, spec.z);
      this.mapGroup.add(post);

      const flameMat = new THREE.MeshBasicMaterial({ color: spec.color });
      this.arenaMaterials.push(flameMat);
      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(spec.x, spec.y, spec.z);
      this.mapGroup.add(flame);

      const light = new THREE.PointLight(spec.color, spec.intensity, 10.5, 1.5);
      light.position.set(spec.x, spec.y + 0.25, spec.z);
      this.mapGroup.add(light);

      const phase = idx * 1.37;
      this.torchLights.push({ light, baseIntensity: spec.intensity, phase });
      this.torchFlames.push({ mesh: flame, baseY: spec.y, phase });
    });

    this.syncObjectiveBeacon();
  }

  private syncObjectiveBeacon(): void {
    if (this.objectiveBeacon) {
      this.mapGroup.remove(this.objectiveBeacon);
      this.objectiveBeacon = null;
    }
    if (!this.objectiveCoord) return;
    const group = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(0.28, 0.44, 4);
    const ringMat = new THREE.MeshBasicMaterial({
      color: this.map.palette.tileObjective,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.rotation.z = Math.PI / 4;
    ring.position.set(this.objectiveCoord.x, 0.04, this.objectiveCoord.y);

    const gemGeo = new THREE.BoxGeometry(0.26, 0.26, 0.26);
    const gemMat = new THREE.MeshBasicMaterial({ color: this.map.palette.torchColor });
    const gem = new THREE.Mesh(gemGeo, gemMat);
    gem.position.set(this.objectiveCoord.x, 0.38, this.objectiveCoord.y);
    gem.rotation.set(0.4, Math.PI / 4, 0.4);

    group.add(ring, gem);
    this.arenaGeometries.push(ringGeo, gemGeo);
    this.arenaMaterials.push(ringMat, gemMat);
    this.mapGroup.add(group);
    this.objectiveBeacon = group;
  }

  private disposeMapDiorama(): void {
    this.mapGroup.clear();
    this.boardObstacleMeshes.clear();
    this.torchLights.length = 0;
    this.torchFlames.length = 0;
    this.objectiveBeacon = null;
    for (const material of this.arenaMaterials) material.dispose();
    for (const geometry of this.arenaGeometries) geometry.dispose();
    this.arenaMaterials.length = 0;
    this.arenaGeometries.length = 0;
  }

  private resetTileColors(): void {
    for (let y = 0; y < this.map.gridSize; y++) {
      for (let x = 0; x < this.map.gridSize; x++) {
        const index = y * this.map.gridSize + x;
        const isObj =
          this.objectiveCoord && this.objectiveCoord.x === x && this.objectiveCoord.y === y;
        this.tiles.setColorAt(
          index,
          isObj ? this.tileObjective : (x + y) % 2 === 0 ? this.tileEven : this.tileOdd,
        );
      }
    }
    if (this.tiles.instanceColor) {
      this.tiles.instanceColor.needsUpdate = true;
    }
  }

  private highlightSightRange(ownX: number, ownY: number): void {
    for (let y = 0; y < this.map.gridSize; y++) {
      for (let x = 0; x < this.map.gridSize; x++) {
        const index = y * this.map.gridSize + x;
        const even = (x + y) % 2 === 0;
        const dist = Math.abs(x - ownX) + Math.abs(y - ownY);
        const isObj =
          this.objectiveCoord && this.objectiveCoord.x === x && this.objectiveCoord.y === y;
        if (dist === 0) {
          this.tiles.setColorAt(index, this.tileOwn);
        } else if (isObj) {
          this.tiles.setColorAt(index, this.tileObjective);
        } else if (dist <= VISIBILITY_RANGE) {
          this.tiles.setColorAt(index, even ? this.tileSightEven : this.tileSightOdd);
        } else {
          this.tiles.setColorAt(index, even ? this.tileEven : this.tileOdd);
        }
      }
    }
    if (this.tiles.instanceColor) {
      this.tiles.instanceColor.needsUpdate = true;
    }
  }

  private disposeAllCharacters(): void {
    if (this.ownCharacter) {
      disposeCharacter(this.ownCharacter);
      this.ownCharacter = null;
    }
    for (const character of this.opponents.values()) {
      disposeCharacter(character);
    }
    this.opponents.clear();
  }

  private startLoop(): void {
    if (this.rafId || this.disposed) return;
    this.animStart = performance.now();
    const tick = (now: number) => {
      if (this.disposed) return;
      const elapsed = (now - this.animStart) / 1000;
      if (this.camera instanceof THREE.PerspectiveCamera) {
        const cameraSpec = this.map.previewCamera;
        const avatar = this.ownCharacter?.root.position;
        const spec = {...cameraSpec, target: avatar ? [avatar.x, 0.8, avatar.z] : cameraSpec.target};
        const baseAngle = Math.atan2(
          spec.position[2] - spec.target[2],
          spec.position[0] - spec.target[0],
        );
        const angle = baseAngle + Math.sin(elapsed * spec.orbitSpeed) * 0.22;
        this.camera.position.set(
          spec.target[0] + Math.cos(angle) * spec.orbitRadius,
          spec.orbitHeight + Math.sin(elapsed * 0.25) * 0.14,
          spec.target[2] + Math.sin(angle) * spec.orbitRadius,
        );
        this.camera.lookAt(spec.target[0], spec.target[1], spec.target[2]);
      }
      for (const t of this.torchLights) {
        t.light.intensity = t.baseIntensity * (0.9 + Math.sin(elapsed * 4.2 + t.phase) * 0.1);
      }
      for (const f of this.torchFlames) {
        f.mesh.position.y = f.baseY + Math.sin(elapsed * 5.0 + f.phase) * 0.025;
      }
      this.draw();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private resize(rawWidth: number, rawHeight: number): void {
    if (this.disposed) return;

    const nextWidth = Math.max(0, Math.round(rawWidth));
    const nextHeight = Math.max(0, Math.round(rawHeight));
    if (nextWidth === 0 || nextHeight === 0) {
      this.width = 0;
      this.height = 0;
      return;
    }

    const nextPixelRatio = getCappedPixelRatio();
    if (
      nextWidth === this.width &&
      nextHeight === this.height &&
      nextPixelRatio === this.pixelRatio
    ) {
      return;
    }

    this.width = nextWidth;
    this.height = nextHeight;
    this.pixelRatio = nextPixelRatio;

    this.renderer.setPixelRatio(nextPixelRatio);
    this.renderer.setSize(nextWidth, nextHeight, false);

    const aspect = nextWidth / nextHeight;
    if (this.camera instanceof THREE.PerspectiveCamera) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    } else {
      const extent = this.map.matchCamera.halfExtent;
      const halfWidth = aspect >= 1 ? extent * aspect : extent;
      const halfHeight = aspect >= 1 ? extent : extent / aspect;
      this.camera.left = -halfWidth;
      this.camera.right = halfWidth;
      this.camera.top = halfHeight;
      this.camera.bottom = -halfHeight;
      this.camera.updateProjectionMatrix();
    }

    this.draw();
  }

  private draw(): void {
    if (this.disposed || this.width === 0 || this.height === 0) return;
    this.renderer.render(this.scene, this.camera);
  }
}
