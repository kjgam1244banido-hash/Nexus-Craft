// Chunked voxel world with edit log and BFS light propagation (sky + block light).
import type { Mesh } from "three";
import { Terrain, CS, H, IDX, CHUNK_VOL, type TerrainOpts } from "./terrain";
import { B, LIGHTOP, EMIT, SOLID } from "./blocks";

export class Chunk {
  blocks = new Uint8Array(CHUNK_VOL);
  sky = new Uint8Array(CHUNK_VOL);
  blk = new Uint8Array(CHUNK_VOL);
  top = new Uint8Array(256);
  opaque: Mesh | null = null;
  trans: Mesh | null = null;
  dirty = false;
  urgent = false;
  meshed = false;
  constructor(public cx: number, public cz: number) {}
}

export const chunkKey = (cx: number, cz: number) => ((cx + 32768) << 16) | (cz + 32768);
const DIRS = [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1];

export class World {
  chunks = new Map<number, Chunk>();
  edits = new Map<number, Map<number, number>>();
  dirty = new Set<Chunk>();
  terrain: Terrain;
  onBlockChange: ((x: number, y: number, z: number, old: number, id: number) => void) | null = null;
  private lcx = NaN;
  private lcz = NaN;
  private lch: Chunk | undefined;

  constructor(public seed: number, public opts: TerrainOpts) {
    this.terrain = new Terrain(seed, opts);
  }

  chunkAt(wx: number, wz: number): Chunk | undefined {
    const cx = wx >> 4,
      cz = wz >> 4;
    if (cx === this.lcx && cz === this.lcz) return this.lch;
    this.lcx = cx;
    this.lcz = cz;
    this.lch = this.chunks.get(chunkKey(cx, cz));
    return this.lch;
  }
  getChunk(cx: number, cz: number) {
    return this.chunks.get(chunkKey(cx, cz));
  }
  hasChunkAt(wx: number, wz: number) {
    return !!this.chunkAt(wx, wz);
  }

  getBlock(x: number, y: number, z: number): number {
    if (y < 0) return B.DEEPSTONE;
    if (y >= H) return B.AIR;
    const c = this.chunkAt(x, z);
    return c ? c.blocks[IDX(x & 15, y, z & 15)] : B.AIR;
  }
  /** Solid for physics: unloaded chunks count as solid so entities never fall through the void. */
  solidAt(x: number, y: number, z: number): boolean {
    if (y < 0) return true;
    if (y >= H) return false;
    const c = this.chunkAt(x, z);
    return c ? SOLID[c.blocks[IDX(x & 15, y, z & 15)]] === 1 : true;
  }
  getSky(x: number, y: number, z: number): number {
    if (y >= H) return 15;
    if (y < 0) return 0;
    const c = this.chunkAt(x, z);
    return c ? c.sky[IDX(x & 15, y, z & 15)] : 15;
  }
  getBlk(x: number, y: number, z: number): number {
    if (y < 0 || y >= H) return 0;
    const c = this.chunkAt(x, z);
    return c ? c.blk[IDX(x & 15, y, z & 15)] : 0;
  }
  topY(x: number, z: number): number {
    const c = this.chunkAt(x, z);
    return c ? c.top[(x & 15) + (z & 15) * 16] : -1;
  }

  // ---------------- edits ----------------
  recordEdit(cx: number, cz: number, i: number, id: number) {
    const k = chunkKey(cx, cz);
    let m = this.edits.get(k);
    if (!m) this.edits.set(k, (m = new Map()));
    m.set(i, id);
  }
  exportEdits(): Record<string, number[]> {
    const out: Record<string, number[]> = {};
    this.edits.forEach((m, k) => {
      const arr: number[] = [];
      m.forEach((id, i) => arr.push(i, id));
      out[String(k)] = arr;
    });
    return out;
  }
  importEdits(data: Record<string, number[]>) {
    for (const k of Object.keys(data)) {
      const m = new Map<number, number>();
      const arr = data[k];
      for (let i = 0; i < arr.length; i += 2) m.set(arr[i], arr[i + 1]);
      this.edits.set(Number(k), m);
    }
  }
  /** Apply an edit even if the chunk isn't loaded (multiplayer). */
  setBlockAnywhere(x: number, y: number, z: number, id: number) {
    if (y < 0 || y >= H) return;
    if (this.chunkAt(x, z)) this.setBlock(x, y, z, id, true);
    else this.recordEdit(x >> 4, z >> 4, IDX(x & 15, y, z & 15), id);
  }

