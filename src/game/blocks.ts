// Block + item registry, crafting recipes, smelting and loot tables.
import { tile } from "./textures";

export const B = {
  AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, SAND: 4, WATER: 5, LOG: 6, LEAVES: 7, PLANKS: 8, COBBLE: 9,
  COAL_ORE: 10, IRON_ORE: 11, GOLD_ORE: 12, AZURITE_ORE: 13, SNOW: 14, SNOW_GRASS: 15, ICE: 16, GRAVEL: 17,
  DEEPSTONE: 18, CACTUS: 19, SANDSTONE: 20, GLASS: 21, BRICKS: 22, TORCH: 23, CLAIM: 24, TABLE: 25,
  FURNACE: 26, CHEST: 27, LOOT_CHEST: 28, MOSSY: 29, STONEBRICK: 30, TALLGRASS: 31, FLOWER_R: 32,
  FLOWER_Y: 33, DEADBUSH: 34, LANTERN: 35, WOOL: 36, PATH: 37, LAVA: 38, LEAVES_DARK: 39,
  NEXUS_OBSIDIAN: 40, NEXUS_PORTAL: 41, BLOD: 42, BLOD_PORTAL: 43, SKY: 44, SKY_PORTAL: 45,
} as const;

export const R_NONE = 0, R_CUBE = 1, R_CROSS = 2, R_LIQUID = 3;
const N = 64;
export const SOLID = new Uint8Array(N);
export const OPAQUE = new Uint8Array(N); // hides neighbouring faces
export const OCCLUDE = new Uint8Array(N); // contributes to ambient occlusion
export const RENDER = new Uint8Array(N);
export const TRANS = new Uint8Array(N); // goes into the transparent pass
export const LIGHTOP = new Uint8Array(N); // light opacity: 0 clear .. 15 blocked
export const EMIT = new Uint8Array(N);
export const CULLSAME = new Uint8Array(N);
export const GRAVITY = new Uint8Array(N);
export const LIQUID = new Uint8Array(N);
export const HARD = new Float32Array(N);
export const TEX = new Int16Array(N * 4); // top,bottom,side,front

export type ToolKind = "pick" | "axe" | "shovel" | "sword" | "bow" | "";
export interface BlockDef {
  id: number;
  name: string;
  tool: ToolKind;
  minTier: number; // minimum tool tier required to get drops (-1: none)
  interact?: "table" | "furnace" | "chest";
  iconTile: number;
}
export const BLOCKS: (BlockDef | undefined)[] = new Array(N);

