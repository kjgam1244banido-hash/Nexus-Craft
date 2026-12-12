// Chunk mesher: face culling, smooth lighting + ambient occlusion baked into vertex data.
import * as THREE from "three";
import type { World, Chunk } from "./world";
import { H, IDX } from "./terrain";
import { B, RENDER, OPAQUE, OCCLUDE, TRANS, TEX, CULLSAME, R_CUBE, R_CROSS, R_LIQUID } from "./blocks";
import { tileUV } from "./textures";
import { hash2 } from "./noise";

const PW = 18;
const pb = new Uint8Array(PW * PW * H);
const ps = new Uint8Array(PW * PW * H);
const pl = new Uint8Array(PW * PW * H);
const pidx = (px: number, y: number, pz: number) => (y * PW + pz) * PW + px;

const FACE_N = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const FACE_V = [
  [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
  [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
  [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
  [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
  [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
];
const FACE_SHADE = [0.8, 0.8, 1.0, 0.52, 0.9, 0.9];
const AO_F = [0.5, 0.66, 0.83, 1.0];
const LCURVE = new Float32Array(16);
for (let l = 0; l < 16; l++) LCURVE[l] = l === 0 ? 0 : Math.pow(0.8, 15 - l);

// per face/vertex: s1, s2, corner offsets
const AO_OFF = new Int8Array(6 * 4 * 9);
for (let f = 0; f < 6; f++) {
  const n = FACE_N[f];
  const axis = n[0] ? 0 : n[1] ? 1 : 2;
  const tang = [0, 1, 2].filter((a) => a !== axis);
  for (let k = 0; k < 4; k++) {
    const v = FACE_V[f][k];
    const s1 = [0, 0, 0],
      s2 = [0, 0, 0];
    s1[tang[0]] = v[tang[0]] ? 1 : -1;
    s2[tang[1]] = v[tang[1]] ? 1 : -1;
    const o = (f * 4 + k) * 9;
    for (let a = 0; a < 3; a++) {
      AO_OFF[o + a] = s1[a];
      AO_OFF[o + 3 + a] = s2[a];
      AO_OFF[o + 6 + a] = s1[a] + s2[a];
    }
  }
}

let FACE_UV: Float32Array | null = null;
function faceUV() {
  if (FACE_UV) return FACE_UV;
  FACE_UV = new Float32Array(64 * 6 * 4);
  for (let id = 1; id < 64; id++)
    for (let f = 0; f < 6; f++) {
      let t = f === 2 ? TEX[id * 4] : f === 3 ? TEX[id * 4 + 1] : f === 4 && TEX[id * 4 + 3] >= 0 ? TEX[id * 4 + 3] : TEX[id * 4 + 2];
      if (t < 0) t = 0;
      const uv = tileUV(t);
      FACE_UV.set(uv, (id * 6 + f) * 4);
    }
  return FACE_UV;
}

class Buf {
  pos = new Float32Array(3 * 16384);
  uv = new Float32Array(2 * 16384);
  dat = new Float32Array(3 * 16384);
  idx = new Uint32Array(6 * 8192);
  v = 0;
  i = 0;
  reset() {
    this.v = 0;
    this.i = 0;
  }
  private grow() {
    const cap = this.pos.length / 3;
    const np = new Float32Array(cap * 2 * 3);
    np.set(this.pos);
    this.pos = np;
    const nu = new Float32Array(cap * 2 * 2);
    nu.set(this.uv);
    this.uv = nu;
    const nd = new Float32Array(cap * 2 * 3);
    nd.set(this.dat);
    this.dat = nd;
  }
  vert(x: number, y: number, z: number, u: number, v: number, a: number, s: number, b: number) {
    if (this.v * 3 + 3 > this.pos.length) this.grow();
    const i = this.v;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.uv[i * 2] = u;
    this.uv[i * 2 + 1] = v;
    this.dat[i * 3] = a;
    this.dat[i * 3 + 1] = s;
    this.dat[i * 3 + 2] = b;
    this.v++;
  }
  tri(a: number, b: number, c: number) {
    if (this.i + 3 > this.idx.length) {
      const n = new Uint32Array(this.idx.length * 2);
      n.set(this.idx);
      this.idx = n;
    }
    const base = this.v - 4;
    this.idx[this.i++] = base + a;
    this.idx[this.i++] = base + b;
    this.idx[this.i++] = base + c;
  }
  quad(flip: boolean) {
    if (flip) {
      this.tri(1, 2, 3);
      this.tri(1, 3, 0);
    } else {
      this.tri(0, 1, 2);
      this.tri(0, 2, 3);
    }
  }
  geometry(): THREE.BufferGeometry | null {
    if (this.v === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos.slice(0, this.v * 3), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(this.uv.slice(0, this.v * 2), 2));
    g.setAttribute("aData", new THREE.BufferAttribute(this.dat.slice(0, this.v * 3), 3));
    g.setIndex(new THREE.BufferAttribute(this.idx.slice(0, this.i), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(8, H / 2, 8), 52);
    return g;
  }
}
const bufO = new Buf();
const bufT = new Buf();

function snapshot(world: World, c: Chunk) {
  for (let dz = -1; dz <= 1; dz++)
    for (let dx = -1; dx <= 1; dx++) {
      const n = world.getChunk(c.cx + dx, c.cz + dz);
      const px0 = dx < 0 ? 0 : dx > 0 ? 17 : 1,
        px1 = dx < 0 ? 0 : dx > 0 ? 17 : 16;
      const pz0 = dz < 0 ? 0 : dz > 0 ? 17 : 1,
        pz1 = dz < 0 ? 0 : dz > 0 ? 17 : 16;
      for (let pz = pz0; pz <= pz1; pz++)
        for (let px = px0; px <= px1; px++) {
          const lx = dx < 0 ? 15 : dx > 0 ? 0 : px - 1;
          const lz = dz < 0 ? 15 : dz > 0 ? 0 : pz - 1;
          if (!n) {
            for (let y = 0; y < H; y++) {
              const d = pidx(px, y, pz);
              pb[d] = B.STONE;
              ps[d] = 0;
              pl[d] = 0;
            }
          } else {
            for (let y = 0; y < H; y++) {
              const s = IDX(lx, y, lz),
                d = pidx(px, y, pz);
              pb[d] = n.blocks[s];
              ps[d] = n.sky[s];
              pl[d] = n.blk[s];
            }
          }
        }
    }
}

export function buildChunkGeometry(world: World, c: Chunk): { opaque: THREE.BufferGeometry | null; trans: THREE.BufferGeometry | null } {
  snapshot(world, c);
  const uvTab = faceUV();
  bufO.reset();
  bufT.reset();
  let maxY = H - 1;
  outer: for (; maxY > 0; maxY--) for (let pz = 1; pz <= 16; pz++) for (let px = 1; px <= 16; px++) if (pb[pidx(px, maxY, pz)]) break outer;

  const blockAt = (px: number, y: number, pz: number) => (y < 0 ? B.DEEPSTONE : y >= H ? 0 : pb[pidx(px, y, pz)]);
  const skyAt = (px: number, y: number, pz: number) => (y >= H ? 15 : y < 0 ? 0 : ps[pidx(px, y, pz)]);
  const blkAt = (px: number, y: number, pz: number) => (y >= H || y < 0 ? 0 : pl[pidx(px, y, pz)]);
  const ox = c.cx * 16,
    oz = c.cz * 16;

  for (let y = 0; y <= maxY; y++)
    for (let lz = 0; lz < 16; lz++)
      for (let lx = 0; lx < 16; lx++) {
        const px = lx + 1,
          pz = lz + 1;
        const id = pb[pidx(px, y, pz)];
        if (!id) continue;
        const r = RENDER[id];
        const buf = TRANS[id] ? bufT : bufO;
        if (r === R_CUBE) {
          const ex = TRANS[id] ? 0 : 0.0015;
          for (let f = 0; f < 6; f++) {
            const n = FACE_N[f];
            const nb = blockAt(px + n[0], y + n[1], pz + n[2]);
            if (OPAQUE[nb]) continue;
            if (CULLSAME[id] && nb === id) continue;
            const bx = px + n[0],
              by = y + n[1],
              bz = pz + n[2];
            const uo = (id * 6 + f) * 4;
            const u0 = uvTab[uo],
              v0 = uvTab[uo + 1],
              u1 = uvTab[uo + 2],
              v1 = uvTab[uo + 3];
            const a = [0, 0, 0, 0];
            for (let k = 0; k < 4; k++) {
              const o = (f * 4 + k) * 9;
              const s1x = bx + AO_OFF[o], s1y = by + AO_OFF[o + 1], s1z = bz + AO_OFF[o + 2];
              const s2x = bx + AO_OFF[o + 3], s2y = by + AO_OFF[o + 4], s2z = bz + AO_OFF[o + 5];
              const cx = bx + AO_OFF[o + 6], cy = by + AO_OFF[o + 7], cz = bz + AO_OFF[o + 8];
              const b1 = blockAt(s1x, s1y, s1z), b2 = blockAt(s2x, s2y, s2z), bc = blockAt(cx, cy, cz);
              const o1 = OCCLUDE[b1], o2 = OCCLUDE[b2], oc = OCCLUDE[bc];
              const ao = o1 && o2 ? 0 : 3 - (o1 + o2 + oc);
              a[k] = ao;
              let sky = skyAt(bx, by, bz),
                blk = blkAt(bx, by, bz),
                cnt = 1;
              if (!OPAQUE[b1]) { sky += skyAt(s1x, s1y, s1z); blk += blkAt(s1x, s1y, s1z); cnt++; }
              if (!OPAQUE[b2]) { sky += skyAt(s2x, s2y, s2z); blk += blkAt(s2x, s2y, s2z); cnt++; }
              if (!OPAQUE[bc] && !(o1 && o2)) { sky += skyAt(cx, cy, cz); blk += blkAt(cx, cy, cz); cnt++; }
              const sv = FACE_V[f][k];
              const uu = k === 0 || k === 3 ? u0 : u1;
              const vv = k < 2 ? v0 : v1;
              buf.vert(lx + (sv[0] ? 1 + ex : -ex), y + (sv[1] ? 1 + ex : -ex), lz + (sv[2] ? 1 + ex : -ex), uu, vv, FACE_SHADE[f] * AO_F[ao], LCURVE[Math.round(sky / cnt)], LCURVE[Math.round(blk / cnt)]);
            }
            buf.quad(a[0] + a[2] > a[1] + a[3]);
          }
        } else if (r === R_LIQUID) {
          const above = blockAt(px, y + 1, pz);
          const topY = above === id ? 1 : 0.88;
          for (let f = 0; f < 6; f++) {
            const n = FACE_N[f];
            const nb = blockAt(px + n[0], y + n[1], pz + n[2]);
            if (nb === id || OPAQUE[nb]) continue;
            const uo = (id * 6 + f) * 4;
            const u0 = uvTab[uo], v0 = uvTab[uo + 1], u1 = uvTab[uo + 2], v1 = uvTab[uo + 3];
            const sky = LCURVE[skyAt(px + n[0], y + n[1], pz + n[2])];
            const blk = LCURVE[blkAt(px + n[0], y + n[1], pz + n[2])];
            for (let k = 0; k < 4; k++) {
              const sv = FACE_V[f][k];
              buf.vert(lx + sv[0], y + (sv[1] ? topY : 0), lz + sv[2], k === 0 || k === 3 ? u0 : u1, k < 2 ? v0 : v1, FACE_SHADE[f], sky, blk);
            }
            buf.quad(false);
            if (f === 2) {
              // back face of the surface so it is visible from underwater
              for (let k = 3; k >= 0; k--) {
                const sv = FACE_V[f][k];
                buf.vert(lx + sv[0], y + topY, lz + sv[2], k === 0 || k === 3 ? u0 : u1, k < 2 ? v0 : v1, 0.7, sky, blk);
              }
              buf.quad(false);
            }
          }
        } else if (r === R_CROSS) {
          const uo = (id * 6 + 2) * 4;
          const u0 = uvTab[uo], v0 = uvTab[uo + 1], u1 = uvTab[uo + 2], v1 = uvTab[uo + 3];
          const sky = LCURVE[skyAt(px, y, pz)];
          const blk = LCURVE[blkAt(px, y, pz)];
          const jx = id === B.TORCH ? 0 : (hash2(7, ox + lx, oz + lz) - 0.5) * 0.3;
          const jz = id === B.TORCH ? 0 : (hash2(9, ox + lx, oz + lz) - 0.5) * 0.3;
          const quads = [
            [[0, 0, 0], [1, 0, 1], [1, 1, 1], [0, 1, 0]],
            [[1, 0, 0], [0, 0, 1], [0, 1, 1], [1, 1, 0]],
          ];
          for (const q of quads)
            for (const rev of [false, true]) {
              for (let k = 0; k < 4; k++) {
                const kk = rev ? 3 - k : k;
                const sv = q[kk];
                const uk = kk === 0 || kk === 3 ? u0 : u1;
                buf.vert(lx + sv[0] * 0.9 + 0.05 + jx, y + sv[1], lz + sv[2] * 0.9 + 0.05 + jz, uk, kk < 2 ? v0 : v1, sv[1] ? 1 : 0.85, sky, blk);
              }
              buf.quad(false);
            }
        }
      }
  return { opaque: bufO.geometry(), trans: bufT.geometry() };
}
