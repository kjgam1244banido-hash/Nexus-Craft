// The Game engine: ties world, rendering, player, entities, UI state, saves and multiplayer together.
import * as THREE from "three";
import { World } from "./world";
import { H, BIOME_NAMES, Biome, type WorldType } from "./terrain";
import { buildChunkGeometry } from "./mesher";
import {
  B, I, ITEMS, BLOCKS, SOLID, LIQUID, GRAVITY, HARD, TEX, RENDER, R_CROSS, itemDef, isReplaceable, breakTime, dropsFor,
  matchRecipe, SMELT, SMELT_TIME, rollLoot, LOOT_VILLAGE, LOOT_DUNGEON, LOOT_VAULT, type Recipe, type LootEntry,
} from "./blocks";
import { buildAtlas, buildCrackCanvas } from "./textures";
import { createChunkMaterials, Sky, Precip, Particles, ShadowMapper, type ChunkUniforms } from "./visuals";
import { raycast, moveBody, type Body, type RayHit } from "./physics";
import {
  addItem, countItem, removeItems, slotClick, quickMove, emptySlots, craftFromInventory, type Stack, type Slots,
} from "./inventory";
import { Mob, Drop, Arrow, RemotePlayer, itemGeometry, MOBS, type MobKind, type MobCtx } from "./entities";
import { Net, type TransportKind } from "./net";
import { sfx } from "./audio";
import {
  listWorlds, saveWorld, loadWorldData, deleteWorld, loadSettings, storeSettings,
  type WorldMeta, type SaveData, type Settings, type Claim, type GameMode, type FurnaceSave,
} from "./storage";
import { hash3, mulberry32, strToSeed, clamp } from "./noise";

export type Overlay = "none" | "pause" | "inventory" | "table" | "furnace" | "chest" | "chat" | "dead" | "settings" | "host" | "claims" | "help";
export interface ChatLine { from: string; text: string; t: number; sys: boolean }
export class Furnace {
  slots: Slots = emptySlots(3);
  burn = 0;
  burnMax = 0;
  prog = 0;
}
interface PlayerState extends Body {
  yaw: number; pitch: number;
  hp: number; food: number; sat: number; exh: number; air: number;
  flying: boolean; sprint: boolean; sneak: boolean;
  inWater: boolean; headWater: boolean; inLava: boolean;
  invuln: number; creative: boolean; dead: boolean;
  fallPeak: number;
}
export interface CreateOpts {
  name: string; seedText: string; type: WorldType; mode: GameMode; difficulty: number; structures: boolean;
}
interface WelcomeMsg {
  t: "welcome"; seed: number; seedText: string; type: WorldType; structures: boolean; mode: GameMode; difficulty: number;
  name: string; time: number; weather: string; edits: Record<string, number[]>; claims: Claim[];
  spawn: { x: number; y: number; z: number }; players: { id: string; name: string; color: number; x: number; y: number; z: number; yaw: number }[];
}

const REACH = 5;
const DAY_LENGTH = 1200;
const COLORS = [0xd9534f, 0x4f8ad9, 0x5cb85c, 0xe0a030, 0xa05cd0, 0x30b8c0, 0xe0609a];

export class Game {
  // ---- three
  canvas!: HTMLCanvasElement;
  renderer!: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(75, 1, 0.1, 900);
  sky = new Sky();
  precip = new Precip();
  particles = new Particles();
  shadows!: ShadowMapper;
  mats!: ReturnType<typeof createChunkMaterials>;
  atlas!: ReturnType<typeof buildAtlas>;
  private ambLight = new THREE.AmbientLight(0xffffff, 1);
  private sunLight = new THREE.DirectionalLight(0xffffff, 1);
  private dropMat!: THREE.MeshBasicMaterial;
  private handMat!: THREE.MeshBasicMaterial;
  private hand = new THREE.Group();
  private handMesh: THREE.Mesh | null = null;
  private anexusModel: THREE.Group | null = null;
  private anexusGlow: THREE.PointLight | null = null;
  private anexusArc: THREE.Mesh | null = null;
  private anexusAttackT = 0;
  private celestialModel: THREE.Group | null = null;
  private avatarWalkT = 0;
  private playerRagdollT = -1;
  private viewArm = new THREE.Group();
  private selfAvatar = new RemotePlayer("self", "", 0x4f8ad9, 0, 0, 0);
  private thirdPerson = false;
  private overworld: World | null = null;
  private nexusWorld: World | null = null;
  private blodWorld: World | null = null;
  private skyWorld: World | null = null;
  private skinData = "";
  private skinInput: HTMLInputElement | null = null;
  private handId = -1;
  private sel3d!: THREE.LineSegments;
  private crack!: THREE.Mesh;
  private crackTex!: THREE.CanvasTexture;

  // ---- state for UI
  settings: Settings = loadSettings();
  mode: "menu" | "loading" | "playing" = "menu";
  overlay: Overlay = "none";
  loadProgress = 0;
  toast = { text: "", t: 0 };
  chat: ChatLine[] = [];
  meta: WorldMeta | null = null;
  worlds: WorldMeta[] = [];
  version = 0;
  private listeners = new Set<() => void>();
  subscribe = (cb: () => void) => { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; };
  getVersion = () => this.version;
  emit() { this.version++; this.listeners.forEach((l) => l()); }

  // ---- world + player
  world: World | null = null;
  p: PlayerState = {
    x: 0, y: 40, z: 0, vx: 0, vy: 0, vz: 0, hw: 0.3, h: 1.8, onGround: false, yaw: 0, pitch: 0,
    hp: 20, food: 20, sat: 5, exh: 0, air: 15, flying: false, sprint: false, sneak: false,
    inWater: false, headWater: false, inLava: false, invuln: 0, creative: false, dead: false, fallPeak: 40,
  };
  spawn = { x: 0.5, y: 40, z: 0.5 };
  inv: Slots = emptySlots(36);
  sel = 0;
  cursor: Stack | null = null;
  grid: Slots = emptySlots(9);
  craftOut: { recipe: Recipe } | null = null;
  openCont: { kind: "chest" | "furnace"; key: string; slots: Slots; furnace?: Furnace } | null = null;
  containers = new Map<string, Slots>();
  furnaces = new Map<string, Furnace>();
  claims: Claim[] = [];
  difficulty = 1;
  time = 0.08;
  weather = { kind: "clear" as "clear" | "rain" | "storm", level: 0, target: 0, timer: 200 };
  flash = 0;
  private thunderT = 10;
  mobs: Mob[] = [];
  drops: Drop[] = [];
  arrows: Arrow[] = [];
  remotes = new Map<string, RemotePlayer>();
  peers = new Map<string, { name: string; color: number }>();
  target: RayHit | null = null;
  breakProgress = 0;
  selChangedAt = 0;
  damageFlash = 0;
  underwater = false;
  inClaim: string | null = null;
  eatT = 0;
  dying = "";
  debug = { fps: 0, text: "" };
  showDebug = false;
  chatPrefill = "";
  minimapCanvas: HTMLCanvasElement | null = null;

  // ---- multiplayer
  net = new Net();
  roomCode = "";
  private netPosT = 0;
  private welcomeResolve: ((w: WelcomeMsg) => void) | null = null;

  // ---- internals
  private keys = new Set<string>();
  private mouseL = false;
  private mouseR = false;
  private locked = false;
  private breaking: { x: number; y: number; z: number; t: number; sel: number } | null = null;
  private breakCd = 0;
  private attackCd = 0;
  private placeCd = 0;
  private bowCd = 0;
  private swing = 0;
  private lastSpace = 0;
  private lastW = 0;
  private stepDist = 0;
  private bobT = 0;
  private fallQ: number[] = [];
  private fallT = 0;
  private spawnT = 1;
  private autosaveT = 30;
  private hudT = 0;
  private fpsAcc = 0; private fpsN = 0;
  private genQueue: [number, number][] = [];
  private nexusReturn: { x: number; y: number; z: number } | null = null;
  private nexusPortalCooldown = 0;
  private nexusArenaBuilt = false;
  private blodReturn: { x: number; y: number; z: number } | null = null;
  private blodPortalCooldown = 0;
  private skyReturn: { x: number; y: number; z: number } | null = null;
  private skyPortalCooldown = 0;
  private lastPcx = NaN; private lastPcz = NaN; private lastRd = 0;
  private unloadT = 0;
  private last = 0;
  private raf = 0;
  private shadowFrame = 0;
  private menuAngle = 0;
  private mobCtx!: MobCtx;
  private tmpV = new THREE.Vector3();
  private fovCur = 75;
  private started = false;
  private errorOnce = false;