interface BOpts {
  tex: number | number[];
  render?: number;
  solid?: boolean;
  opaque?: boolean;
  trans?: boolean;
  hard?: number;
  tool?: ToolKind;
  tier?: number;
  lightOp?: number;
  emit?: number;
  gravity?: boolean;
  cullSame?: boolean;
  interact?: "table" | "furnace" | "chest";
  occlude?: boolean;
}
function blk(id: number, name: string, o: BOpts) {
  const t = typeof o.tex === "number" ? [o.tex, o.tex, o.tex, -1] : o.tex.length === 3 ? [...o.tex, -1] : o.tex;
  for (let i = 0; i < 4; i++) TEX[id * 4 + i] = t[i];
  const render = o.render ?? R_CUBE;
  RENDER[id] = render;
  const cube = render === R_CUBE;
  SOLID[id] = o.solid ?? (cube ? 1 : 0) ? 1 : 0;
  OPAQUE[id] = o.opaque ?? (cube && !o.trans) ? 1 : 0;
  OCCLUDE[id] = o.occlude ?? (cube && !o.trans) ? 1 : 0;
  TRANS[id] = o.trans ? 1 : 0;
  LIGHTOP[id] = o.lightOp ?? (OPAQUE[id] ? 15 : 0);
  EMIT[id] = o.emit ?? 0;
  CULLSAME[id] = o.cullSame ? 1 : 0;
  GRAVITY[id] = o.gravity ? 1 : 0;
  LIQUID[id] = render === R_LIQUID ? 1 : 0;
  HARD[id] = o.hard ?? 1;
  BLOCKS[id] = { id, name, tool: o.tool ?? "", minTier: o.tier ?? -1, interact: o.interact, iconTile: t[2] === -1 ? t[0] : t[3] >= 0 ? t[3] : t[0] };
}
const T = tile;
blk(B.GRASS, "Grama", { tex: [T("grass_top"), T("dirt"), T("grass_side")], hard: 0.6, tool: "shovel" });
blk(B.DIRT, "Terra", { tex: T("dirt"), hard: 0.5, tool: "shovel" });
blk(B.STONE, "Pedra", { tex: T("stone"), hard: 1.5, tool: "pick", tier: 0 });
blk(B.SAND, "Areia", { tex: T("sand"), hard: 0.5, tool: "shovel", gravity: true });
blk(B.WATER, "Água", { tex: T("water"), render: R_LIQUID, trans: true, solid: false, hard: -1, lightOp: 1 });
blk(B.LOG, "Tronco", { tex: [T("log_top"), T("log_top"), T("log_side")], hard: 2, tool: "axe" });
blk(B.LEAVES, "Folhas", { tex: T("leaves"), opaque: false, occlude: true, lightOp: 1, hard: 0.2, cullSame: true });
blk(B.PLANKS, "Tábuas", { tex: T("planks"), hard: 2, tool: "axe" });
blk(B.COBBLE, "Pedregulho", { tex: T("cobble"), hard: 2, tool: "pick", tier: 0 });
blk(B.COAL_ORE, "Minério de Carvão", { tex: T("coal_ore"), hard: 3, tool: "pick", tier: 0 });
blk(B.IRON_ORE, "Minério de Ferro", { tex: T("iron_ore"), hard: 3, tool: "pick", tier: 1 });
blk(B.GOLD_ORE, "Minério de Ouro", { tex: T("gold_ore"), hard: 3, tool: "pick", tier: 2 });
blk(B.AZURITE_ORE, "Minério de Azurita", { tex: T("azurite_ore"), hard: 3.5, tool: "pick", tier: 2 });
blk(B.SNOW, "Neve", { tex: T("snow"), hard: 0.3, tool: "shovel" });
blk(B.SNOW_GRASS, "Grama Nevada", { tex: [T("snow"), T("dirt"), T("snow_side")], hard: 0.6, tool: "shovel" });
blk(B.ICE, "Gelo", { tex: T("ice"), trans: true, hard: 0.5, cullSame: true, lightOp: 1 });
blk(B.GRAVEL, "Cascalho", { tex: T("gravel"), hard: 0.6, tool: "shovel", gravity: true });
blk(B.DEEPSTONE, "Rocha Profunda", { tex: T("deepstone"), hard: -1 });
blk(B.CACTUS, "Cacto", { tex: [T("cactus_top"), T("cactus_top"), T("cactus_side")], hard: 0.4 });
blk(B.SANDSTONE, "Arenito", { tex: [T("sandstone_top"), T("sandstone_top"), T("sandstone_side")], hard: 0.8, tool: "pick", tier: 0 });
blk(B.GLASS, "Vidro", { tex: T("glass"), trans: true, hard: 0.3, cullSame: true, lightOp: 0 });
blk(B.BRICKS, "Tijolos", { tex: T("bricks"), hard: 2, tool: "pick", tier: 0 });
blk(B.TORCH, "Tocha", { tex: T("torch"), render: R_CROSS, hard: 0, emit: 14 });
blk(B.CLAIM, "Pedra de Proteção", { tex: [T("claim_top"), T("claim_top"), T("claim_side")], hard: 4, tool: "pick", tier: 1 });
blk(B.TABLE, "Bancada", { tex: [T("crafting_top"), T("planks"), T("crafting_side"), T("crafting_side")], hard: 2.5, tool: "axe", interact: "table" });
blk(B.FURNACE, "Fornalha", { tex: [T("furnace_top"), T("furnace_top"), T("furnace_side"), T("furnace_front")], hard: 3.5, tool: "pick", tier: 0, interact: "furnace" });
blk(B.CHEST, "Baú", { tex: [T("chest_top"), T("chest_top"), T("chest_side"), T("chest_front")], hard: 2.5, tool: "axe", interact: "chest" });
blk(B.LOOT_CHEST, "Baú Antigo", { tex: [T("chest_top"), T("chest_top"), T("chest_side"), T("chest_front")], hard: 2.5, tool: "axe", interact: "chest" });
blk(B.MOSSY, "Pedregulho Musgoso", { tex: T("mossy"), hard: 2, tool: "pick", tier: 0 });
blk(B.STONEBRICK, "Tijolo de Pedra", { tex: T("stonebrick"), hard: 1.5, tool: "pick", tier: 0 });
blk(B.TALLGRASS, "Grama Alta", { tex: T("tallgrass"), render: R_CROSS, hard: 0 });
blk(B.FLOWER_R, "Papoula", { tex: T("flower_red"), render: R_CROSS, hard: 0 });
blk(B.FLOWER_Y, "Dente-de-leão", { tex: T("flower_yellow"), render: R_CROSS, hard: 0 });
blk(B.DEADBUSH, "Arbusto Seco", { tex: T("deadbush"), render: R_CROSS, hard: 0 });
blk(B.LANTERN, "Lanterna", { tex: T("lantern"), hard: 0.5, emit: 15, lightOp: 15 });
blk(B.WOOL, "Lã", { tex: T("wool"), hard: 0.8 });
blk(B.PATH, "Caminho", { tex: [T("path_top"), T("dirt"), T("path_side")], hard: 0.6, tool: "shovel" });
blk(B.LAVA, "Lava", { tex: T("lava"), render: R_LIQUID, solid: false, hard: -1, emit: 13, lightOp: 0 });
blk(B.LEAVES_DARK, "Folhas de Pinheiro", { tex: T("leaves_dark"), opaque: false, occlude: true, lightOp: 1, hard: 0.2, cullSame: true });
blk(B.NEXUS_OBSIDIAN, "Obsidiana Nexus", { tex: T("nexus_obsidian"), hard: 45, tool: "pick", tier: 3 });
blk(B.NEXUS_PORTAL, "Portal Nexus", { tex: T("nexus_portal"), solid: false, opaque: false, trans: true, hard: -1, lightOp: 0, emit: 12, cullSame: true });
blk(B.BLOD, "Blod", { tex: T("blod"), hard: 32, tool: "pick", tier: 2, emit: 2 });
blk(B.BLOD_PORTAL, "Portal Blod", { tex: T("blod_portal"), solid: false, opaque: false, trans: true, hard: -1, lightOp: 0, emit: 15, cullSame: true });
blk(B.SKY, "Bloco Sky", { tex: T("sky_block"), hard: 38, tool: "pick", tier: 2, emit: 4 });
blk(B.SKY_PORTAL, "Portal Sky", { tex: T("sky_portal"), solid: false, opaque: false, trans: true, hard: -1, lightOp: 0, emit: 15, cullSame: true });

