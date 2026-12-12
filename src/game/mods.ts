export interface NexusMod {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  enabled: boolean;
}

const KEY = "nexus-craft-mods-v1";

export function loadMods(): NexusMod[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) || "[]");
    if (!Array.isArray(value)) return [];
    return value.filter(isNexusMod);
  } catch {
    return [];
  }
}

export function saveMods(mods: NexusMod[]) {
  try { localStorage.setItem(KEY, JSON.stringify(mods)); } catch { /* storage may be unavailable */ }
}

export function parseModManifest(value: unknown): NexusMod {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("O arquivo precisa conter um objeto JSON.");
  const m = value as Record<string, unknown>;
  if (m.format !== "nexus-mod" || m.formatVersion !== 1) throw new Error('Formato inválido. Use "format": "nexus-mod" e "formatVersion": 1.');
  if (typeof m.name !== "string" || !m.name.trim()) throw new Error("Informe o nome do mod.");
  if (typeof m.version !== "string" || !m.version.trim()) throw new Error("Informe a versão do mod.");
  if (typeof m.description !== "string" || !m.description.trim()) throw new Error("Informe uma descrição do mod.");
  const id = typeof m.id === "string" && /^[a-z0-9][a-z0-9._-]{1,63}$/i.test(m.id)
    ? m.id
    : m.name.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 64);
  if (id.length < 2) throw new Error("O nome ou ID do mod precisa ter pelo menos 2 caracteres.");
  return {
    id,
    name: m.name.trim().slice(0, 64),
    version: m.version.trim().slice(0, 24),
    description: m.description.trim().slice(0, 240),
    author: typeof m.author === "string" ? m.author.trim().slice(0, 64) : "Desconhecido",
    enabled: true,
  };
}

function isNexusMod(value: unknown): value is NexusMod {
  if (!value || typeof value !== "object") return false;
  const m = value as Partial<NexusMod>;
  return typeof m.id === "string" && typeof m.name === "string" && typeof m.version === "string" &&
    typeof m.description === "string" && typeof m.author === "string" && typeof m.enabled === "boolean";
}

export const MOD_TEMPLATE = {
  format: "nexus-mod",
  formatVersion: 1,
  id: "meu-primeiro-mod",
  name: "Meu primeiro mod",
  version: "1.0.0",
  author: "Seu nome",
  description: "Descreva o que este complemento vai adicionar ao Nexus Craft.",
};
