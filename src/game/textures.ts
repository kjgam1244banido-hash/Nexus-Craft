// Procedural pixel-art texture atlas. Every tile is painted from code (no external assets).
import { mulberry32 } from "./noise";

const S = 16;
export const ATLAS_COLS = 16;

export class Painter {
  d = new Uint8ClampedArray(S * S * 4);
  rnd: () => number;
  private lat: number[] = [];
  constructor(seed: number) {
    this.rnd = mulberry32(seed);
    for (let i = 0; i < 16; i++) this.lat.push(this.rnd());
  }
  set(x: number, y: number, c: number, a = 255) {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= S || y >= S) return;
    const i = (y * S + x) * 4;
    this.d[i] = (c >> 16) & 255;
    this.d[i + 1] = (c >> 8) & 255;
    this.d[i + 2] = c & 255;
    this.d[i + 3] = a;
  }
  get(x: number, y: number): number {
    const i = (((y + S) % S) * S + ((x + S) % S)) * 4;
    return (this.d[i] << 16) | (this.d[i + 1] << 8) | this.d[i + 2];
  }
  alpha(x: number, y: number) {
    return this.d[((((y + S) % S) * S) + ((x + S) % S)) * 4 + 3];
  }
  clump(x: number, y: number): number {
    const fx = x / 4,
      fy = y / 4;
    const x0 = Math.floor(fx),
      y0 = Math.floor(fy);
    let tx = fx - x0,
      ty = fy - y0;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    const g = (xx: number, yy: number) => this.lat[(yy & 3) * 4 + (xx & 3)];
    const a = g(x0, y0) + (g(x0 + 1, y0) - g(x0, y0)) * tx;
    const b = g(x0, y0 + 1) + (g(x0 + 1, y0 + 1) - g(x0, y0 + 1)) * tx;
    return a + (b - a) * ty;
  }
}