// ---------- items ----------
export const I = {
  STICK: 100, COAL: 101, IRON_INGOT: 102, GOLD_INGOT: 103, AZURITE: 104, ARROW: 105, BOW: 106, FIBER: 107,
  BONE: 108, APPLE: 109, RAW_PORK: 110, RAW_BEEF: 111, RAW_MUTTON: 112, RAW_CHICKEN: 113,
  COOKED_PORK: 114, COOKED_BEEF: 115, COOKED_MUTTON: 116, COOKED_CHICKEN: 117,
  PICK: 120, AXE: 125, SHOVEL: 130, SWORD: 135, ANEXUS: 140, CELESTIAL_BOW: 141,
} as const;

export interface ToolDef { kind: ToolKind; tier: number; speed: number; dur: number; dmg: number }
export interface ItemDef {
  id: number;
  name: string;
  tile: number;
  stack: number;
  block?: number;
  tool?: ToolDef;
  food?: { h: number; s: number };
  fuel?: number;
}
export const ITEMS: Record<number, ItemDef> = {};
for (let id = 1; id < N; id++) {
  const b = BLOCKS[id];
  if (!b) continue;
  ITEMS[id] = { id, name: b.name, tile: b.iconTile, stack: 64, block: id };
}
ITEMS[B.LOG].fuel = 15;
ITEMS[B.PLANKS].fuel = 7.5;
ITEMS[B.LOOT_CHEST].stack = 64;

