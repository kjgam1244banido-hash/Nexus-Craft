// Entities: mobs (AI), item drops, arrows, remote player avatars.
import * as THREE from "three";
import type { World } from "./world";
import { moveBody, type Body } from "./physics";
import { I, B, LIQUID, TEX, RENDER, R_CUBE, itemDef } from "./blocks";
import type { Stack } from "./inventory";
import { tileUV } from "./textures";
import type { Particles } from "./visuals";

export interface PlayerLike {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  creative: boolean; dead: boolean;
}
export interface MobCtx {
  world: World;
  player: PlayerLike;
  daylight: number;
  difficulty: number;
  particles: Particles;
  hurtPlayer(dmg: number, fx: number, fz: number): void;
  spawnDrop(id: number, n: number, x: number, y: number, z: number): void;
  spawnArrow(x: number, y: number, z: number, vx: number, vy: number, vz: number, fromPlayer: boolean): void;
  explode(x: number, y: number, z: number, r: number): void;
  sfx(name: string): void;
}

// ---------------------------------------------------------------- shared assets
let noiseTex: THREE.Texture | null = null;
function getNoiseTex() {
  if (noiseTex) return noiseTex;
  const c = document.createElement("canvas");
  c.width = c.height = 8;
  const g = c.getContext("2d")!;
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const v = 205 + Math.floor(Math.random() * 50);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x, y, 1, 1);
    }
  noiseTex = new THREE.CanvasTexture(c);
  noiseTex.magFilter = noiseTex.minFilter = THREE.NearestFilter;
  noiseTex.colorSpace = THREE.SRGBColorSpace;
  return noiseTex;
}

interface Limb { o: THREE.Object3D; ph: number; amp: number; base: number }
export interface Rig {
  root: THREE.Group;
  limbs: Limb[];
  mats: THREE.MeshLambertMaterial[];
  head?: THREE.Object3D;
  heads?: THREE.Object3D[];
}
function newRig(): Rig {
  return { root: new THREE.Group(), limbs: [], mats: [] };
}
function part(rig: Rig, w: number, h: number, d: number, x: number, y: number, z: number, color: number, opts: { pivotTop?: boolean; limb?: [number, number, number]; emissive?: number; parent?: THREE.Object3D } = {}) {
  const mat = new THREE.MeshLambertMaterial({ color, map: getNoiseTex() });
  if (opts.emissive) {
    mat.emissive = new THREE.Color(opts.emissive);
    mat.userData.keepEmissive = true;
  }
  mat.userData.base = new THREE.Color(color);
  rig.mats.push(mat);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  let holder: THREE.Object3D = mesh;
  if (opts.pivotTop) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    mesh.position.y = -h / 2;
    g.add(mesh);
    holder = g;
  } else mesh.position.set(x, y, z);
  (opts.parent ?? rig.root).add(holder);
  if (opts.limb) rig.limbs.push({ o: holder, ph: opts.limb[0], amp: opts.limb[1], base: opts.limb[2] });
  return holder;
}

function biped(o: { skin: number; shirt: number; pants: number; arm?: number; thin?: number; forward?: boolean; eyes?: number; bow?: boolean }): Rig {
  const r = newRig();
  const t = o.thin ?? 1;
  const arm = o.arm ?? o.skin;
  part(r, 0.24 * t, 0.72, 0.24 * t, -0.13, 0.72, 0, o.pants, { pivotTop: true, limb: [0, 0.9, 0] });
  part(r, 0.24 * t, 0.72, 0.24 * t, 0.13, 0.72, 0, o.pants, { pivotTop: true, limb: [Math.PI, 0.9, 0] });
  part(r, 0.52 * t, 0.72, 0.28 * t, 0, 1.08, 0, o.shirt);
  const fwd = o.forward ? -1.45 : 0;
  part(r, 0.2 * t, 0.7, 0.2 * t, -0.36 * (0.5 + 0.5 * t), 1.42, 0, arm, { pivotTop: true, limb: [Math.PI, o.forward ? 0.12 : 0.8, fwd] });
  part(r, 0.2 * t, 0.7, 0.2 * t, 0.36 * (0.5 + 0.5 * t), 1.42, 0, arm, { pivotTop: true, limb: [0, o.forward ? 0.12 : 0.8, fwd] });
  const head = part(r, 0.5, 0.5, 0.5, 0, 1.68, 0, o.skin);
  r.head = head;
  const eye = o.eyes ?? 0x101010;
  part(r, 0.1, 0.08, 0.03, -0.12, 1.7, 0.255, eye);
  part(r, 0.1, 0.08, 0.03, 0.12, 1.7, 0.255, eye);
  if (o.bow) part(r, 0.05, 0.55, 0.14, 0.4, 0.95, 0.25, 0x7a5128);
  return r;
}

function quad(o: { body: [number, number, number]; bodyY: number; legH: number; legW: number; color: number; leg: number; head: [number, number, number]; headPos: [number, number, number]; headColor: number }): Rig {
  const r = newRig();
  const [bw, bh, bl] = o.body;
  const lx = bw / 2 - o.legW / 2,
    lz = bl / 2 - o.legW / 2;
  [[-lx, lz, 0], [lx, lz, Math.PI], [-lx, -lz, Math.PI], [lx, -lz, 0]].forEach(([x, z, ph]) =>
    part(r, o.legW, o.legH, o.legW, x, o.legH, z, o.leg, { pivotTop: true, limb: [ph, 0.8, 0] }),
  );
  part(r, bw, bh, bl, 0, o.bodyY, 0, o.color);
  r.head = part(r, o.head[0], o.head[1], o.head[2], o.headPos[0], o.headPos[1], o.headPos[2], o.headColor);
  return r;
}

