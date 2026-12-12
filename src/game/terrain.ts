// Procedural terrain: biomes, caves, ores, vegetation and structures (villages, dungeons, pyramids, secret vaults).
import { Noise, hash2, hash3, mulberry32, smoothstep, clamp } from "./noise";
import { B } from "./blocks";

export const CS = 16;
export const H = 96;
export const SEA = 30;
export const CHUNK_VOL = CS * CS * H;
export const IDX = (x: number, y: number, z: number) => x + z * 16 + y * 256;

export const Biome = { OCEAN: 0, BEACH: 1, PLAINS: 2, FOREST: 3, DESERT: 4, TUNDRA: 5, MOUNTAINS: 6 } as const;
export const BIOME_NAMES = ["Oceano", "Praia", "Planície", "Floresta", "Deserto", "Tundra", "Montanhas"];

export type WorldType = "normal" | "flat" | "mountains" | "islands" | "nexus" | "blod" | "sky";
export interface TerrainOpts {
  type: WorldType;
  structures: boolean;
}
export interface Col {
  h: number;
  biome: number;
  t: number;
  u: number;
  mnt: number;
}
export type LootKind = "village" | "dungeon" | "vault";

interface Plan {
  kind: "village" | "dungeon" | "pyramid" | "monolith";
  x: number;
  z: number;
  y: number;
  r: number;
  seed: number;
  style: number;
}
interface Placer {
  put(x: number, y: number, z: number, id: number): void;
  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, id: number): void;
}