function item(id: number, name: string, tl: string, extra: Partial<ItemDef> = {}) {
  ITEMS[id] = { id, name, tile: tile(tl), stack: 64, ...extra };
}
item(I.STICK, "Graveto", "stick", { fuel: 5 });
item(I.COAL, "Carvão", "coal", { fuel: 80 });
item(I.IRON_INGOT, "Barra de Ferro", "iron_ingot");
item(I.GOLD_INGOT, "Barra de Ouro", "gold_ingot");
item(I.AZURITE, "Gema de Azurita", "azurite_gem");
item(I.ARROW, "Flecha", "arrow");
item(I.BOW, "Arco", "bow", { stack: 1, tool: { kind: "bow", tier: 0, speed: 1, dur: 300, dmg: 2 } });
item(I.CELESTIAL_BOW, "Arco Celestial", "celestial_bow", { stack: 1, tool: { kind: "bow", tier: 99, speed: 1.25, dur: 2147483647, dmg: 2147483647 } });
item(I.FIBER, "Fibra", "fiber");
item(I.BONE, "Osso", "bone");
item(I.APPLE, "Maçã", "apple", { food: { h: 4, s: 2.4 } });
item(I.RAW_PORK, "Carne de Porco Crua", "raw_pork", { food: { h: 3, s: 1.8 } });
item(I.RAW_BEEF, "Carne Bovina Crua", "raw_beef", { food: { h: 3, s: 1.8 } });
item(I.RAW_MUTTON, "Carne de Ovelha Crua", "raw_mutton", { food: { h: 2, s: 1.2 } });
item(I.RAW_CHICKEN, "Frango Cru", "raw_chicken", { food: { h: 2, s: 1.2 } });
item(I.COOKED_PORK, "Costeleta Assada", "cooked_pork", { food: { h: 8, s: 12.8 } });
item(I.COOKED_BEEF, "Bife", "cooked_beef", { food: { h: 8, s: 12.8 } });
item(I.COOKED_MUTTON, "Carneiro Assado", "cooked_mutton", { food: { h: 6, s: 9.6 } });
item(I.COOKED_CHICKEN, "Frango Assado", "cooked_chicken", { food: { h: 6, s: 7.2 } });

export const MATERIALS = [
  { key: "wood", label: "de Madeira", tier: 0, speed: 2, dur: 60, dmg: 4, ing: B.PLANKS as number },
  { key: "stone", label: "de Pedra", tier: 1, speed: 4, dur: 132, dmg: 5, ing: B.COBBLE as number },
  { key: "iron", label: "de Ferro", tier: 2, speed: 6, dur: 250, dmg: 6, ing: I.IRON_INGOT as number },
  { key: "gold", label: "de Ouro", tier: 0, speed: 10, dur: 33, dmg: 4, ing: I.GOLD_INGOT as number },
  { key: "azurite", label: "de Azurita", tier: 3, speed: 8, dur: 1200, dmg: 7, ing: I.AZURITE as number },
];
MATERIALS.forEach((m, i) => {
  item(I.PICK + i, `Picareta ${m.label}`, `pickaxe_${m.key}`, { stack: 1, tool: { kind: "pick", tier: m.tier, speed: m.speed, dur: m.dur, dmg: m.dmg - 2 } });
  item(I.AXE + i, `Machado ${m.label}`, `axe_${m.key}`, { stack: 1, tool: { kind: "axe", tier: m.tier, speed: m.speed, dur: m.dur, dmg: m.dmg } });
  item(I.SHOVEL + i, `Pá ${m.label}`, `shovel_${m.key}`, { stack: 1, tool: { kind: "shovel", tier: m.tier, speed: m.speed, dur: m.dur, dmg: m.dmg - 3 } });
  item(I.SWORD + i, `Espada ${m.label}`, `sword_${m.key}`, { stack: 1, tool: { kind: "sword", tier: m.tier, speed: 1.5, dur: m.dur, dmg: m.dmg + 1 } });
});
item(I.ANEXUS, "Anexus", "anexus_sword", { stack: 1, tool: { kind: "sword", tier: 99, speed: 100, dur: 2147483647, dmg: 2147483647 } });

export const itemDef = (id: number): ItemDef => ITEMS[id] ?? { id, name: "?", tile: 0, stack: 64 };

export function isReplaceable(id: number) {
  return id === B.AIR || LIQUID[id] === 1 || RENDER[id] === R_CROSS;
}

// ---------- mining ----------
export function breakTime(blockId: number, held: ItemDef | null): { time: number; harvest: boolean } {
  const h = HARD[blockId];
  if (h < 0) return { time: Infinity, harvest: false };
  const b = BLOCKS[blockId]!;
  const tool = held?.tool;
  let speed = 1;
  let harvest = b.minTier < 0;
  if (tool && tool.kind !== "bow") {
    const match = tool.kind === b.tool;
    if (match) {
      speed = tool.speed;
      if (tool.tier >= b.minTier) harvest = true;
    }
    if (tool.kind === "sword" && (blockId === B.LEAVES || blockId === B.LEAVES_DARK || blockId === B.WOOL)) speed = 4;
  }
  const base = h * (harvest ? 1.5 : 5);
  return { time: Math.max(0.05, base / speed), harvest };
}

