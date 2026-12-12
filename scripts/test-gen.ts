import { World } from "../src/game/world";
import { buildChunkGeometry } from "../src/game/mesher";
import { B } from "../src/game/blocks";
import { BIOME_NAMES } from "../src/game/terrain";

const w = new World(12345, { type: "normal", structures: true });
const t0 = performance.now();
const R = 5;
let n = 0;
for (let cx = -R; cx <= R; cx++) for (let cz = -R; cz <= R; cz++) { w.generateChunk(cx, cz); n++; }
const t1 = performance.now();
console.log(`generated ${n} chunks in ${(t1 - t0).toFixed(0)}ms (${((t1 - t0) / n).toFixed(1)}ms/chunk)`);
let tris = 0, m = 0;
const t2 = performance.now();
for (let cx = -R + 1; cx <= R - 1; cx++) for (let cz = -R + 1; cz <= R - 1; cz++) {
  const g = buildChunkGeometry(w, w.getChunk(cx, cz)!);
  if (g.opaque) tris += g.opaque.index!.count / 3;
  if (g.trans) tris += g.trans.index!.count / 3;
  m++;
}
const t3 = performance.now();
console.log(`meshed ${m} chunks in ${(t3 - t2).toFixed(0)}ms (${((t3 - t2) / m).toFixed(1)}ms/chunk) tris=${tris}`);
// histogram of blocks and biomes
const hist: Record<number, number> = {};
for (const c of w.chunks.values()) for (let i = 0; i < c.blocks.length; i++) hist[c.blocks[i]] = (hist[c.blocks[i]] || 0) + 1;
const names = Object.fromEntries(Object.entries(B).map(([k, v]) => [v, k]));
console.log(Object.entries(hist).map(([k, v]) => `${names[+k]}:${v}`).join(" "));
const bh: Record<string, number> = {};
for (let x = -400; x < 400; x += 8) for (let z = -400; z < 400; z += 8) { const b = BIOME_NAMES[w.terrain.col(x, z).biome]; bh[b] = (bh[b] || 0) + 1; }
console.log(bh);
const sp = w.terrain.findSpawn(); console.log("spawn", sp);
// light sanity: sky at surface above spawn
const sx = Math.floor(sp.x), sz = Math.floor(sp.z);
console.log("sky at spawn", w.getSky(sx, sp.y, sz), "top", w.topY(sx, sz));
// edit test
const y = w.topY(sx, sz);
w.setBlock(sx, y, sz, B.AIR);
console.log("after break top", w.topY(sx, sz), "sky inside", w.getSky(sx, y, sz));
w.setBlock(sx, y + 3, sz, B.STONE);
console.log("roof: sky below", w.getSky(sx, y, sz), "sky beside", w.getSky(sx + 3, y, sz));
w.setBlock(sx, y + 3, sz, B.AIR);
console.log("roof removed: sky below", w.getSky(sx, y, sz));
w.setBlock(sx, y, sz, B.LANTERN);
console.log("lantern blk", w.getBlk(sx, y, sz), w.getBlk(sx + 3, y, sz), w.getBlk(sx+8,y,sz));
w.setBlock(sx, y, sz, B.AIR);
console.log("lantern removed", w.getBlk(sx + 3, y, sz));
// find structures
let found: string[] = [];
for (const c of w.chunks.values()) { for (let i = 0; i < c.blocks.length; i++) { if (c.blocks[i] === B.LOOT_CHEST) { found.push(`chest@${c.cx*16+(i&15)},${i>>8},${c.cz*16+((i>>4)&15)} ${w.terrain.lootKindAt(c.cx*16+(i&15), i>>8, c.cz*16+((i>>4)&15))}`); } } }
console.log(found.slice(0, 12));