const mixc = (a: number, b: number, t: number) => {
  const r = ((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t;
  const g = ((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t;
  const bl = (a & 255) + ((b & 255) - (a & 255)) * t;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
};
const mul = (c: number, f: number) => {
  const r = Math.min(255, Math.round(((c >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((c >> 8) & 255) * f));
  const b = Math.min(255, Math.round((c & 255) * f));
  return (r << 16) | (g << 8) | b;
};

type Fn = (p: Painter) => void;
const registry: { name: string; paint: Fn }[] = [];
export const TILE: Record<string, number> = {};
function def(name: string, paint: Fn) {
  TILE[name] = registry.length;
  registry.push({ name, paint });
}
export function tile(name: string): number {
  const t = TILE[name];
  if (t === undefined) throw new Error("Unknown tile " + name);
  return t;
}

function pick(p: Painter, pal: number[], mix = 0.5, a = 255) {
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const v = Math.min(0.999, mix * p.clump(x, y) + (1 - mix) * p.rnd());
      p.set(x, y, pal[Math.floor(v * pal.length)], a);
    }
}
function sprinkle(p: Painter, c: number, n: number, a = 255) {
  for (let i = 0; i < n; i++) p.set(Math.floor(p.rnd() * S), Math.floor(p.rnd() * S), c, a);
}
function line(p: Painter, x0: number, y0: number, x1: number, y1: number, c: number, a = 255) {
  const dx = Math.abs(x1 - x0),
    dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1,
    sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  for (let i = 0; i < 64; i++) {
    p.set(x0, y0, c, a);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x0 += sx; }
    if (e2 < dx) { err += dx; y0 += sy; }
  }
}
function rect(p: Painter, x0: number, y0: number, x1: number, y1: number, c: number, a = 255) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) p.set(x, y, c, a);
}
function ell(p: Painter, cx: number, cy: number, rx: number, ry: number, f: (x: number, y: number, d: number) => number) {
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      if (d <= 1) p.set(x, y, f(x, y, d));
    }
}

// ---------- base materials ----------
const STONE_PAL = [0x818181, 0x797979, 0x8b8b8b, 0x737373];
function paintStone(p: Painter) {
  pick(p, STONE_PAL, 0.55);
  for (let k = 0; k < 3; k++) {
    let x = Math.floor(p.rnd() * S),
      y = Math.floor(p.rnd() * S);
    const dx = p.rnd() < 0.5 ? 1 : -1;
    for (let i = 0; i < 4; i++) {
      p.set(x, y, 0x626262);
      if (p.rnd() < 0.6) x += dx;
      else y += 1;
    }
  }
  sprinkle(p, 0x9a9a9a, 8);
}
function paintDirt(p: Painter) {
  pick(p, [0x87613f, 0x7c5636, 0x6f4c30, 0x94694a], 0.5);
  sprinkle(p, 0x5a3f27, 9);
  sprinkle(p, 0x9a9a92, 4);
}
const GRASS_PAL = [0x5aa23a, 0x63ad40, 0x55983a, 0x6cba49];
def("grass_top", (p) => {
  pick(p, GRASS_PAL, 0.55);
  sprinkle(p, 0x7ed05c, 9);
  sprinkle(p, 0x3f7d2b, 7);
});
def("dirt", paintDirt);
def("grass_side", (p) => {
  paintDirt(p);
  for (let x = 0; x < S; x++) {
    const depth = 3 + (p.rnd() < 0.5 ? 1 : 0) + (p.rnd() < 0.25 ? 1 : 0);
    for (let y = 0; y < depth; y++) p.set(x, y, GRASS_PAL[Math.floor(p.rnd() * 4)]);
  }
});
def("stone", paintStone);
function paintCobble(p: Painter, moss: boolean) {
  const rows = [0, 5, 10, 16];
  for (let r = 0; r < 3; r++) {
    const off = [0, 3, 6][r];
    const ids: number[] = new Array(S).fill(0);
    const edge: boolean[] = new Array(S).fill(false);
    let pos = off,
      id = 0;
    while (pos < off + S) {
      const w = 4 + Math.floor(p.rnd() * 4);
      for (let i = 0; i < w && pos + i < off + S; i++) ids[(pos + i) % S] = id;
      edge[pos % S] = true;
      pos += w;
      id++;
    }
    const shades = ids.map((_, i) => 0.78 + ((i * 37 + r * 11) % 7) * 0.045);
    for (let y = rows[r]; y < rows[r + 1]; y++)
      for (let x = 0; x < S; x++) {
        const sh = shades[ids[x] % shades.length];
        let c = mul(0x888888, sh * (0.93 + p.rnd() * 0.14));
        if (edge[x] || y === rows[r]) c = 0x4d4d4d;
        else if (y === rows[r] + 1 || x === (ids.indexOf(ids[x]) + 1) % S) c = mul(c, 1.12);
        p.set(x, y, c);
      }
  }
  if (moss) {
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) if (p.clump(x + 5, y + 3) > 0.56 && p.rnd() < 0.85) p.set(x, y, [0x4a7a34, 0x3f6b2d, 0x58903c][Math.floor(p.rnd() * 3)]);
  }
}
def("cobble", (p) => paintCobble(p, false));
def("mossy", (p) => paintCobble(p, true));
def("stonebrick", (p) => {
  pick(p, [0x8a8a8a, 0x838383, 0x909090], 0.4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const row = y >> 3;
      const xo = row ? 4 : 0;
      if (y % 8 === 0 || (x + xo) % 8 === 0) p.set(x, y, 0x5f5f5f);
      else if (y % 8 === 1 || (x + xo) % 8 === 1) p.set(x, y, 0x9d9d9d);
    }
});
def("sand", (p) => {
  pick(p, [0xdbd09a, 0xd3c88f, 0xe2d8a8, 0xcec387], 0.4);
  sprinkle(p, 0xbfb37a, 8);
});
def("gravel", (p) => {
  pick(p, [0x8a8583, 0x75706e, 0x9c9795, 0x625e5c], 0.7);
  for (let i = 0; i < 8; i++) {
    const x = Math.floor(p.rnd() * 14),
      y = Math.floor(p.rnd() * 14);
    const c = [0xaaa5a2, 0x555150, 0x7d7977][Math.floor(p.rnd() * 3)];
    rect(p, x, y, x + 1, y + 1, c);
  }
});
def("water", (p) => {
  pick(p, [0x2f6fd0, 0x3273d6, 0x2d6bca, 0x3478da], 0.8, 178);
  for (let i = 0; i < 2; i++) {
    const y = Math.floor(p.rnd() * S),
      x = Math.floor(p.rnd() * 10);
    for (let k = 0; k < 3; k++) p.set(x + k, y, 0x4a85dc, 185);
  }
});
def("lava", (p) => {
  pick(p, [0xe25a0c, 0xf6881a, 0xffc040, 0xc23a05], 0.75);
  sprinkle(p, 0xfff0a0, 5);
});
def("log_side", (p) => {
  const pal = [0x5d4528, 0x6b5030, 0x523c22, 0x74583a];
  for (let x = 0; x < S; x++) {
    const base = Math.floor(p.rnd() * 4);
    for (let y = 0; y < S; y++) p.set(x, y, p.rnd() < 0.2 ? pal[Math.floor(p.rnd() * 4)] : pal[base]);
  }
});
def("log_top", (p) => {
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      if (d > 6.6) p.set(x, y, [0x5d4528, 0x6b5030, 0x523c22][Math.floor(p.rnd() * 3)]);
      else p.set(x, y, Math.floor(d * 1.1) % 2 ? 0xb39458 : 0xa5864c);
    }
  rect(p, 7, 7, 8, 8, 0x8a6c3a);
});
function paintLeaves(p: Painter, pal: number[]) {
  pick(p, pal, 0.5);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      if (p.rnd() < 0.17) p.set(x, y, 0, 0);
      else if (p.rnd() < 0.12) p.set(x, y, mul(pal[0], 0.7));
    }
}
def("leaves", (p) => paintLeaves(p, [0x2f7a2a, 0x3a8c33, 0x276a23, 0x46a03c]));
def("leaves_dark", (p) => paintLeaves(p, [0x1f5a35, 0x286b3f, 0x184c2c, 0x2f7a4a]));
def("planks", (p) => {
  const pal = [0xb48a52, 0xa98048, 0xbd935b, 0xa57a44];
  for (let b = 0; b < 4; b++) {
    const base = pal[Math.floor(p.rnd() * 4)];
    const joint = Math.floor(p.rnd() * 12) + 2;
    for (let y = b * 4; y < b * 4 + 4; y++)
      for (let x = 0; x < S; x++) {
        let c = mul(base, 0.94 + p.rnd() * 0.12);
        if (y === b * 4 + 3) c = mul(base, 0.68);
        if (x === joint && y < b * 4 + 3) c = mul(base, 0.72);
        p.set(x, y, c);
      }
  }
});
def("glass", (p) => {
  for (let i = 0; i < S; i++) {
    p.set(i, 0, 0xd5eef8, 215);
    p.set(i, S - 1, 0xd5eef8, 215);
    p.set(0, i, 0xd5eef8, 215);
    p.set(S - 1, i, 0xd5eef8, 215);
  }
  for (let i = 0; i < 4; i++) p.set(3 + i, 3 + i, 0xffffff, 150);
  for (let i = 0; i < 2; i++) p.set(9 + i, 3 + i, 0xffffff, 120);
});
def("bricks", (p) => {
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const row = y >> 2;
      const xo = row % 2 ? 4 : 0;
      if (y % 4 === 3 || (x + xo) % 8 === 7) p.set(x, y, 0xbdb4a6);
      else p.set(x, y, [0x9b4a3a, 0xa8523f, 0x8f4233, 0xa04d3c][Math.floor(p.rnd() * 4)]);
    }
});
function ore(name: string, cols: number[]) {
  def(name, (p) => {
    paintStone(p);
    for (let k = 0; k < 6; k++) {
      const cx = 2 + Math.floor(p.rnd() * 12),
        cy = 2 + Math.floor(p.rnd() * 12);
      const n = 3 + Math.floor(p.rnd() * 3);
      for (let i = 0; i < n; i++) {
        const c = cols[Math.floor(p.rnd() * cols.length)];
        p.set(cx + Math.floor(p.rnd() * 3) - 1, cy + Math.floor(p.rnd() * 3) - 1, c);
      }
    }
  });
}
ore("coal_ore", [0x1b1b1b, 0x2c2c2c, 0x111111]);
ore("iron_ore", [0xd8af93, 0xc59a7e, 0xe6c3aa]);
ore("gold_ore", [0xfcee4b, 0xf2c716, 0xffe97a]);
ore("azurite_ore", [0x3be8ff, 0x14b8d8, 0xb6faff]);
def("snow", (p) => {
  pick(p, [0xf4f8fc, 0xe9f0f7, 0xffffff, 0xe2ebf4], 0.4);
});
def("snow_side", (p) => {
  paintDirt(p);
  for (let x = 0; x < S; x++) {
    const depth = 3 + (p.rnd() < 0.5 ? 1 : 0) + (p.rnd() < 0.3 ? 1 : 0);
    for (let y = 0; y < depth; y++) p.set(x, y, [0xf4f8fc, 0xe9f0f7, 0xffffff][Math.floor(p.rnd() * 3)]);
  }
});
def("ice", (p) => {
  pick(p, [0x9ccff0, 0xaad9f5, 0x8cc3e8], 0.6, 205);
  for (let i = 0; i < 3; i++) line(p, Math.floor(p.rnd() * 12), Math.floor(p.rnd() * 12), Math.floor(p.rnd() * 14) + 2, Math.floor(p.rnd() * 14) + 2, 0xe6f6ff, 215);
});
def("deepstone", (p) => {
  pick(p, [0x3a3a3a, 0x2c2c2c, 0x484848, 0x202020], 0.5);
  sprinkle(p, 0x606060, 8);
});
def("nexus_obsidian", (p) => {
  pick(p, [0x090a13, 0x111321, 0x1a1930, 0x242038], 0.7);
  for (let i = 0; i < 5; i++) {
    const x = 1 + Math.floor(p.rnd() * 14), y = 1 + Math.floor(p.rnd() * 14);
    line(p, x, y, Math.min(15, x + 2), Math.min(15, y + 2), 0x7b35d2);
    p.set(x, y, 0xc05cff);
  }
});
def("nexus_portal", (p) => {
  pick(p, [0x180c32, 0x27104d, 0x401078, 0x5b1c98], 0.55, 220);
  for (let i = 0; i < 5; i++) {
    const x = 1 + Math.floor(p.rnd() * 14), y = Math.floor(p.rnd() * 16);
    line(p, x, y, Math.min(15, x + (p.rnd() < 0.5 ? 1 : 0)), Math.min(15, y + 3), p.rnd() < 0.5 ? 0xa94dff : 0x52d9ff, 230);
  }
});
def("blod", (p) => {
  pick(p, [0xb88e08, 0xd4aa12, 0xf2cf27, 0xffe85b], 0.55);
  for (let i = 0; i < 5; i++) {
    const x = 1 + Math.floor(p.rnd() * 14), y = 1 + Math.floor(p.rnd() * 14);
    line(p, x, y, Math.min(15, x + 2), Math.min(15, y + 2), 0x7e5313);
  }
  rect(p, 6, 6, 9, 9, 0x8b171c);
});
def("blod_portal", (p) => {
  pick(p, [0x351018, 0x591222, 0x861c2e, 0xb52a38], 0.55, 230);
  for (let i = 0; i < 6; i++) {
    const x = 2 + Math.floor(p.rnd() * 12), y = Math.floor(p.rnd() * 16);
    line(p, x, y, Math.min(15, x + 1), Math.min(15, y + 3), p.rnd() < 0.5 ? 0xff273e : 0xe86844, 240);
  }
});
def("sky_block", (p) => {
  pick(p, [0xb78a32, 0xd6b552, 0xffe6a1, 0x83eaff], 0.4);
  for (let i = 0; i < 4; i++) { const x = 2 + i * 3; line(p, x, 2, x + 2, 6, 0xfff7d0); line(p, x + 2, 6, x, 10, 0x55dcff); }
  p.set(7, 7, 0xffffff); p.set(8, 8, 0xffffff);
});
def("sky_portal", (p) => {
  pick(p, [0x224b77, 0x287da5, 0x54c9ed, 0xb1f6ff], 0.45, 235);
  for (let i = 0; i < 6; i++) { const x = 1 + Math.floor(p.rnd() * 14), y = Math.floor(p.rnd() * 16); line(p, x, y, Math.min(15, x + 1), Math.min(15, y + 4), p.rnd() < 0.5 ? 0xffffff : 0xffdf78, 245); }
});
def("celestial_bow", (p) => {
  rect(p, 2, 1, 13, 14, 0x66502a);
  line(p, 3, 2, 11, 4, 0xffffff); line(p, 11, 4, 13, 8, 0xffffff);
  line(p, 13, 8, 11, 12, 0xffffff); line(p, 11, 12, 3, 14, 0xffffff);
  line(p, 3, 2, 3, 14, 0xc8eeff);
  p.set(7, 7, 0x8eeaff); p.set(8, 8, 0xffffff); p.set(7, 9, 0x8eeaff);
});
def("cactus_side", (p) => {
  pick(p, [0x2f7a2a, 0x36852f, 0x2a6c26], 0.3);
  for (let y = 0; y < S; y++) {
    p.set(3, y, 0x1f5a1c);
    p.set(11, y, 0x1f5a1c);
  }
  for (let i = 0; i < 7; i++) p.set(Math.floor(p.rnd() * S), Math.floor(p.rnd() * S), 0xd6e8a8);
});
def("cactus_top", (p) => {
  rect(p, 0, 0, 15, 15, 0x2a6c26);
  rect(p, 1, 1, 14, 14, 0x3b8c33);
  rect(p, 3, 3, 12, 12, 0x2f7a2a);
  rect(p, 6, 6, 9, 9, 0x4aa040);
});
def("sandstone_side", (p) => {
  pick(p, [0xd8c98a, 0xd0c080, 0xdccf92], 0.4);
  for (let x = 0; x < S; x++) {
    p.set(x, 3, 0xbfae6c);
    p.set(x, 12, 0xbfae6c);
    p.set(x, 13, 0xcbbb7a);
  }
});
def("sandstone_top", (p) => {
  pick(p, [0xdccf92, 0xd8c98a, 0xe0d49c], 0.4);
  for (let i = 0; i < S; i++) {
    p.set(i, 0, 0xc9b977);
    p.set(i, 15, 0xc9b977);
    p.set(0, i, 0xc9b977);
    p.set(15, i, 0xc9b977);
  }
});
def("torch", (p) => {
  rect(p, 7, 7, 8, 15, 0x7a5128);
  for (let y = 7; y < 16; y++) p.set(7, y, 0x93683a);
  rect(p, 7, 5, 8, 6, 0x3b2a1a);
  rect(p, 7, 3, 8, 4, 0xff8a1f);
  p.set(7, 3, 0xfff1a0);
  p.set(8, 4, 0xffd23f);
  p.set(7, 2, 0xffb02e);
});
def("lantern", (p) => {
  rect(p, 0, 0, 15, 15, 0x34332f);
  for (let y = 2; y < 14; y++)
    for (let x = 2; x < 14; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      p.set(x, y, d < 3 ? 0xfff2b0 : d < 5.5 ? 0xffd45c : 0xf0a030);
    }
  for (let i = 0; i < 16; i++) p.set(i, 7, 0x4a4944);
  for (let i = 0; i < 16; i++) p.set(7, i, 0x4a4944);
});
def("claim_top", (p) => {
  paintStone(p);
  rect(p, 2, 2, 13, 13, 0x23415a);
  rect(p, 3, 3, 12, 12, 0x2e5878);
  line(p, 8, 4, 11, 8, 0x4af0ff);
  line(p, 11, 8, 8, 11, 0x4af0ff);
  line(p, 8, 11, 4, 8, 0x4af0ff);
  line(p, 4, 8, 8, 4, 0x4af0ff);
  rect(p, 7, 7, 8, 8, 0xc8ffff);
});
def("claim_side", (p) => {
  paintStone(p);
  rect(p, 0, 0, 15, 1, 0x2e5878);
  rect(p, 0, 14, 15, 15, 0x2e5878);
  line(p, 8, 3, 8, 12, 0x4af0ff);
  line(p, 5, 6, 11, 6, 0x4af0ff);
  line(p, 6, 10, 10, 10, 0x4af0ff);
});
def("crafting_top", (p) => {
  pick(p, [0xb48a52, 0xa98048, 0xbd935b], 0.4);
  rect(p, 0, 0, 15, 0, 0x6e4a24);
  rect(p, 0, 15, 15, 15, 0x6e4a24);
  rect(p, 0, 0, 0, 15, 0x6e4a24);
  rect(p, 15, 0, 15, 15, 0x6e4a24);
  for (let i = 3; i < 13; i += 4) {
    line(p, i + 1, 2, i + 1, 13, 0x6e4a24);
    line(p, 2, i + 1, 13, i + 1, 0x6e4a24);
  }
});
def("crafting_side", (p) => {
  pick(p, [0xa98048, 0xb48a52, 0x9d7640], 0.4);
  rect(p, 0, 0, 15, 2, 0x6e4a24);
  rect(p, 0, 3, 15, 3, 0x8a6430);
  line(p, 3, 6, 3, 13, 0x4a4a4a);
  rect(p, 2, 5, 4, 5, 0xbfbfbf);
  line(p, 9, 5, 13, 13, 0x7a5128);
  rect(p, 8, 5, 11, 6, 0xc8c8c8);
  rect(p, 0, 15, 15, 15, 0x6e4a24);
});
def("furnace_front", (p) => {
  paintCobble(p, false);
  rect(p, 4, 4, 11, 11, 0x161616);
  rect(p, 4, 4, 11, 4, 0x3a3a3a);
  rect(p, 5, 9, 10, 11, 0xe0701a);
  rect(p, 6, 10, 9, 11, 0xffc040);
  rect(p, 4, 13, 11, 14, 0x2a2a2a);
});
def("furnace_side", (p) => paintCobble(p, false));
def("furnace_top", (p) => {
  pick(p, [0x6a6a6a, 0x727272, 0x626262], 0.4);
  rect(p, 3, 3, 12, 12, 0x2e2e2e);
  rect(p, 4, 4, 11, 11, 0x3a3a3a);
});
def("chest_front", (p) => {
  pick(p, [0x9c6f2e, 0x92662a, 0xa5772f], 0.4);
  rect(p, 0, 0, 15, 0, 0x4e3414);
  rect(p, 0, 15, 15, 15, 0x4e3414);
  rect(p, 0, 0, 0, 15, 0x4e3414);
  rect(p, 15, 0, 15, 15, 0x4e3414);
  rect(p, 0, 6, 15, 6, 0x4e3414);
  rect(p, 7, 5, 8, 8, 0xd0d0d0);
  rect(p, 7, 7, 8, 8, 0x8a8a8a);
});
def("chest_side", (p) => {
  pick(p, [0x92662a, 0x9c6f2e, 0x885f26], 0.4);
  rect(p, 0, 0, 15, 0, 0x4e3414);
  rect(p, 0, 15, 15, 15, 0x4e3414);
  rect(p, 0, 0, 0, 15, 0x4e3414);
  rect(p, 15, 0, 15, 15, 0x4e3414);
  rect(p, 0, 6, 15, 6, 0x4e3414);
});
def("chest_top", (p) => {
  pick(p, [0xa5772f, 0x9c6f2e, 0xad7d34], 0.4);
  rect(p, 0, 0, 15, 0, 0x4e3414);
  rect(p, 0, 15, 15, 15, 0x4e3414);
  rect(p, 0, 0, 0, 15, 0x4e3414);
  rect(p, 15, 0, 15, 15, 0x4e3414);
});
def("tallgrass", (p) => {
  for (let k = 0; k < 7; k++) {
    const x = 1 + Math.floor(p.rnd() * 14),
      h = 6 + Math.floor(p.rnd() * 8);
    const lean = p.rnd() < 0.5 ? -1 : 1;
    for (let i = 0; i < h; i++) {
      const xx = x + (i > h * 0.6 ? lean : 0);
      p.set(xx, 15 - i, i > h * 0.7 ? 0x7cc85a : [0x4f9a35, 0x5aa83e][Math.floor(p.rnd() * 2)]);
    }
  }
});
function flower(name: string, petal: number, center: number) {
  def(name, (p) => {
    line(p, 7, 15, 7, 8, 0x3f8a2e);
    p.set(8, 12, 0x3f8a2e);
    p.set(9, 11, 0x4f9a35);
    p.set(6, 13, 0x4f9a35);
    rect(p, 5, 5, 9, 7, petal);
    rect(p, 6, 4, 8, 8, petal);
    p.set(7, 6, center);
    p.set(6, 5, mul(petal, 0.8));
    p.set(8, 7, mul(petal, 0.8));
  });
}
flower("flower_red", 0xd23a3a, 0xffe14a);
flower("flower_yellow", 0xf2cf3a, 0xc27a1a);
def("deadbush", (p) => {
  line(p, 8, 15, 8, 9, 0x7a5a30);
  line(p, 8, 12, 4, 7, 0x7a5a30);
  line(p, 8, 11, 12, 6, 0x6a4c28);
  line(p, 4, 7, 3, 4, 0x8a6a3a);
  line(p, 12, 6, 13, 3, 0x8a6a3a);
  line(p, 8, 9, 7, 5, 0x8a6a3a);
});
def("wool", (p) => {
  pick(p, [0xeaeaea, 0xe0e0e0, 0xf4f4f4], 0.5);
});
def("path_top", (p) => {
  pick(p, [0x9b8250, 0x8f774a, 0xa58c5a, 0x86703f], 0.5);
  sprinkle(p, 0x6f5a33, 6);
});
def("path_side", (p) => {
  paintDirt(p);
  for (let x = 0; x < S; x++) p.set(x, 0, [0x9b8250, 0x8f774a][Math.floor(p.rnd() * 2)]);
});