export function dropsFor(blockId: number, harvest: boolean, rnd: () => number): [number, number][] {
  if (!harvest) return [];
  switch (blockId) {
    case B.GRASS: case B.SNOW_GRASS: case B.PATH: return [[B.DIRT, 1]];
    case B.STONE: return [[B.COBBLE, 1]];
    case B.COAL_ORE: return [[I.COAL, 1 + (rnd() < 0.3 ? 1 : 0)]];
    case B.AZURITE_ORE: return [[I.AZURITE, 1 + (rnd() < 0.25 ? 1 : 0)]];
    case B.LEAVES: return rnd() < 0.1 ? [[I.APPLE, 1]] : rnd() < 0.12 ? [[I.STICK, 1]] : [];
    case B.LEAVES_DARK: return rnd() < 0.1 ? [[I.STICK, 1]] : [];
    case B.GLASS: case B.ICE: case B.WATER: case B.LAVA: case B.DEEPSTONE: return [];
    case B.TALLGRASS: return rnd() < 0.3 ? [[I.FIBER, 1]] : [];
    case B.LOOT_CHEST: return [[B.CHEST, 1]];
    default: return [[blockId, 1]];
  }
}

// ---------- recipes ----------
export interface Recipe {
  out: number;
  n: number;
  w: number;
  h: number;
  pattern?: number[][]; // 0 = empty
  shapeless?: number[];
  needs: Map<number, number>;
}
export const RECIPES: Recipe[] = [];
function shaped(out: number, n: number, rows: string[], key: Record<string, number>) {
  const pattern = rows.map((r) => [...r].map((c) => (c === " " ? 0 : key[c])));
  const needs = new Map<number, number>();
  pattern.flat().forEach((id) => id && needs.set(id, (needs.get(id) ?? 0) + 1));
  RECIPES.push({ out, n, w: Math.max(...rows.map((r) => r.length)), h: rows.length, pattern, needs });
}
function shapeless(out: number, n: number, ids: number[]) {
  const needs = new Map<number, number>();
  ids.forEach((id) => needs.set(id, (needs.get(id) ?? 0) + 1));
  RECIPES.push({ out, n, w: Math.min(3, ids.length), h: ids.length > 3 ? 2 : 1, shapeless: ids, needs });
}
shapeless(B.PLANKS, 4, [B.LOG]);
shaped(I.STICK, 4, ["P", "P"], { P: B.PLANKS });
shaped(B.TABLE, 1, ["PP", "PP"], { P: B.PLANKS });
shaped(I.ARROW, 4, ["G", "S"], { G: B.GRAVEL, S: I.STICK });
shaped(B.TORCH, 4, ["C", "S"], { C: I.COAL, S: I.STICK });
shaped(B.FURNACE, 1, ["CCC", "C C", "CCC"], { C: B.COBBLE });
shaped(B.CHEST, 1, ["PPP", "P P", "PPP"], { P: B.PLANKS });
shaped(B.SANDSTONE, 1, ["SS", "SS"], { S: B.SAND });
shaped(B.STONEBRICK, 4, ["SS", "SS"], { S: B.STONE });
shaped(B.BRICKS, 1, ["CC", "CC"], { C: B.COBBLE });
shaped(B.WOOL, 1, ["FF", "FF"], { F: I.FIBER });
shaped(B.LANTERN, 1, [" G ", "GTG", " G "], { G: I.GOLD_INGOT, T: B.TORCH });
shaped(B.CLAIM, 1, ["CIC", "IAI", "CIC"], { C: B.COBBLE, I: I.IRON_INGOT, A: I.AZURITE });
shaped(B.PATH, 3, ["DDD"], { D: B.DIRT });
shaped(B.NEXUS_OBSIDIAN, 8, ["AAA", "ADA", "AAA"], { A: I.AZURITE, D: B.DEEPSTONE });
shaped(B.BLOD, 1, [" R ", "RGR", " R "], { R: B.GOLD_ORE, G: I.AZURITE });
shaped(B.SKY, 4, ["GAG", "ANA", "GAG"], { G: I.GOLD_INGOT, A: I.AZURITE, N: B.NEXUS_OBSIDIAN });
shaped(I.BOW, 1, [" SF", "S F", " SF"], { S: I.STICK, F: I.FIBER });
shaped(I.CELESTIAL_BOW, 1, ["NGN", "NAN", " S "], { N: B.NEXUS_OBSIDIAN, G: I.GOLD_INGOT, A: I.AZURITE, S: I.STICK });
MATERIALS.forEach((m, i) => {
  const key = { M: m.ing, S: I.STICK };
  shaped(I.PICK + i, 1, ["MMM", " S ", " S "], key);
  shaped(I.AXE + i, 1, ["MM", "MS", " S"], key);
  shaped(I.SHOVEL + i, 1, ["M", "S", "S"], key);
  shaped(I.SWORD + i, 1, ["M", "M", "S"], key);
});