export type MobKind = "shambler" | "rattler" | "fizzer" | "boar" | "cow" | "sheep" | "hen" | "nexus_boss" | "blod_wraith" | "sky_angel";
interface Spec {
  name: string;
  hostile: boolean;
  hp: number;
  speed: number;
  hw: number;
  h: number;
  dmg: number;
  sight: number;
  drops: [number, number, number, number][]; // id,min,max,chance
  build: () => Rig;
}
export const MOBS: Record<MobKind, Spec> = {
  nexus_boss: {
    name: "Nexus Boss", hostile: true, hp: 300, speed: 3.0, hw: 1.15, h: 5.4, dmg: 9, sight: 42,
    drops: [[B.NEXUS_OBSIDIAN, 4, 8, 1], [I.AZURITE, 12, 20, 1]],
    build: () => {
      const r = newRig();
      const black = 0x090d1c, blue = 0x075bba, bright = 0x18a9ff, eye = 0x65eaff;
      part(r, 2.5, 2.0, 1.55, 0, 2.15, 0, black);
      part(r, 1.3, 1.0, 1.68, 0, 2.45, 0.12, blue);
      part(r, 0.48, 2.0, 0.5, -0.9, 1.0, 0, black, { pivotTop: true, limb: [0, 0.25, 0] });
      part(r, 0.48, 2.0, 0.5, 0.9, 1.0, 0, black, { pivotTop: true, limb: [Math.PI, 0.25, 0] });
      part(r, 0.68, 1.9, 0.72, -1.65, 3.05, 0, blue, { pivotTop: true, limb: [0, 0.2, 0] });
      part(r, 0.68, 1.9, 0.72, 1.65, 3.05, 0, blue, { pivotTop: true, limb: [Math.PI, 0.2, 0] });
      part(r, 0.6, 0.65, 0.6, -0.5, 3.05, 0, black);
      part(r, 0.6, 0.65, 0.6, 0.5, 3.05, 0, black);
      for (let i = 0; i < 6; i++) {
        const x = (i - 2.5) * 0.72, z = i % 2 ? 0.48 : -0.05, y = i % 2 ? 4.35 : 4.15;
        const pivot = new THREE.Group(); pivot.position.set(x, y, z); r.root.add(pivot); (r.heads ??= []).push(pivot);
        part(r, 0.72, 0.72, 0.72, 0, 0, 0, i % 2 ? black : blue, { parent: pivot });
        part(r, 0.15, 0.12, 0.06, -0.17, 0.05, 0.37, eye, { emissive: 0x187bff, parent: pivot });
        part(r, 0.15, 0.12, 0.06, 0.17, 0.05, 0.37, eye, { emissive: 0x187bff, parent: pivot });
        part(r, 0.18, 0.45, 0.18, -0.21, 0.55, 0, bright, { parent: pivot });
        part(r, 0.18, 0.45, 0.18, 0.21, 0.55, 0, bright, { parent: pivot });
      }
      part(r, 0.42, 0.5, 0.15, 0, 2.55, 0.88, bright, { emissive: 0x075bba });
      return r;
    },
  },
  blod_wraith: {
    name: "Sorriso Blod", hostile: true, hp: 160, speed: 2.8, hw: 1.15, h: 2.8, dmg: 8, sight: 48,
    drops: [[B.BLOD, 2, 5, 1], [I.AZURITE, 3, 8, 0.8]],
    build: () => {
      const r = newRig();
      part(r, 2.2, 1.8, 0.72, 0, 0, 0, 0x17131e, { emissive: 0x160011 });
      part(r, 1.75, 0.18, 0.12, 0, -0.34, 0.43, 0xf01832, { emissive: 0x9c0017 });
      for (let i = 0; i < 9; i++) part(r, 0.12, 0.28, 0.1, -0.7 + i * 0.175, -0.56, 0.46, 0xffdce2);
      part(r, 0.2, 0.12, 0.1, -0.48, 0.25, 0.43, 0xff233b, { emissive: 0xe00022 });
      part(r, 0.2, 0.12, 0.1, 0.48, 0.25, 0.43, 0xff233b, { emissive: 0xe00022 });
      const wingMat = new THREE.MeshLambertMaterial({ color: 0x451523, side: THREE.DoubleSide, emissive: 0x25000a });
      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BufferGeometry(), wingMat);
        const s = side;
        wing.geometry.setAttribute("position", new THREE.Float32BufferAttribute([s * 0.55, 0.35, 0, s * 2.4, 1.35, 0, s * 2.05, 0, 0, s * 2.35, -0.9, 0, s * 0.55, -0.4, 0], 3));
        wing.geometry.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4]); wing.geometry.computeVertexNormals();
        const pivot = new THREE.Group(); pivot.position.set(side * 0.7, 0.2, 0); pivot.add(wing); r.root.add(pivot);
        r.limbs.push({ o: pivot, ph: side < 0 ? 0 : Math.PI, amp: 0.9, base: 0 });
      }
      return r;
    },
  },
  sky_angel: {
    name: "Anjo Celestial", hostile: true, hp: 72, speed: 3.2, hw: 0.48, h: 2.7, dmg: 5, sight: 36,
    drops: [[I.ANEXUS, 1, 1, 1], [I.GOLD_INGOT, 2, 5, 1], [I.AZURITE, 2, 4, 0.8]],
    build: () => {
      const r = newRig();
      part(r, 0.68, 1.0, 0.38, 0, 1.2, 0, 0xf4f0df);
      part(r, 0.92, 0.58, 0.48, 0, 2.05, 0, 0xffedb0);
      part(r, 0.72, 0.52, 0.52, 0, 2.08, 0.04, 0xe8c579);
      part(r, 0.13, 0.12, 0.06, -0.17, 2.13, 0.28, 0x72dfff, { emissive: 0x29bde8 });
      part(r, 0.13, 0.12, 0.06, 0.17, 2.13, 0.28, 0x72dfff, { emissive: 0x29bde8 });
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.065, 6, 20), new THREE.MeshBasicMaterial({ color: 0xffdf76, emissive: 0x997022 }));
      halo.position.set(0, 2.67, 0); halo.rotation.x = Math.PI / 2; r.root.add(halo);
      part(r, 0.2, 0.65, 0.22, -0.55, 1.15, 0, 0xe8c579, { pivotTop: true, limb: [0, 0.35, 0] });
      part(r, 0.2, 0.65, 0.22, 0.55, 1.15, 0, 0xe8c579, { pivotTop: true, limb: [Math.PI, 0.35, 0] });
      part(r, 0.18, 0.65, 0.18, -0.2, 0.34, 0, 0xf4f0df, { pivotTop: true, limb: [0, 0.22, 0] });
      part(r, 0.18, 0.65, 0.18, 0.2, 0.34, 0, 0xf4f0df, { pivotTop: true, limb: [Math.PI, 0.22, 0] });
      const wingMat = new THREE.MeshLambertMaterial({ color: 0xfff8e5, side: THREE.DoubleSide, emissive: 0x493c21 });
      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BufferGeometry(), wingMat), s = side;
        wing.geometry.setAttribute("position", new THREE.Float32BufferAttribute([s * 0.25, 0.35, 0, s * 1.7, 1.2, 0, s * 2.35, 0.2, 0, s * 1.65, -0.8, 0, s * 0.25, -0.42, 0], 3));
        wing.geometry.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4]); wing.geometry.computeVertexNormals();
        const pivot = new THREE.Group(); pivot.position.set(side * 0.32, 1.6, -0.12); pivot.add(wing); r.root.add(pivot);
        r.limbs.push({ o: pivot, ph: side < 0 ? 0 : Math.PI, amp: 0.85, base: 0 });
      }
      return r;
    },
  },
  shambler: {
    name: "Cambaleante", hostile: true, hp: 20, speed: 2.7, hw: 0.3, h: 1.9, dmg: 3, sight: 22,
    drops: [[I.BONE, 0, 2, 0.6], [I.IRON_INGOT, 1, 1, 0.04], [I.APPLE, 1, 1, 0.05]],
    build: () => biped({ skin: 0x5d8f4a, shirt: 0x2f6a7a, pants: 0x3b3a7a, forward: true }),
  },
  rattler: {
    name: "Chocalho", hostile: true, hp: 16, speed: 2.5, hw: 0.28, h: 1.9, dmg: 3, sight: 24,
    drops: [[I.ARROW, 0, 2, 0.8], [I.BONE, 0, 2, 0.7]],
    build: () => biped({ skin: 0xd8d6c8, shirt: 0xc9c7b6, pants: 0xd0cebf, thin: 0.55, eyes: 0x1a1a1a, bow: true }),
  },
  fizzer: {
    name: "Estalador", hostile: true, hp: 18, speed: 3.0, hw: 0.3, h: 1.6, dmg: 0, sight: 18,
    drops: [[I.COAL, 0, 2, 0.8]],
    build: () => {
      const r = quad({ body: [0.6, 0.9, 0.5], bodyY: 0.85, legH: 0.4, legW: 0.22, color: 0x7a4fb5, leg: 0x5d3a90, head: [0.56, 0.56, 0.56], headPos: [0, 1.55, 0], headColor: 0x8a5fc5 });
      part(r, 0.12, 0.12, 0.03, -0.14, 1.58, 0.29, 0xffe14a, { emissive: 0xaa8800 });
      part(r, 0.12, 0.12, 0.03, 0.14, 1.58, 0.29, 0xffe14a, { emissive: 0xaa8800 });
      part(r, 0.2, 0.1, 0.03, 0, 1.4, 0.29, 0x2a1540);
      return r;
    },
  },
  boar: {
    name: "Javali", hostile: false, hp: 10, speed: 2.0, hw: 0.35, h: 0.9, dmg: 0, sight: 0,
    drops: [[I.RAW_PORK, 1, 3, 1]],
    build: () => {
      const r = quad({ body: [0.7, 0.55, 1.0], bodyY: 0.62, legH: 0.35, legW: 0.2, color: 0xe9a3ab, leg: 0xd98d97, head: [0.5, 0.45, 0.45], headPos: [0, 0.75, 0.68], headColor: 0xeeaab2 });
      part(r, 0.26, 0.18, 0.12, 0, 0.68, 0.95, 0xd98d97);
      part(r, 0.1, 0.1, 0.03, -0.14, 0.82, 0.91, 0x222222);
      part(r, 0.1, 0.1, 0.03, 0.14, 0.82, 0.91, 0x222222);
      return r;
    },
  },
  cow: {
    name: "Bovino", hostile: false, hp: 10, speed: 1.9, hw: 0.4, h: 1.4, dmg: 0, sight: 0,
    drops: [[I.RAW_BEEF, 1, 3, 1]],
    build: () => {
      const r = quad({ body: [0.8, 0.75, 1.25], bodyY: 0.95, legH: 0.6, legW: 0.22, color: 0x4b3425, leg: 0x3a281c, head: [0.5, 0.5, 0.45], headPos: [0, 1.2, 0.85], headColor: 0x5a4030 });
      part(r, 0.82, 0.3, 0.4, 0, 1.05, 0.15, 0xf0f0f0);
      part(r, 0.3, 0.3, 0.3, 0.2, 1.2, -0.45, 0xf0f0f0);
      part(r, 0.3, 0.2, 0.1, 0, 1.12, 1.1, 0xd9b9a0);
      part(r, 0.08, 0.2, 0.08, -0.28, 1.55, 0.8, 0xe8e0c8);
      part(r, 0.08, 0.2, 0.08, 0.28, 1.55, 0.8, 0xe8e0c8);
      return r;
    },
  },
  sheep: {
    name: "Lanzudo", hostile: false, hp: 8, speed: 1.9, hw: 0.4, h: 1.25, dmg: 0, sight: 0,
    drops: [[I.RAW_MUTTON, 1, 2, 1], [B.WOOL, 1, 1, 1]],
    build: () => {
      const r = quad({ body: [0.85, 0.75, 1.0], bodyY: 0.9, legH: 0.5, legW: 0.18, color: 0xe8e8e8, leg: 0xcdb89a, head: [0.4, 0.4, 0.42], headPos: [0, 1.1, 0.68], headColor: 0x57483a });
      part(r, 0.44, 0.16, 0.3, 0, 1.36, 0.6, 0xe8e8e8);
      return r;
    },
  },
  hen: {
    name: "Galinha", hostile: false, hp: 4, speed: 1.6, hw: 0.2, h: 0.7, dmg: 0, sight: 0,
    drops: [[I.RAW_CHICKEN, 1, 1, 1]],
    build: () => {
      const r = newRig();
      part(r, 0.36, 0.34, 0.5, 0, 0.45, 0, 0xf4f4f4);
      r.head = part(r, 0.2, 0.26, 0.2, 0, 0.72, 0.28, 0xf8f8f8);
      part(r, 0.1, 0.06, 0.1, 0, 0.68, 0.4, 0xf0a020);
      part(r, 0.05, 0.08, 0.1, 0, 0.88, 0.28, 0xd02020);
      part(r, 0.05, 0.25, 0.05, -0.08, 0.26, 0, 0xe8b020, { pivotTop: true, limb: [0, 0.9, 0] });
      part(r, 0.05, 0.25, 0.05, 0.08, 0.26, 0, 0xe8b020, { pivotTop: true, limb: [Math.PI, 0.9, 0] });
      part(r, 0.05, 0.22, 0.32, -0.2, 0.46, 0, 0xe4e4e4);
      part(r, 0.05, 0.22, 0.32, 0.2, 0.46, 0, 0xe4e4e4);
      return r;
    },
  },
};