// ---------- items ----------
const MATS: Record<string, [number, number, number]> = {
  wood: [0xa87b43, 0xc79a5c, 0x7a5430],
  stone: [0x8c8c8c, 0xb0b0b0, 0x62625f],
  iron: [0xd2d4d8, 0xf4f5f7, 0x8f9298],
  gold: [0xf3cb3c, 0xfff08c, 0xb88a14],
  azurite: [0x2fd3e6, 0xa6f6ff, 0x1685a8],
};
export const MAT_NAMES = Object.keys(MATS);
const HANDLE = [0x7a5128, 0x9a6b3a];
function handle(p: Painter, x1: number, y1: number) {
  line(p, 1, 14, x1, y1, HANDLE[0]);
  line(p, 1, 13, x1 - 1, y1, HANDLE[1]);
  line(p, 1, 14, x1, y1, HANDLE[0]);
}
for (const m of MAT_NAMES) {
  const [main, light, dark] = MATS[m];
  def(`pickaxe_${m}`, (p) => {
    handle(p, 10, 5);
    const pts: [number, number][] = [];
    for (let k = -4; k <= 4; k++) {
      const c = Math.floor((k * k) / 6);
      pts.push([10 + k - c, 5 + k + c]);
    }
    for (let i = 0; i < pts.length - 1; i++) line(p, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], main);
    for (const [x, y] of pts) {
      p.set(x, y - 1, light);
      p.set(x, y + 1, dark);
    }
  });
  def(`axe_${m}`, (p) => {
    handle(p, 9, 6);
    const rows: [number, number, number][] = [[2, 9, 11], [3, 8, 12], [4, 8, 13], [5, 9, 13], [6, 11, 13]];
    for (const [y, a, b] of rows) for (let x = a; x <= b; x++) p.set(x, y, x === a ? light : x === b ? dark : main);
  });
  def(`shovel_${m}`, (p) => {
    handle(p, 10, 5);
    const rows: [number, number, number][] = [[1, 12, 13], [2, 11, 14], [3, 11, 14], [4, 11, 14], [5, 12, 13]];
    for (const [y, a, b] of rows) for (let x = a; x <= b; x++) p.set(x, y, x === a ? light : x === b ? dark : main);
  });
  def(`sword_${m}`, (p) => {
    line(p, 1, 14, 4, 11, HANDLE[0]);
    line(p, 1, 13, 3, 11, HANDLE[1]);
    for (let i = 0; i < 5; i++) p.set(3 + i, 8 + i, 0x6b4a2a);
    line(p, 6, 9, 14, 1, main);
    line(p, 6, 8, 13, 1, light);
    line(p, 7, 9, 14, 2, dark);
  });
}
def("anexus_sword", (p) => {
  // Oversized black blade with a white core, red edge and hilt.
  line(p, 1, 14, 5, 10, 0x11121a);
  line(p, 1, 13, 4, 10, 0xffffff);
  for (let i = 0; i < 5; i++) { p.set(3 + i, 8 + i, 0xe32132); p.set(4 + i, 8 + i, 0xffffff); }
  for (let y = 0; y <= 8; y++) {
    const x = 14 - y;
    p.set(x, y, 0x101018);
    if (x - 1 >= 0) p.set(x - 1, y, 0xf5f5f5);
    if (x + 1 < 16) p.set(x + 1, y, 0xd51f31);
  }
  line(p, 7, 7, 15, 0, 0xffffff);
  line(p, 8, 8, 15, 1, 0xa90f22);
});
def("stick", (p) => {
  line(p, 3, 13, 12, 4, HANDLE[0]);
  line(p, 3, 12, 11, 4, HANDLE[1]);
});
def("coal", (p) => {
  ell(p, 8, 9, 5, 4, (x, y, d) => (d > 0.7 ? 0x111111 : [0x222222, 0x2c2c2c, 0x1a1a1a][(x + y) % 3]));
  sprinkle(p, 0x555555, 0);
  p.set(6, 8, 0x555555);
  p.set(10, 10, 0x4a4a4a);
  p.set(8, 7, 0x4a4a4a);
});
function ingot(name: string, mat: string) {
  def(name, (p) => {
    const [main, light, dark] = MATS[mat];
    for (let y = 5; y <= 7; y++) for (let x = 5 - (y - 5); x < 14 - (y - 5); x++) p.set(x, y, light);
    for (let y = 8; y <= 11; y++) for (let x = 3; x <= 11; x++) p.set(x, y, y === 11 ? dark : main);
    for (let y = 7; y <= 10; y++) for (let x = 12; x <= 12 + (y < 9 ? 1 : 0); x++) p.set(x, y, dark);
    line(p, 3, 8, 11, 8, light);
  });
}
ingot("iron_ingot", "iron");
ingot("gold_ingot", "gold");
def("azurite_gem", (p) => {
  const [main, light, dark] = MATS.azurite;
  for (let y = 3; y <= 13; y++) {
    const half = y <= 5 ? 1.5 + (y - 3) * 2 : 5.5 - (y - 5) * 0.7;
    for (let x = 0; x < S; x++) {
      const dx = x - 7.5;
      if (Math.abs(dx) <= half) p.set(x, y, y <= 5 ? (dx < -1 ? light : main) : dx < 0 ? main : dark);
    }
  }
  p.set(6, 4, 0xffffff);
  p.set(5, 5, light);
});
def("arrow", (p) => {
  line(p, 2, 13, 13, 2, 0x9a6b3a);
  rect(p, 13, 1, 14, 2, 0xb0b0b0);
  p.set(14, 1, 0xdadada);
  line(p, 1, 12, 3, 14, 0xf0f0f0);
  line(p, 2, 11, 4, 13, 0xf0f0f0);
  line(p, 3, 12, 4, 14, 0xdcdcdc);
});
def("bow", (p) => {
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    p.set(12 - Math.round(7 * Math.sin(Math.PI * t)), 2 + i, 0x9a6b3a);
    p.set(13 - Math.round(7 * Math.sin(Math.PI * t)), 2 + i, 0x7a5128);
  }
  line(p, 12, 2, 12, 14, 0xe8e8e8);
});
def("fiber", (p) => {
  line(p, 4, 14, 6, 5, 0x6bb048);
  line(p, 8, 14, 8, 3, 0x7cc85a);
  line(p, 12, 14, 10, 6, 0x5aa03a);
  line(p, 6, 5, 7, 3, 0x6bb048);
});
def("bone", (p) => {
  line(p, 4, 12, 11, 5, 0xe8e4d4);
  line(p, 5, 12, 12, 5, 0xcfc9b4);
  rect(p, 2, 11, 4, 13, 0xf1eee0);
  rect(p, 11, 2, 13, 4, 0xf1eee0);
});
def("apple", (p) => {
  ell(p, 8, 9, 5, 4.6, (x, y, d) => (d > 0.75 ? 0xa11f1f : x < 7 && y < 9 ? 0xe84a4a : 0xd32f2f));
  p.set(6, 7, 0xff9a9a);
  line(p, 8, 4, 8, 5, 0x5a3a1a);
  rect(p, 9, 3, 10, 4, 0x4f9a35);
});
function meat(name: string, a: number, b: number, kind: "ham" | "drum") {
  def(name, (p) => {
    if (kind === "ham") {
      ell(p, 7, 9, 5.5, 4.2, (_x, _y, d) => (d > 0.72 ? b : a));
      line(p, 10, 6, 13, 3, 0xe8e4d4);
      rect(p, 13, 2, 14, 3, 0xf1eee0);
      p.set(5, 8, mixc(a, 0xffffff, 0.35));
      p.set(6, 7, mixc(a, 0xffffff, 0.35));
    } else {
      ell(p, 6, 8, 4.2, 4, (_x, _y, d) => (d > 0.7 ? b : a));
      line(p, 9, 10, 13, 14, 0xe8e4d4);
      rect(p, 12, 13, 14, 15, 0xf1eee0);
      p.set(5, 6, mixc(a, 0xffffff, 0.35));
    }
  });
}
meat("raw_pork", 0xe8a0a0, 0xc96b78, "ham");
meat("raw_beef", 0xc04646, 0x8f2a2e, "ham");
meat("raw_mutton", 0xd97a80, 0xa84a56, "ham");
meat("raw_chicken", 0xf2cdb0, 0xd49c84, "drum");
meat("cooked_pork", 0xb06a3a, 0x7d4421, "ham");
meat("cooked_beef", 0x8a4a28, 0x5c2f17, "ham");
meat("cooked_mutton", 0x9a5a30, 0x6b3a1c, "ham");
meat("cooked_chicken", 0xdc9b45, 0xa8692a, "drum");