const LAND: [number, number][] = [
  [-1.4, 6], [-0.7, 10], [-0.35, 17], [-0.12, 24], [0, 29.5], [0.06, 32], [0.2, 35], [0.5, 40], [0.9, 46], [1.5, 52],
];
function landH(c: number) {
  if (c <= LAND[0][0]) return LAND[0][1];
  for (let i = 1; i < LAND.length; i++) {
    if (c <= LAND[i][0]) {
      const [x0, y0] = LAND[i - 1],
        [x1, y1] = LAND[i];
      return y0 + ((c - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return LAND[LAND.length - 1][1];
}

const REG = 128;

export class Terrain {
  private nCont: Noise;
  private nPeak: Noise;
  private nMask: Noise;
  private nTemp: Noise;
  private nHum: Noise;
  private nDet: Noise;
  private nA: Noise;
  private nB: Noise;
  private nC: Noise;
  private nEnt: Noise;
  private cache = new Map<number, Col>();
  private plans = new Map<number, Plan[]>();

  constructor(public seed: number, public opts: TerrainOpts) {
    const s = seed | 0;
    this.nCont = new Noise(s + 1);
    this.nPeak = new Noise(s + 2);
    this.nMask = new Noise(s + 3);
    this.nTemp = new Noise(s + 4);
    this.nHum = new Noise(s + 5);
    this.nDet = new Noise(s + 6);
    this.nA = new Noise(s + 7);
    this.nB = new Noise(s + 8);
    this.nC = new Noise(s + 9);
    this.nEnt = new Noise(s + 10);
  }

  col(x: number, z: number): Col {
    const key = (x + 4194304) * 8388608 + (z + 4194304);
    let c = this.cache.get(key);
    if (c) return c;
    c = this.computeCol(x, z);
    if (this.cache.size > 90000) this.cache.clear();
    this.cache.set(key, c);
    return c;
  }

  private computeCol(x: number, z: number): Col {
    const o = this.opts;
    if (o.type === "nexus" || o.type === "blod" || o.type === "sky") return { h: 10, biome: Biome.PLAINS, t: 0.5, u: 0, mnt: 0 };
    const t = this.nTemp.fbm2(x * 0.0019 + 300, z * 0.0019, 3) * 2.3;
    const u = this.nHum.fbm2(x * 0.0021 + 700, z * 0.0021 + 40, 3) * 2.3;
    if (o.type === "flat") return { h: SEA + 2, biome: Biome.PLAINS, t, u, mnt: 0 };
    let c = this.nCont.fbm2(x * 0.0021, z * 0.0021, 4) * 2.1 + 0.14;
    if (o.type === "islands") c -= 0.3;
    if (o.type === "mountains") c += 0.12;
    const p = this.nPeak.fbm2(x * 0.0055 + 91, z * 0.0055 - 37, 4);
    let ridge = 1 - Math.abs(p);
    ridge = ridge * ridge * ridge;
    const mask = smoothstep(0.0, 0.5, this.nMask.fbm2(x * 0.0017, z * 0.0017, 3) * 2.2);
    let mnt = smoothstep(0.02, 0.4, c) * mask * ridge;
    if (o.type === "mountains") mnt = Math.min(1, mnt * 1.5 + 0.1 * smoothstep(0, 0.4, c));
    const det = this.nDet.fbm2(x * 0.035, z * 0.035, 3);
    let h = landH(c) + mnt * (o.type === "mountains" ? 58 : 48) + det * (1.6 + mnt * 7);
    h = clamp(Math.round(h), 3, H - 8);
    let biome: number;
    if (h < SEA) biome = Biome.OCEAN;
    else if (h <= SEA + 1 && mnt < 0.12) biome = Biome.BEACH;
    else if (mnt > 0.22 || h > 66) biome = Biome.MOUNTAINS;
    else if (t > 0.25 && u < 0.08) biome = Biome.DESERT;
    else if (t < -0.32) biome = Biome.TUNDRA;
    else if (u > 0.12) biome = Biome.FOREST;
    else biome = Biome.PLAINS;
    return { h, biome, t, u, mnt };
  }

  heightAt(x: number, z: number) {
    return this.col(x, z).h;
  }

  findSpawn(): { x: number; y: number; z: number } {
    if (this.opts.type === "nexus" || this.opts.type === "blod") return { x: 0.5, y: 11, z: 0.5 };
    if (this.opts.type === "sky") return { x: 0.5, y: 15, z: 0.5 };
    for (let r = 0; r < 400; r += 6) {
      for (let a = 0; a < 12; a++) {
        const ang = (a / 12) * Math.PI * 2 + r * 0.3;
        const x = Math.round(Math.cos(ang) * r),
          z = Math.round(Math.sin(ang) * r);
        const c = this.col(x, z);
        if (c.h > SEA + 1 && (c.biome === Biome.PLAINS || c.biome === Biome.FOREST || c.biome === Biome.TUNDRA || c.biome === Biome.DESERT)) {
          const c2 = this.col(x + 4, z + 4);
          if (Math.abs(c2.h - c.h) < 4) return { x: x + 0.5, y: c.h + 1, z: z + 0.5 };
        }
      }
    }
    return { x: 0.5, y: SEA + 6, z: 0.5 };
  }

  private isCave(x: number, y: number, z: number): boolean {
    const a = this.nA.noise3(x * 0.022, y * 0.034, z * 0.022);
    if (a > -0.07 && a < 0.07) {
      const b = this.nB.noise3(x * 0.022 + 13.7, y * 0.034, z * 0.022 - 8.1);
      if (b > -0.07 && b < 0.07) return true;
    }
    return this.nC.noise3(x * 0.011, y * 0.02, z * 0.011) > (y < 26 ? 0.5 : 0.58);
  }

  // ---------------- structure plans ----------------
  private plansFor(rx: number, rz: number): Plan[] {
    const key = rx * 100003 + rz;
    let list = this.plans.get(key);
    if (list) return list;
    list = [];
    if (this.opts.structures && this.opts.type !== "flat") {
      const r = mulberry32(Math.imul(rx, 73856093) ^ Math.imul(rz, 19349663) ^ this.seed ^ 0x5bd1e995);
      const vChance = r(), vx = rx * REG + 34 + Math.floor(r() * (REG - 68)), vz = rz * REG + 34 + Math.floor(r() * (REG - 68)), vSeed = Math.floor(r() * 1e9);
      const dChance = [r(), r()], dPos = [0, 1].map(() => [rx * REG + Math.floor(r() * REG), rz * REG + Math.floor(r() * REG), 20 + Math.floor(r() * 14)]);
      const pChance = r(), px = rx * REG + 20 + Math.floor(r() * (REG - 40)), pz = rz * REG + 20 + Math.floor(r() * (REG - 40));
      const mChance = r(), mx = rx * REG + 8 + Math.floor(r() * (REG - 16)), mz = rz * REG + 8 + Math.floor(r() * (REG - 16));
      // village
      if (vChance < 0.6) {
        const c = this.col(vx, vz);
        const okBiome = c.biome === Biome.PLAINS || c.biome === Biome.FOREST || c.biome === Biome.DESERT || c.biome === Biome.TUNDRA;
        let flat = true;
        for (const [dx, dz] of [[16, 0], [-16, 0], [0, 16], [0, -16], [12, 12], [-12, -12]]) {
          const c2 = this.col(vx + dx, vz + dz);
          if (Math.abs(c2.h - c.h) > 4 || c2.h <= SEA) flat = false;
        }
        if (okBiome && flat && c.h > SEA + 1)
          list.push({ kind: "village", x: vx, z: vz, y: c.h, r: 34, seed: vSeed, style: c.biome === Biome.DESERT ? 1 : c.biome === Biome.TUNDRA ? 2 : 0 });
      }
      for (let i = 0; i < 2; i++) {
        if (dChance[i] < 0.75) {
          const [x, z, y] = dPos[i];
          const c = this.col(x, z);
          if (c.h - y > 9 && c.h > SEA) list.push({ kind: "dungeon", x, z, y, r: 14, seed: Math.floor(hash2(this.seed, x, z) * 1e9), style: 0 });
        }
      }
      if (pChance < 0.55) {
        const c = this.col(px, pz);
        let flat = c.biome === Biome.DESERT;
        for (const [dx, dz] of [[10, 10], [-10, -10], [10, -10], [-10, 10]]) if (Math.abs(this.col(px + dx, pz + dz).h - c.h) > 5) flat = false;
        if (flat) list.push({ kind: "pyramid", x: px, z: pz, y: c.h, r: 14, seed: Math.floor(hash2(this.seed, px, pz) * 1e9), style: 0 });
      }
      if (mChance < 0.55) {
        const c = this.col(mx, mz);
        if (c.h > SEA + 1 && c.biome !== Biome.MOUNTAINS && c.biome !== Biome.BEACH)
          list.push({ kind: "monolith", x: mx, z: mz, y: 11, r: 5, seed: Math.floor(hash2(this.seed, mx, mz) * 1e9), style: 0 });
      }
    }
    this.plans.set(key, list);
    return list;
  }

  private plansNear(x0: number, z0: number, x1: number, z1: number): Plan[] {
    const out: Plan[] = [];
    for (let rx = Math.floor(x0 / REG) - 1; rx <= Math.floor(x1 / REG) + 1; rx++)
      for (let rz = Math.floor(z0 / REG) - 1; rz <= Math.floor(z1 / REG) + 1; rz++)
        for (const p of this.plansFor(rx, rz)) if (p.x + p.r >= x0 && p.x - p.r <= x1 && p.z + p.r >= z0 && p.z - p.r <= z1) out.push(p);
    return out;
  }

  lootKindAt(x: number, y: number, z: number): LootKind {
    for (const p of this.plansNear(x, z, x, z)) {
      if (Math.abs(p.x - x) <= p.r && Math.abs(p.z - z) <= p.r) {
        if (p.kind === "village") return "village";
        if (p.kind === "monolith") return "vault";
        return "dungeon";
      }
    }
    return y < 17 ? "vault" : y < 48 ? "dungeon" : "village";
  }

  // ---------------- chunk generation ----------------
  generate(cx: number, cz: number, blocks: Uint8Array): void {
    if (this.opts.type === "nexus") {
      const ox = cx * CS, oz = cz * CS;
      for (let z = 0; z < CS; z++) for (let x = 0; x < CS; x++) {
        for (let y = 0; y <= 10; y++) blocks[IDX(x, y, z)] = B.SNOW;
        const wx = ox + x, wz = oz + z;
        // Repeating four-point Nexus glyphs across the endless white plane.
        const gx = ((wx % 24) + 24) % 24, gz = ((wz % 24) + 24) % 24;
        const dx = gx - 12, dz = gz - 12;
        const ring = Math.abs(Math.abs(dx) - Math.abs(dz)) <= 0 && Math.abs(dx) >= 5 && Math.abs(dx) <= 8;
        const spokes = (Math.abs(dx) === 0 && Math.abs(dz) <= 4) || (Math.abs(dz) === 0 && Math.abs(dx) <= 4);
        const diagonals = Math.abs(dx) === Math.abs(dz) && Math.abs(dx) >= 2 && Math.abs(dx) <= 4;
        const glyph = ring || spokes || diagonals;
        if (glyph && !(wx >= -2 && wx <= 2 && wz >= -2 && wz <= 2)) blocks[IDX(x, 11, z)] = B.NEXUS_OBSIDIAN;
      }
      return;
    }
    if (this.opts.type === "blod") {
      const ox = cx * CS, oz = cz * CS;
      for (let z = 0; z < CS; z++) for (let x = 0; x < CS; x++) {
        const wx = ox + x, wz = oz + z;
        for (let y = 0; y <= 10; y++) blocks[IDX(x, y, z)] = y === 10 ? B.BLOD : B.DEEPSTONE;
        const gx = ((wx % 32) + 32) % 32, gz = ((wz % 32) + 32) % 32;
        if ((gx === 16 && gz >= 10 && gz <= 22) || (gz === 16 && gx >= 10 && gx <= 22))
          blocks[IDX(x, 11, z)] = B.BLOD;
      }
      return;
    }
    if (this.opts.type === "sky") {
      const ox = cx * CS, oz = cz * CS;
      for (let z = 0; z < CS; z++) for (let x = 0; x < CS; x++) {
        const wx = ox + x, wz = oz + z;
        // Endless cloud sea below the floating islands keeps the dimension explorable.
        for (let y = 0; y <= 9; y++) blocks[IDX(x, y, z)] = y < 7 ? B.ICE : B.SNOW;
        // Deterministic cloud banks on a 48-block grid, with a guaranteed landing island.
        const gx = Math.floor(wx / 48), gz = Math.floor(wz / 48);
        for (let ix = gx - 1; ix <= gx + 1; ix++) for (let iz = gz - 1; iz <= gz + 1; iz++) {
          const cx0 = ix * 48 + 24, cz0 = iz * 48 + 24;
          const radius = 7 + Math.floor(hash2(this.seed, ix, iz) * 10);
          const dx = wx - cx0, dz = wz - cz0;
          const d = Math.hypot(dx, dz);
          if (d <= radius || (Math.abs(wx) <= 6 && Math.abs(wz) <= 6)) {
            const top = (Math.abs(wx) <= 6 && Math.abs(wz) <= 6) ? 13 : 11 + Math.floor(hash2(this.seed + 17, cx0, cz0) * 5);
            const edge = Math.max(0, Math.floor((d - radius * 0.58) / 2));
            const surface = top - edge;
            for (let y = 10; y <= surface; y++) blocks[IDX(x, y, z)] = y === surface ? B.SNOW : B.ICE;
            if (surface > 11 && hash2(this.seed + 3, wx, wz) > 0.91) blocks[IDX(x, surface + 1, z)] = B.SNOW;
          }
        }
      }
      return;
    }
    const R = 3,
      W = CS + 2 * R;
    const ox = cx * CS,
      oz = cz * CS;
    const seed = this.seed;
    const flat = this.opts.type === "flat";
    const cols: Col[] = new Array(W * W);
    for (let dz = 0; dz < W; dz++) for (let dx = 0; dx < W; dx++) cols[dz * W + dx] = this.col(ox + dx - R, oz + dz - R);
    const colAt = (lx: number, lz: number) => cols[(lz + R) * W + (lx + R)];

    // ----- base terrain + caves -----
    for (let lz = 0; lz < CS; lz++)
      for (let lx = 0; lx < CS; lx++) {
        const col = colAt(lx, lz);
        const h = col.h,
          wx = ox + lx,
          wz = oz + lz;
        let top: number, sub: number, subDepth = 3;
        const hs = hash2(seed, wx, wz);
        switch (col.biome) {
          case Biome.OCEAN:
            top = h >= SEA - 8 ? B.SAND : hash2(seed, wx >> 2, wz >> 2) < 0.5 ? B.GRAVEL : B.DIRT;
            sub = top === B.SAND ? B.SAND : B.DIRT;
            break;
          case Biome.BEACH:
            top = col.t < -0.3 ? B.GRAVEL : B.SAND;
            sub = B.SAND;
            break;
          case Biome.DESERT:
            top = B.SAND;
            sub = B.SAND;
            break;
          case Biome.TUNDRA:
            top = B.SNOW_GRASS;
            sub = B.DIRT;
            break;
          case Biome.MOUNTAINS:
            if (h > 70 + Math.floor(hs * 4)) { top = B.SNOW; sub = B.STONE; subDepth = 0; }
            else if (h > 58) { top = hs < 0.06 ? B.GRAVEL : B.STONE; sub = B.STONE; subDepth = 0; }
            else { top = B.GRASS; sub = B.DIRT; subDepth = 2; }
            break;
          default:
            top = B.GRASS;
            sub = B.DIRT;
        }
        const entrance = !flat && h > SEA + 2 && this.nEnt.noise2(wx * 0.012, wz * 0.012) > 0.45;
        const nearWater = h < SEA + 3;
        for (let y = 0; y <= h; y++) {
          const d = h - y;
          let id: number;
          if (y === 0) id = B.DEEPSTONE;
          else if (y <= 3 && hash3(seed, wx, y, wz) < (4 - y) * 0.22) id = B.DEEPSTONE;
          else if (d === 0) id = top;
          else if (d <= subDepth) id = sub;
          else if (col.biome === Biome.DESERT && d <= 8) id = B.SANDSTONE;
          else id = B.STONE;
          if (!flat && y >= 3 && id !== B.DEEPSTONE) {
            const limit = entrance ? h : h - 3;
            if (y <= limit && !(nearWater && y >= SEA - 3) && this.isCave(wx, y, wz)) id = y <= 7 ? B.LAVA : B.AIR;
          }
          blocks[IDX(lx, y, lz)] = id;
        }
        for (let y = h + 1; y <= SEA; y++) blocks[IDX(lx, y, lz)] = B.WATER;
        if (h < SEA && col.t < -0.4) blocks[IDX(lx, SEA, lz)] = B.ICE;
      }

    // ----- ores & pockets -----
    const rng = mulberry32(Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ seed);
    const vein = (id: number, attempts: number, size: number, y0: number, y1: number) => {
      let n = Math.floor(attempts) + (rng() < attempts - Math.floor(attempts) ? 1 : 0);
      while (n-- > 0) {
        let x = Math.floor(rng() * 16),
          y = y0 + Math.floor(rng() * (y1 - y0 + 1)),
          z = Math.floor(rng() * 16);
        for (let k = 0; k < size; k++) {
          if (x >= 0 && x < 16 && z >= 0 && z < 16 && y > 0 && y < H && blocks[IDX(x, y, z)] === B.STONE) blocks[IDX(x, y, z)] = id;
          x += Math.floor(rng() * 3) - 1;
          y += Math.floor(rng() * 3) - 1;
          z += Math.floor(rng() * 3) - 1;
        }
      }
    };
    if (!flat) {
      vein(B.COAL_ORE, 14, 8, 4, 72);
      vein(B.IRON_ORE, 9, 6, 3, 52);
      vein(B.GOLD_ORE, 2.2, 5, 3, 26);
      vein(B.AZURITE_ORE, 1.1, 3, 2, 14);
      vein(B.GRAVEL, 3, 14, 5, 60);
      vein(B.DIRT, 5, 14, 15, 70);
    }

    // ----- structures plan lookup (for exclusion zones) -----
    const near = this.plansNear(ox - R - 2, oz - R - 2, ox + CS + R + 2, oz + CS + R + 2);
    const inZone = (x: number, z: number) => {
      for (const p of near) {
        const rr = p.kind === "village" ? p.r + 3 : p.r + 2;
        if (Math.abs(x - p.x) <= rr && Math.abs(z - p.z) <= rr && p.kind !== "dungeon") return true;
      }
      return false;
    };

    const put = (wx: number, y: number, wz: number, id: number, onlyAir = false) => {
      const lx = wx - ox,
        lz = wz - oz;
      if (lx < 0 || lx >= 16 || lz < 0 || lz >= 16 || y < 0 || y >= H) return;
      const i = IDX(lx, y, lz);
      if (onlyAir && blocks[i] !== B.AIR) return;
      blocks[i] = id;
    };

    // ----- trees, cacti -----
    for (let lz = -R; lz < CS + R; lz++)
      for (let lx = -R; lx < CS + R; lx++) {
        const col = colAt(lx, lz);
        if (col.h <= SEA || col.h >= H - 16) continue;
        const wx = ox + lx,
          wz = oz + lz;
        const r = hash2(seed ^ 0x7ee1, wx, wz);
        let kind = 0;
        switch (col.biome) {
          case Biome.FOREST: if (r < 0.055) kind = 1; break;
          case Biome.PLAINS: if (r < 0.004) kind = 1; break;
          case Biome.TUNDRA: if (r < 0.013) kind = 2; break;
          case Biome.MOUNTAINS: if (col.h < 60 && r < 0.02) kind = 2; break;
          case Biome.DESERT: if (r < 0.006) kind = 3; break;
        }
        if (!kind || (flat && r > 0.003) || inZone(wx, wz)) continue;
        const base = col.h + 1;
        const rr = hash2(seed ^ 0x51ab, wx, wz);
        if (kind === 3) {
          const hh = 2 + Math.floor(rr * 3);
          for (let k = 0; k < hh; k++) put(wx, base + k, wz, B.CACTUS);
        } else if (kind === 1) {
          const th = 4 + Math.floor(rr * 3);
          const top = base + th - 1;
          for (let k = 0; k < th; k++) put(wx, base + k, wz, B.LOG);
          for (let dy = -2; dy <= 1; dy++) {
            const rad = dy <= -1 ? 2 : 1;
            for (let dz = -rad; dz <= rad; dz++)
              for (let dx = -rad; dx <= rad; dx++) {
                const corner = Math.abs(dx) === rad && Math.abs(dz) === rad;
                if (corner && (dy >= 0 || hash3(seed, wx + dx, top + dy, wz + dz) < 0.4)) continue;
                put(wx + dx, top + dy, wz + dz, B.LEAVES, true);
              }
          }
        } else {
          const th = 6 + Math.floor(rr * 3);
          const top = base + th - 1;
          for (let k = 0; k < th; k++) put(wx, base + k, wz, B.LOG);
          for (let y = top + 1; y >= base + 2; y--) {
            const k = top + 1 - y;
            const rad = Math.min(2, (k + 1) >> 1);
            for (let dz = -rad; dz <= rad; dz++)
              for (let dx = -rad; dx <= rad; dx++) {
                if (rad === 2 && Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
                put(wx + dx, y, wz + dz, B.LEAVES_DARK, true);
              }
          }
        }
      }

    // ----- ground plants -----
    for (let lz = 0; lz < CS; lz++)
      for (let lx = 0; lx < CS; lx++) {
        const col = colAt(lx, lz);
        const y = col.h + 1;
        if (col.h <= SEA || y >= H) continue;
        const i = IDX(lx, y, lz);
        if (blocks[i] !== B.AIR) continue;
        const below = blocks[IDX(lx, col.h, lz)];
        const wx = ox + lx,
          wz = oz + lz;
        const r = hash2(seed ^ 0x1234, wx, wz);
        let plant = 0;
        if (below === B.GRASS) {
          if (col.biome === Biome.PLAINS) plant = r < 0.2 ? B.TALLGRASS : r < 0.215 ? B.FLOWER_R : r < 0.23 ? B.FLOWER_Y : 0;
          else if (col.biome === Biome.FOREST) plant = r < 0.1 ? B.TALLGRASS : r < 0.108 ? B.FLOWER_R : r < 0.116 ? B.FLOWER_Y : 0;
          else if (col.biome === Biome.MOUNTAINS) plant = r < 0.05 ? B.TALLGRASS : 0;
        } else if (below === B.SAND && col.biome === Biome.DESERT) plant = r < 0.012 ? B.DEADBUSH : 0;
        if (plant && !inZone(wx, wz)) blocks[i] = plant;
      }

    // ----- structures -----
    if (this.opts.structures) {
      const P: Placer = {
        put: (x, y, z, id) => put(x, y, z, id),
        fill: (x0, y0, z0, x1, y1, z1, id) => {
          const a = Math.max(x0, ox), b = Math.min(x1, ox + 15);
          const c = Math.max(z0, oz), d = Math.min(z1, oz + 15);
          const e = Math.max(y0, 0), f = Math.min(y1, H - 1);
          for (let y = e; y <= f; y++) for (let z = c; z <= d; z++) for (let x = a; x <= b; x++) blocks[IDX(x - ox, y, z - oz)] = id;
        },
      };
      for (const p of near) {
        if (p.x + p.r < ox || p.x - p.r > ox + 15 || p.z + p.r < oz || p.z - p.r > oz + 15) continue;
        if (p.kind === "village") this.buildVillage(p, P);
        else if (p.kind === "dungeon") this.buildDungeon(p, P);
        else if (p.kind === "pyramid") this.buildPyramid(p, P);
        else this.buildMonolith(p, P);
      }
    }
  }

  // ---------------- structure builders ----------------
  private ground(x: number, z: number) {
    return this.col(x, z).h;
  }

  private buildVillage(p: Plan, P: Placer) {
    const rng = mulberry32(p.seed);
    const style = p.style;
    const wall = style === 1 ? B.SANDSTONE : B.PLANKS;
    const pillar = style === 1 ? B.SANDSTONE : B.LOG;
    const roof = style === 1 ? B.SANDSTONE : style === 2 ? B.COBBLE : B.PLANKS;
    const floorM = style === 1 ? B.SANDSTONE : B.PLANKS;
    const cx = p.x,
      cz = p.z;
    const gC = this.ground(cx, cz);
    const n = 5 + Math.floor(rng() * 3);
    interface Hs { x: number; z: number; w: number; d: number; side: number; g: number; chest: boolean; table: boolean; furnace: boolean }
    const houses: Hs[] = [];
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + (rng() - 0.5) * 0.5;
      const rad = 14 + rng() * 8;
      const hx = Math.round(cx + Math.cos(ang) * rad),
        hz = Math.round(cz + Math.sin(ang) * rad);
      const w = rng() < 0.5 ? 5 : 7,
        d = rng() < 0.5 ? 5 : 7;
      const chest = rng() < 0.65,
        table = rng() < 0.4,
        furnace = rng() < 0.3;
      const g = this.ground(hx, hz);
      let ok = g > SEA + 1;
      for (const [dx, dz] of [[-3, -3], [3, 3], [-3, 3], [3, -3]]) if (Math.abs(this.ground(hx + dx, hz + dz) - g) > 3) ok = false;
      if (!ok) continue;
      const side = Math.abs(hx - cx) > Math.abs(hz - cz) ? (hx > cx ? 1 : 0) : hz > cz ? 3 : 2;
      houses.push({ x: hx, z: hz, w, d, side, g, chest, table, furnace });
    }
    const doorOf = (h: Hs): [number, number] => {
      const x0 = h.x - (h.w >> 1), x1 = x0 + h.w - 1, z0 = h.z - (h.d >> 1), z1 = z0 + h.d - 1;
      if (h.side === 0) return [x1 + 1, h.z];
      if (h.side === 1) return [x0 - 1, h.z];
      if (h.side === 2) return [h.x, z1 + 1];
      return [h.x, z0 - 1];
    };
    // paths
    const pathTo = (ax: number, az: number, bx: number, bz: number) => {
      const sx = ax < bx ? 1 : -1, sz = az < bz ? 1 : -1;
      for (let x = ax; x !== bx; x += sx) P.put(x, this.ground(x, az), az, B.PATH);
      for (let z = az; z !== bz; z += sz) P.put(bx, this.ground(bx, z), z, B.PATH);
      P.put(bx, this.ground(bx, bz), bz, B.PATH);
    };
    for (const h of houses) {
      const [dx, dz] = doorOf(h);
      pathTo(dx, dz, cx, cz);
    }
    // well
    P.fill(cx - 1, gC + 1, cz - 1, cx + 1, gC + 5, cz + 1, B.AIR);
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        if (dx === 0 && dz === 0) {
          P.put(cx, gC - 3, cz, B.COBBLE);
          P.fill(cx, gC - 2, cz, cx, gC, cz, B.WATER);
        } else {
          P.put(cx + dx, gC, cz + dz, B.COBBLE);
          P.put(cx + dx, gC + 1, cz + dz, B.COBBLE);
          if (dx !== 0 && dz !== 0) P.fill(cx + dx, gC + 2, cz + dz, cx + dx, gC + 3, cz + dz, B.LOG);
        }
        P.put(cx + dx, gC + 4, cz + dz, roof === B.COBBLE ? B.PLANKS : roof);
      }
    // houses
    for (const h of houses) {
      const x0 = h.x - (h.w >> 1), x1 = x0 + h.w - 1, z0 = h.z - (h.d >> 1), z1 = z0 + h.d - 1;
      const g = h.g;
      for (let x = x0 - 1; x <= x1 + 1; x++)
        for (let z = z0 - 1; z <= z1 + 1; z++) {
          const gh = this.ground(x, z);
          if (gh < g - 1) P.fill(x, gh, z, x, g - 1, z, B.COBBLE);
          P.fill(x, g + 1, z, x, g + 8, z, B.AIR);
        }
      for (let x = x0; x <= x1; x++)
        for (let z = z0; z <= z1; z++) {
          P.put(x, g, z, floorM);
          const edgeX = x === x0 || x === x1, edgeZ = z === z0 || z === z1;
          if (edgeX || edgeZ) {
            const corner = edgeX && edgeZ;
            P.fill(x, g + 1, z, x, g + 3, z, corner ? pillar : wall);
          }
        }
      const layers = [[x0 - 1, x1 + 1, z0 - 1, z1 + 1, g + 4], [x0, x1, z0, z1, g + 5], [x0 + 1, x1 - 1, z0 + 1, z1 - 1, g + 6]];
      if (h.w >= 7 && h.d >= 7) layers.push([x0 + 2, x1 - 2, z0 + 2, z1 - 2, g + 7]);
      for (const [a, b, c, d, y] of layers) P.fill(a, y, c, b, y, d, roof);
      const [dx, dz] = doorOf(h);
      // door opening (the door cell is just outside the wall)
      const wx = h.side === 0 ? x1 : h.side === 1 ? x0 : h.x;
      const wz = h.side === 2 ? z1 : h.side === 3 ? z0 : h.z;
      P.fill(wx, g + 1, wz, wx, g + 2, wz, B.AIR);
      // windows
      const wins: [number, number][] = [];
      if (h.side !== 0) wins.push([x1, h.z]);
      if (h.side !== 1) wins.push([x0, h.z]);
      if (h.side !== 2) wins.push([h.x, z1]);
      if (h.side !== 3) wins.push([h.x, z0]);
      for (const [x, z] of wins) P.put(x, g + 2, z, B.GLASS);
      // interior
      P.put(x0 + 1, g + 1, z0 + 1, B.TORCH);
      if (h.chest) P.put(x1 - 1, g + 1, z1 - 1, B.LOOT_CHEST);
      if (h.table) P.put(x0 + 1, g + 1, z1 - 1, B.TABLE);
      if (h.furnace) P.put(x1 - 1, g + 1, z0 + 1, B.FURNACE);
      // lamp post next to the door
      const sx = h.side <= 1 ? 0 : 2, sz = h.side <= 1 ? 2 : 0;
      const lx = dx + sx, lz = dz + sz;
      const gl = this.ground(lx, lz);
      P.fill(lx, gl + 1, lz, lx, gl + 2, lz, B.LOG);
      P.put(lx, gl + 3, lz, B.LANTERN);
    }
  }

  private buildDungeon(p: Plan, P: Placer) {
    const { x, z, y } = p;
    for (let dx = -4; dx <= 4; dx++)
      for (let dz = -4; dz <= 4; dz++)
        for (let dy = 0; dy <= 5; dy++) {
          const interior = Math.abs(dx) <= 3 && Math.abs(dz) <= 3 && dy >= 1 && dy <= 4;
          if (interior) P.put(x + dx, y + dy, z + dz, B.AIR);
          else P.put(x + dx, y + dy, z + dz, hash3(p.seed, x + dx, y + dy, z + dz) < 0.4 ? B.MOSSY : B.COBBLE);
        }
    P.put(x - 3, y + 1, z - 3, B.LOOT_CHEST);
    if (hash2(p.seed, 1, 2) < 0.7) P.put(x + 3, y + 1, z + 3, B.LOOT_CHEST);
    if (hash2(p.seed, 3, 4) < 0.5) P.put(x + 3, y + 1, z - 3, B.TORCH);
    // pillar + corridor
    P.fill(x, y + 1, z, x, y + 3, z, B.MOSSY);
    const dir = p.seed & 3;
    const ddx = dir === 0 ? 1 : dir === 1 ? -1 : 0,
      ddz = dir === 2 ? 1 : dir === 3 ? -1 : 0;
    for (let i = 4; i <= 14; i++) P.fill(x + ddx * i, y + 1, z + ddz * i, x + ddx * i, y + 2, z + ddz * i, B.AIR);
  }

  private buildPyramid(p: Plan, P: Placer) {
    const { x, z } = p;
    let g = this.ground(x, z);
    for (const [dx, dz] of [[10, 10], [-10, -10], [10, -10], [-10, 10]]) g = Math.max(g, this.ground(x + dx, z + dz));
    for (let dx = -10; dx <= 10; dx++)
      for (let dz = -10; dz <= 10; dz++) {
        const gh = this.ground(x + dx, z + dz);
        if (gh < g) P.fill(x + dx, gh, z + dz, x + dx, g - 1, z + dz, B.SANDSTONE);
      }
    for (let l = 0; l <= 10; l++) {
      const h = 10 - l;
      P.fill(x - h, g + l, z - h, x + h, g + l, z + h, B.SANDSTONE);
    }
    P.put(x, g + 10, z, B.GOLD_ORE);
    // hidden chamber
    P.fill(x - 3, g + 1, z - 3, x + 3, g + 4, z + 3, B.AIR);
    P.fill(x - 3, g, z - 3, x + 3, g, z + 3, B.SANDSTONE);
    P.put(x - 2, g + 1, z - 2, B.LOOT_CHEST);
    P.put(x + 2, g + 1, z - 2, B.LOOT_CHEST);
    P.put(x, g + 1, z + 2, B.LOOT_CHEST);
    P.put(x + 3, g + 3, z, B.TORCH);
    P.put(x - 3, g + 3, z, B.TORCH);
    // secret tunnel from the south face, plugged with sandstone
    P.fill(x, g + 1, z + 4, x, g + 2, z + 8, B.AIR);
    P.put(x, g + 2, z + 8, B.SANDSTONE);
  }

  private buildMonolith(p: Plan, P: Placer) {
    const { x, z, y } = p;
    const g = this.ground(x, z);
    const seq = [B.STONEBRICK, B.MOSSY, B.STONEBRICK, B.GOLD_ORE];
    P.fill(x - 2, g + 1, z - 2, x + 2, g + 5, z + 2, B.AIR);
    seq.forEach((id, i) => P.put(x, g + 1 + i, z, id));
    for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) P.put(x + dx, g + 1, z + dz, B.MOSSY);
    // sealed vault directly below
    for (let dx = -3; dx <= 3; dx++)
      for (let dz = -3; dz <= 3; dz++)
        for (let dy = 0; dy <= 4; dy++) {
          const inside = Math.abs(dx) <= 2 && Math.abs(dz) <= 2 && dy >= 1 && dy <= 3;
          P.put(x + dx, y + dy, z + dz, inside ? B.AIR : B.STONEBRICK);
        }
    P.put(x - 2, y + 1, z - 2, B.LOOT_CHEST);
    P.put(x + 2, y + 1, z + 2, B.LOOT_CHEST);
    P.put(x + 2, y + 1, z - 2, B.TORCH);
    P.put(x - 2, y + 1, z + 2, B.TORCH);
  }
}