const angDiff = (a: number, b: number) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

let mobIdCounter = 1;
export class Mob implements Body {
  id = mobIdCounter++;
  x = 0; y = 0; z = 0; vx = 0; vy = 0; vz = 0;
  hw: number; h: number;
  onGround = false;
  yaw = Math.random() * 6.28;
  hp: number;
  spec: Spec;
  rig: Rig;
  dead = false;
  private deathT = -1;
  age = 0;
  private wanderT = Math.random() * 3;
  private dirX = 0; private dirZ = 0; private moving = false;
  private atkCd = 1; private fuse = -1; hurtT = 0; private fleeT = 0; private walkT = 0; private burn = 0;
  private bossAttackT = 0; private bossAttackHit = false;
  private lightT = 0;
  constructor(public kind: MobKind, x: number, y: number, z: number) {
    this.spec = MOBS[kind];
    this.hp = this.spec.hp;
    this.hw = this.spec.hw;
    this.h = this.spec.h;
    this.x = x; this.y = y; this.z = z;
    this.rig = this.spec.build();
    this.rig.root.traverse((o) => o.layers.enable(1));
    this.syncVisual(0);
  }

  hurt(dmg: number, fx: number, fz: number, c: MobCtx, knock = 7) {
    if (this.dead || this.deathT >= 0) return;
    this.hp -= dmg;
    this.hurtT = 0.4;
    const dx = this.x - fx, dz = this.z - fz;
    const l = Math.hypot(dx, dz) || 1;
    this.vx = (dx / l) * knock;
    this.vz = (dz / l) * knock;
    this.vy = 5;
    if (!this.spec.hostile) this.fleeT = 5;
    c.sfx("hit");
    c.particles.burst(this.x, this.y + this.h * 0.6, this.z, 0xc02020, 8, 3, 0.4, 1);
    if (this.hp <= 0) this.die(c);
  }
  die(c: MobCtx) {
    if (this.dead || this.deathT >= 0) return;
    this.deathT = 0;
    this.vy = Math.max(this.vy, 2.5);
    for (const [id, mn, mx, ch] of this.spec.drops) {
      if (Math.random() > ch) continue;
      const n = mn + Math.floor(Math.random() * (mx - mn + 1));
      if (n > 0) c.spawnDrop(id, n, this.x, this.y + 0.5, this.z);
    }
    c.particles.burst(this.x, this.y + 0.8, this.z, 0xdddddd, 14, 4, 0.6, 1.5);
  }