export const TILE_COUNT = registry.length;
export const ATLAS_ROWS = Math.ceil(TILE_COUNT / ATLAS_COLS);

/** [u0,v0,u1,v1] with v measured from the bottom (three.js flipY convention). */
export function tileUV(i: number): [number, number, number, number] {
  const col = i % ATLAS_COLS,
    row = Math.floor(i / ATLAS_COLS);
  const W = ATLAS_COLS * S,
    H = ATLAS_ROWS * S;
  const e = 0.2;
  return [(col * S + e) / W, 1 - ((row + 1) * S - e) / H, ((col + 1) * S - e) / W, 1 - (row * S + e) / H];
}

export interface AtlasResult {
  canvas: HTMLCanvasElement;
  avg: number[];
}
let atlasCache: AtlasResult | null = null;
export function buildAtlas(): AtlasResult {
  if (atlasCache) return atlasCache;
  const canvas = document.createElement("canvas");
  canvas.width = ATLAS_COLS * S;
  canvas.height = ATLAS_ROWS * S;
  const ctx = canvas.getContext("2d")!;
  const avg: number[] = [];
  registry.forEach((t, i) => {
    let seed = 1234 + i * 977;
    for (let k = 0; k < t.name.length; k++) seed = (seed * 31 + t.name.charCodeAt(k)) | 0;
    const p = new Painter(seed);
    t.paint(p);
    const img = new ImageData(p.d, S, S);
    ctx.putImageData(img, (i % ATLAS_COLS) * S, Math.floor(i / ATLAS_COLS) * S);
    let r = 0, g = 0, b = 0, n = 0;
    for (let k = 0; k < S * S; k++) {
      if (p.d[k * 4 + 3] > 100) {
        r += p.d[k * 4];
        g += p.d[k * 4 + 1];
        b += p.d[k * 4 + 2];
        n++;
      }
    }
    avg.push(n ? ((r / n) << 16) | ((g / n) << 8) | (b / n) : 0x888888);
  });
  atlasCache = { canvas, avg };
  return atlasCache;
}

/** Crack overlay strip: 10 stages of 16px. */
export function buildCrackCanvas(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = S * 10;
  c.height = S;
  const ctx = c.getContext("2d")!;
  const rnd = mulberry32(99);
  const walks: [number, number][][] = [];
  for (let w = 0; w < 10; w++) {
    let x = 4 + Math.floor(rnd() * 8),
      y = 4 + Math.floor(rnd() * 8);
    const pts: [number, number][] = [];
    const dx = rnd() < 0.5 ? -1 : 1,
      dy = rnd() < 0.5 ? -1 : 1;
    for (let i = 0; i < 9; i++) {
      pts.push([x, y]);
      const r = rnd();
      if (r < 0.4) x += dx;
      else if (r < 0.8) y += dy;
      else {
        x += dx;
        y += dy;
      }
    }
    walks.push(pts);
  }
  for (let s = 0; s < 10; s++) {
    ctx.fillStyle = "rgba(0,0,0,0.78)";
    for (let w = 0; w <= s; w++) for (const [x, y] of walks[w]) if (x >= 0 && y >= 0 && x < S && y < S) ctx.fillRect(s * S + x, y, 1, 1);
  }
  return c;
}
