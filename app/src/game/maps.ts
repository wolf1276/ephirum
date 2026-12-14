export type ArenaMapId = "ember-quarry" | "frost-shaft" | "moss-courtyard" | "amethyst-vault" | "six-arena";

export type VoxelKind =
  | "rock"
  | "rock-dark"
  | "rock-step"
  | "timber"
  | "ice"
  | "bridge"
  | "accent"
  | "floor-trim";

export interface GridCoord {
  readonly x: number;
  readonly y: number;
}

export interface VoxelBlock {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly kind: VoxelKind;
  readonly boardTile?: GridCoord;
}

export interface TorchSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly color: number;
  readonly intensity: number;
}

export interface SpawnRegion {
  readonly seat: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface MapPalette {
  readonly background: number;
  readonly fogColor: number;
  readonly fogDensity: number;
  readonly plinth: number;
  readonly tileEven: number;
  readonly tileOdd: number;
  readonly tileSightEven: number;
  readonly tileSightOdd: number;
  readonly tileOwn: number;
  readonly tileObjective: number;
  readonly gridLine: number;
  readonly borderLine: number;
  readonly rockBase: string;
  readonly rockHi: string;
  readonly rockDark: string;
  readonly accentColor: string;
  readonly timberColor: string;
  readonly bridgeColor: string;
  readonly torchColor: number;
  readonly hemiSky: number;
  readonly hemiGround: number;
  readonly hemiIntensity: number;
  readonly keyLight: number;
  readonly keyIntensity: number;
  readonly keyPos: readonly [number, number, number];
  readonly uiAccent: string;
}

export interface PreviewCameraSpec {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly orbitRadius: number;
  readonly orbitHeight: number;
  readonly orbitSpeed: number;
  readonly fov: number;
}

export interface MatchCameraSpec {
  readonly halfExtent: number;
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
}

export interface PracticeEntrySpec {
  readonly playerSpawn: GridCoord;
  readonly objective: GridCoord & { readonly label: string };
}

/**
 * Public-only arena map definition.
 * Contains ONLY public terrain, collisions, spawn bounds, landmarks and camera specs.
 * Never contains secret rival positions, traps, or unauthorized state.
 */
export interface ArenaMapDefinition {
  readonly id: ArenaMapId;
  readonly name: string;
  readonly difference: string;
  readonly gridSize: 6 | 8;
  readonly palette: MapPalette;
  readonly blockedTiles: readonly GridCoord[];
  readonly voxels: readonly VoxelBlock[];
  readonly torches: readonly TorchSpec[];
  readonly spawns: readonly SpawnRegion[];
  readonly practiceEntry: PracticeEntrySpec;
  readonly previewCamera: PreviewCameraSpec;
  readonly matchCamera: MatchCameraSpec;
  readonly fallbackImage: string;
}

export const DEFAULT_MAP_ID: ArenaMapId = "ember-quarry";

const PUBLIC_SPAWN_REGIONS: readonly SpawnRegion[] = Object.freeze([
  Object.freeze({ seat: 0, minX: 0, maxX: 1, minY: 0, maxY: 3 }),
  Object.freeze({ seat: 1, minX: 2, maxX: 3, minY: 0, maxY: 3 }),
  Object.freeze({ seat: 2, minX: 4, maxX: 7, minY: 0, maxY: 3 }),
  Object.freeze({ seat: 3, minX: 0, maxX: 1, minY: 4, maxY: 7 }),
  Object.freeze({ seat: 4, minX: 2, maxX: 3, minY: 4, maxY: 7 }),
  Object.freeze({ seat: 5, minX: 4, maxX: 7, minY: 4, maxY: 7 }),
]);

function addStack(
  out: VoxelBlock[],
  x: number,
  z: number,
  height: number,
  kind: VoxelKind,
  topKind?: VoxelKind,
  boardTile?: GridCoord,
): void {
  for (let y = 0; y < height; y++) {
    const k = y === height - 1 && topKind ? topKind : kind;
    out.push(boardTile ? Object.freeze({ x, y, z, kind: k, boardTile }) : Object.freeze({ x, y, z, kind: k }));
  }
}

function buildEmberQuarryVoxels(): readonly VoxelBlock[] {
  const blocks: VoxelBlock[] = [];

  // 1. In-arena tactical obstacle blocks (linked to blockedTiles so contract mode can clear if occupied)
  // Central L-shaped slag & rust-rock pillar: (3,3), (4,3), (3,4)
  addStack(blocks, 3, 3, 2, "rock", "rock-step", { x: 3, y: 3 });
  blocks.push(Object.freeze({ x: 3, y: 2, z: 3, kind: "accent", boardTile: { x: 3, y: 3 } }));
  addStack(blocks, 4, 3, 2, "rock-dark", "rock", { x: 4, y: 3 });
  addStack(blocks, 3, 4, 1, "rock-step", "rock-step", { x: 3, y: 4 });
  // West timber buttress at (1,5)
  addStack(blocks, 1, 5, 2, "timber", "timber", { x: 1, y: 5 });
  // East quarry outcrop at (5,2) — leaves Ember Beacon at (6,1) unobstructed
  addStack(blocks, 5, 2, 2, "rock", "rock-step", { x: 5, y: 2 });

  // 2. Stepped rust-orange quarry cliff walls along north (z = -1..-3) and west (x = -1..-3)
  for (let x = -2; x <= 9; x++) {
    addStack(blocks, x, -1, x >= 5 && x <= 7 ? 1 : 2, "rock-dark", "rock");
    addStack(blocks, x, -2, (x + 10) % 3 === 0 ? 4 : 3, "rock-dark", "rock-step");
    if (x >= -1 && x <= 8) {
      addStack(blocks, x, -3, 4 + ((x + 4) % 2), "rock-dark", "rock");
    }
  }
  for (let z = 0; z <= 8; z++) {
    addStack(blocks, -1, z, z >= 3 && z <= 6 ? 1 : 2, "rock-dark", "rock");
    addStack(blocks, -2, z, z % 2 === 0 ? 3 : 4, "rock-dark", "rock-step");
    if (z <= 6) {
      addStack(blocks, -3, z, 4, "rock-dark", "rock");
    }
  }

  // East & south low quarry terrace ledges so angled camera sees full board clearly
  for (let z = -1; z <= 8; z++) {
    if (z === 1 || z === 2) continue; // open flank tunnel mouth
    addStack(blocks, 8, z, z < 3 ? 2 : 1, "rock-dark", "rock-step");
    if (z <= 4) addStack(blocks, 9, z, 2, "rock-dark", "rock");
  }
  for (let x = -1; x <= 8; x++) {
    blocks.push(Object.freeze({ x, y: -1, z: 8, kind: "floor-trim" }));
    if (x === -1 || x === 0 || x === 7 || x === 8) {
      blocks.push(Object.freeze({ x, y: 0, z: 8, kind: "rock-dark" }));
    }
  }

  // 3. Timber mine supports & tunnel archways along north-east flank (x=5..7, z=-1..0) and west flank
  // North-east timber portal frame
  addStack(blocks, 5, -1, 3, "timber");
  addStack(blocks, 8, -1, 3, "timber");
  for (let x = 5; x <= 8; x++) {
    blocks.push(Object.freeze({ x, y: 3, z: -1, kind: "timber" }));
  }
  // West tunnel timber beams
  addStack(blocks, -1, 3, 3, "timber");
  addStack(blocks, -1, 6, 3, "timber");
  for (let z = 3; z <= 6; z++) {
    blocks.push(Object.freeze({ x: -1, y: 3, z, kind: "timber" }));
  }
  // Glowing ember ore veins embedded into cliff faces
  blocks.push(
    Object.freeze({ x: 1, y: 2, z: -2, kind: "accent" }),
    Object.freeze({ x: 2, y: 1, z: -1, kind: "accent" }),
    Object.freeze({ x: 6, y: 2, z: -2, kind: "accent" }),
    Object.freeze({ x: -2, y: 2, z: 1, kind: "accent" }),
    Object.freeze({ x: -1, y: 1, z: 5, kind: "accent" }),
    Object.freeze({ x: 8, y: 1, z: 5, kind: "accent" }),
  );

  return Object.freeze(blocks);
}

function buildFrostShaftVoxels(): readonly VoxelBlock[] {
  const blocks: VoxelBlock[] = [];

  // 1. In-arena tactical obstacles: two winding glacial ridges + chasm pillars
  // West ridge: (2,2), (2,3)
  addStack(blocks, 2, 2, 2, "rock", "ice", { x: 2, y: 2 });
  addStack(blocks, 2, 3, 2, "rock-dark", "rock", { x: 2, y: 3 });
  // East ridge: (5,4), (5,5)
  addStack(blocks, 5, 4, 2, "rock-dark", "rock", { x: 5, y: 4 });
  addStack(blocks, 5, 5, 2, "rock", "ice", { x: 5, y: 5 });
  // Northern choke pillar at (4,1) and southern pillar at (3,6)
  addStack(blocks, 4, 1, 2, "ice", "ice", { x: 4, y: 1 });
  addStack(blocks, 3, 6, 1, "rock-step", "ice", { x: 3, y: 6 });

  // 2. Overhead broken stone-and-ice bridge spanning across the center (y=2.4..3)
  // Left abutment on (2,3) extending partially over (3,3), gap in center, right abutment on (5,4) extending over (4,4)
  blocks.push(
    Object.freeze({ x: 2, y: 2, z: 3, kind: "bridge" }),
    Object.freeze({ x: 3, y: 2, z: 3, kind: "bridge" }),
    Object.freeze({ x: 5, y: 2, z: 4, kind: "bridge" }),
    Object.freeze({ x: 4, y: 2, z: 4, kind: "bridge" }),
    Object.freeze({ x: 2, y: 2, z: 4, kind: "ice" }),
    Object.freeze({ x: 5, y: 2, z: 3, kind: "ice" }),
  );

  // 3. Pale stone & icy-blue shaft walls around north and west perimeter
  for (let x = -2; x <= 9; x++) {
    addStack(blocks, x, -1, x >= 1 && x <= 6 ? 1 : 2, "rock-dark", "rock");
    addStack(blocks, x, -2, (x + 10) % 2 === 0 ? 4 : 3, "rock-dark", "rock-step");
    if (x >= 0 && x <= 7) {
      blocks.push(Object.freeze({ x, y: 4, z: -2, kind: x % 3 === 0 ? "ice" : "rock" }));
    }
  }
  for (let z = 0; z <= 8; z++) {
    addStack(blocks, -1, z, z === 3 || z === 4 ? 2 : 1, "rock-dark", "rock");
    addStack(blocks, -2, z, z % 3 === 0 ? 4 : 3, "rock-dark", "rock-step");
  }
  // East shaft cliff & broken bridge anchor
  for (let z = -1; z <= 8; z++) {
    addStack(blocks, 8, z, z === 3 || z === 4 ? 2 : 1, "rock-dark", "rock");
    if (z <= 5) addStack(blocks, 9, z, 3, "rock-dark", "rock-step");
  }
  // South frozen rim
  for (let x = -1; x <= 8; x++) {
    blocks.push(Object.freeze({ x, y: -1, z: 8, kind: "floor-trim" }));
    if (x <= 0 || x >= 7) {
      blocks.push(Object.freeze({ x, y: 0, z: 8, kind: "ice" }));
    }
  }

  // Iron-dark shaft struts & ice crystal spires
  addStack(blocks, -1, -1, 4, "timber");
  addStack(blocks, 8, -1, 4, "timber");
  blocks.push(
    Object.freeze({ x: 1, y: 2, z: -1, kind: "ice" }),
    Object.freeze({ x: 5, y: 2, z: -1, kind: "ice" }),
    Object.freeze({ x: 6, y: 3, z: -2, kind: "accent" }),
    Object.freeze({ x: -1, y: 2, z: 2, kind: "accent" }),
    Object.freeze({ x: 8, y: 2, z: 3, kind: "accent" }),
    Object.freeze({ x: 8, y: 2, z: 4, kind: "ice" }),
    Object.freeze({ x: -1, y: 2, z: 5, kind: "ice" }),
  );

  return Object.freeze(blocks);
}

export const EMBER_QUARRY_MAP: ArenaMapDefinition = Object.freeze({
  id: "ember-quarry",
  name: "Ember Quarry",
  difference: "Central slag pillar splits a fast main breach from a torchlit flank tunnel.",
  gridSize: 8,
  palette: Object.freeze({
    background: 0x0e0d11,
    fogColor: 0x151114,
    fogDensity: 0.032,
    plinth: 0x1c1718,
    tileEven: 0x2c2423,
    tileOdd: 0x241d1c,
    tileSightEven: 0x4b352a,
    tileSightOdd: 0x3f2c23,
    tileOwn: 0x6f4328,
    tileObjective: 0xd96b27,
    gridLine: 0x63483b,
    borderLine: 0xd46a2c,
    rockBase: "#9e4724",
    rockHi: "#c85e2e",
    rockDark: "#382420",
    accentColor: "#ff7a1a",
    timberColor: "#5c3b22",
    bridgeColor: "#6e462a",
    torchColor: 0xff8c2a,
    hemiSky: 0xffcfb0,
    hemiGround: 0x1b1416,
    hemiIntensity: 0.9,
    keyLight: 0xffd2a6,
    keyIntensity: 1.15,
    keyPos: Object.freeze([9, 14, 10] as const),
    uiAccent: "#ff7a1a",
  }),
  blockedTiles: Object.freeze([
    Object.freeze({ x: 3, y: 3 }),
    Object.freeze({ x: 4, y: 3 }),
    Object.freeze({ x: 3, y: 4 }),
    Object.freeze({ x: 1, y: 5 }),
    Object.freeze({ x: 5, y: 2 }),
  ]),
  voxels: buildEmberQuarryVoxels(),
  torches: Object.freeze([
    Object.freeze({ x: 5, y: 2.3, z: -0.6, color: 0xff8c2a, intensity: 4.5 }),
    Object.freeze({ x: 7.4, y: 1.5, z: 0.2, color: 0xff7a1a, intensity: 4.2 }),
    Object.freeze({ x: -0.6, y: 2.1, z: 3.5, color: 0xff8c2a, intensity: 4.2 }),
    Object.freeze({ x: 3.0, y: 2.7, z: 3.0, color: 0xff6e1a, intensity: 3.8 }),
    Object.freeze({ x: 1.0, y: 2.2, z: 5.0, color: 0xff9436, intensity: 3.5 }),
  ]),
  spawns: PUBLIC_SPAWN_REGIONS,
  practiceEntry: Object.freeze({
    playerSpawn: Object.freeze({ x: 0, y: 6 }),
    objective: Object.freeze({ x: 6, y: 1, label: "Ember Beacon" }),
  }),
  previewCamera: Object.freeze({
    position: Object.freeze([10.4, 7.6, 11.2] as const),
    target: Object.freeze([3.3, 0.7, 3.1] as const),
    orbitRadius: 10.6,
    orbitHeight: 7.4,
    orbitSpeed: 0.065,
    fov: 38,
  }),
  matchCamera: Object.freeze({
    halfExtent: 5.1,
    position: Object.freeze([4.2, 10.6, 11.4] as const),
    target: Object.freeze([3.5, 0.25, 3.5] as const),
  }),
  fallbackImage: "/arenas/ember-quarry.png",
});

export const FROST_SHAFT_MAP: ArenaMapDefinition = Object.freeze({
  id: "frost-shaft",
  name: "Frost Shaft",
  difference: "Twin winding ice lanes reconnect under a broken bridge with tight chokes.",
  gridSize: 8,
  palette: Object.freeze({
    background: 0x0b1018,
    fogColor: 0x101824,
    fogDensity: 0.03,
    plinth: 0x16202e,
    tileEven: 0x2a3748,
    tileOdd: 0x222d3c,
    tileSightEven: 0x3b5875,
    tileSightOdd: 0x324c66,
    tileOwn: 0x4b779e,
    tileObjective: 0x5cc8f5,
    gridLine: 0x55718f,
    borderLine: 0x7bc9f0,
    rockBase: "#9cb0c7",
    rockHi: "#c7d7e8",
    rockDark: "#384659",
    accentColor: "#63d2ff",
    timberColor: "#2d3847",
    bridgeColor: "#7c93ad",
    torchColor: 0x7ad8ff,
    hemiSky: 0xd8ecff,
    hemiGround: 0x162030,
    hemiIntensity: 1.0,
    keyLight: 0xe6f3ff,
    keyIntensity: 1.15,
    keyPos: Object.freeze([8, 15, 11] as const),
    uiAccent: "#63d2ff",
  }),
  blockedTiles: Object.freeze([
    Object.freeze({ x: 2, y: 2 }),
    Object.freeze({ x: 2, y: 3 }),
    Object.freeze({ x: 5, y: 4 }),
    Object.freeze({ x: 5, y: 5 }),
    Object.freeze({ x: 4, y: 1 }),
    Object.freeze({ x: 3, y: 6 }),
  ]),
  voxels: buildFrostShaftVoxels(),
  torches: Object.freeze([
    Object.freeze({ x: 2.0, y: 2.7, z: 2.0, color: 0x74d8ff, intensity: 4.0 }),
    Object.freeze({ x: 5.0, y: 2.7, z: 5.0, color: 0x74d8ff, intensity: 4.0 }),
    Object.freeze({ x: 6.0, y: 2.2, z: -0.6, color: 0xffa654, intensity: 3.6 }),
    Object.freeze({ x: -0.6, y: 2.2, z: 2.0, color: 0x8de2ff, intensity: 3.6 }),
    Object.freeze({ x: 7.6, y: 2.1, z: 3.5, color: 0xff9a44, intensity: 3.4 }),
  ]),
  spawns: PUBLIC_SPAWN_REGIONS,
  practiceEntry: Object.freeze({
    playerSpawn: Object.freeze({ x: 1, y: 7 }),
    objective: Object.freeze({ x: 6, y: 0, label: "Frost Lift" }),
  }),
  previewCamera: Object.freeze({
    position: Object.freeze([10.8, 7.8, 10.8] as const),
    target: Object.freeze([3.5, 0.8, 3.2] as const),
    orbitRadius: 10.8,
    orbitHeight: 7.6,
    orbitSpeed: 0.06,
    fov: 38,
  }),
  matchCamera: Object.freeze({
    halfExtent: 5.1,
    position: Object.freeze([4.2, 10.8, 11.4] as const),
    target: Object.freeze([3.5, 0.25, 3.5] as const),
  }),
  fallbackImage: "/arenas/frost-shaft.png",
});

function buildCourtyardVoxels(blocked: readonly GridCoord[], violet: boolean): readonly VoxelBlock[] {
  const blocks: VoxelBlock[] = [];
  for (let i = -1; i <= 8; i++) {
    addStack(blocks, i, -1, 3 + (i % 2 === 0 ? 1 : 0), "rock-dark", "rock-step");
    addStack(blocks, -1, i, 3, "rock", "rock-step");
    if (i % 3 === 0) {
      addStack(blocks, 8, i, 2, "timber");
      addStack(blocks, i, 8, 1, "rock");
    }
  }
  for (const tile of blocked) addStack(blocks, tile.x, tile.y, violet ? 2 : 1, violet ? "ice" : "timber", "accent", tile);
  return Object.freeze(blocks);
}

const MOSS_BLOCKED = Object.freeze([{x:2,y:2},{x:5,y:2},{x:2,y:5},{x:5,y:5}]);
const VAULT_BLOCKED = Object.freeze([{x:1,y:2},{x:2,y:2},{x:5,y:3},{x:5,y:4},{x:3,y:6}]);

export const MOSS_COURTYARD_MAP: ArenaMapDefinition = Object.freeze({
  ...FROST_SHAFT_MAP,
  id: "moss-courtyard", name: "Moss Courtyard",
  difference: "Four low overgrown pillars frame an open courtyard.",
  palette: Object.freeze({...EMBER_QUARRY_MAP.palette, background:0x09140d, fogColor:0x122518,
    tileEven:0x34482a, tileOdd:0x293c24, rockBase:"#60704c", rockHi:"#9ba66b",
    accentColor:"#b8d36b", torchColor:0xd4e987, hemiSky:0xdbeac1, keyLight:0xe8f3c5}),
  practiceEntry: Object.freeze({...FROST_SHAFT_MAP.practiceEntry, objective:Object.freeze({x:6,y:0,label:"Courtyard Beacon"})}),
  torches:Object.freeze(FROST_SHAFT_MAP.torches.map(torch=>Object.freeze({...torch,color:0xc5e68a}))),
  blockedTiles:MOSS_BLOCKED, voxels:buildCourtyardVoxels(MOSS_BLOCKED, false),
  fallbackImage:"/arenas/moss-courtyard.png",
});

export const AMETHYST_VAULT_MAP: ArenaMapDefinition = Object.freeze({
  ...FROST_SHAFT_MAP,
  id: "amethyst-vault", name: "Amethyst Vault",
  difference: "Offset crystal barricades split a violet underground vault.",
  palette: Object.freeze({...FROST_SHAFT_MAP.palette, background:0x120b20, fogColor:0x20132f,
    tileEven:0x392845, tileOdd:0x2d203a, rockBase:"#76598e", rockHi:"#ba9bd9",
    accentColor:"#da9fff", torchColor:0xc77dff, hemiSky:0xddc1ff, keyLight:0xe3c5ff}),
  practiceEntry: Object.freeze({...FROST_SHAFT_MAP.practiceEntry, objective:Object.freeze({x:6,y:0,label:"Vault Exit"})}),
  torches:Object.freeze(FROST_SHAFT_MAP.torches.map(torch=>Object.freeze({...torch,color:0xca85ff}))),
  blockedTiles:VAULT_BLOCKED, voxels:buildCourtyardVoxels(VAULT_BLOCKED, true),
  fallbackImage:"/arenas/amethyst-vault.png",
});

/** A full tile of clearance keeps the title avatar away from scenery. */
export function heroSpawnForMap(map: ArenaMapDefinition): GridCoord {
  const tiles = Array.from({length:64}, (_, i) => ({x:i % 8, y:Math.floor(i / 8)}));
  tiles.sort((a,b) => (a.x-4)**2+(a.y-6)**2-((b.x-4)**2+(b.y-6)**2));
  return tiles.find(tile => !isBlockedTile(map, tile.x, tile.y) &&
    map.voxels.every(block => block.y < 0 || Math.abs(block.x-tile.x) >= 0.9 || Math.abs(block.z-tile.y) >= 0.9)) ?? map.practiceEntry.playerSpawn;
}

export const SIX_ARENA_MAP: ArenaMapDefinition = Object.freeze({
  ...EMBER_QUARRY_MAP, id: "six-arena", name: "Ephirum 6×6", gridSize: 6,
  difference: "Six players. Simultaneous turns. Every tile is traversable.",
  blockedTiles: Object.freeze([]), voxels: Object.freeze([]), torches: Object.freeze([]),
  spawns: Object.freeze(Array.from({length: 6}, (_, seat) => Object.freeze({seat, minX: (seat % 3) * 2, maxX: (seat % 3) * 2 + 1, minY: seat < 3 ? 0 : 4, maxY: seat < 3 ? 3 : 5}))),
  practiceEntry: Object.freeze({playerSpawn: Object.freeze({x:0,y:0}), objective: Object.freeze({x:2,y:2,label:"Arena"})}),
  matchCamera: Object.freeze({halfExtent: 4.2, position: Object.freeze([3, 9, 10] as const), target: Object.freeze([2.5, 0, 2.5] as const)}),
});

export const ARENA_MAPS: readonly ArenaMapDefinition[] = Object.freeze([
  SIX_ARENA_MAP,
  EMBER_QUARRY_MAP,
  FROST_SHAFT_MAP,
  MOSS_COURTYARD_MAP,
  AMETHYST_VAULT_MAP,
]);

export function isArenaMapId(value: unknown): value is ArenaMapId {
  return ARENA_MAPS.some(map => map.id === value);
}

export function getArenaMap(id?: string | null): ArenaMapDefinition {
  return ARENA_MAPS.find(map => map.id === id) ?? EMBER_QUARRY_MAP;
}

export function isBlockedTile(map: ArenaMapDefinition, x: number, y: number): boolean {
  return map.blockedTiles.some((tile) => tile.x === x && tile.y === y);
}

/** Deterministic public arena ID -> map ID mapping so two clients joining #arena=<id> load the same arena. */
export function mapIdForArenaId(arenaId: bigint): ArenaMapId {
  if (arenaId < 1n) return DEFAULT_MAP_ID;
  const index = Number((arenaId - 1n) % 2n);
  return [EMBER_QUARRY_MAP, FROST_SHAFT_MAP][index].id;
}

/** Parses an optional ?map=<id> query parameter strictly against the public map allowlist. */
export function mapIdFromSearch(search: string): ArenaMapId | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  const candidate = params.get("map");
  return isArenaMapId(candidate) ? candidate : null;
}