  update(dt: number, c: MobCtx) {
    const w = c.world;
    if (!w.hasChunkAt(this.x, this.z)) return;
    this.age += dt;
    if (this.deathT >= 0) {
      this.deathT += dt;
      this.vy = Math.max(this.vy - 24 * dt, -30);
      moveBody(w, this, dt);
      this.rig.root.position.set(this.x, this.y, this.z);
      this.rig.root.rotation.z = Math.min(1.48, this.deathT * 3.2) * (this.id % 2 ? 1 : -1);
      this.rig.root.rotation.x = Math.min(0.7, this.deathT * 1.3);
      this.rig.limbs.forEach((l, i) => { l.o.rotation.x = Math.sin(this.deathT * 16 + i * 2) * Math.max(0, 0.55 - this.deathT * 0.5); });
      if (this.deathT > 1.15) this.dead = true;
      return;
    }
    this.atkCd -= dt;
    this.hurtT -= dt;
    const P = c.player;
    const dx = P.x - this.x, dz = P.z - this.z, dy = P.y - this.y;
    const dist = Math.hypot(dx, dz);
    const bx = Math.floor(this.x), bz = Math.floor(this.z);
    const inWater = LIQUID[w.getBlock(bx, Math.floor(this.y + 0.3), bz)] === 1;
    let tx = 0, tz = 0, spd = 0;
    let faceP = false;
    const sp = this.spec;

    if (sp.hostile) {
      const target = !P.dead && !P.creative && c.difficulty > 0 && dist < sp.sight && Math.abs(dy) < 14;
      if (target) {
        const nx = dx / (dist || 1), nz = dz / (dist || 1);
        if (this.kind === "shambler") {
          tx = nx; tz = nz; spd = 1;
          if (dist < 1.35 && Math.abs(dy) < 1.7 && this.atkCd <= 0) {
            this.atkCd = 1.0;
            c.hurtPlayer(sp.dmg * (c.difficulty >= 2 ? 1.5 : 1), this.x, this.z);
          }
        } else if (this.kind === "nexus_boss") {
          tx = nx; tz = nz; spd = this.bossAttackT > 0 ? 1.65 : 1;
          if (dist < 8 && this.atkCd <= 0) { this.atkCd = 2.4; this.bossAttackT = 0.78; this.bossAttackHit = false; }
          if (this.bossAttackT > 0) {
            this.bossAttackT = Math.max(0, this.bossAttackT - dt);
            if (!this.bossAttackHit && this.bossAttackT <= 0.34) {
              this.bossAttackHit = true;
              if (dist < 4.6 && Math.abs(dy) < 3.5) {
                c.hurtPlayer(sp.dmg * 1.6 * (c.difficulty >= 2 ? 1.5 : 1), this.x, this.z);
                c.particles.burst(this.x, this.y + 0.15, this.z, 0x25baff, 28, 5, 0.8, 1.8);
              }
            }
          }
        } else if (this.kind === "rattler") {
          faceP = true;
          if (dist > 13) { tx = nx; tz = nz; spd = 1; }
          else if (dist < 7) { tx = -nx; tz = -nz; spd = 0.9; }
          else { const s = Math.sin(this.age * 0.5) > 0 ? 1 : -1; tx = -nz * s; tz = nx * s; spd = 0.6; }
          if (dist < 20 && this.atkCd <= 0) {
            this.atkCd = 2.1;
            const sx = this.x, sy = this.y + 1.45, sz = this.z;
            const ddx = P.x - sx, ddy = P.y + 1.0 - sy, ddz = P.z - sz;
            const d3 = Math.hypot(ddx, ddy, ddz);
            const t = d3 / 22;
            c.spawnArrow(sx, sy, sz, ddx / t, ddy / t + 0.5 * 12 * t, ddz / t, false);
          }
        } else if (this.kind === "sky_angel") {
          faceP = true; tx = nx; tz = nz; spd = dist > 2.5 ? 1 : 0.25;
          if (dist < 3.2 && Math.abs(dy) < 3.8 && this.atkCd <= 0) {
            this.atkCd = 1.65;
            this.vy = 3.8;
            c.hurtPlayer(sp.dmg * (c.difficulty >= 2 ? 1.5 : 1), this.x, this.z);
            c.particles.burst(this.x, this.y + 1.4, this.z, 0xffe28a, 16, 3, 0.5, 1.5);
          }
        } else if (this.kind === "blod_wraith") {
          faceP = true; tx = nx; tz = nz; spd = dist > 2.2 ? 1 : 0;
          if (dist < 3.0 && Math.abs(dy) < 3.5 && this.atkCd <= 0) {
            this.atkCd = 1.4;
            c.hurtPlayer(sp.dmg * (c.difficulty >= 2 ? 1.5 : 1), this.x, this.z);
            c.particles.burst(this.x, this.y + 0.3, this.z, 0xff163c, 18, 3, 0.6, 1.3);
          }
        } else {
          // fizzer: approaches, swells, explodes
          if (this.fuse < 0) {
            tx = nx; tz = nz; spd = 1;
            if (dist < 2.8) { this.fuse = 0; c.sfx("hiss"); }
          } else {
            this.fuse += dt;
            spd = 0;
            if (dist > 5) this.fuse = -1;
            else if (this.fuse > 1.5) {
              this.dead = true;
              c.explode(this.x, this.y + 0.8, this.z, 3.3);
            }
          }
        }
      } else {
        if (this.kind === "fizzer") this.fuse = -1;
        this.wander(dt);
        if (this.moving) { tx = this.dirX; tz = this.dirZ; spd = 0.45; }
      }
      // sunlight damage
      if (this.kind !== "fizzer" && this.kind !== "sky_angel" && c.daylight > 0.75 && !inWater && w.getSky(bx, Math.floor(this.y + 1), bz) >= 14) {
        this.burn += dt;
        if (Math.random() < dt * 10) c.particles.burst(this.x, this.y + 1.2, this.z, 0xff8a1f, 1, 1, 0.5, 2);
        if (this.burn >= 1) { this.burn = 0; this.hurt(2, this.x, this.z, c, 0); }
      }
    } else {
      if (this.fleeT > 0) {
        this.fleeT -= dt;
        const l = dist || 1;
        tx = -dx / l; tz = -dz / l; spd = 1.7;
      } else {
        this.wander(dt);
        if (this.moving) {
          tx = this.dirX; tz = this.dirZ; spd = 0.55;
          const ax = Math.floor(this.x + tx * 0.9), az = Math.floor(this.z + tz * 0.9);
          if (LIQUID[w.getBlock(ax, Math.floor(this.y), az)] || LIQUID[w.getBlock(ax, Math.floor(this.y) - 1, az)]) { this.moving = false; this.wanderT = 0.2; spd = 0; }
        }
      }
    }

    const target = sp.speed * spd;
    const k = Math.min(1, dt * (this.onGround ? 9 : 2.5));
    this.vx += (tx * target - this.vx) * k;
    this.vz += (tz * target - this.vz) * k;
    if (this.kind === "blod_wraith" || this.kind === "sky_angel") {
      const hoverY = P.y + 2.8 + Math.sin(this.age * 2.4) * 0.7;
      this.vy = THREE.MathUtils.clamp((hoverY - this.y) * 3.2, -5, 5);
      if (this.kind === "sky_angel" && this.atkCd > 1.25 && dist < 4) this.vy = 3.8;
    } else if (inWater) this.vy = Math.min(this.vy + 22 * dt, 2.2);
    else this.vy = Math.max(this.vy - 26 * dt, -40);
    const { hitX, hitZ } = moveBody(w, this, dt);
    if ((hitX || hitZ) && (this.onGround || inWater) && spd > 0) this.vy = inWater ? 4 : 8.2;
    const mvSpeed = Math.hypot(this.vx, this.vz);
    if (mvSpeed > 0.3 || faceP) {
      const want = faceP ? Math.atan2(dx, dz) : Math.atan2(this.vx, this.vz);
      this.yaw += angDiff(this.yaw, want) * Math.min(1, dt * 10);
    }
    this.walkT += dt * (2 + mvSpeed * 2.2);
    this.syncVisual(mvSpeed, c);
    // light tint
    this.lightT -= dt;
    if (this.lightT <= 0) {
      this.lightT = 0.3;
      this.tint(w, c);
    }
  }