  // ---------------- generation ----------------
  generateChunk(cx: number, cz: number): Chunk {
    const ch = new Chunk(cx, cz);
    this.terrain.generate(cx, cz, ch.blocks);
    const ed = this.edits.get(chunkKey(cx, cz));
    if (ed) ed.forEach((id, i) => (ch.blocks[i] = id));
    for (let lz = 0; lz < 16; lz++)
      for (let lx = 0; lx < 16; lx++) {
        let t = 0;
        for (let y = H - 1; y > 0; y--)
          if (LIGHTOP[ch.blocks[IDX(lx, y, lz)]] > 0) {
            t = y;
            break;
          }
        ch.top[lx + lz * 16] = t;
      }
    this.chunks.set(chunkKey(cx, cz), ch);
    this.lcx = NaN;
    this.initLight(ch);
    this.markDirty(ch);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = this.getChunk(cx + dx, cz + dz);
      if (n) this.markDirty(n);
    }
    return ch;
  }

  unloadChunk(cx: number, cz: number): Chunk | undefined {
    const k = chunkKey(cx, cz);
    const c = this.chunks.get(k);
    if (c) {
      this.chunks.delete(k);
      this.dirty.delete(c);
      this.lcx = NaN;
    }
    return c;
  }

  markDirty(c: Chunk) {
    c.dirty = true;
    this.dirty.add(c);
  }
  private touch(c: Chunk, x: number, z: number) {
    this.markDirty(c);
    const lx = x & 15,
      lz = z & 15;
    if (lx === 0) this.dirtyAt(c.cx - 1, c.cz);
    if (lx === 15) this.dirtyAt(c.cx + 1, c.cz);
    if (lz === 0) this.dirtyAt(c.cx, c.cz - 1);
    if (lz === 15) this.dirtyAt(c.cx, c.cz + 1);
  }
  private dirtyAt(cx: number, cz: number) {
    const n = this.getChunk(cx, cz);
    if (n) this.markDirty(n);
  }

  // ---------------- lighting ----------------
  private initLight(ch: Chunk) {
    const ox = ch.cx * CS,
      oz = ch.cz * CS;
    const qs: number[] = [],
      qb: number[] = [];
    for (let lz = 0; lz < 16; lz++)
      for (let lx = 0; lx < 16; lx++) {
        let l = 15;
        for (let y = H - 1; y >= 0; y--) {
          const i = IDX(lx, y, lz);
          const op = LIGHTOP[ch.blocks[i]];
          if (op >= 15) break;
          l -= op;
          if (l <= 0) break;
          ch.sky[i] = l;
        }
      }
    // seeds: sky cells that border darker open cells (cliffs, cave mouths, neighbouring chunks)
    for (let lz = 0; lz < 16; lz++)
      for (let lx = 0; lx < 16; lx++) {
        const wx = ox + lx,
          wz = oz + lz;
        const t = ch.top[lx + lz * 16];
        for (let d = 0; d < 4; d++) {
          const nx = wx + DIRS[d * 3],
            nz = wz + DIRS[d * 3 + 2];
          const nc = this.chunkAt(nx, nz);
          if (!nc) continue;
          const nt = nc.top[(nx & 15) + (nz & 15) * 16];
          for (let y = t + 1; y <= nt && y < H; y++) {
            const ni = IDX(nx & 15, y, nz & 15);
            if (LIGHTOP[nc.blocks[ni]] < 15 && nc.sky[ni] < 14) {
              qs.push(wx, y, wz);
              break;
            }
          }
        }
      }
    for (let i = 0; i < CHUNK_VOL; i++) {
      const e = EMIT[ch.blocks[i]];
      if (e > 0) {
        ch.blk[i] = e;
        qb.push(ox + (i & 15), i >> 8, oz + ((i >> 4) & 15));
      }
    }
    // pull light from already generated neighbours
    const pull = (nc: Chunk | undefined, edgeX: number | null, edgeZ: number | null) => {
      if (!nc) return;
      for (let y = 0; y < H; y++)
        for (let k = 0; k < 16; k++) {
          const lx = edgeX !== null ? edgeX : k,
            lz = edgeZ !== null ? edgeZ : k;
          const i = IDX(lx, y, lz);
          const wx = nc.cx * CS + lx,
            wz = nc.cz * CS + lz;
          if (nc.sky[i] > 1) qs.push(wx, y, wz);
          if (nc.blk[i] > 1) qb.push(wx, y, wz);
        }
    };
    pull(this.getChunk(ch.cx - 1, ch.cz), 15, null);
    pull(this.getChunk(ch.cx + 1, ch.cz), 0, null);
    pull(this.getChunk(ch.cx, ch.cz - 1), null, 15);
    pull(this.getChunk(ch.cx, ch.cz + 1), null, 0);
    this.spread(0, qs);
    this.spread(1, qb);
  }

  private spread(ch: 0 | 1, q: number[]) {
    let head = 0;
    while (head < q.length) {
      const x = q[head++],
        y = q[head++],
        z = q[head++];
      const c = this.chunkAt(x, z);
      if (!c) continue;
      const arr = ch === 0 ? c.sky : c.blk;
      const l = arr[IDX(x & 15, y, z & 15)];
      if (l <= 1) continue;
      for (let d = 0; d < 6; d++) {
        const dy = DIRS[d * 3 + 1];
        const ny = y + dy;
        if (ny < 0 || ny >= H) continue;
        const nx = x + DIRS[d * 3],
          nz = z + DIRS[d * 3 + 2];
        const nc = this.chunkAt(nx, nz);
        if (!nc) continue;
        const ni = IDX(nx & 15, ny, nz & 15);
        const op = LIGHTOP[nc.blocks[ni]];
        if (op >= 15) continue;
        const nl = ch === 0 && dy === -1 && l === 15 && op === 0 ? 15 : l - (op > 1 ? op : 1);
        const na = ch === 0 ? nc.sky : nc.blk;
        if (nl > na[ni]) {
          na[ni] = nl;
          q.push(nx, ny, nz);
          this.touch(nc, nx, nz);
        }
      }
    }
  }

  private removeLight(ch: 0 | 1, x: number, y: number, z: number, v: number, seeds: number[]) {
    const c0 = this.chunkAt(x, z)!;
    (ch === 0 ? c0.sky : c0.blk)[IDX(x & 15, y, z & 15)] = 0;
    const q = [x, y, z, v];
    let head = 0;
    while (head < q.length) {
      const cx = q[head++],
        cy = q[head++],
        cz = q[head++],
        val = q[head++];
      for (let d = 0; d < 6; d++) {
        const dy = DIRS[d * 3 + 1];
        const ny = cy + dy;
        if (ny < 0 || ny >= H) continue;
        const nx = cx + DIRS[d * 3],
          nz = cz + DIRS[d * 3 + 2];
        const nc = this.chunkAt(nx, nz);
        if (!nc) continue;
        const ni = IDX(nx & 15, ny, nz & 15);
        const arr = ch === 0 ? nc.sky : nc.blk;
        const l = arr[ni];
        if (l === 0) continue;
        if (l < val || (ch === 0 && dy === -1 && val === 15 && l === 15)) {
          arr[ni] = 0;
          q.push(nx, ny, nz, l);
          this.touch(nc, nx, nz);
        } else seeds.push(nx, ny, nz);
      }
    }
  }

  private relight(x: number, y: number, z: number) {
    const c = this.chunkAt(x, z)!;
    const i = IDX(x & 15, y, z & 15);
    const id = c.blocks[i];
    const op = LIGHTOP[id];
    for (const ch of [0, 1] as const) {
      const arr = ch === 0 ? c.sky : c.blk;
      const seeds: number[] = [];
      const v = arr[i];
      if (v > 0) this.removeLight(ch, x, y, z, v, seeds);
      let nv = ch === 1 ? EMIT[id] : 0;
      if (op < 15) {
        if (ch === 0 && y === H - 1 && op === 0) nv = 15;
        for (let d = 0; d < 6; d++) {
          const dy = DIRS[d * 3 + 1];
          const ny = y + dy;
          if (ny < 0 || ny >= H) continue;
          const nx = x + DIRS[d * 3],
            nz = z + DIRS[d * 3 + 2];
          const nc = this.chunkAt(nx, nz);
          if (!nc) continue;
          const l = (ch === 0 ? nc.sky : nc.blk)[IDX(nx & 15, ny, nz & 15)];
          const cand = ch === 0 && dy === 1 && l === 15 && op === 0 ? 15 : l - (op > 1 ? op : 1);
          if (cand > nv) nv = cand;
        }
      }
      if (nv > 0) {
        arr[i] = nv;
        seeds.push(x, y, z);
      }
      this.spread(ch, seeds);
    }
  }

  setBlock(x: number, y: number, z: number, id: number, record = true): boolean {
    if (y < 0 || y >= H) return false;
    const c = this.chunkAt(x, z);
    if (!c) return false;
    const lx = x & 15,
      lz = z & 15;
    const i = IDX(lx, y, lz);
    const old = c.blocks[i];
    if (old === id) return false;
    c.blocks[i] = id;
    if (record) this.recordEdit(c.cx, c.cz, i, id);
    const ti = lx + lz * 16;
    if (LIGHTOP[id] > 0) {
      if (y > c.top[ti]) c.top[ti] = y;
    } else if (y === c.top[ti]) {
      let t = y - 1;
      while (t > 0 && LIGHTOP[c.blocks[IDX(lx, t, lz)]] === 0) t--;
      c.top[ti] = t;
    }
    this.relight(x, y, z);
    this.touch(c, x, z);
    c.urgent = true;
    if (lx === 0) this.urgentAt(c.cx - 1, c.cz);
    if (lx === 15) this.urgentAt(c.cx + 1, c.cz);
    if (lz === 0) this.urgentAt(c.cx, c.cz - 1);
    if (lz === 15) this.urgentAt(c.cx, c.cz + 1);
    this.onBlockChange?.(x, y, z, old, id);
    return true;
  }
  private urgentAt(cx: number, cz: number) {
    const n = this.getChunk(cx, cz);
    if (n) n.urgent = true;
  }
}
