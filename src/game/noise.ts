// Deterministic RNG + gradient noise used by the procedural generator.

export function mulberry32(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(seed: number, x: number, z: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function hash3(seed: number, x: number, y: number, z: number): number {
  let h =
    Math.imul(x | 0, 374761393) ^
    Math.imul(y | 0, 1911520717) ^
    Math.imul(z | 0, 668265263) ^
    Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function strToSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};


function g2(h: number, a: number, b: number) {
  switch (h & 7) {
    case 0: return a + b;
    case 1: return -a + b;
    case 2: return a - b;
    case 3: return -a - b;
    case 4: return a;
    case 5: return -a;
    case 6: return b;
    default: return -b;
  }
}
function g3(hash: number, a: number, b: number, c: number) {
  const h = hash & 15;
  const uu = h < 8 ? a : b;
  const vv = h < 4 ? b : h === 12 || h === 14 ? a : c;
  return ((h & 1) === 0 ? uu : -uu) + ((h & 2) === 0 ? vv : -vv);
}

export class Noise {
  private p = new Uint8Array(512);
  constructor(seed: number) {
    const r = mulberry32(seed);
    const perm = new Uint8Array(256);
    for (let i = 0; i < 256; i++) perm[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = perm[i];
      perm[i] = perm[j];
      perm[j] = t;
    }
    for (let i = 0; i < 512; i++) this.p[i] = perm[i & 255];
  }

  noise2(x: number, y: number): number {
    const p = this.p;
    const X = Math.floor(x),
      Y = Math.floor(y);
    const xf = x - X,
      yf = y - Y;
    const xi = X & 255,
      yi = Y & 255;
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10),
      v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    const aa = p[p[xi] + yi],
      ab = p[p[xi] + yi + 1],
      ba = p[p[xi + 1] + yi],
      bb = p[p[xi + 1] + yi + 1];
    const a0 = g2(aa, xf, yf),
      a1 = g2(ba, xf - 1, yf),
      b0 = g2(ab, xf, yf - 1),
      b1 = g2(bb, xf - 1, yf - 1);
    const x1 = a0 + u * (a1 - a0);
    const x2 = b0 + u * (b1 - b0);
    return (x1 + v * (x2 - x1)) * 0.95;
  }

  noise3(x: number, y: number, z: number): number {
    const p = this.p;
    const X = Math.floor(x),
      Y = Math.floor(y),
      Z = Math.floor(z);
    x -= X;
    y -= Y;
    z -= Z;
    const xi = X & 255,
      yi = Y & 255,
      zi = Z & 255;
    const u = x * x * x * (x * (x * 6 - 15) + 10),
      v = y * y * y * (y * (y * 6 - 15) + 10),
      w = z * z * z * (z * (z * 6 - 15) + 10);
    const A = p[xi] + yi,
      AA = p[A] + zi,
      AB = p[A + 1] + zi,
      B = p[xi + 1] + yi,
      BA = p[B] + zi,
      BB = p[B + 1] + zi;
    const c000 = g3(p[AA], x, y, z), c100 = g3(p[BA], x - 1, y, z);
    const c010 = g3(p[AB], x, y - 1, z), c110 = g3(p[BB], x - 1, y - 1, z);
    const c001 = g3(p[AA + 1], x, y, z - 1), c101 = g3(p[BA + 1], x - 1, y, z - 1);
    const c011 = g3(p[AB + 1], x, y - 1, z - 1), c111 = g3(p[BB + 1], x - 1, y - 1, z - 1);
    const x00 = c000 + u * (c100 - c000), x10 = c010 + u * (c110 - c010);
    const x01 = c001 + u * (c101 - c001), x11 = c011 + u * (c111 - c011);
    const y0 = x00 + v * (x10 - x00), y1 = x01 + v * (x11 - x01);
    return y0 + w * (y1 - y0);
  }

  fbm2(x: number, y: number, oct = 4, lac = 2, gain = 0.5): number {
    let amp = 1,
      f = 1,
      sum = 0,
      norm = 0;
    for (let i = 0; i < oct; i++) {
      sum += this.noise2(x * f, y * f) * amp;
      norm += amp;
      amp *= gain;
      f *= lac;
    }
    return sum / norm;
  }
}