  private tint(w: World, c: MobCtx) {
    const x = Math.floor(this.x), y = Math.floor(this.y + 1), z = Math.floor(this.z);
    const sky = (w.getSky(x, y, z) / 15) * (0.1 + 0.9 * c.daylight);
    const blk = w.getBlk(x, y, z) / 15;
    const b = 0.28 + 0.72 * Math.max(sky, blk);
    for (const m of this.rig.mats) m.color.copy(m.userData.base).multiplyScalar(b);
  }

  private wander(dt: number) {
    this.wanderT -= dt;
    if (this.wanderT <= 0) {
      if (Math.random() < 0.45) { this.moving = false; this.wanderT = 1 + Math.random() * 4; }
      else {
        const a = Math.random() * Math.PI * 2;
        this.dirX = Math.cos(a); this.dirZ = Math.sin(a); this.moving = true; this.wanderT = 1 + Math.random() * 3;
      }
    }
  }

  syncVisual(mv: number, _c?: MobCtx) {
    const r = this.rig;
    r.root.position.set(this.x, this.y, this.z);
    r.root.rotation.y = this.yaw;
    const amt = Math.min(1, mv / 2.2);
    for (const l of r.limbs) l.o.rotation.x = l.base + Math.sin(this.walkT * 2.4 + l.ph) * l.amp * amt;
    if (this.kind === "nexus_boss") {
      r.root.rotation.x = this.bossAttackT > 0 ? -0.25 - (1 - this.bossAttackT / 0.78) * 0.42 : Math.sin(this.age * 1.8) * 0.035;
      r.limbs.slice(2, 4).forEach((limb) => { limb.o.rotation.x = this.bossAttackT > 0 ? -2.0 + this.bossAttackT * 0.8 : limb.base + Math.sin(this.walkT * 2.4 + limb.ph) * 0.22; });
    }
    if (r.heads) r.heads.forEach((head, i) => {
      const phase = this.age * (this.kind === "nexus_boss" ? 2.4 : 1.4) + i * 1.35;
      head.rotation.y = Math.sin(phase) * (this.kind === "nexus_boss" ? 0.42 : 0.12);
      head.rotation.x = Math.sin(phase * 0.7) * 0.16;
      head.position.y = (i % 2 ? 4.35 : 4.15) + Math.sin(phase * 1.3) * 0.12;
    });
    if (this.kind === "nexus_boss") r.root.position.y += Math.sin(this.age * 3.2) * 0.07;
    if (this.kind === "blod_wraith") {
      r.root.position.y += Math.sin(this.age * 3.8) * 0.12;
      r.root.rotation.z = Math.sin(this.age * 2.7) * 0.1;
    }
    if (this.kind === "sky_angel") {
      r.root.position.y += Math.sin(this.age * 3.1) * 0.1;
      r.root.rotation.z = Math.sin(this.age * 2.5) * 0.045;
      r.limbs.slice(-2).forEach((wing, i) => { wing.o.rotation.z = (i === 0 ? -1 : 1) * (0.18 + Math.sin(this.age * 8 + i * Math.PI) * 0.62); });
    }
    let s = 1;
    if (this.fuse >= 0) s = 1 + this.fuse * 0.2 + Math.sin(this.fuse * 30) * 0.03;
    r.root.scale.setScalar(s);
    const flash = this.hurtT > 0 ? 0.6 : this.fuse >= 0 && Math.floor(this.fuse * 8) % 2 === 0 ? 0.7 : 0;
    for (const m of r.mats) {
      if (m.userData.keepEmissive) continue;
      m.emissive.setRGB(flash, this.fuse >= 0 ? flash : flash * 0.1, this.fuse >= 0 ? flash : flash * 0.1);
    }
  }
}