  // ======================================================================= init
  init(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    (window as unknown as { __game: Game }).__game = this;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.atlas = buildAtlas();
    const mk = (srgb: boolean) => {
      const t = new THREE.CanvasTexture(this.atlas.canvas);
      t.magFilter = t.minFilter = THREE.NearestFilter;
      t.generateMipmaps = false;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };
    const atlasRaw = mk(false);
    const atlasSrgb = mk(true);
    this.mats = createChunkMaterials(atlasRaw);
    this.shadows = new ShadowMapper(atlasRaw);
    this.dropMat = new THREE.MeshBasicMaterial({ map: atlasSrgb, alphaTest: 0.5, side: THREE.DoubleSide });
    this.handMat = new THREE.MeshBasicMaterial({ map: atlasSrgb, alphaTest: 0.5, side: THREE.DoubleSide, depthTest: false });

    // Simple, straight rectangular first-person arm, visible with an empty hotbar.
    const armMat = new THREE.MeshBasicMaterial({ color: 0xd5a078, depthTest: false, depthWrite: false });
    const armBlock = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.78, 0.25), armMat);
    armBlock.position.set(0.55, -0.73, -0.7);
    armBlock.renderOrder = 49;
    this.viewArm.add(armBlock);
    this.camera.add(this.viewArm);

    this.scene.add(this.sky.group, this.precip.rain, this.precip.snow, this.particles.points, this.ambLight, this.sunLight);
    this.scene.fog = new THREE.Fog(0xaabbee, 60, 120);
    this.scene.add(this.camera);
    this.camera.rotation.order = "YXZ";
    this.camera.add(this.hand);
    this.hand.renderOrder = 50;
    this.anexusGlow = new THREE.PointLight(0xa44aff, 2.2, 4, 2);
    this.anexusGlow.position.set(0.35, -0.15, -0.75);
    this.camera.add(this.anexusGlow);
    const arcGeo = new THREE.TorusGeometry(0.72, 0.035, 6, 28, Math.PI * 0.78);
    const arcMat = new THREE.MeshBasicMaterial({ color: 0xc76bff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    this.anexusArc = new THREE.Mesh(arcGeo, arcMat);
    this.anexusArc.position.set(0.2, -0.05, -0.95);
    this.anexusArc.rotation.set(0.15, 0.1, -0.8);
    this.anexusArc.renderOrder = 51;
    this.camera.add(this.anexusArc);
    this.anexusArc.visible = false;

    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004));
    this.sel3d = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.7 }));
    this.sel3d.visible = false;
    this.scene.add(this.sel3d);
    this.crackTex = new THREE.CanvasTexture(buildCrackCanvas());
    this.crackTex.magFilter = this.crackTex.minFilter = THREE.NearestFilter;
    this.crackTex.colorSpace = THREE.SRGBColorSpace;
    this.crackTex.repeat.set(0.1, 1);
    this.crack = new THREE.Mesh(
      new THREE.BoxGeometry(1.008, 1.008, 1.008),
      new THREE.MeshBasicMaterial({ map: this.crackTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    );
    this.crack.visible = false;
    this.scene.add(this.crack);

    const self = this;
    this.mobCtx = {
      get world() { return self.world!; },
      get player() { return self.p as unknown as MobCtx["player"]; },
      get daylight() { return self.sky.env.day; },
      get difficulty() { return self.difficulty; },
      particles: this.particles,
      hurtPlayer: (d, fx, fz) => this.hurt(d, fx, fz),
      spawnDrop: (id, n, x, y, z) => this.spawnDrop(id, n, x, y, z),
      spawnArrow: (x, y, z, vx, vy, vz, fp) => this.spawnArrow(x, y, z, vx, vy, vz, fp),
      explode: (x, y, z, r) => this.explode(x, y, z, r),
      sfx: (n) => sfx.play(n),
    };

    this.minimapCanvas = document.createElement("canvas");
    this.minimapCanvas.width = this.minimapCanvas.height = 64;

    this.applySettings();
    this.bindInput();
    window.addEventListener("resize", () => this.resize());
    this.resize();
    void this.refreshWorlds();
    this.net.onMessage = (from, m) => this.onNet(from, m);
    this.net.onLeave = (id) => this.onPeerLeave(id);
    this.net.onClosed = (reason) => this.onNetClosed(reason);
    if (!this.started) {
      this.started = true;
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.loop);
    }
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * this.settings.resolution;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
  }

  applySettings() {
    const s = this.settings;
    sfx.setVolume(s.volume);
    this.shadows.setSize(s.shadows === 0 ? 0 : s.shadows === 1 ? 1024 : 2048);
    this.mats.uniforms.uBright.value = 1 / clamp(s.brightness, 0.6, 1.8);
    this.camera.far = Math.max(700, s.renderDistance * 16 * 3);
    this.camera.updateProjectionMatrix();
    storeSettings(s);
    if (this.renderer) this.resize();
  }
  setSetting<K extends keyof Settings>(k: K, v: Settings[K]) {
    this.settings[k] = v;
    this.applySettings();
    this.emit();
  }

  // ======================================================================= world lifecycle
  async refreshWorlds() {
    this.worlds = await listWorlds();
    this.emit();
  }

  private clearWorld() {
    if (this.world) {
      for (const c of this.world.chunks.values()) this.disposeChunkMeshes(c);
    }
    this.mobs.forEach((m) => this.scene.remove(m.rig.root));
    this.drops.forEach((d) => this.scene.remove(d.mesh));
    this.arrows.forEach((a) => this.scene.remove(a.mesh));
    this.remotes.forEach((r) => this.scene.remove(r.rig.root));
    this.mobs = []; this.drops = []; this.arrows = []; this.remotes.clear(); this.peers.clear();
    this.genQueue = [];
    this.lastPcx = NaN;
    this.nexusReturn = null; this.nexusPortalCooldown = 0; this.nexusArenaBuilt = false;
    this.blodReturn = null; this.blodPortalCooldown = 0;
    this.skyReturn = null; this.skyPortalCooldown = 0;
    this.overworld = null; this.nexusWorld = null; this.blodWorld = null; this.skyWorld = null; this.thirdPerson = false;
    this.world = null;
    this.breaking = null;
    this.selfAvatar.rig.root.remove(this.selfAvatar.rig.root.children.find((c) => (c as THREE.Sprite).isSprite) ?? new THREE.Object3D());
    this.scene.add(this.selfAvatar.rig.root);
    this.selfAvatar.rig.root.visible = false;
    this.skinInput = document.createElement("input");
    this.skinInput.type = "file";
    this.skinInput.accept = "image/*";
    this.skinInput.hidden = true;
    this.skinInput.addEventListener("change", () => { const f = this.skinInput?.files?.[0]; if (f) void this.loadSkin(f); });
    document.body.appendChild(this.skinInput);
    this.skinData = localStorage.getItem("nexus-skin-image") ?? "";
    if (this.skinData) this.applySkin(this.skinData);
  }

  pickSkin() { this.skinInput?.click(); }

  private async loadSkin(file: File) {
    if (!file.type.startsWith("image/")) { this.notify("Escolha um arquivo de imagem."); return; }
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas"); canvas.width = 64; canvas.height = 64;
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingEnabled = false;
      const side = Math.min(bitmap.width, bitmap.height);
      ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 64, 64);
      bitmap.close();
      this.skinData = canvas.toDataURL("image/png");
      localStorage.setItem("nexus-skin-image", this.skinData);
      this.applySkin(this.skinData);
      this.notify("Skin quadrada importada e aplicada ao personagem.");
    } catch { this.notify("Não foi possível ler essa imagem. Tente PNG, JPG ou WebP."); }
  }

  private applySkin(data: string) {
    const image = new Image();
    image.onload = () => {
      const texture = new THREE.Texture(image); texture.colorSpace = THREE.SRGBColorSpace; texture.magFilter = THREE.NearestFilter; texture.minFilter = THREE.NearestFilter; texture.needsUpdate = true;
      for (const mat of this.selfAvatar.rig.mats) { mat.map = texture; mat.color.set(0xffffff); mat.needsUpdate = true; }
    };
    image.src = data;
  }

  startBackdrop() {
    this.clearWorld();
    const seed = Math.floor(Math.random() * 2 ** 31);
    this.world = new World(seed, { type: "normal", structures: true });
    const sp = this.world.terrain.findSpawn();
    this.spawn = sp;
    this.p.x = sp.x; this.p.z = sp.z; this.p.y = sp.y + 14;
    this.mode = "menu";
    this.overlay = "none";
    this.time = 0.12;
    this.weather = { kind: "clear", level: 0, target: 0, timer: 999 };
    this.hand.visible = false;
    this.emit();
  }

  async createWorld(o: CreateOpts) {
    const seedText = o.seedText.trim();
    const seed = seedText ? (/^-?\d+$/.test(seedText) ? parseInt(seedText, 10) | 0 : strToSeed(seedText)) : Math.floor(Math.random() * 2 ** 31);
    const meta: WorldMeta = {
      id: "w" + Date.now().toString(36), name: o.name.trim() || "Novo Mundo", seed, seedText: seedText || String(seed), type: o.type,
      mode: o.mode, difficulty: o.difficulty, structures: o.structures, created: Date.now(), played: Date.now(),
    };
    await this.startWorld(meta, null);
  }
  async playWorld(meta: WorldMeta) {
    const data = await loadWorldData(meta.id);
    await this.startWorld(meta, data);
  }
  async removeWorld(id: string) {
    await deleteWorld(id);
    await this.refreshWorlds();
  }

  private async startWorld(meta: WorldMeta, data: SaveData | null, remote?: WelcomeMsg) {
    this.clearWorld();
    this.meta = meta;
    this.mode = "loading";
    this.overlay = "none";
    this.loadProgress = 0;
    this.difficulty = meta.difficulty;
    const world = new World(meta.seed, { type: meta.type, structures: meta.structures });
    this.overworld = world;
    const nexusWorld = new World(meta.seed ^ 0x4e455855, { type: "nexus", structures: false });
    this.nexusWorld = nexusWorld;
    this.blodWorld = new World(meta.seed ^ 0x424c4f44, { type: "blod", structures: false });
    this.skyWorld = new World(meta.seed ^ 0x534b5921, { type: "sky", structures: false });
    this.world = world;
    const blockChange = (x: number, y: number, z: number, _o: number, id: number) => {
      if (GRAVITY[id]) this.fallQ.push(x, y, z);
      this.fallQ.push(x, y + 1, z);
    };
    world.onBlockChange = blockChange;
    nexusWorld.onBlockChange = blockChange;
    this.blodWorld.onBlockChange = blockChange;
    this.skyWorld.onBlockChange = blockChange;
    this.inv = emptySlots(36);
    this.grid = emptySlots(9);
    this.cursor = null;
    this.containers.clear();
    this.furnaces.clear();
    this.claims = [];
    this.sel = 0;
    Object.assign(this.p, { vx: 0, vy: 0, vz: 0, hp: 20, food: 20, sat: 5, exh: 0, air: 15, flying: false, dead: false, invuln: 1 });
    this.p.creative = meta.mode === "creative";
    this.time = 0.08;
    this.weather = { kind: "clear", level: 0, target: 0, timer: 150 + Math.random() * 200 };
    this.spawn = world.terrain.findSpawn();
    this.p.x = this.spawn.x; this.p.y = this.spawn.y; this.p.z = this.spawn.z;
    this.p.yaw = 0; this.p.pitch = 0;
    if (data) {
      world.importEdits(data.edits);
      nexusWorld.importEdits(data.nexusEdits ?? {});
      this.blodWorld.importEdits(data.blodEdits ?? {});
      this.skyWorld.importEdits(data.skyEdits ?? {});
      this.spawn = data.spawn;
      Object.assign(this.p, { x: data.player.x, y: data.player.y, z: data.player.z, yaw: data.player.yaw, pitch: data.player.pitch, hp: data.player.hp, food: data.player.food, sat: data.player.sat, flying: data.player.flying });
      this.inv = data.player.inv.length === 36 ? data.player.inv : emptySlots(36);
      this.sel = data.player.sel;
      this.time = data.time;
      Object.entries(data.containers).forEach(([k, v]) => this.containers.set(k, v));
      Object.entries(data.furnaces).forEach(([k, v]) => {
        const f = new Furnace();
        Object.assign(f, { slots: v.slots, burn: v.burn, burnMax: v.burnMax, prog: v.prog });
        this.furnaces.set(k, f);
      });
      this.claims = data.claims ?? [];
      if (data.dimension === "nexus") {
        const pos = data.nexusPlayer ?? { x: 0.5, y: 11, z: 0.5, yaw: 0, pitch: 0 };
        Object.assign(this.p, pos);
        this.nexusReturn = { x: this.spawn.x, y: this.spawn.y, z: this.spawn.z };
        this.world = nexusWorld;
      }
      if (data.dimension === "blod" && this.blodWorld) {
        const pos = data.nexusPlayer ?? { x: 0.5, y: 11, z: 0.5, yaw: 0, pitch: 0 };
        Object.assign(this.p, pos);
        this.blodReturn = { x: this.spawn.x, y: this.spawn.y, z: this.spawn.z };
        this.world = this.blodWorld;
      }
      if (data.dimension === "sky" && this.skyWorld) {
        const pos = data.nexusPlayer ?? { x: 0.5, y: 15, z: 0.5, yaw: 0, pitch: 0 };
        Object.assign(this.p, pos);
        this.skyReturn = { x: this.spawn.x, y: this.spawn.y, z: this.spawn.z };
        this.world = this.skyWorld;
        this.buildSkyArena();
      }
    }
    if (remote) {
      world.importEdits(remote.edits);
      this.claims = remote.claims;
      this.time = remote.time;
      this.weather.kind = remote.weather as "clear";
      this.spawn = remote.spawn;
      this.p.x = remote.spawn.x; this.p.y = remote.spawn.y; this.p.z = remote.spawn.z;
      for (const pl of remote.players) this.addRemote(pl.id, pl.name, pl.color, pl.x, pl.y, pl.z);
    }
    this.hand.visible = true;
    this.handId = -2;
    this.refreshHand();
    this.emit();
  }

  /** Called every frame while loading; flips to playing when the area around the player is meshed. */
  private checkLoaded() {
    const w = this.world!;
    const pcx = Math.floor(this.p.x / 16), pcz = Math.floor(this.p.z / 16);
    let need = 0, have = 0;
    for (let dx = -2; dx <= 2; dx++)
      for (let dz = -2; dz <= 2; dz++) {
        need++;
        const c = w.getChunk(pcx + dx, pcz + dz);
        if (c && c.meshed) have++;
      }
    this.loadProgress = have / need;
    if (have === need) {
      // make sure the player is not buried inside terrain
      let y = Math.floor(this.p.y);
      let guard = 0;
      while (guard++ < 120 && (w.solidAt(Math.floor(this.p.x), y, Math.floor(this.p.z)) || w.solidAt(Math.floor(this.p.x), y + 1, Math.floor(this.p.z)))) y++;
      if (y > Math.floor(this.p.y)) this.p.y = y + 0.01;
      this.p.fallPeak = this.p.y;
      this.mode = "playing";
      // Touch devices use the on-screen controls and never acquire pointer lock.
      // Showing the desktop "click to play" help overlay here blocked the whole game on Android.
      this.overlay = this.locked || this.touchCapable ? "none" : "help";
      this.notify(this.meta ? `Bem-vindo a ${this.meta.name}!` : "");
      this.emit();
    } else this.emit();
  }

  buildSave(): SaveData | null {
    if (!this.world || !this.meta) return null;
    const containers: Record<string, Slots> = {};
    this.containers.forEach((v, k) => (containers[k] = v));
    const furnaces: Record<string, FurnaceSave> = {};
    this.furnaces.forEach((f, k) => (furnaces[k] = { slots: f.slots, burn: f.burn, burnMax: f.burnMax, prog: f.prog }));
    const inNexus = this.world === this.nexusWorld;
    const inBlod = this.world === this.blodWorld;
    const inSky = this.world === this.skyWorld;
    return {
      player: { x: this.p.x, y: this.p.y, z: this.p.z, yaw: this.p.yaw, pitch: this.p.pitch, hp: this.p.hp, food: this.p.food, sat: this.p.sat, inv: this.inv, sel: this.sel, flying: this.p.flying },
      time: this.time, edits: (inNexus || inBlod || inSky ? this.overworld : this.world)!.exportEdits(), containers, furnaces, claims: this.claims, spawn: this.spawn,
      nexusEdits: (inNexus ? this.world : this.nexusWorld)?.exportEdits() ?? {},
      blodEdits: (inBlod ? this.world : this.blodWorld)?.exportEdits() ?? {},
      skyEdits: (inSky ? this.world : this.skyWorld)?.exportEdits() ?? {},
      dimension: inBlod ? "blod" : inSky ? "sky" : inNexus ? "nexus" : "overworld",
      nexusPlayer: inNexus || inBlod || inSky ? { x: this.p.x, y: this.p.y, z: this.p.z, yaw: this.p.yaw, pitch: this.p.pitch } : undefined,
    };
  }
  async saveNow() {
    if (this.net.role === "client" || !this.meta || this.meta.id === "remote") return;
    const data = this.buildSave();
    if (!data) return;
    this.meta.played = Date.now();
    try { await saveWorld(this.meta, data); } catch (e) { console.warn("save failed", e); }
  }
  async quitToMenu() {
    await this.saveNow();
    this.leaveNet();
    this.closeCursor();
    if (document.pointerLockElement) document.exitPointerLock();
    this.overlay = "none";
    this.startBackdrop();
    await this.refreshWorlds();
  }

  // ======================================================================= input
  private get touchCapable() {
    return (typeof navigator !== "undefined" && navigator.maxTouchPoints > 0)
      || (typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches);
  }
  requestLock() {
    if (this.touchCapable) return;
    sfx.unlock();
    try { void (this.canvas.requestPointerLock() as unknown as Promise<void>)?.catch?.(() => {}); } catch { /* ignore */ }
  }
  touchLook(dx: number, dy: number) {
    if (this.mode !== "playing" || this.overlay !== "none") return;
    const scale = 0.0042 * this.settings.sensitivity;
    this.p.yaw -= clamp(dx * scale, -0.18, 0.18);
    this.p.pitch = clamp(this.p.pitch - clamp(dy * scale, -0.18, 0.18) * (this.settings.invertY ? -1 : 1), -1.55, 1.55);
  }
  touchMove(x: number, y: number) {
    for (const k of ["KeyW", "KeyA", "KeyS", "KeyD"]) this.keys.delete(k);
    if (Math.abs(x) > 0.22) this.keys.add(x < 0 ? "KeyA" : "KeyD");
    if (Math.abs(y) > 0.22) this.keys.add(y < 0 ? "KeyW" : "KeyS");
    this.p.sprint = y < -0.82;
  }
  touchKey(code: string, down: boolean) {
    if (down) this.keys.add(code); else this.keys.delete(code);
  }
  touchBreak(down: boolean) { this.mouseL = down; }
  touchPlace(down: boolean) {
    if (down && !this.mouseR) { this.placeCd = 0; this.onRightPress(); }
    this.mouseR = down;
    if (!down) this.eatT = 0;
  }
  touchMenu(action: "pause" | "inventory" | "next" | "previous") {
    if (this.mode !== "playing") return;
    if (action === "pause") this.setOverlay(this.overlay === "pause" ? "none" : "pause");
    else if (action === "inventory") this.setOverlay(this.overlay === "inventory" ? "none" : "inventory");
    else if (action === "next") this.setSel((this.sel + 1) % 9);
    else this.setSel((this.sel + 8) % 9);
  }
  private bindInput() {
    window.addEventListener("keydown", (e) => this.onKey(e, true));
    window.addEventListener("keyup", (e) => this.onKey(e, false));
    document.addEventListener("mousemove", (e) => {
      if (!this.locked || this.mode !== "playing" || this.overlay !== "none") return;
      const s = 0.0022 * this.settings.sensitivity;
      // Pointer lock can report a large accumulated delta after regaining
      // focus. Cap each frame's rotation so the view never snaps across the map.
      const maxTurn = 0.18;
      const dx = clamp(e.movementX * s, -maxTurn, maxTurn);
      const dy = clamp(e.movementY * s, -maxTurn, maxTurn);
      this.p.yaw -= dx;
      this.p.pitch = clamp(this.p.pitch - dy * (this.settings.invertY ? -1 : 1), -1.55, 1.55);
    });
    this.canvas.addEventListener("mousedown", (e) => {
      sfx.unlock();
      if (this.mode !== "playing") return;
      if (!this.locked && this.overlay === "none") { this.requestLock(); return; }
      if (!this.locked || this.overlay !== "none") return;
      if (e.button === 0) { this.mouseL = true; }
      if (e.button === 2) { this.mouseR = true; this.placeCd = 0; this.onRightPress(); }
    });
    window.addEventListener("mouseup", (e) => {
      if (e.button === 0) this.mouseL = false;
      if (e.button === 2) { this.mouseR = false; this.eatT = 0; }
    });
    this.canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("wheel", (e) => {
      if (this.mode !== "playing" || this.overlay !== "none") return;
      this.setSel((this.sel + (e.deltaY > 0 ? 1 : -1) + 9) % 9);
    }, { passive: true });
    document.addEventListener("pointerlockchange", () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) {
        this.mouseL = this.mouseR = false;
        if (this.mode === "playing" && !this.touchCapable) {
          if (this.overlay === "none") this.setOverlay("pause");
          else if (this.overlay === "chat") this.setOverlay("none");
        }
      } else if (this.overlay === "help" || this.overlay === "pause") this.setOverlay("none");
      this.emit();
    });
    window.addEventListener("blur", () => { this.keys.clear(); this.mouseL = this.mouseR = false; });
  }

  private onKey(e: KeyboardEvent, down: boolean) {
    const tag = (e.target as HTMLElement | null)?.tagName;
    const typing = tag === "INPUT" || tag === "TEXTAREA";
    if (down && typing) {
      if (e.code === "Escape" && this.overlay === "chat") this.setOverlay("none");
      return;
    }
    if (!down) { this.keys.delete(e.code); return; }
    if (e.code === "F5" && this.mode === "playing") { e.preventDefault(); this.thirdPerson = !this.thirdPerson; this.selfAvatar.rig.root.visible = this.thirdPerson; this.notify(this.thirdPerson ? "Câmera em terceira pessoa" : "Câmera em primeira pessoa"); return; }
    if (e.repeat && e.code !== "KeyW") { if (["Space", "Tab"].includes(e.code)) e.preventDefault(); return; }
    this.keys.add(e.code);
    if (this.mode !== "playing") return;
    const ov = this.overlay;
    if (e.code === "Escape") {
      if (["inventory", "table", "furnace", "chest", "claims", "settings", "host", "help"].includes(ov)) { this.closeUI(); }
      return;
    }
    if (e.code === "F3") { e.preventDefault(); this.showDebug = !this.showDebug; this.emit(); return; }
    if (ov === "inventory" || ov === "table" || ov === "furnace" || ov === "chest") {
      if (e.code === "KeyE") this.closeUI();
      return;
    }
    if (ov !== "none") return;
    switch (e.code) {
      case "KeyE": this.setOverlay("inventory"); if (document.pointerLockElement) document.exitPointerLock(); break;
      case "KeyT": case "Enter": e.preventDefault(); this.chatPrefill = ""; this.setOverlay("chat"); break;
      case "Slash": e.preventDefault(); this.chatPrefill = "/"; this.setOverlay("chat"); break;
      case "KeyF": if (this.p.creative) { this.p.flying = !this.p.flying; this.notify(this.p.flying ? "Voo ativado" : "Voo desativado"); } break;
      case "KeyM": this.setSetting("minimap", !this.settings.minimap); break;
      case "KeyK": this.pickSkin(); break;
      case "KeyQ": this.dropHeld(e.ctrlKey); break;
      case "Space":
        e.preventDefault();
        if (this.p.creative) {
          const now = performance.now();
          if (now - this.lastSpace < 300) { this.p.flying = !this.p.flying; this.p.vy = 0; }
          this.lastSpace = now;
        }
        break;
      case "KeyW": {
        const now = performance.now();
        if (!e.repeat) { if (now - this.lastW < 280) this.p.sprint = true; this.lastW = now; }
        break;
      }
      default:
        if (e.code.startsWith("Digit")) {
          const n = parseInt(e.code.slice(5), 10);
          if (n >= 1 && n <= 9) this.setSel(n - 1);
        }
    }
  }

  setOverlay(o: Overlay) {
    this.overlay = o;
    this.emit();
  }
  closeUI() {
    this.closeCursor();
    // return grid contents
    for (let i = 0; i < 9; i++) {
      const s = this.grid[i];
      if (s) { const left = addItem(this.inv, s.id, s.n, s.d); if (left > 0) this.spawnDrop(s.id, left, this.p.x, this.p.y + 1, this.p.z); this.grid[i] = null; }
    }
    this.craftOut = null;
    this.openCont = null;
    this.overlay = "none";
    this.refreshHand();
    this.emit();
    if (this.mode === "playing" && !this.locked) this.requestLock();
  }
  private closeCursor() {
    if (this.cursor) {
      const c = this.cursor;
      const left = addItem(this.inv, c.id, c.n, c.d);
      if (left > 0) this.spawnDrop(c.id, left, this.p.x, this.p.y + 1, this.p.z);
      this.cursor = null;
    }
  }
  setSel(i: number) {
    this.sel = i;
    this.selChangedAt = performance.now();
    this.breaking = null;
    this.eatT = 0;
    this.refreshHand();
    this.emit();
  }
  notify(text: string) {
    this.toast = { text, t: performance.now() };
    this.emit();
  }
  held(): Stack | null { return this.inv[this.sel]; }

  // ======================================================================= main loop
  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    try {
      this.step(dt);
      this.render(dt, now / 1000);
    } catch (e) {
      if (!this.errorOnce) { this.errorOnce = true; console.error("frame error", e); }
    }
  };

  private step(dt: number) {
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc > 0.5) { this.debug.fps = Math.round(this.fpsN / this.fpsAcc); this.fpsAcc = 0; this.fpsN = 0; }
    const w = this.world;
    if (!w) return;
    if (this.mode === "menu") {
      this.menuAngle += dt * 0.05;
      const cx = this.spawn.x, cz = this.spawn.z;
      this.p.x = cx + Math.cos(this.menuAngle) * 30;
      this.p.z = cz + Math.sin(this.menuAngle) * 30;
      this.time = (this.time + dt / 400) % 1;
      this.streamChunks(14, 5);
      return;
    }
    if (this.mode === "loading") {
      this.streamChunks(40, Math.max(3, Math.min(this.settings.renderDistance, 6)));
      this.checkLoaded();
      return;
    }
    const paused = this.overlay === "pause" && this.net.role === "none";
    if (!paused) this.simulate(dt);
    this.streamChunks(7, this.settings.renderDistance);
    this.hudT -= dt;
    if (this.hudT <= 0) { this.hudT = 0.1; this.updateDebug(); this.emit(); }
    this.autosaveT -= dt;
    if (this.autosaveT <= 0) { this.autosaveT = 30; void this.saveNow(); }
  }

  private simulate(dt: number) {
    const w = this.world!;
    const p = this.p;
    if (this.net.role !== "client") {
      this.time = (this.time + dt / DAY_LENGTH) % 1;
      this.updateWeather(dt);
    } else {
      this.time = (this.time + dt / DAY_LENGTH) % 1;
      this.weather.level += (this.weather.target - this.weather.level) * Math.min(1, dt * 0.2);
    }
    if (!p.dead) this.updatePlayer(dt);
    this.nexusPortalCooldown = Math.max(0, this.nexusPortalCooldown - dt);
    this.blodPortalCooldown = Math.max(0, this.blodPortalCooldown - dt);
    this.skyPortalCooldown = Math.max(0, this.skyPortalCooldown - dt);
    this.checkNexusPortal();
    this.checkBlodPortal();
    this.checkSkyPortal();
    this.updateInteraction(dt);
    this.tickFall(dt);
    this.updateFurnaces(dt);
    // entities
    for (const m of this.mobs) {
      m.update(dt, this.mobCtx);
      const d = Math.hypot(m.x - p.x, m.z - p.z);
      if (d > 100 && m.kind !== "nexus_boss") m.dead = true;
    }
    this.mobs = this.mobs.filter((m) => {
      if (m.dead) { this.scene.remove(m.rig.root); return false; }
      return true;
    });
    this.updateDrops(dt);
    for (const a of this.arrows) a.update(dt, this.mobCtx, this.mobs);
    this.arrows = this.arrows.filter((a) => { if (a.dead) { this.scene.remove(a.mesh); return false; } return true; });
    this.trySpawn(dt);
    this.remotes.forEach((r) => r.update(dt));
    this.particles.update(dt);
    if (p.invuln > 0) p.invuln -= dt;
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.2);
    this.swing = Math.max(0, this.swing - dt * 4.5);
    this.attackCd -= dt; this.breakCd -= dt; this.placeCd -= dt; this.bowCd -= dt;
    this.checkClaimTitle();
    this.netTick(dt);
    if (!w.hasChunkAt(p.x, p.z)) { p.vy = 0; }
  }

  // ======================================================================= player
  private materialSound(id: number, action: "step" | "break"): string | null {
    const prefix = action === "step" ? "step" : "break";
    if (id === B.GRAVEL) return `${prefix}-gravel`;
    if ([B.LOG, B.PLANKS, B.TABLE, B.CHEST, B.LOOT_CHEST].includes(id)) return `${prefix}-wood`;
    if ([B.GRASS, B.DIRT, B.SNOW_GRASS, B.PATH, B.TALLGRASS, B.FLOWER_R, B.FLOWER_Y, B.DEADBUSH].includes(id)) {
      // O áudio gravado de grama fica reservado para quebrar blocos; passos usam o som genérico.
      return action === "break" ? "break-grass" : null;
    }
    if ([B.STONE, B.COBBLE, B.COAL_ORE, B.IRON_ORE, B.GOLD_ORE, B.AZURITE_ORE, B.DEEPSTONE, B.SANDSTONE, B.BRICKS, B.MOSSY, B.STONEBRICK].includes(id)) return `${prefix}-stone`;
    return null;
  }

  private updatePlayer(dt: number) {
    const p = this.p, w = this.world!;
    const ui = this.overlay !== "none" && this.overlay !== "chat";
    const k = (c: string) => !ui && this.keys.has(c);
    let fz = (k("KeyW") || k("ArrowUp") ? 1 : 0) - (k("KeyS") || k("ArrowDown") ? 1 : 0);
    const fx = (k("KeyD") || k("ArrowRight") ? 1 : 0) - (k("KeyA") || k("ArrowLeft") ? 1 : 0);
    if (this.overlay === "chat") fz = 0;
    p.sneak = k("ShiftLeft") || k("ShiftRight");
    if (!k("KeyW")) p.sprint = false;
    if ((k("ControlLeft") || k("KeyR")) && fz > 0) p.sprint = true;
    if (p.sneak || (!p.creative && p.food <= 6)) p.sprint = false;
    const bx = Math.floor(p.x), bz = Math.floor(p.z);
    // Check the whole horizontal player footprint. At a shoreline the center
    // can already overlap the bank while most of the body is still in water;
    // center-only sampling then switches gravity on too early and traps jumps.
    const minBx = Math.floor(p.x - p.hw + 0.02), maxBx = Math.floor(p.x + p.hw - 0.02);
    const minBz = Math.floor(p.z - p.hw + 0.02), maxBz = Math.floor(p.z + p.hw - 0.02);
    const sampleLiquid = (y: number, liquid: number) => {
      for (let z = minBz; z <= maxBz; z++) for (let x = minBx; x <= maxBx; x++)
        if (w.getBlock(x, y, z) === liquid) return true;
      return false;
    };
    const feetY = Math.floor(p.y + 0.3), bodyY = Math.floor(p.y + 1.0);
    const feet = w.getBlock(bx, feetY, bz);
    const body = w.getBlock(bx, bodyY, bz);
    const eyeH = p.sneak ? 1.32 : 1.62;
    const head = w.getBlock(bx, Math.floor(p.y + eyeH), bz);
    const wasWater = p.inWater;
    p.inWater = sampleLiquid(feetY, B.WATER) || sampleLiquid(bodyY, B.WATER);
    p.headWater = head === B.WATER;
    p.inLava = sampleLiquid(feetY, B.LAVA) || sampleLiquid(bodyY, B.LAVA);
    if (p.inWater && !wasWater && p.vy < -3) sfx.play("splash");
    p.h = p.sneak ? 1.5 : 1.8;

    const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
    let wx = -sy * fz + cy * fx, wz = -cy * fz - sy * fx;
    const wl = Math.hypot(wx, wz);
    if (wl > 0) { wx /= wl; wz /= wl; }
    const moving = wl > 0;
    let speed = p.sneak ? 1.5 : p.sprint ? 5.9 : 4.3;
    if (p.inWater) speed = 2.4;
    if (p.inLava) speed = 1.4;
    if (p.flying) speed = p.sprint || k("ControlLeft") ? 20 : 11;
    const space = k("Space");
    if (p.flying) {
      const k2 = Math.min(1, dt * 8);
      p.vx += (wx * speed - p.vx) * k2;
      p.vz += (wz * speed - p.vz) * k2;
      const up = (space ? 1 : 0) - (p.sneak ? 1 : 0);
      p.vy += (up * (speed * 0.7) - p.vy) * k2;
    } else {
      const acc = p.onGround ? 11 : p.inWater ? 5 : 2.6;
      const k2 = Math.min(1, dt * acc);
      p.vx += (wx * speed - p.vx) * k2;
      p.vz += (wz * speed - p.vz) * k2;
      if (p.inWater || p.inLava) {
        p.vy -= 9 * dt;
        if (p.vy < -3) p.vy = -3;
        if (space) {
          // Give swim-jumping enough lift to clear a one-block shoreline lip.
          p.vy = Math.min(p.vy + 24 * dt, p.inLava ? 2 : 4.2);
          if (p.inWater) p.vy = Math.max(p.vy, 5.2);
        }
      } else {
        p.vy = Math.max(p.vy - 29 * dt, -55);
        if (space && p.onGround) {
          p.vy = 8.9;
          if (p.sprint) { p.vx += wx * 1.5; p.vz += wz * 1.5; }
          this.addExhaustion(p.sprint ? 0.2 : 0.05);
        }
      }
    }
    if (p.sneak && p.onGround && !p.flying) {
      // sneaking: do not walk off ledges
      const nx = p.x + p.vx * dt, nz = p.z + p.vz * dt;
      if (!w.solidAt(Math.floor(nx), Math.floor(p.y - 0.5), Math.floor(p.z))) p.vx = 0;
      if (!w.solidAt(Math.floor(p.x), Math.floor(p.y - 0.5), Math.floor(nz))) p.vz = 0;
    }
    const wasGround = p.onGround;
    moveBody(w, p, dt);
    if (p.flying && p.onGround) p.flying = false;
    // fall damage
    if (p.vy < 0 && !p.onGround && !p.inWater && !p.flying) p.fallPeak = Math.max(p.fallPeak, p.y);
    if (p.onGround || p.inWater || p.flying || p.inLava) {
      if (p.onGround && !wasGround && !p.inWater && !p.flying) {
        const dist = p.fallPeak - p.y;
        if (dist > 3.3) { this.hurt(Math.ceil(dist - 3), 0, 0, true); sfx.play("hit"); }
      }
      p.fallPeak = p.y;
    }
    // footsteps
    if (p.onGround && moving) {
      this.stepDist += Math.hypot(p.vx, p.vz) * dt;
      this.bobT += Math.hypot(p.vx, p.vz) * dt * 1.9;
      if (this.stepDist > 2.2) {
        this.stepDist = 0;
        const floorId = w.getBlock(Math.floor(p.x), Math.floor(p.y - 0.05), Math.floor(p.z));
        const grassLikeFloor = [B.GRASS, B.DIRT, B.SNOW_GRASS, B.PATH, B.TALLGRASS, B.FLOWER_R, B.FLOWER_Y, B.DEADBUSH].includes(floorId);
        // Não reproduz o áudio de terra/grama ao caminhar; ele fica para quebrar/colocar blocos.
        if (!grassLikeFloor) sfx.play(this.materialSound(floorId, "step") ?? "step");
      }
    }
    if (p.y < -30) { p.y = 60; p.vy = 0; this.hurt(4, 0, 0, true); }
    // survival upkeep
    this.underwater = p.headWater;
    if (!p.creative) {
      this.addExhaustion(dt * (p.sprint && moving ? 0.17 : moving ? 0.04 : 0.01));
      if (p.food >= 18 && p.hp < 20) {
        this.regenT += dt;
        if (this.regenT >= 3.5) { this.regenT = 0; p.hp = Math.min(20, p.hp + 1); this.addExhaustion(1.2); }
      } else if (p.food <= 0) {
        this.regenT += dt;
        if (this.regenT >= 4) { this.regenT = 0; this.hurt(1, 0, 0, true); }
      } else this.regenT = 0;
      if (p.headWater) {
        p.air -= dt;
        if (p.air <= 0) { p.air = 0; this.drownT += dt; if (this.drownT >= 1) { this.drownT = 0; this.hurt(2, 0, 0, true); } }
      } else { p.air = Math.min(15, p.air + dt * 5); this.drownT = 0; }
      if (p.inLava) { this.lavaT += dt; if (this.lavaT >= 0.5) { this.lavaT = 0; this.hurt(4, 0, 0, true); } } else this.lavaT = 0;
    } else { p.air = 15; p.hp = 20; p.food = 20; }
  }
  private regenT = 0;
  private drownT = 0;
  private lavaT = 0;

  private addExhaustion(v: number) {
    const p = this.p;
    if (p.creative) return;
    p.exh += v;
    while (p.exh >= 4) {
      p.exh -= 4;
      if (p.sat > 0) p.sat = Math.max(0, p.sat - 1);
      else p.food = Math.max(0, p.food - 1);
    }
  }

  hurt(dmg: number, fx: number, fz: number, bypass = false) {
    const p = this.p;
    if (p.creative || p.dead) return;
    if (p.invuln > 0 && !bypass) return;
    p.hp -= dmg;
    p.invuln = bypass ? Math.max(p.invuln, 0.2) : 0.6;
    this.damageFlash = 1;
    sfx.play("hurt");
    if (!bypass && (fx || fz)) {
      const dx = p.x - fx, dz = p.z - fz, l = Math.hypot(dx, dz) || 1;
      p.vx += (dx / l) * 6; p.vz += (dz / l) * 6; p.vy = Math.max(p.vy, 4.5);
    }
    if (p.hp <= 0) { p.hp = 0; this.die(); }
  }
  private die() {
    const p = this.p;
    p.dead = true;
    this.playerRagdollT = 0;
    this.thirdPerson = true;
    sfx.play("die");
    this.dying = "Você morreu!";
    for (let i = 0; i < 36; i++) {
      const s = this.inv[i];
      if (s) { this.spawnDrop(s.id, s.n, p.x, p.y + 1, p.z, s.d); this.inv[i] = null; }
    }
    this.closeCursor();
    this.overlay = "dead";
    if (document.pointerLockElement) document.exitPointerLock();
    this.emit();
  }
  respawn() {
    const p = this.p;
    this.playerRagdollT = -1;
    Object.assign(p, { hp: 20, food: 20, sat: 5, exh: 0, air: 15, dead: false, vx: 0, vy: 0, vz: 0, invuln: 2, flying: false });
    p.x = this.spawn.x; p.y = this.spawn.y + 1; p.z = this.spawn.z; p.fallPeak = p.y;
    this.overlay = "none";
    this.refreshHand();
    this.emit();
    this.requestLock();
  }

  // ======================================================================= interaction
  private eye() {
    return this.tmpV.set(this.p.x, this.p.y + (this.p.sneak ? 1.32 : 1.62), this.p.z);
  }
  lookDir(out = new THREE.Vector3()) {
    const cp = Math.cos(this.p.pitch);
    return out.set(-Math.sin(this.p.yaw) * cp, Math.sin(this.p.pitch), -Math.cos(this.p.yaw) * cp);
  }
  private reach() { return this.p.creative ? 6.5 : REACH; }

  private updateInteraction(dt: number) {
    const w = this.world!;
    const p = this.p;
    this.target = null;
    this.sel3d.visible = false;
    this.crack.visible = false;
    if (p.dead || this.overlay !== "none") { this.breaking = null; return; }
    const e = this.eye();
    const d = this.lookDir();
    const hit = raycast(w, e.x, e.y, e.z, d.x, d.y, d.z, this.reach());
    this.target = hit;
    const mobHit = this.raycastMob(e, d, hit ? hit.dist : this.reach());
    if (hit && !mobHit) {
      this.sel3d.visible = true;
      this.sel3d.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
    }
    const heldS = this.held();
    const heldD = heldS ? itemDef(heldS.id) : null;
    // attack
    if (this.mouseL && mobHit) {
      this.breaking = null;
      if (this.attackCd <= 0) {
        this.attackCd = heldD?.tool?.kind === "sword" ? 0.38 : 0.5;
        let dmg = heldS?.id === I.ANEXUS ? Number.MAX_SAFE_INTEGER : heldD?.tool ? heldD.tool.dmg : 1;
        if (heldD?.tool?.kind === "bow") dmg = 1;
        mobHit.mob.hurt(dmg, p.x, p.z, this.mobCtx);
        this.swing = 1;
        this.playAnexusAttack();
        this.wear(1);
        this.addExhaustion(0.1);
      }
    } else if (this.mouseL && hit) {
      const id = hit.id;
      if (!this.breaking || this.breaking.x !== hit.x || this.breaking.y !== hit.y || this.breaking.z !== hit.z || this.breaking.sel !== this.sel) {
        this.breaking = { x: hit.x, y: hit.y, z: hit.z, t: 0, sel: this.sel };
      }
      if (this.breakCd <= 0) {
        const bt = breakTime(id, heldD);
        if (HARD[id] < 0 && !p.creative) { this.breaking.t = 0; }
        else {
          this.breaking.t += dt;
          this.swing = Math.max(this.swing, 0.55);
          this.playAnexusAttack();
          const need = p.creative ? 0.0 : bt.time;
          this.breakProgress = need <= 0 ? 1 : this.breaking.t / need;
          if (Math.random() < dt * 9) this.blockParticles(hit.x, hit.y, hit.z, id, 1);
          if (this.breakProgress >= 1) {
            this.breakBlock(hit.x, hit.y, hit.z, bt.harvest);
            this.breaking = null;
            this.breakCd = p.creative ? 0.2 : 0.12;
          } else {
            this.crack.visible = true;
            this.crack.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
            this.crackTex.offset.x = Math.min(9, Math.floor(this.breakProgress * 10)) * 0.1;
          }
        }
      }
    } else this.breaking = null;
    // right-hold: repeat placing / eating
    if (this.mouseR) {
      if (heldD?.food && (p.food < 20 || false) && !p.creative) {
        this.eatT += dt;
        if (this.eatT > 1.3) { this.eatT = 0; this.eat(); }
      } else if (heldD?.block && this.placeCd <= 0) { this.placeCd = 0.22; this.onRightPress(); }
    }
  }

  private raycastMob(o: THREE.Vector3, d: THREE.Vector3, maxDist: number): { mob: Mob; dist: number } | null {
    let best: { mob: Mob; dist: number } | null = null;
    const max = Math.min(maxDist, this.p.creative ? 6 : 3.6);
    for (const m of this.mobs) {
      if (m.dead) continue;
      let t0 = 0, t1 = max;
      const mn = [m.x - m.hw, m.y, m.z - m.hw], mx = [m.x + m.hw, m.y + m.h, m.z + m.hw];
      const oo = [o.x, o.y, o.z], dd = [d.x, d.y, d.z];
      let ok = true;
      for (let i = 0; i < 3; i++) {
        if (Math.abs(dd[i]) < 1e-8) { if (oo[i] < mn[i] || oo[i] > mx[i]) { ok = false; break; } }
        else {
          let a = (mn[i] - oo[i]) / dd[i], b = (mx[i] - oo[i]) / dd[i];
          if (a > b) [a, b] = [b, a];
          t0 = Math.max(t0, a); t1 = Math.min(t1, b);
          if (t0 > t1) { ok = false; break; }
        }
      }
      if (ok && (!best || t0 < best.dist)) best = { mob: m, dist: t0 };
    }
    return best;
  }

  private wear(n: number) {
    const s = this.held();
    if (!s || this.p.creative) return;
    const t = itemDef(s.id).tool;
    if (!t) return;
    s.d = (s.d ?? 0) + n;
    if (s.d >= t.dur) { this.inv[this.sel] = null; sfx.play("break"); this.notify("Sua ferramenta quebrou!"); this.refreshHand(); }
  }

  private blockParticles(x: number, y: number, z: number, id: number, n: number) {
    if (!this.settings.particles) return;
    const tile = TEX[id * 4 + 2] >= 0 ? TEX[id * 4 + 2] : TEX[id * 4];
    const col = this.atlas.avg[tile] ?? 0x888888;
    this.particles.burst(x + 0.5, y + 0.5, z + 0.5, col, n, 3, 0.8, 1.5);
  }

  canEditAt(x: number, y: number, z: number, who = this.settings.playerName): Claim | null {
    for (const c of this.claims) {
      if (Math.abs(x - c.x) <= c.r && Math.abs(z - c.z) <= c.r && c.owner !== who && !c.trusted.includes(who)) return c;
    }
    void y;
    return null;
  }

  private fluidNeighbor(x: number, y: number, z: number): number {
    const w = this.world!;
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]) {
      const id = w.getBlock(x + dx, y + dy, z + dz);
      if (id === B.WATER) return B.WATER;
    }
    return 0;
  }

  breakBlock(x: number, y: number, z: number, harvest: boolean) {
    const w = this.world!;
    const id = w.getBlock(x, y, z);
    if (id === B.AIR) return;
    const claim = this.canEditAt(x, y, z);
    if (claim) { this.notify(`🔒 Terreno protegido por ${claim.owner}`); sfx.play("click"); return; }
    if (id === B.CLAIM) {
      const c = this.claims.find((cl) => cl.x === x && cl.y === y && cl.z === z);
      if (c && c.owner !== this.settings.playerName) { this.notify("Apenas o dono pode remover a proteção"); return; }
      if (c) this.removeClaim(c.id);
    }
    const key = `${x},${y},${z}`;
    const fill = this.fluidNeighbor(x, y, z);
    w.setBlock(x, y, z, fill);
    this.sendBlock(x, y, z, fill);
    if (!this.p.creative) {
      for (const [did, n] of dropsFor(id, harvest, Math.random)) this.spawnDrop(did, n, x + 0.5, y + 0.4, z + 0.5);
      const cont = this.containers.get(key);
      if (cont) { cont.forEach((s) => s && this.spawnDrop(s.id, s.n, x + 0.5, y + 0.5, z + 0.5, s.d)); this.containers.delete(key); }
      const f = this.furnaces.get(key);
      if (f) { f.slots.forEach((s) => s && this.spawnDrop(s.id, s.n, x + 0.5, y + 0.5, z + 0.5, s.d)); this.furnaces.delete(key); }
      this.wear(1);
      this.addExhaustion(0.03);
    } else { this.containers.delete(key); this.furnaces.delete(key); }
    this.blockParticles(x, y, z, id, 14);
    sfx.play(this.materialSound(id, "break") ?? "break");
    this.swing = 1;
    this.playAnexusAttack();
  }

  private onRightPress() {
    if (this.mode !== "playing" || this.overlay !== "none" || this.p.dead) return;
    const p = this.p, w = this.world!;
    const heldS = this.held();
    const heldD = heldS ? itemDef(heldS.id) : null;
    const hit = this.target;
    if (hit && !p.sneak && hit.id === B.NEXUS_OBSIDIAN && this.activateNexusPortal(hit.x, hit.y, hit.z)) return;
    if (hit && !p.sneak && hit.id === B.BLOD && this.activateBlodPortal(hit.x, hit.y, hit.z)) return;
    if (hit && !p.sneak && hit.id === B.SKY && this.activateSkyPortal(hit.x, hit.y, hit.z)) return;
    // interactive blocks
    if (hit && !p.sneak) {
      const def = BLOCKS[hit.id];
      if (def?.interact) { this.interact(hit.x, hit.y, hit.z, hit.id); return; }
    }
    if (!heldS || !heldD) return;
    if (heldD.tool?.kind === "bow") { this.shoot(); return; }
    if (heldD.food) return; // handled by hold
    if (!heldD.block || !hit) return;
    const px = hit.x + hit.nx, py = hit.y + hit.ny, pz = hit.z + hit.nz;
    if (py < 0 || py >= H) return;
    if (!isReplaceable(w.getBlock(px, py, pz))) return;
    const bid = heldD.block;
    const claim = this.canEditAt(px, py, pz);
    if (claim) { this.notify(`🔒 Terreno protegido por ${claim.owner}`); return; }
    if (SOLID[bid]) {
      if (px + 1 > p.x - p.hw && px < p.x + p.hw && pz + 1 > p.z - p.hw && pz < p.z + p.hw && py + 1 > p.y && py < p.y + p.h) return;
      for (const m of this.mobs) if (px + 1 > m.x - m.hw && px < m.x + m.hw && pz + 1 > m.z - m.hw && pz < m.z + m.hw && py + 1 > m.y && py < m.y + m.h) return;
    }
    if (bid === B.CLAIM && !this.tryClaim(px, py, pz)) return;
    w.setBlock(px, py, pz, bid);
    this.sendBlock(px, py, pz, bid);
    if (!p.creative) { heldS.n--; if (heldS.n <= 0) this.inv[this.sel] = null; this.refreshHand(); }
    sfx.play(bid === B.GRASS || bid === B.SNOW_GRASS ? "place-grass" : "place");
    this.swing = 1;
  }

  private activateNexusPortal(x: number, y: number, z: number) {
    const w = this.world!;
    for (const [dx, dz] of [[1, 0], [0, 1]] as const) {
      for (let left = 0; left <= 2; left++) for (let bottom = 0; bottom <= 3; bottom++) {
        const x0 = x - dx * left, z0 = z - dz * left, y0 = y - bottom;
        let valid = true;
        for (let u = 0; u < 4 && valid; u++) for (let v = 0; v < 5; v++) {
          const frame = u === 0 || u === 3 || v === 0 || v === 4;
          if (frame ? w.getBlock(x0 + dx * u, y0 + v, z0 + dz * u) !== B.NEXUS_OBSIDIAN : !isReplaceable(w.getBlock(x0 + dx * u, y0 + v, z0 + dz * u))) { valid = false; break; }
        }
        if (!valid) continue;
        for (let u = 1; u <= 2; u++) for (let v = 1; v <= 3; v++) {
          const px = x0 + dx * u, pz = z0 + dz * u;
          w.setBlock(px, y0 + v, pz, B.NEXUS_PORTAL); this.sendBlock(px, y0 + v, pz, B.NEXUS_PORTAL);
        }
        this.notify("Portal Nexus aberto! Atravesse para encontrar o Nexus Boss.");
        sfx.play("place");
        return true;
      }
    }
    this.notify("Monte uma moldura de Obsidiana Nexus com 4 blocos de largura e 5 de altura.");
    return true;
  }

  private activateBlodPortal(x: number, y: number, z: number) {
    const w = this.world!;
    for (const [dx, dz] of [[1, 0], [0, 1]] as const) {
      for (let left = 0; left <= 2; left++) for (let bottom = 0; bottom <= 3; bottom++) {
        const x0 = x - dx * left, z0 = z - dz * left, y0 = y - bottom;
        let valid = true;
        for (let u = 0; u < 4 && valid; u++) for (let v = 0; v < 5; v++) {
          const frame = u === 0 || u === 3 || v === 0 || v === 4;
          if (frame ? w.getBlock(x0 + dx * u, y0 + v, z0 + dz * u) !== B.BLOD : !isReplaceable(w.getBlock(x0 + dx * u, y0 + v, z0 + dz * u))) { valid = false; break; }
        }
        if (!valid) continue;
        for (let u = 1; u <= 2; u++) for (let v = 1; v <= 3; v++) {
          const px = x0 + dx * u, pz = z0 + dz * u;
          w.setBlock(px, y0 + v, pz, B.BLOD_PORTAL); this.sendBlock(px, y0 + v, pz, B.BLOD_PORTAL);
        }
        this.notify("Portal Blod aberto! Atravesse para a dimensão do monstro voador.");
        sfx.play("place");
        return true;
      }
    }
    this.notify("Monte uma moldura de Blod com 4 blocos de largura e 5 de altura.");
    return true;
  }

  private activateSkyPortal(x: number, y: number, z: number) {
    const w = this.world!;
    for (const [dx, dz] of [[1, 0], [0, 1]] as const) {
      for (let left = 0; left <= 2; left++) for (let bottom = 0; bottom <= 3; bottom++) {
        const x0 = x - dx * left, z0 = z - dz * left, y0 = y - bottom;
        let valid = true;
        for (let u = 0; u < 4 && valid; u++) for (let v = 0; v < 5; v++) {
          const frame = u === 0 || u === 3 || v === 0 || v === 4;
          if (frame ? w.getBlock(x0 + dx * u, y0 + v, z0 + dz * u) !== B.SKY : !isReplaceable(w.getBlock(x0 + dx * u, y0 + v, z0 + dz * u))) { valid = false; break; }
        }
        if (!valid) continue;
        for (let u = 1; u <= 2; u++) for (let v = 1; v <= 3; v++) {
          const px = x0 + dx * u, pz = z0 + dz * u;
          w.setBlock(px, y0 + v, pz, B.SKY_PORTAL); this.sendBlock(px, y0 + v, pz, B.SKY_PORTAL);
        }
        this.notify("Portal Sky aberto! Atravesse para as ilhas de nuvens celestiais.");
        sfx.play("place");
        return true;
      }
    }
    this.notify("Monte a moldura do Portal Sky com 4 blocos de largura e 5 de altura.");
    return true;
  }

  private buildNexusArena(ax: number, az: number) {
    if (this.nexusArenaBuilt || !this.nexusWorld) return;
    this.nexusArenaBuilt = true;
    // Return gateway sits on the white dimension's floor.
    for (let x = -3; x <= 3; x++) this.nexusWorld.setBlockAnywhere(x, 11, -8, B.NEXUS_OBSIDIAN);
    for (let y = 12; y <= 15; y++) for (let x = -2; x <= 2; x++)
      this.nexusWorld.setBlockAnywhere(x, y, -8, (x === -2 || x === 2 || y === 12 || y === 15) ? B.NEXUS_OBSIDIAN : B.NEXUS_PORTAL);
    void ax; void az;
  }

  private switchDimension(next: World) {
    if (this.world === next) return;
    if (this.world) for (const c of this.world.chunks.values()) this.disposeChunkMeshes(c);
    this.world = next;
    this.genQueue = []; this.lastPcx = NaN; this.lastPcz = NaN; this.lastRd = 0;
    this.unloadT = 0;
    this.fallQ = [];
    this.p.vx = this.p.vy = this.p.vz = 0;
  }

  private checkNexusPortal() {
    if (this.nexusPortalCooldown > 0 || !this.world || this.mode !== "playing" || this.net.role === "client") return;
    const p = this.p, bx = Math.floor(p.x), by = Math.floor(p.y + 0.6), bz = Math.floor(p.z);
    let inside = false;
    for (let x = bx - 1; x <= bx + 1; x++) for (let y = by; y <= by + 1; y++) for (let z = bz - 1; z <= bz + 1; z++)
      if (this.world.getBlock(x, y, z) === B.NEXUS_PORTAL) inside = true;
    if (!inside) return;
    const ax = Math.floor(this.spawn.x) + 512, az = Math.floor(this.spawn.z) + 512;
    if (this.nexusReturn) {
      const back = this.nexusReturn; this.nexusReturn = null;
      if (!this.overworld) return;
      this.switchDimension(this.overworld);
      p.x = back.x; p.y = back.y + 1; p.z = back.z; p.vx = p.vy = p.vz = 0;
      this.notify("Você voltou pelo Portal Nexus.");
    } else {
      if (!this.nexusWorld) return;
      this.nexusReturn = { x: p.x, y: p.y, z: p.z };
      this.switchDimension(this.nexusWorld);
      p.x = 0.5; p.y = 11.02; p.z = 0.5; p.vx = p.vy = p.vz = 0;
      this.buildNexusArena(0, 0);
      if (!this.mobs.some((m) => m.kind === "nexus_boss" && !m.dead)) this.addMob("nexus_boss", 12.5, 11, 0.5);
      this.notify("Você entrou na Dimensão Nexus: um vazio branco sem fim. Encontre os símbolos e o Nexus Boss.");
      sfx.play("place");
    }
    this.nexusPortalCooldown = 2.5;
  }

  private checkBlodPortal() {
    if (this.blodPortalCooldown > 0 || !this.world || this.mode !== "playing" || this.net.role === "client") return;
    const p = this.p, bx = Math.floor(p.x), by = Math.floor(p.y + 0.6), bz = Math.floor(p.z);
    let inside = false;
    for (let x = bx - 1; x <= bx + 1; x++) for (let y = by; y <= by + 1; y++) for (let z = bz - 1; z <= bz + 1; z++)
      if (this.world.getBlock(x, y, z) === B.BLOD_PORTAL) inside = true;
    if (!inside) return;
    if (this.blodReturn) {
      const back = this.blodReturn; this.blodReturn = null;
      if (!this.overworld) return;
      this.switchDimension(this.overworld);
      p.x = back.x; p.y = back.y + 1; p.z = back.z; p.vx = p.vy = p.vz = 0;
      this.notify("Você voltou pelo Portal Blod.");
    } else {
      if (!this.blodWorld) return;
      this.blodReturn = { x: p.x, y: p.y, z: p.z };
      this.switchDimension(this.blodWorld);
      p.x = 0.5; p.y = 11.02; p.z = 0.5; p.vx = p.vy = p.vz = 0;
      this.buildBlodArena();
      if (!this.mobs.some((m) => m.kind === "blod_wraith" && !m.dead)) this.addMob("blod_wraith", 9.5, 14, 0.5);
      this.notify("Você entrou na Dimensão Blod: cuidado com o sorriso voador!");
      sfx.play("place");
    }
    this.blodPortalCooldown = 2.5;
  }

  private checkSkyPortal() {
    if (this.skyPortalCooldown > 0 || !this.world || this.mode !== "playing" || this.net.role === "client") return;
    const p = this.p, bx = Math.floor(p.x), by = Math.floor(p.y + 0.6), bz = Math.floor(p.z);
    let inside = false;
    for (let x = bx - 1; x <= bx + 1; x++) for (let y = by; y <= by + 1; y++) for (let z = bz - 1; z <= bz + 1; z++)
      if (this.world.getBlock(x, y, z) === B.SKY_PORTAL) inside = true;
    if (!inside) return;
    if (this.skyReturn) {
      const back = this.skyReturn; this.skyReturn = null;
      if (!this.overworld) return;
      this.switchDimension(this.overworld);
      p.x = back.x; p.y = back.y + 1; p.z = back.z; p.vx = p.vy = p.vz = 0;
      this.notify("Você voltou pelo Portal Sky.");
    } else {
      if (!this.skyWorld) return;
      this.skyReturn = { x: p.x, y: p.y, z: p.z };
      this.switchDimension(this.skyWorld);
      p.x = 0.5; p.y = 15.02; p.z = 0.5; p.vx = p.vy = p.vz = 0;
      this.buildSkyArena();
      if (!this.mobs.some((m) => m.kind === "sky_angel" && !m.dead)) this.addMob("sky_angel", 10.5, 20, 0.5);
      this.notify("Bem-vindo ao Céu: explore as nuvens e derrote os Anjos Celestiais.");
      sfx.play("place");
    }
    this.skyPortalCooldown = 2.5;
  }

  private buildBlodArena() {
    if (!this.blodWorld) return;
    for (let x = -3; x <= 3; x++) this.blodWorld.setBlockAnywhere(x, 11, -8, B.BLOD);
    for (let y = 12; y <= 15; y++) for (let x = -2; x <= 2; x++)
      this.blodWorld.setBlockAnywhere(x, y, -8, (x === -2 || x === 2 || y === 12 || y === 15) ? B.BLOD : B.BLOD_PORTAL);
  }

  private buildSkyArena() {
    if (!this.skyWorld) return;
    // A luminous gateway at the spawn island returns to the overworld.
    for (let z = -10; z <= 2; z++) for (let x = -4; x <= 4; x++) this.skyWorld.setBlockAnywhere(x, 13, z, B.SNOW);
    for (let x = -3; x <= 3; x++) this.skyWorld.setBlockAnywhere(x, 13, -8, B.SKY);
    for (let y = 14; y <= 17; y++) for (let x = -2; x <= 2; x++)
      this.skyWorld.setBlockAnywhere(x, y, -8, (x === -2 || x === 2 || y === 14 || y === 17) ? B.SKY : B.SKY_PORTAL);
  }

  private eat() {
    const s = this.held();
    if (!s) return;
    const d = itemDef(s.id);
    if (!d.food) return;
    this.p.food = Math.min(20, this.p.food + d.food.h);
    this.p.sat = Math.min(this.p.food, this.p.sat + d.food.s);
    if (s.id === I.RAW_CHICKEN && Math.random() < 0.3) this.hurt(2, 0, 0, true);
    s.n--;
    if (s.n <= 0) this.inv[this.sel] = null;
    sfx.play("eat");
    this.refreshHand();
    this.emit();
  }

  private shoot() {
    const celestial = this.held()?.id === I.CELESTIAL_BOW;
    if (this.bowCd > 0) return;
    if (!celestial && !this.p.creative && countItem(this.inv, I.ARROW) < 1) { this.notify("Sem flechas"); return; }
    this.bowCd = celestial ? 0.8 : 0.55;
    if (!celestial && !this.p.creative) removeItems(this.inv, I.ARROW, 1);
    const e = this.eye().clone();
    const d = this.lookDir();
    this.spawnArrow(e.x + d.x * 0.5, e.y + d.y * 0.5 - 0.1, e.z + d.z * 0.5, d.x * 32, d.y * 32, d.z * 32, true, celestial);
    this.wear(1);
    this.swing = 1;
    sfx.play("arrow");
    this.emit();
  }

  dropHeld(all: boolean) {
    const s = this.held();
    if (!s || this.p.creative) return;
    const n = all ? s.n : 1;
    const d = this.lookDir();
    this.spawnDrop(s.id, n, this.p.x + d.x * 0.6, this.p.y + 1.4, this.p.z + d.z * 0.6, s.d, d.x * 5, d.y * 3 + 2, d.z * 5, 1.2);
    s.n -= n;
    if (s.n <= 0) this.inv[this.sel] = null;
    this.refreshHand();
    this.emit();
  }

  private interact(x: number, y: number, z: number, id: number) {
    const key = `${x},${y},${z}`;
    const kind = BLOCKS[id]!.interact;
    if (kind === "table") { this.overlay = "table"; }
    else if (kind === "furnace") {
      let f = this.furnaces.get(key);
      if (!f) { f = new Furnace(); this.furnaces.set(key, f); }
      this.openCont = { kind: "furnace", key, slots: f.slots, furnace: f };
      this.overlay = "furnace";
    } else if (kind === "chest") {
      let c = this.containers.get(key);
      if (!c) {
        c = emptySlots(27);
        const lk = this.world!.terrain.lootKindAt(x, y, z);
        const table: LootEntry[] = lk === "vault" ? LOOT_VAULT : lk === "dungeon" ? LOOT_DUNGEON : LOOT_VILLAGE;
        if (id === B.LOOT_CHEST) {
          const rnd = mulberry32(Math.floor(hash3(this.world!.seed, x, y, z) * 1e9));
          for (const r of rollLoot(table, rnd, lk === "vault" ? 7 : lk === "dungeon" ? 6 : 4)) {
            let tries = 0;
            while (tries++ < 30) { const i = Math.floor(rnd() * 27); if (!c[i]) { c[i] = { id: r.id, n: r.n }; break; } }
          }
          this.world!.setBlock(x, y, z, B.CHEST);
          this.sendBlock(x, y, z, B.CHEST);
        }
        this.containers.set(key, c);
      }
      this.openCont = { kind: "chest", key, slots: c };
      this.overlay = "chest";
    }
    this.craftOut = null;
    if (document.pointerLockElement) document.exitPointerLock();
    sfx.play("click");
    this.emit();
  }

  // ======================================================================= claims
  private tryClaim(x: number, y: number, z: number): boolean {
    const me = this.settings.playerName;
    const R = 12;
    for (const c of this.claims) {
      if (c.owner !== me && Math.abs(c.x - x) <= c.r + R && Math.abs(c.z - z) <= c.r + R) { this.notify(`Sobrepõe a área de ${c.owner}`); return false; }
    }
    if (this.claims.filter((c) => c.owner === me).length >= 6) { this.notify("Limite de 6 proteções por jogador"); return false; }
    const claim: Claim = { id: Date.now() % 1e9 + Math.floor(Math.random() * 1000), owner: me, x, y, z, r: R, trusted: [] };
    this.claims.push(claim);
    if (this.net.role === "client") this.net.send({ t: "claim", claim });
    else if (this.net.role === "host") this.net.broadcast({ t: "claims", claims: this.claims });
    this.notify(`🛡️ Terreno protegido (${R * 2 + 1}×${R * 2 + 1})`);
    this.emit();
    return true;
  }
  removeClaim(id: number) {
    this.claims = this.claims.filter((c) => c.id !== id);
    if (this.net.role === "client") this.net.send({ t: "unclaim", id });
    else if (this.net.role === "host") this.net.broadcast({ t: "claims", claims: this.claims });
    this.emit();
  }
  trust(id: number, name: string, add: boolean) {
    const c = this.claims.find((cl) => cl.id === id);
    if (!c || c.owner !== this.settings.playerName || !name) return;
    if (add && !c.trusted.includes(name)) c.trusted.push(name);
    if (!add) c.trusted = c.trusted.filter((n) => n !== name);
    if (this.net.role === "client") this.net.send({ t: "trust", id, name, add });
    else if (this.net.role === "host") this.net.broadcast({ t: "claims", claims: this.claims });
    this.emit();
  }
  private checkClaimTitle() {
    const p = this.p;
    let who: string | null = null;
    for (const c of this.claims) if (Math.abs(p.x - c.x) <= c.r && Math.abs(p.z - c.z) <= c.r) who = c.owner;
    if (who !== this.inClaim) {
      this.inClaim = who;
      if (who) this.notify(who === this.settings.playerName ? "🛡️ Você entrou no seu terreno protegido" : `🔒 Terreno de ${who}`);
    }
  }

  // ======================================================================= drops / projectiles / explosions
  spawnDrop(id: number, n: number, x: number, y: number, z: number, d?: number, vx?: number, vy?: number, vz?: number, delay = 0.5) {
    if (this.drops.length > 160) { const o = this.drops.shift()!; this.scene.remove(o.mesh); }
    const dr = new Drop({ id, n, ...(d ? { d } : {}) }, x, y, z, this.dropMat);
    if (vx !== undefined) { dr.vx = vx; dr.vy = vy!; dr.vz = vz!; }
    dr.age = -delay;
    this.scene.add(dr.mesh);
    this.drops.push(dr);
  }
  private updateDrops(dt: number) {
    const w = this.world!, p = this.p;
    for (const d of this.drops) {
      d.update(dt, w);
      if (d.age > 300) d.dead = true;
      if (!p.dead && d.age > 0) {
        const dx = p.x - d.x, dz = p.z - d.z, dy = p.y + 0.9 - d.y;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 2.2 && dist > 0.01) { d.vx += (dx / dist) * 18 * dt; d.vz += (dz / dist) * 18 * dt; d.vy += (dy / dist) * 14 * dt; }
        if (dist < 0.95) {
          const left = addItem(this.inv, d.stack.id, d.stack.n, d.stack.d);
          if (left < d.stack.n) { sfx.play("pickup"); this.refreshHand(); this.emit(); }
          d.stack.n = left;
          if (left <= 0) d.dead = true;
        }
      }
    }
    this.drops = this.drops.filter((d) => { if (d.dead) { this.scene.remove(d.mesh); return false; } return true; });
  }
  spawnArrow(x: number, y: number, z: number, vx: number, vy: number, vz: number, fromPlayer: boolean, celestial = false) {
    const a = new Arrow(x, y, z, vx, vy, vz, fromPlayer, celestial);
    this.scene.add(a.mesh);
    this.arrows.push(a);
    if (!fromPlayer) sfx.play("arrow");
  }
  explode(x: number, y: number, z: number, r: number) {
    const w = this.world!;
    sfx.play("explode");
    this.particles.burst(x, y, z, 0xffb040, 40, 8, 1.5, 2);
    this.particles.burst(x, y, z, 0x555555, 40, 6, 2, 3);
    const R = Math.ceil(r);
    for (let dx = -R; dx <= R; dx++)
      for (let dy = -R; dy <= R; dy++)
        for (let dz = -R; dz <= R; dz++) {
          const d = Math.hypot(dx, dy, dz);
          if (d > r) continue;
          const bx = Math.floor(x) + dx, by = Math.floor(y) + dy, bz = Math.floor(z) + dz;
          const id = w.getBlock(bx, by, bz);
          if (id === B.AIR || HARD[id] < 0 || LIQUID[id]) continue;
          if (this.canEditAt(bx, by, bz)) continue;
          if (Math.random() > 1.15 - d / r) continue;
          if (id === B.CLAIM) continue;
          w.setBlock(bx, by, bz, B.AIR);
          this.sendBlock(bx, by, bz, B.AIR);
          if (Math.random() < 0.2) for (const [did, n] of dropsFor(id, true, Math.random)) this.spawnDrop(did, n, bx + 0.5, by + 0.5, bz + 0.5);
        }
    const pd = Math.hypot(this.p.x - x, this.p.y + 0.9 - y, this.p.z - z);
    if (pd < r * 2) this.hurt(Math.round((1 - pd / (r * 2)) * 18 * (this.difficulty >= 2 ? 1.3 : 1)), x, z, true);
    if (pd < r * 2) { const l = pd || 1; this.p.vx += ((this.p.x - x) / l) * 9; this.p.vz += ((this.p.z - z) / l) * 9; this.p.vy = 6; }
    for (const m of this.mobs) {
      const md = Math.hypot(m.x - x, m.y + 0.8 - y, m.z - z);
      if (md < r * 2 && !m.dead && !(m.kind === "fizzer" && md < 0.5)) m.hurt((1 - md / (r * 2)) * 18, x, z, this.mobCtx, 8);
    }
  }

  // ======================================================================= spawning
  private trySpawn(dt: number) {
    this.spawnT -= dt;
    if (this.spawnT > 0) return;
    this.spawnT = 0.8;
    const w = this.world!, p = this.p;
    if (w === this.skyWorld) {
      const angels = this.mobs.filter((m) => m.kind === "sky_angel" && !m.dead).length;
      if (this.difficulty > 0 && angels < 5) {
        this.spawnT = 4;
        const a = Math.random() * Math.PI * 2, r = 20 + Math.random() * 16;
        const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
        if (w.hasChunkAt(x, z)) this.addMob("sky_angel", x, p.y + 5 + Math.random() * 8, z);
      }
      return;
    }
    const hostiles = this.mobs.filter((m) => m.spec.hostile).length;
    const passives = this.mobs.length - hostiles;
    const day = this.sky.env.day;
    const solid = (x: number, y: number, z: number) => SOLID[w.getBlock(x, y, z)] === 1;
    if (this.difficulty > 0 && hostiles < 9 + this.difficulty * 2) {
      for (let a = 0; a < 5; a++) {
        const ang = Math.random() * Math.PI * 2, r = 20 + Math.random() * 22;
        const x = Math.floor(p.x + Math.cos(ang) * r), z = Math.floor(p.z + Math.sin(ang) * r);
        if (!w.hasChunkAt(x, z)) continue;
        let y = Math.random() < 0.5 ? w.topY(x, z) + 1 : Math.floor(p.y + Math.random() * 18 - 14);
        y = clamp(y, 2, H - 4);
        let found = -1;
        for (let yy = y; yy > 2; yy--) {
          if (solid(x, yy - 1, z) && !solid(x, yy, z) && !solid(x, yy + 1, z) && !LIQUID[w.getBlock(x, yy, z)]) { found = yy; break; }
        }
        if (found < 0) continue;
        const skyEff = w.getSky(x, found, z) * (1 - Math.min(1, day * 1.3));
        const lvl = Math.max(skyEff, w.getBlk(x, found, z));
        if (lvl > 6) continue;
        const rr = Math.random();
        const kind: MobKind = rr < 0.5 ? "shambler" : rr < 0.78 ? "rattler" : "fizzer";
        this.addMob(kind, x + 0.5, found, z + 0.5);
        break;
      }
    }
    if (passives < 14 && day > 0.35) {
      for (let a = 0; a < 4; a++) {
        const ang = Math.random() * Math.PI * 2, r = 14 + Math.random() * 28;
        const x = Math.floor(p.x + Math.cos(ang) * r), z = Math.floor(p.z + Math.sin(ang) * r);
        if (!w.hasChunkAt(x, z)) continue;
        const ty = w.topY(x, z);
        const under = w.getBlock(x, ty, z);
        if (under !== B.GRASS && under !== B.SNOW_GRASS) continue;
        if (solid(x, ty + 1, z)) continue;
        const kinds: MobKind[] = ["boar", "cow", "sheep", "hen"];
        const kind = kinds[Math.floor(Math.random() * kinds.length)];
        const n = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) {
          const ox = x + Math.floor(Math.random() * 3) - 1, oz = z + Math.floor(Math.random() * 3) - 1;
          const oy = w.topY(ox, oz);
          if (w.hasChunkAt(ox, oz) && w.getBlock(ox, oy, oz) !== B.WATER && !solid(ox, oy + 1, oz) && !LIQUID[w.getBlock(ox, oy + 1, oz)]) this.addMob(kind, ox + 0.5, oy + 1, oz + 0.5);
        }
        break;
      }
    }
  }
  addMob(kind: MobKind, x: number, y: number, z: number) {
    const m = new Mob(kind, x, y, z);
    this.scene.add(m.rig.root);
    this.mobs.push(m);
    return m;
  }

  // ======================================================================= block physics
  private tickFall(dt: number) {
    this.fallT -= dt;
    if (this.fallT > 0) return;
    this.fallT = 0.1;
    const w = this.world!;
    const q = this.fallQ;
    this.fallQ = [];
    let guard = 0;
    for (let i = 0; i < q.length && guard < 600; i += 3, guard++) {
      const x = q[i], y = q[i + 1], z = q[i + 2];
      const id = w.getBlock(x, y, z);
      if (!GRAVITY[id]) continue;
      const below = w.getBlock(x, y - 1, z);
      if (y > 0 && (below === B.AIR || LIQUID[below] || RENDER[below] === R_CROSS)) {
        w.setBlock(x, y - 1, z, id);
        w.setBlock(x, y, z, B.AIR);
        this.fallQ.push(x, y - 1, z);
      }
    }
  }

  private updateFurnaces(dt: number) {
    this.furnaces.forEach((f) => {
      const inp = f.slots[0], fuel = f.slots[1], out = f.slots[2];
      const res = inp ? SMELT[inp.id] : undefined;
      const can = res !== undefined && (!out || (out.id === res && out.n < itemDef(res).stack));
      if (f.burn > 0) f.burn -= dt;
      if (can && f.burn <= 0 && fuel && itemDef(fuel.id).fuel) {
        f.burnMax = f.burn = itemDef(fuel.id).fuel!;
        fuel.n--;
        if (fuel.n <= 0) f.slots[1] = null;
      }
      if (can && f.burn > 0) {
        f.prog += dt;
        if (f.prog >= SMELT_TIME) {
          f.prog = 0;
          inp!.n--;
          if (inp!.n <= 0) f.slots[0] = null;
          if (out) out.n++; else f.slots[2] = { id: res!, n: 1 };
          sfx.play("click");
        }
      } else f.prog = Math.max(0, f.prog - dt * 2);
    });
  }

  // ======================================================================= weather
  private updateWeather(dt: number) {
    const wt = this.weather;
    wt.timer -= dt;
    if (wt.timer <= 0) {
      const r = Math.random();
      wt.kind = r < 0.55 ? "clear" : r < 0.88 ? "rain" : "storm";
      wt.target = wt.kind === "clear" ? 0 : wt.kind === "rain" ? 0.7 : 1;
      wt.timer = wt.kind === "clear" ? 240 + Math.random() * 360 : 90 + Math.random() * 200;
    }
    wt.level += (wt.target - wt.level) * Math.min(1, dt * 0.2);
    if (wt.kind === "storm" && wt.level > 0.8) {
      this.thunderT -= dt;
      if (this.thunderT <= 0) {
        this.thunderT = 7 + Math.random() * 18;
        this.flash = 1;
        setTimeout(() => sfx.play("thunder"), 400 + Math.random() * 900);
      }
    }
  }
  setWeather(kind: "clear" | "rain" | "storm") {
    this.weather.kind = kind;
    this.weather.target = kind === "clear" ? 0 : kind === "rain" ? 0.7 : 1;
    this.weather.timer = 300;
  }

  // ======================================================================= streaming
  private disposeChunkMeshes(c: { opaque: THREE.Mesh | null; trans: THREE.Mesh | null }) {
    for (const k of ["opaque", "trans"] as const) {
      const m = c[k];
      if (m) { this.scene.remove(m); m.geometry.dispose(); c[k] = null; }
    }
  }
  private applyMesh(c: { opaque: THREE.Mesh | null; trans: THREE.Mesh | null; cx: number; cz: number }, key: "opaque" | "trans", geo: THREE.BufferGeometry | null) {
    const cur = c[key];
    if (cur) {
      cur.geometry.dispose();
      if (!geo) { this.scene.remove(cur); c[key] = null; } else cur.geometry = geo;
    } else if (geo) {
      const m = new THREE.Mesh(geo, key === "opaque" ? this.mats.opaque : this.mats.trans);
      m.position.set(c.cx * 16, 0, c.cz * 16);
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      if (key === "opaque") m.layers.enable(1); else m.renderOrder = 1;
      this.scene.add(m);
      c[key] = m;
    }
  }

  private streamChunks(budgetMs: number, rd: number) {
    const w = this.world!;
    const cam = this.mode === "menu" ? this.camera.position : this.p;
    const pcx = Math.floor(cam.x / 16), pcz = Math.floor(cam.z / 16);
    const t0 = performance.now();
    if (pcx !== this.lastPcx || pcz !== this.lastPcz || rd !== this.lastRd) {
      this.lastPcx = pcx; this.lastPcz = pcz; this.lastRd = rd;
      const list: [number, number, number][] = [];
      const R = rd + 1;
      for (let dx = -R; dx <= R; dx++)
        for (let dz = -R; dz <= R; dz++) {
          const d = dx * dx + dz * dz;
          if (d <= R * R + 1) list.push([pcx + dx, pcz + dz, d]);
        }
      list.sort((a, b) => a[2] - b[2]);
      this.genQueue = list.filter(([x, z]) => !w.getChunk(x, z)).map(([x, z]) => [x, z] as [number, number]);
    }
    while (this.genQueue.length && performance.now() - t0 < budgetMs * 0.55) {
      const [cx, cz] = this.genQueue.shift()!;
      if (!w.getChunk(cx, cz)) w.generateChunk(cx, cz);
    }
    // meshing: urgent first, then nearest
    let meshed = 0;
    while (w.dirty.size && (performance.now() - t0 < budgetMs || meshed === 0)) {
      let best: ReturnType<typeof w.getChunk> = undefined;
      let bestScore = Infinity;
      for (const c of w.dirty) {
        const d = (c.cx - pcx) ** 2 + (c.cz - pcz) ** 2;
        if (d > (rd + 0.5) ** 2) continue;
        if (!w.getChunk(c.cx + 1, c.cz) || !w.getChunk(c.cx - 1, c.cz) || !w.getChunk(c.cx, c.cz + 1) || !w.getChunk(c.cx, c.cz - 1)) continue;
        const s = c.urgent ? -1 : d;
        if (s < bestScore) { bestScore = s; best = c; }
      }
      if (!best) break;
      const g = buildChunkGeometry(w, best);
      this.applyMesh(best, "opaque", g.opaque);
      this.applyMesh(best, "trans", g.trans);
      best.dirty = false; best.urgent = false; best.meshed = true;
      w.dirty.delete(best);
      meshed++;
      if (meshed >= 6) break;
    }
    // unload
    this.unloadT -= 1 / 60;
    if (this.unloadT <= 0) {
      this.unloadT = 1;
      const lim = (rd + 2.5) ** 2;
      for (const c of [...w.chunks.values()]) {
        if ((c.cx - pcx) ** 2 + (c.cz - pcz) ** 2 > lim) {
          this.disposeChunkMeshes(c);
          w.unloadChunk(c.cx, c.cz);
        }
      }
    }
  }

  // ======================================================================= rendering
  private render(dt: number, t: number) {
    const w = this.world;
    const cam = this.camera;
    const p = this.p;
    const menu = this.mode === "menu";
    if (menu) {
      cam.position.set(p.x, (this.spawn.y || 40) + 28, p.z);
      cam.lookAt(this.spawn.x, this.spawn.y + 6, this.spawn.z);
      cam.fov = 70;
    } else {
      const eyeH = p.sneak ? 1.32 : 1.62;
      const bob = this.settings.bobbing && p.onGround && !this.p.flying ? Math.sin(this.bobT * 2.4) * 0.035 * Math.min(1, Math.hypot(p.vx, p.vz) / 4) : 0;
      if (this.thirdPerson) {
        this.selfAvatar.rig.root.visible = true;
        this.selfAvatar.rig.root.position.set(p.x, p.y, p.z);
        this.selfAvatar.rig.root.rotation.y = p.yaw + Math.PI;
        const speed = Math.hypot(p.vx, p.vz);
        const gait = Math.min(1, speed / 3.6) * (p.onGround ? 1 : 0.15);
        this.avatarWalkT += dt * (4 + speed * 2.1);
        if (this.playerRagdollT >= 0) {
          this.playerRagdollT += dt;
          this.selfAvatar.rig.root.rotation.x = Math.min(0.42, this.playerRagdollT * 0.8);
          this.selfAvatar.rig.root.rotation.z = Math.min(1.35, this.playerRagdollT * 2.5);
          this.selfAvatar.rig.root.position.y = p.y - Math.min(0.48, this.playerRagdollT * 0.55);
          this.selfAvatar.rig.limbs.forEach((l, i) => { l.o.rotation.x = Math.sin(this.playerRagdollT * 12 + i * 2.4) * Math.max(0, 0.65 - this.playerRagdollT * 0.35); });
        } else {
          this.selfAvatar.rig.root.rotation.x = p.sprint ? -0.07 : 0;
          this.selfAvatar.rig.root.rotation.z = 0;
          this.selfAvatar.rig.root.position.y += Math.sin(this.avatarWalkT * 2) * 0.035 * gait;
          this.selfAvatar.rig.limbs.forEach((l) => { l.o.rotation.x = l.base + Math.sin(this.avatarWalkT * 2.3 + l.ph) * l.amp * gait; });
        }
        const backX = p.x + Math.sin(p.yaw) * 5;
        const backZ = p.z + Math.cos(p.yaw) * 5;
        const target = new THREE.Vector3(p.x, p.y + 1.1, p.z);
        let distance = 5;
        if (w) for (let d = 0.5; d < 5; d += 0.5) {
          const sx = Math.floor(p.x + Math.sin(p.yaw) * d), sz = Math.floor(p.z + Math.cos(p.yaw) * d), sy = Math.floor(p.y + 1.4);
          if (w.solidAt(sx, sy, sz)) { distance = Math.max(1.2, d - 0.5); break; }
        }
        cam.position.set(p.x + Math.sin(p.yaw) * distance, p.y + 2.4, p.z + Math.cos(p.yaw) * distance);
        cam.lookAt(target);
      } else {
        this.selfAvatar.rig.root.visible = false;
        cam.position.set(p.x, p.y + eyeH + bob, p.z);
        cam.rotation.set(p.pitch, p.yaw, Math.sin(this.bobT * 1.2) * 0.003 * (this.settings.bobbing ? 1 : 0));
      }
      const targetFov = this.settings.fov + (p.sprint && Math.hypot(p.vx, p.vz) > 4 ? 8 : 0);
      this.fovCur += (targetFov - this.fovCur) * Math.min(1, dt * 8);
      cam.fov = this.fovCur;
    }
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    const wl = this.weather.level;
    this.flash = Math.max(0, this.flash - dt * 2.2);
    const env = this.sky.update(this.time, cam.position, wl, this.flash, t, this.settings.clouds);
    const u = this.mats.uniforms as ChunkUniforms;
    u.uSun.value = env.sunBright;
    u.uSkyTint.value.set(...env.skyTint);
    u.uSunDir.value.copy(env.sunDir);
    u.uTime.value = t;
    const rd = menu ? 5 : this.settings.renderDistance;
    let fogFar = Math.max(40, rd * 16 - 6) * (1 - 0.38 * wl);
    let fogNear = fogFar * 0.5;
    let fc: [number, number, number] = env.horizon;
    if (this.underwater && !menu) {
      fogNear = 0.4; fogFar = 24;
      const b = 0.25 + 0.75 * env.sunBright;
      fc = [0.08 * b, 0.28 * b, 0.5 * b];
    } else if (p.inLava && !menu) { fogNear = 0.1; fogFar = 4; fc = [0.8, 0.25, 0.05]; }
    u.uFogColor.value.set(...fc);
    u.uFogNear.value = fogNear;
    u.uFogFar.value = fogFar;
    (this.scene.fog as THREE.Fog).color.setRGB(fc[0], fc[1], fc[2], THREE.SRGBColorSpace);
    (this.scene.fog as THREE.Fog).near = fogNear;
    (this.scene.fog as THREE.Fog).far = fogFar;
    this.renderer.setClearColor(new THREE.Color().setRGB(fc[0], fc[1], fc[2], THREE.SRGBColorSpace));

    // lights for entities
    this.ambLight.intensity = 0.9 + 1.5 * env.ambient;
    this.ambLight.color.setRGB(env.skyTint[0], env.skyTint[1], env.skyTint[2]);
    this.sunLight.intensity = 1.8 * env.sunBright * (1 - 0.5 * wl);
    this.sunLight.position.copy(cam.position).addScaledVector(env.sunDir, 50);
    this.sunLight.target.position.copy(cam.position);
    this.sunLight.target.updateMatrixWorld();

    // shadows
    const sunUp = env.sunDir.y > 0.1;
    const shadowOn = this.settings.shadows > 0 && sunUp && !this.underwater && wl < 0.85 && !!w;
    u.uShadowOn.value = shadowOn ? 1 : 0;
    u.uAmb.value = 0.58 + 0.3 * wl;
    if (shadowOn) {
      this.shadowFrame++;
      if (this.shadowFrame % (this.settings.shadows === 2 ? 1 : 2) === 0) this.shadows.render(this.renderer, this.scene, cam.position, env.sunDir, u);
    }

    // precipitation
    const snowing = w ? this.isSnowing() : false;
    if (w && !menu) this.precip.update(dt, cam.position, wl > 0.15 ? wl : 0, snowing, w, t);
    else { this.precip.rain.visible = false; this.precip.snow.visible = false; }
    sfx.setRain(menu ? 0 : wl * (this.underwater ? 0.2 : 1));

    // hand
    this.updateHand(env.ambient);
    const light = this.localLight();
    this.dropMat.color.setScalar(light);
    this.renderer.render(this.scene, cam);
  }

  private isSnowing() {
    const w = this.world!;
    const c = w.terrain.col(Math.floor(this.p.x), Math.floor(this.p.z));
    return c.t < -0.2 || c.biome === Biome.TUNDRA || this.p.y > 72;
  }
  private localLight() {
    const w = this.world;
    if (!w) return 1;
    const x = Math.floor(this.p.x), y = Math.floor(this.p.y + 1), z = Math.floor(this.p.z);
    const sky = (w.getSky(x, y, z) / 15) * this.sky.env.sunBright;
    const blk = w.getBlk(x, y, z) / 15;
    return 0.3 + 0.7 * Math.max(sky, blk);
  }

  private refreshHand() {
    const s = this.held();
    const id = s ? s.id : 0;
    if (id === this.handId) return;
    this.handId = id;
    if (this.handMesh) { this.hand.remove(this.handMesh); this.handMesh = null; }
    if (this.anexusModel) { this.hand.remove(this.anexusModel); this.anexusModel = null; }
    if (this.celestialModel) { this.hand.remove(this.celestialModel); this.celestialModel = null; }
    if (!id) return;
    if (id === I.CELESTIAL_BOW) {
      const model = new THREE.Group();
      const white = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.48, roughness: 0.18, emissive: 0xe5f5ff, emissiveIntensity: 0.8 });
      const gold = new THREE.MeshStandardMaterial({ color: 0xffdc82, metalness: 0.8, roughness: 0.2, emissive: 0x9d6d1e, emissiveIntensity: 0.5 });
      const string = new THREE.MeshBasicMaterial({ color: 0xd8c9ff });
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.52, 0), new THREE.Vector3(0.22, -0.4, 0), new THREE.Vector3(0.34, -0.12, 0), new THREE.Vector3(0.36, 0.12, 0), new THREE.Vector3(0.22, 0.4, 0), new THREE.Vector3(0, 0.52, 0)]);
      const bow = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.045, 7, false), white);
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 1.04, 5), string); cord.position.set(0, 0, -0.025);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.22, 0.12), gold); grip.position.y = -0.02;
      const jewel = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), new THREE.MeshBasicMaterial({ color: 0x8eeaff })); jewel.position.set(0, -0.02, 0.08);
      model.add(bow, cord, grip, jewel); this.hand.add(model); this.celestialModel = model;
      return;
    }
    if (id === I.ANEXUS) {
      this.anexusModel = new THREE.Group();
      const dark = new THREE.MeshStandardMaterial({ color: 0x17111f, metalness: 0.86, roughness: 0.2, emissive: 0x25003c, emissiveIntensity: 0.65 });
      const red = new THREE.MeshStandardMaterial({ color: 0xa51d35, metalness: 0.65, roughness: 0.24, emissive: 0x32000d, emissiveIntensity: 0.45 });
      const silver = new THREE.MeshStandardMaterial({ color: 0xf2e9ff, metalness: 0.92, roughness: 0.13, emissive: 0x4c2875, emissiveIntensity: 0.4 });
      const purple = new THREE.MeshBasicMaterial({ color: 0xb64cff });
      const add = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: [number, number, number], rot?: [number, number, number]) => {
        const m = new THREE.Mesh(geo, mat); m.position.set(...pos); if (rot) m.rotation.set(...rot); m.renderOrder = 50; this.anexusModel!.add(m); return m;
      };
      // Straight, double-edged blade with a pointed tip, oriented upward in the player's hand.
      add(new THREE.BoxGeometry(0.13, 0.9, 0.045), dark, [0, 0.57, 0]);
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.092, 0.34, 4), silver);
      blade.position.set(0, 1.19, 0); blade.rotation.y = Math.PI / 4; blade.renderOrder = 50; this.anexusModel.add(blade);
      add(new THREE.BoxGeometry(0.038, 0.76, 0.012), purple, [0, 0.59, 0.029]);
      add(new THREE.BoxGeometry(0.28, 0.09, 0.09), red, [0, 0.05, 0]);
      add(new THREE.BoxGeometry(0.075, 0.28, 0.07), dark, [0, -0.12, 0]);
      add(new THREE.CylinderGeometry(0.075, 0.085, 0.33, 8), red, [0, -0.38, 0]);
      add(new THREE.BoxGeometry(0.13, 0.035, 0.13), silver, [0, -0.57, 0]);
      for (const side of [-1, 1]) {
        add(new THREE.BoxGeometry(0.035, 0.38, 0.065), red, [side * 0.105, 0.61, 0]).rotation.z = side * -0.32;
        add(new THREE.SphereGeometry(0.055, 8, 6), purple, [side * 0.105, 0.8, 0]);
      }
      this.hand.add(this.anexusModel);
      return;
    }
    const isBlock = id < 64 && RENDER[id] === 1;
    const m = new THREE.Mesh(itemGeometry(id, isBlock ? 0.38 : id === I.ANEXUS ? 1.12 : 0.62), this.handMat);
    m.renderOrder = 50;
    this.hand.add(m);
    this.handMesh = m;
  }
  private updateHand(ambient: number) {
    const s = this.held();
    if ((s ? s.id : 0) !== this.handId) this.refreshHand();
    const h = this.hand;
    const sw = this.swing;
    const isBlock = this.handId > 0 && this.handId < 64 && RENDER[this.handId] === 1;
    const isAnexus = this.handId === I.ANEXUS;
    const isCelestialBow = this.handId === I.CELESTIAL_BOW;
    const bobx = Math.sin(this.bobT * 1.2) * 0.012, boby = Math.abs(Math.sin(this.bobT * 1.2)) * 0.015;
    h.position.set(0.42 + bobx, -0.42 + boby - sw * 0.1, -0.7 - sw * 0.1);
    this.viewArm.position.set(bobx - sw * 0.04, boby - sw * 0.08, 0);
    this.viewArm.rotation.set(-sw * 0.2, 0, 0);
    if (isCelestialBow) {
      h.position.set(0.43 + bobx, -0.39 + boby - sw * 0.1, -0.66 - sw * 0.12);
      h.rotation.set(-0.28 + sw * 0.32, -0.42, -0.42 + sw * 0.2);
      if (this.celestialModel) {
        this.celestialModel.rotation.z = Math.sin(this.bobT * 2.7) * 0.035 - sw * 0.12;
        this.celestialModel.scale.setScalar(1 + Math.sin(this.bobT * 3.5) * 0.025 + sw * 0.08);
      }
      if (this.anexusGlow) this.anexusGlow.visible = false;
      if (this.anexusArc) this.anexusArc.visible = false;
    } else if (isAnexus) {
      h.position.set(0.46 + bobx, -0.5 + boby, -0.88);
      h.rotation.set(0.08, 0.02, -0.08);
      if (this.anexusModel) {
        const phase = this.anexusAttackT;
        const t = Math.max(0, 1 - phase / 0.34);
        const arc = Math.sin((1 - t) * Math.PI);
        this.anexusModel.rotation.set(0.05 + arc * 0.3, 0, -0.08 - arc * 1.5);
        this.anexusModel.position.set(0, -arc * 0.08, arc * 0.1);
      }
      this.anexusAttackT = Math.max(0, this.anexusAttackT - 1 / 60);
      if (this.anexusGlow) { this.anexusGlow.intensity = 1.7 + Math.sin(this.bobT * 4) * 0.55; this.anexusGlow.visible = true; }
      if (this.anexusArc) { this.anexusArc.visible = sw > 0.1; (this.anexusArc.material as THREE.MeshBasicMaterial).opacity = Math.min(0.85, sw * 1.1); this.anexusArc.rotation.z = -0.8 + sw * 1.6; }
    } else if (isBlock) {
      h.rotation.set(-sw * 0.8, -0.55, 0.0);
      if (this.anexusGlow) this.anexusGlow.visible = false;
      if (this.anexusArc) this.anexusArc.visible = false;
    }
    else h.rotation.set(-sw * 1.2 + 0.1, -0.35 + sw * 0.4, -0.5 - sw * 0.3);
    this.handMat.color.setScalar(0.45 + 0.55 * Math.max(ambient, this.localLight()));
    h.visible = this.mode === "playing" && !this.p.dead && this.overlay === "none";
    this.viewArm.visible = h.visible;
  }

  private playAnexusAttack() {
    if (this.held()?.id !== I.ANEXUS) return;
    this.anexusAttackT = 0.34;
    this.particles.burst(this.p.x, this.p.y + 1.25, this.p.z, 0xb64cff, 16, 3.4, 1.2, 0.8);
  }

  // ======================================================================= debug / minimap
  private updateDebug() {
    const w = this.world!, p = this.p;
    const c = w.terrain.col(Math.floor(p.x), Math.floor(p.z));
    const tod = this.time;
    const hh = Math.floor(((tod * 24 + 6) % 24)), mm = Math.floor((((tod * 24 + 6) % 24) % 1) * 60);
    this.debug.text =
      `XYZ ${p.x.toFixed(1)} ${p.y.toFixed(1)} ${p.z.toFixed(1)}\n` +
      `Bioma ${BIOME_NAMES[c.biome]}  Temp ${c.t.toFixed(2)}\n` +
      `Chunks ${w.chunks.size}  Mobs ${this.mobs.length}  Itens ${this.drops.length}\n` +
      `Luz céu ${w.getSky(Math.floor(p.x), Math.floor(p.y + 1), Math.floor(p.z))} bloco ${w.getBlk(Math.floor(p.x), Math.floor(p.y + 1), Math.floor(p.z))}\n` +
      `Hora ${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}  Clima ${this.weather.kind} ${this.weather.level.toFixed(2)}\n` +
      `Tris ${this.renderer.info.render.triangles}  Draws ${this.renderer.info.render.calls}\n` +
      `Semente ${this.meta?.seedText ?? ""}`;
    if (this.settings.minimap) this.drawMinimap();
  }
  private drawMinimap() {
    const cv = this.minimapCanvas;
    if (!cv || !this.world) return;
    const ctx = cv.getContext("2d")!;
    const w = this.world;
    const img = ctx.createImageData(64, 64);
    const cx = Math.floor(this.p.x), cz = Math.floor(this.p.z);
    for (let j = 0; j < 64; j++)
      for (let i = 0; i < 64; i++) {
        const x = cx + (i - 32) * 2, z = cz + (j - 32) * 2;
        const ty = w.topY(x, z);
        const o = (j * 64 + i) * 4;
        if (ty < 0) { img.data[o] = img.data[o + 1] = img.data[o + 2] = 18; img.data[o + 3] = 255; continue; }
        let by = ty;
        let id = w.getBlock(x, by, z);
        while (by < H - 1 && w.getBlock(x, by + 1, z) !== 0 && RENDER[w.getBlock(x, by + 1, z)] !== 0) { by++; id = w.getBlock(x, by, z); }
        const tile = TEX[id * 4];
        let col = this.atlas.avg[tile >= 0 ? tile : 0] ?? 0x888888;
        const hn = w.topY(x - 2, z) - ty;
        const sh = clamp(1 + hn * 0.04, 0.7, 1.25);
        const r = Math.min(255, ((col >> 16) & 255) * sh), g = Math.min(255, ((col >> 8) & 255) * sh), b = Math.min(255, (col & 255) * sh);
        col = 0;
        img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
    // player arrow
    ctx.save();
    ctx.translate(32, 32);
    ctx.rotate(-this.p.yaw);
    ctx.fillStyle = "#ff3030";
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -5); ctx.lineTo(3.5, 4); ctx.lineTo(0, 2); ctx.lineTo(-3.5, 4); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    this.remotes.forEach((r) => {
      const dx = (r.x - cx) / 2 + 32, dz = (r.z - cz) / 2 + 32;
      if (dx > 0 && dx < 64 && dz > 0 && dz < 64) { ctx.fillStyle = "#38f"; ctx.fillRect(dx - 2, dz - 2, 4, 4); }
    });
  }

  // ======================================================================= inventory / crafting UI actions
  private updateCraft() {
    const size = this.overlay === "table" ? 3 : 2;
    const ids: number[] = [];
    for (let i = 0; i < size * size; i++) ids.push(this.grid[i]?.id ?? 0);
    const r = matchRecipe(ids, size);
    this.craftOut = r ? { recipe: r } : null;
  }
  clickInv(i: number, button: number, shift: boolean) {
    sfx.play("click");
    if (shift) {
      const oc = this.openCont;
      if (oc && oc.kind === "chest") quickMove(this.inv, i, oc.slots);
      else if (oc && oc.kind === "furnace") {
        const s = this.inv[i];
        if (s) {
          if (SMELT[s.id] !== undefined) quickMove(this.inv, i, oc.slots, 0, 1);
          else if (itemDef(s.id).fuel) quickMove(this.inv, i, oc.slots, 1, 2);
          else if (i < 9) quickMove(this.inv, i, this.inv, 9, 36); else quickMove(this.inv, i, this.inv, 0, 9);
        }
      } else if (i < 9) quickMove(this.inv, i, this.inv, 9, 36);
      else quickMove(this.inv, i, this.inv, 0, 9);
    } else this.cursor = slotClick(this.inv, i, this.cursor, button);
    this.refreshHand();
    this.emit();
  }
  clickGrid(i: number, button: number, shift: boolean) {
    sfx.play("click");
    if (shift) quickMove(this.grid, i, this.inv);
    else this.cursor = slotClick(this.grid, i, this.cursor, button);
    this.updateCraft();
    this.emit();
  }
  clickOutput(shift: boolean) {
    const co = this.craftOut;
    if (!co) return;
    const r = co.recipe;
    const take = () => {
      for (let i = 0; i < 9; i++) {
        const s = this.grid[i];
        if (s) { s.n--; if (s.n <= 0) this.grid[i] = null; }
      }
    };
    if (shift) {
      let n = 0;
      while (this.craftOut && this.craftOut.recipe === r && n++ < 64) {
        const test = this.inv.map((s) => (s ? { ...s } : null));
        if (addItem(test, r.out, r.n) > 0) break;
        addItem(this.inv, r.out, r.n);
        take();
        this.updateCraft();
      }
    } else {
      const max = itemDef(r.out).stack;
      if (this.cursor && (this.cursor.id !== r.out || this.cursor.n + r.n > max || this.cursor.d)) return;
      this.cursor = this.cursor ? { ...this.cursor, n: this.cursor.n + r.n } : { id: r.out, n: r.n };
      take();
      this.updateCraft();
    }
    sfx.play("craft");
    this.refreshHand();
    this.emit();
  }
  craftRecipe(r: Recipe) {
    if (craftFromInventory(r, this.inv)) { sfx.play("craft"); this.refreshHand(); this.emit(); }
  }
  clickCont(i: number, button: number, shift: boolean) {
    const oc = this.openCont;
    if (!oc) return;
    sfx.play("click");
    if (oc.kind === "furnace" && i === 2) {
      const out = oc.slots[2];
      if (!out) return;
      if (shift) quickMove(oc.slots, 2, this.inv);
      else if (!this.cursor) { this.cursor = out; oc.slots[2] = null; }
      else if (this.cursor.id === out.id && this.cursor.n + out.n <= itemDef(out.id).stack) { this.cursor.n += out.n; oc.slots[2] = null; }
    } else if (shift) quickMove(oc.slots, i, this.inv);
    else this.cursor = slotClick(oc.slots, i, this.cursor, button);
    this.emit();
  }
  giveCreative(id: number, full: boolean) {
    const d = itemDef(id);
    const n = full ? d.stack : 1;
    addItem(this.inv, id, n);
    this.refreshHand();
    this.emit();
  }
  clearInventoryCreative() {
    this.inv = emptySlots(36);
    this.refreshHand();
    this.emit();
  }
  trashCursor() { this.cursor = null; this.emit(); }

  // ======================================================================= chat + commands
  addChat(from: string, text: string, sys = false) {
    this.chat.push({ from, text, t: performance.now(), sys });
    if (this.chat.length > 60) this.chat.shift();
    this.emit();
  }
  sendChat(text: string) {
    text = text.trim();
    if (!text) return;
    if (text.startsWith("/")) { this.command(text.slice(1)); return; }
    const name = this.settings.playerName;
    this.addChat(name, text);
    if (this.net.role === "client") this.net.send({ t: "chat", text });
    else if (this.net.role === "host") this.net.broadcast({ t: "chat", from: name, text });
  }
  private command(line: string) {
    const [cmd, ...a] = line.trim().split(/\s+/);
    const say = (s: string) => this.addChat("Sistema", s, true);
    const isHostOrSolo = this.net.role !== "client";
    const w = this.world!;
    switch (cmd.toLowerCase()) {
      case "help": say("Comandos: /time dia|noite|meio-dia|meia-noite|0..1 · /weather limpo|chuva|tempestade · /gamemode survival|creative · /tp x y z · /give item [n] · /spawn · /seed · /trust nome · /untrust nome · /claims · /difficulty 0-2 · /kill · /clear"); break;
      case "time": {
        if (!isHostOrSolo) return say("Apenas o anfitrião pode mudar a hora.");
        const v = (a[0] ?? "").toLowerCase();
        const map: Record<string, number> = { dia: 0.1, day: 0.1, noite: 0.62, night: 0.62, "meio-dia": 0.25, noon: 0.25, "meia-noite": 0.75, midnight: 0.75 };
        if (v in map) this.time = map[v]; else if (!isNaN(parseFloat(v))) this.time = ((parseFloat(v) % 1) + 1) % 1; else return say("Uso: /time dia|noite|meio-dia|meia-noite|0..1");
        say("Hora ajustada."); break;
      }
      case "weather": {
        if (!isHostOrSolo) return say("Apenas o anfitrião pode mudar o clima.");
        const v = (a[0] ?? "").toLowerCase();
        if (["limpo", "clear", "sol"].includes(v)) this.setWeather("clear");
        else if (["chuva", "rain"].includes(v)) this.setWeather("rain");
        else if (["tempestade", "storm"].includes(v)) this.setWeather("storm");
        else return say("Uso: /weather limpo|chuva|tempestade");
        say("Clima alterado."); break;
      }
      case "gamemode": case "gm": {
        const v = (a[0] ?? "").toLowerCase();
        if (["creative", "criativo", "c", "1"].includes(v)) { this.p.creative = true; say("Modo criativo."); }
        else if (["survival", "sobrevivencia", "sobrevivência", "s", "0"].includes(v)) { this.p.creative = false; this.p.flying = false; say("Modo sobrevivência."); }
        else say("Uso: /gamemode survival|creative");
        break;
      }
      case "tp": {
        const [x, y, z] = a.map(Number);
        if ([x, y, z].some((n) => isNaN(n))) return say("Uso: /tp x y z");
        this.p.x = x; this.p.y = y; this.p.z = z; this.p.vy = 0; this.p.fallPeak = y; say(`Teleportado para ${x} ${y} ${z}.`); break;
      }
      case "spawn": this.p.x = this.spawn.x; this.p.y = this.spawn.y; this.p.z = this.spawn.z; this.p.vy = 0; this.p.fallPeak = this.p.y; say("De volta ao ponto inicial."); break;
      case "seed": say(`Semente: ${this.meta?.seedText}`); break;
      case "difficulty": { const v = parseInt(a[0], 10); if (v >= 0 && v <= 2) { this.difficulty = v; if (v === 0) this.mobs.filter((m) => m.spec.hostile).forEach((m) => (m.dead = true)); say(["Pacífico", "Normal", "Difícil"][v]); } else say("Uso: /difficulty 0|1|2"); break; }
      case "kill": this.hurt(999, 0, 0, true); break;
      case "clear": if (!this.p.creative) return say("Apenas no modo criativo."); this.clearInventoryCreative(); break;
      case "give": {
        if (!this.p.creative) return say("Use no modo criativo (/gamemode creative).");
        const q = (a[0] ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        const n = Math.max(1, Math.min(64, parseInt(a[1] ?? "1", 10) || 1));
        const found = Object.values(ITEMS).find((it) => String(it.id) === q || it.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "_").includes(q));
        if (!found || !q) return say("Item não encontrado.");
        addItem(this.inv, found.id, n); this.refreshHand(); say(`Recebeu ${n}× ${found.name}`); break;
      }
      case "trust": case "untrust": {
        const mine = this.claims.filter((c) => c.owner === this.settings.playerName);
        if (!a[0]) return say("Uso: /trust nome");
        if (!mine.length) return say("Você não possui terrenos protegidos.");
        mine.forEach((c) => this.trust(c.id, a[0], cmd === "trust"));
        say(`${a[0]} ${cmd === "trust" ? "agora pode" : "não pode mais"} construir nos seus terrenos.`); break;
      }
      case "claims": say(this.claims.length ? this.claims.map((c) => `${c.owner} @ ${c.x},${c.z}`).join(" | ") : "Nenhum terreno protegido."); break;
      default: say("Comando desconhecido. Digite /help");
    }
    void w;
    this.emit();
  }

  // ======================================================================= multiplayer
  private addRemote(id: string, name: string, color: number, x = 0, y = 40, z = 0) {
    if (this.remotes.has(id)) return;
    const r = new RemotePlayer(id, name, color, x, y, z);
    this.scene.add(r.rig.root);
    this.remotes.set(id, r);
    this.peers.set(id, { name, color });
  }
  private onPeerLeave(id: string) {
    const r = this.remotes.get(id);
    const info = this.peers.get(id);
    if (r) { this.scene.remove(r.rig.root); this.remotes.delete(id); }
    this.peers.delete(id);
    if (info) { this.addChat("Sistema", `${info.name} saiu da sala.`, true); this.net.broadcast({ t: "pl", id }); }
    this.emit();
  }
  private onNetClosed(reason: string) {
    this.addChat("Sistema", reason, true);
    this.notify(reason);
    if (this.mode === "playing") void this.quitToMenu();
  }
  leaveNet() {
    this.net.close();
    this.roomCode = "";
    this.remotes.forEach((r) => this.scene.remove(r.rig.root));
    this.remotes.clear();
    this.peers.clear();
  }

  async hostRoom(transport: TransportKind) {
    const code = Net.makeCode();
    await this.net.host(code, transport);
    this.roomCode = code;
    this.addChat("Sistema", `Sala aberta! Código: ${code} (${transport === "peer" ? "online" : "mesmo navegador"})`, true);
    this.emit();
    return code;
  }
  async joinRoom(code: string, transport: TransportKind) {
    code = code.trim().toUpperCase();
    await this.net.join(code, transport);
    const welcome = new Promise<WelcomeMsg>((res, rej) => {
      this.welcomeResolve = res;
      setTimeout(() => rej(new Error("O anfitrião não respondeu.")), 12000);
    });
    this.net.send({ t: "join", name: this.settings.playerName, color: COLORS[Math.floor(Math.random() * COLORS.length)] });
    let wm: WelcomeMsg;
    try { wm = await welcome; } catch (e) { this.net.close(); throw e; }
    this.roomCode = code;
    const meta: WorldMeta = {
      id: "remote", name: wm.name + " (online)", seed: wm.seed, seedText: wm.seedText, type: wm.type, mode: wm.mode, difficulty: wm.difficulty,
      structures: wm.structures, created: Date.now(), played: Date.now(),
    };
    await this.startWorld(meta, null, wm);
    this.net.role = "client";
  }

  private sendBlock(x: number, y: number, z: number, id: number) {
    if (this.net.role === "client") this.net.send({ t: "b", x, y, z, id, by: this.settings.playerName });
    else if (this.net.role === "host") this.net.broadcast({ t: "b", x, y, z, id });
  }
  private netTick(dt: number) {
    if (this.net.role === "none") return;
    this.netPosT -= dt;
    if (this.netPosT <= 0) {
      this.netPosT = 0.1;
      const p = this.p;
      const msg = { t: "pos", id: "host", x: p.x, y: p.y, z: p.z, yaw: p.yaw };
      if (this.net.role === "host") {
        this.net.broadcast(msg);
        this.syncT -= 0.1;
        if (this.syncT <= 0) { this.syncT = 5; this.net.broadcast({ t: "time", time: this.time, weather: this.weather.kind }); }
      } else this.net.send(msg);
    }
  }
  private syncT = 0;

  private onNet(from: string, m: any) {
    const isHost = this.net.role === "host";
    switch (m.t) {
      case "join": {
        if (!isHost || !this.world) return;
        const color = m.color ?? COLORS[0];
        const players = [{ id: "host", name: this.settings.playerName, color: 0xf0b030, x: this.p.x, y: this.p.y, z: this.p.z, yaw: this.p.yaw }];
        this.peers.forEach((v, id) => { const r = this.remotes.get(id); if (r) players.push({ id, name: v.name, color: v.color, x: r.x, y: r.y, z: r.z, yaw: r.yaw }); });
        const w: WelcomeMsg = {
          t: "welcome", seed: this.meta!.seed, seedText: this.meta!.seedText, type: this.meta!.type, structures: this.meta!.structures, mode: this.meta!.mode,
          difficulty: this.difficulty, name: this.meta!.name, time: this.time, weather: this.weather.kind, edits: this.world.exportEdits(), claims: this.claims,
          spawn: this.spawn, players,
        };
        this.net.sendTo(from, w);
        this.addRemote(from, m.name, color, this.spawn.x, this.spawn.y, this.spawn.z);
        this.net.broadcast({ t: "pj", id: from, name: m.name, color }, from);
        this.addChat("Sistema", `${m.name} entrou na sala.`, true);
        break;
      }
      case "welcome": this.welcomeResolve?.(m as WelcomeMsg); this.welcomeResolve = null; break;
      case "pj": this.addRemote(m.id, m.name, m.color); this.addChat("Sistema", `${m.name} entrou na sala.`, true); break;
      case "pl": { const r = this.remotes.get(m.id); if (r) { this.scene.remove(r.rig.root); this.remotes.delete(m.id); } this.peers.delete(m.id); this.emit(); break; }
      case "pos": {
        const id = isHost ? from : m.id;
        const r = this.remotes.get(id);
        if (r) { r.tx = m.x; r.ty = m.y; r.tz = m.z; r.tyaw = m.yaw; }
        if (isHost) this.net.broadcast({ t: "pos", id: from, x: m.x, y: m.y, z: m.z, yaw: m.yaw }, from);
        break;
      }
      case "b": {
        if (!this.world) return;
        if (isHost) {
          const by = this.peers.get(from)?.name ?? m.by;
          if (this.canEditAt(m.x, m.y, m.z, by)) { this.net.sendTo(from, { t: "b", x: m.x, y: m.y, z: m.z, id: this.world.getBlock(m.x, m.y, m.z) }); break; }
          this.net.broadcast({ t: "b", x: m.x, y: m.y, z: m.z, id: m.id }, from);
        }
        this.world.setBlockAnywhere(m.x, m.y, m.z, m.id);
        break;
      }
      case "chat": {
        const name = isHost ? this.peers.get(from)?.name ?? "?" : m.from;
        this.addChat(name, m.text);
        if (isHost) this.net.broadcast({ t: "chat", from: name, text: m.text }, from);
        break;
      }
      case "claims": this.claims = m.claims; this.emit(); break;
      case "claim": {
        if (!isHost) return;
        const c: Claim = m.claim;
        c.owner = this.peers.get(from)?.name ?? c.owner;
        const bad = this.claims.some((o) => o.owner !== c.owner && Math.abs(o.x - c.x) <= o.r + c.r && Math.abs(o.z - c.z) <= o.r + c.r);
        if (!bad) { this.claims.push(c); }
        this.net.broadcast({ t: "claims", claims: this.claims });
        this.emit();
        break;
      }
      case "unclaim": {
        if (!isHost) return;
        const name = this.peers.get(from)?.name;
        this.claims = this.claims.filter((c) => !(c.id === m.id && c.owner === name));
        this.net.broadcast({ t: "claims", claims: this.claims });
        this.emit();
        break;
      }
      case "trust": {
        if (!isHost) return;
        const name = this.peers.get(from)?.name;
        const c = this.claims.find((cl) => cl.id === m.id && cl.owner === name);
        if (c) { if (m.add && !c.trusted.includes(m.name)) c.trusted.push(m.name); if (!m.add) c.trusted = c.trusted.filter((n) => n !== m.name); }
        this.net.broadcast({ t: "claims", claims: this.claims });
        this.emit();
        break;
      }
      case "time":
        this.time = m.time;
        this.weather.kind = m.weather;
        this.weather.target = m.weather === "clear" ? 0 : m.weather === "rain" ? 0.7 : 1;
        break;
    }
  }

  // ======================================================================= helpers for UI
  get playerName() { return this.settings.playerName; }
  heldName(): string { const s = this.held(); return s ? itemDef(s.id).name : ""; }
  resume() {
    if (this.touchCapable) { this.setOverlay("none"); return; }
    this.requestLock();
    if (this.overlay === "pause" && this.net.role === "none") this.emit();
  }
  dispose() { cancelAnimationFrame(this.raf); }
}

export const game = new Game();
export { MOBS };