function trimGrid(ids: number[], size: number) {
  let minX = size, minY = size, maxX = -1, maxY = -1;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      if (ids[y * size + x]) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
  if (maxX < 0) return null;
  const rows: number[][] = [];
  for (let y = minY; y <= maxY; y++) rows.push(ids.slice(y * size + minX, y * size + maxX + 1));
  return rows;
}
export function matchRecipe(ids: number[], size: number): Recipe | null {
  const rows = trimGrid(ids, size);
  if (!rows) return null;
  const flat = ids.filter(Boolean).sort((a, b) => a - b);
  for (const r of RECIPES) {
    if (r.shapeless) {
      const s = [...r.shapeless].sort((a, b) => a - b);
      if (s.length === flat.length && s.every((v, i) => v === flat[i])) return r;
      continue;
    }
    const pat = r.pattern!;
    if (pat.length !== rows.length || pat[0].length !== rows[0].length) continue;
    const eq = (mirror: boolean) => pat.every((row, y) => row.every((v, x) => v === rows[y][mirror ? row.length - 1 - x : x]));
    if (eq(false) || eq(true)) return r;
  }
  return null;
}

// ---------- smelting ----------
export const SMELT: Record<number, number> = {
  [B.IRON_ORE]: I.IRON_INGOT,
  [B.GOLD_ORE]: I.GOLD_INGOT,
  [B.SAND]: B.GLASS,
  [B.COBBLE]: B.STONE,
  [B.LOG]: I.COAL,
  [I.RAW_PORK]: I.COOKED_PORK,
  [I.RAW_BEEF]: I.COOKED_BEEF,
  [I.RAW_MUTTON]: I.COOKED_MUTTON,
  [I.RAW_CHICKEN]: I.COOKED_CHICKEN,
};
export const SMELT_TIME = 6;

// ---------- loot ----------
export type LootEntry = [number, number, number, number]; // id, min, max, weight
export const LOOT_VILLAGE: LootEntry[] = [
  [B.TORCH, 2, 6, 5], [I.COAL, 1, 5, 6], [I.IRON_INGOT, 1, 3, 3], [I.APPLE, 1, 3, 5], [I.COOKED_PORK, 1, 3, 3],
  [B.PLANKS, 4, 12, 4], [I.STICK, 2, 8, 4], [I.GOLD_INGOT, 1, 2, 1.2], [I.ARROW, 3, 8, 2], [B.GLASS, 2, 6, 1.5],
];
export const LOOT_DUNGEON: LootEntry[] = [
  [I.IRON_INGOT, 2, 6, 6], [I.GOLD_INGOT, 1, 4, 4], [I.AZURITE, 1, 2, 1.5], [I.COOKED_BEEF, 2, 4, 3],
  [I.ARROW, 4, 12, 4], [I.BOW, 1, 1, 1], [I.PICK + 2, 1, 1, 0.8], [I.SWORD + 2, 1, 1, 0.8], [B.LANTERN, 1, 3, 2],
  [I.COAL, 3, 8, 4], [I.BONE, 2, 6, 3],
];
export const LOOT_VAULT: LootEntry[] = [
  [I.AZURITE, 2, 5, 6], [I.GOLD_INGOT, 3, 8, 5], [I.PICK + 4, 1, 1, 1], [I.SWORD + 4, 1, 1, 1],
  [I.IRON_INGOT, 4, 10, 4], [B.CLAIM, 1, 1, 2], [B.LANTERN, 2, 5, 3], [I.COOKED_BEEF, 4, 8, 3],
];
export function lootTableForY(y: number): LootEntry[] {
  return y < 17 ? LOOT_VAULT : y < 48 ? LOOT_DUNGEON : LOOT_VILLAGE;
}
export function rollLoot(table: LootEntry[], rnd: () => number, rolls: number): { id: number; n: number }[] {
  const total = table.reduce((a, e) => a + e[3], 0);
  const out: { id: number; n: number }[] = [];
  for (let i = 0; i < rolls; i++) {
    let r = rnd() * total;
    for (const e of table) {
      r -= e[3];
      if (r <= 0) {
        out.push({ id: e[0], n: e[1] + Math.floor(rnd() * (e[2] - e[1] + 1)) });
        break;
      }
    }
  }
  return out;
}