// ---------------------------------------------------------------- item geometry
const geoCache = new Map<string, THREE.BufferGeometry>();
export function itemGeometry(id: number, size: number): THREE.BufferGeometry {
  const key = id + ":" + size;
  let g = geoCache.get(key);
  if (g) return g;
  g = new THREE.BufferGeometry();
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const faces = [
    [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
    [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
    [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
    [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
    [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
  ];
  if (id < 64 && RENDER[id] === R_CUBE) {
    faces.forEach((f, fi) => {
      let t = fi === 2 ? TEX[id * 4] : fi === 3 ? TEX[id * 4 + 1] : fi === 4 && TEX[id * 4 + 3] >= 0 ? TEX[id * 4 + 3] : TEX[id * 4 + 2];
      if (t < 0) t = 0;
      const [u0, v0, u1, v1] = tileUV(t);
      const base = pos.length / 3;
      f.forEach((v, k) => {
        pos.push((v[0] - 0.5) * size, (v[1] - 0.5) * size, (v[2] - 0.5) * size);
        uv.push(k === 0 || k === 3 ? u0 : u1, k < 2 ? v0 : v1);
      });
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    });
  } else {
    const t = itemTile(id);
    const [u0, v0, u1, v1] = tileUV(t);
    const h = size / 2;
    pos.push(-h, -h, 0, h, -h, 0, h, h, 0, -h, h, 0);
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    idx.push(0, 1, 2, 0, 2, 3);
  }
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  geoCache.set(key, g);
  return g;
}
const itemTile = (id: number) => itemDef(id).tile;

export class Drop implements Body {
  x: number; y: number; z: number;
  vx = (Math.random() - 0.5) * 3; vy = 4; vz = (Math.random() - 0.5) * 3;
  hw = 0.15; h = 0.3;
  onGround = false;
  age = 0;
  mesh: THREE.Mesh;
  dead = false;
  constructor(public stack: Stack, x: number, y: number, z: number, mat: THREE.Material) {
    this.x = x; this.y = y; this.z = z;
    const isCube = stack.id < 64 && RENDER[stack.id] === R_CUBE;
    this.mesh = new THREE.Mesh(itemGeometry(stack.id, isCube ? 0.3 : 0.45), mat);
  }
  update(dt: number, world: World) {
    this.age += dt;
    if (!world.hasChunkAt(this.x, this.z)) return;
    const inLiq = LIQUID[world.getBlock(Math.floor(this.x), Math.floor(this.y + 0.1), Math.floor(this.z))] === 1;
    this.vy = inLiq ? Math.min(this.vy + 20 * dt, 1.2) : Math.max(this.vy - 24 * dt, -30);
    moveBody(world, this, dt);
    if (this.onGround) { this.vx *= 0.82; this.vz *= 0.82; }
    const bob = this.onGround ? Math.sin(this.age * 3) * 0.04 + 0.12 : 0.12;
    this.mesh.position.set(this.x, this.y + bob + 0.1, this.z);
    this.mesh.rotation.y = this.age * 1.6;
  }
}

export class Arrow {
  vx: number; vy: number; vz: number;
  life = 20;
  stuck = false;
  dead = false;
  mesh: THREE.Mesh;
  private glow: THREE.PointLight | null = null;
  constructor(public x: number, public y: number, public z: number, vx: number, vy: number, vz: number, public fromPlayer: boolean, public celestial = false) {
    this.vx = vx; this.vy = vy; this.vz = vz;
    const group = new THREE.Group();
    const scale = celestial ? 5.4 : 1;
    const mat = new THREE.MeshStandardMaterial({ color: celestial ? 0xffffff : fromPlayer ? 0xd8c090 : 0xb8b8b0, emissive: celestial ? 0xf0e6ff : 0x000000, emissiveIntensity: celestial ? 1.4 : 0 });
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.06 * scale, 0.06 * scale, 0.75 * scale), mat);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.13 * scale, 0.34 * scale, 6), mat); tip.rotation.x = Math.PI / 2; tip.position.z = -0.48 * scale;
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.42 * scale, 0.045 * scale, 0.22 * scale), new THREE.MeshBasicMaterial({ color: celestial ? 0xf3e9ff : 0xd8c090 }));
    group.add(shaft, tip, tail); this.mesh = group as unknown as THREE.Mesh;
    if (celestial) this.glow = new THREE.PointLight(0xf4e8ff, 3, 8);
    this.sync();
  }
  private sync() {
    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.lookAt(this.x + this.vx, this.y + this.vy, this.z + this.vz);
    if (this.glow) { this.glow.position.set(this.x, this.y, this.z); this.mesh.add(this.glow); }
  }
  update(dt: number, c: MobCtx, mobs: Mob[]) {
    this.life -= dt;
    if (this.life <= 0) { this.dead = true; return; }
    if (this.stuck) return;
    const steps = 3;
    const sdt = dt / steps;
    for (let s = 0; s < steps; s++) {
      this.vy -= 12 * sdt;
      this.x += this.vx * sdt; this.y += this.vy * sdt; this.z += this.vz * sdt;
      if (c.world.solidAt(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z))) {
        this.stuck = true;
        this.life = 8;
        break;
      }
      const P = c.player;
      if (!this.fromPlayer && !P.dead && !P.creative && Math.abs(this.x - P.x) < 0.4 && Math.abs(this.z - P.z) < 0.4 && this.y > P.y && this.y < P.y + 1.8) {
        c.hurtPlayer(3 * (c.difficulty >= 2 ? 1.4 : 1), this.x - this.vx, this.z - this.vz);
        this.dead = true;
        return;
      }
      if (this.fromPlayer) {
        for (const m of mobs) {
          if (m.dead) continue;
          if (Math.abs(this.x - m.x) < m.hw + 0.15 && Math.abs(this.z - m.z) < m.hw + 0.15 && this.y > m.y && this.y < m.y + m.h) {
            m.hurt(this.celestial ? Number.MAX_SAFE_INTEGER : 6, this.x - this.vx, this.z - this.vz, c, this.celestial ? 0 : 5);
            this.dead = true;
            return;
          }
        }
      }
    }
    if (!this.stuck) this.sync();
  }
}

