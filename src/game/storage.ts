// World persistence (IndexedDB) + settings (localStorage).
import type { WorldType } from "./terrain";
import type { Stack } from "./inventory";

export type GameMode = "survival" | "creative";
export interface WorldMeta {
  id: string;
  name: string;
  seed: number;
  seedText: string;
  type: WorldType;
  mode: GameMode;
  difficulty: number; // 0 peaceful, 1 normal, 2 hard
  structures: boolean;
  created: number;
  played: number;
}
export interface Claim {
  id: number;
  owner: string;
  x: number;
  y: number;
  z: number;
  r: number;
  trusted: string[];
}
export interface FurnaceSave { slots: (Stack | null)[]; burn: number; burnMax: number; prog: number }
export interface SaveData {
  player: {
    x: number; y: number; z: number; yaw: number; pitch: number;
    hp: number; food: number; sat: number;
    inv: (Stack | null)[]; sel: number; flying: boolean;
  };
  time: number;
  edits: Record<string, number[]>;
  containers: Record<string, (Stack | null)[]>;
  furnaces: Record<string, FurnaceSave>;
  claims: Claim[];
  spawn: { x: number; y: number; z: number };
  nexusEdits?: Record<string, number[]>;
  blodEdits?: Record<string, number[]>;
  skyEdits?: Record<string, number[]>;
  dimension?: "overworld" | "nexus" | "blod" | "sky";
  nexusPlayer?: { x: number; y: number; z: number; yaw: number; pitch: number };
}

const DB = "terraforge-v1";
function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("meta", { keyPath: "id" });
      r.result.createObjectStore("data");
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const wrap = <T,>(req: IDBRequest<T>) => new Promise<T>((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export async function listWorlds(): Promise<WorldMeta[]> {
  try {
    const db = await open();
    const all = await wrap(db.transaction("meta").objectStore("meta").getAll());
    return (all as WorldMeta[]).sort((a, b) => b.played - a.played);
  } catch {
    return [];
  }
}
export async function saveWorld(meta: WorldMeta, data: SaveData) {
  const db = await open();
  const tx = db.transaction(["meta", "data"], "readwrite");
  tx.objectStore("meta").put(meta);
  tx.objectStore("data").put(data, meta.id);
  await new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
}
export async function saveMetaOnly(meta: WorldMeta) {
  const db = await open();
  await wrap(db.transaction("meta", "readwrite").objectStore("meta").put(meta));
}
export async function loadWorldData(id: string): Promise<SaveData | null> {
  try {
    const db = await open();
    return ((await wrap(db.transaction("data").objectStore("data").get(id))) as SaveData) ?? null;
  } catch {
    return null;
  }
}
export async function deleteWorld(id: string) {
  const db = await open();
  const tx = db.transaction(["meta", "data"], "readwrite");
  tx.objectStore("meta").delete(id);
  tx.objectStore("data").delete(id);
  await new Promise<void>((res) => { tx.oncomplete = () => res(); });
}

// ---------- settings ----------
export interface Settings {
  renderDistance: number;
  shadows: 0 | 1 | 2;
  fov: number;
  sensitivity: number;
  resolution: number;
  clouds: boolean;
  particles: boolean;
  bobbing: boolean;
  brightness: number;
  volume: number;
  showFps: boolean;
  invertY: boolean;
  minimap: boolean;
  playerName: string;
}
export const DEFAULT_SETTINGS: Settings = {
  renderDistance: 6,
  shadows: 1,
  fov: 75,
  sensitivity: 1,
  resolution: 1,
  clouds: true,
  particles: true,
  bobbing: true,
  brightness: 1,
  volume: 0.6,
  showFps: false,
  invertY: false,
  minimap: true,
  playerName: "",
};
export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem("terraforge-settings");
    const s = { ...DEFAULT_SETTINGS, ...(raw ? JSON.parse(raw) : {}) };
    if (!s.playerName) s.playerName = "Explorador" + Math.floor(Math.random() * 900 + 100);
    return s;
  } catch {
    return { ...DEFAULT_SETTINGS, playerName: "Explorador" + Math.floor(Math.random() * 900 + 100) };
  }
}
export function storeSettings(s: Settings) {
  try {
    localStorage.setItem("terraforge-settings", JSON.stringify(s));
  } catch { /* ignore */ }
}