// ---------------------------------------------------------------- remote players
function nameTag(name: string): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 48;
  const g = c.getContext("2d")!;
  g.font = "bold 26px sans-serif";
  g.textAlign = "center";
  g.fillStyle = "rgba(0,0,0,0.55)";
  const w = Math.min(250, g.measureText(name).width + 24);
  g.fillRect(128 - w / 2, 6, w, 36);
  g.fillStyle = "#fff";
  g.fillText(name, 128, 33);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(1.8, 0.34, 1);
  s.position.y = 2.25;
  s.renderOrder = 10;
  return s;
}
export class RemotePlayer {
  rig: Rig;
  x: number; y: number; z: number; yaw = 0;
  tx: number; ty: number; tz: number; tyaw = 0;
  walkT = 0;
  constructor(public id: string, public name: string, color: number, x: number, y: number, z: number) {
    this.rig = biped({ skin: 0xe0b48a, shirt: color, pants: 0x35405a, arm: color });
    this.rig.root.add(nameTag(name));
    this.x = this.tx = x; this.y = this.ty = y; this.z = this.tz = z;
  }
  update(dt: number) {
    const k = Math.min(1, dt * 10);
    const px = this.x, pz = this.z;
    this.x += (this.tx - this.x) * k;
    this.y += (this.ty - this.y) * k;
    this.z += (this.tz - this.z) * k;
    this.yaw += angDiff(this.yaw, this.tyaw) * k;
    const sp = Math.hypot(this.x - px, this.z - pz) / Math.max(dt, 1e-3);
    this.walkT += dt * (2 + sp * 2);
    const amt = Math.min(1, sp / 3);
    this.rig.root.position.set(this.x, this.y, this.z);
    this.rig.root.rotation.y = this.yaw;
    for (const l of this.rig.limbs) l.o.rotation.x = l.base + Math.sin(this.walkT * 2.4 + l.ph) * l.amp * amt;
  }
}
