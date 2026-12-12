import { useEffect, useMemo, useRef, useState } from "react";
import { useGame, Panel } from "./kit";
import { ItemIcon } from "./icons";
import { ITEMS, RECIPES, B, itemDef, SMELT_TIME } from "../game/blocks";
import { canCraft } from "../game/inventory";
import type { Stack } from "../game/inventory";
import { cn } from "../utils/cn";

function Slot({
  stack, onDown, size = 44, dim, children,
}: { stack: Stack | null; onDown?: (button: number, shift: boolean) => void; size?: number; dim?: boolean; children?: React.ReactNode }) {
  const d = stack ? itemDef(stack.id) : null;
  const dur = stack && d?.tool ? 1 - (stack.d ?? 0) / d.tool.dur : 1;
  return (
    <div
      onMouseDown={(e) => { e.preventDefault(); onDown?.(e.button, e.shiftKey); }}
      onContextMenu={(e) => e.preventDefault()}
      style={{ width: size, height: size }}
      className={cn("group relative flex shrink-0 items-center justify-center rounded-md border border-white/12 bg-white/6 transition hover:border-emerald-300/70 hover:bg-white/15", dim && "opacity-40")}
    >
      {stack && <ItemIcon id={stack.id} size={size - 10} />}
      {children}
      {stack && stack.n > 1 && <span className="pointer-events-none absolute bottom-0 right-1 text-xs font-bold text-white [text-shadow:1px_1px_0_#000]">{stack.n}</span>}
      {stack && d?.tool && (stack.d ?? 0) > 0 && (
        <span className="pointer-events-none absolute bottom-0.5 left-1 right-1 h-[3px] overflow-hidden rounded bg-black/60">
          <span className="block h-full" style={{ width: `${dur * 100}%`, background: dur > 0.5 ? "#4ade80" : dur > 0.25 ? "#facc15" : "#f87171" }} />
        </span>
      )}
      {d && (
        <span className="pointer-events-none absolute -top-7 left-1/2 z-50 hidden -translate-x-1/2 whitespace-nowrap rounded-md border border-white/15 bg-slate-950/95 px-2 py-1 text-xs text-white shadow-lg group-hover:block">
          {d.name}
        </span>
      )}
    </div>
  );
}

function CursorItem() {
  const g = useGame();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const mv = (e: MouseEvent) => {
      if (ref.current) ref.current.style.transform = `translate(${e.clientX - 20}px, ${e.clientY - 20}px)`;
    };
    window.addEventListener("mousemove", mv);
    return () => window.removeEventListener("mousemove", mv);
  }, []);
  const c = g.cursor;
  return (
    <div ref={ref} className="pointer-events-none fixed left-0 top-0 z-[100]">
      {c && (
        <div className="relative">
          <ItemIcon id={c.id} size={40} />
          {c.n > 1 && <span className="absolute bottom-0 right-0 text-xs font-bold text-white [text-shadow:1px_1px_0_#000]">{c.n}</span>}
        </div>
      )}
    </div>
  );
}

function RightPanel({ size }: { size: number }) {
  const g = useGame();
  const [tab, setTab] = useState<"rec" | "cre">(g.p.creative ? "cre" : "rec");
  const [q, setQ] = useState("");
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const recipes = useMemo(() => RECIPES.filter((r) => r.w <= size && r.h <= size), [size]);
  const creative = useMemo(
    () => Object.values(ITEMS).filter((i) => i.id !== B.LOOT_CHEST && i.id !== B.WATER && i.id !== B.LAVA),
    [],
  );
  const qq = norm(q);
  return (
    <div className="flex w-[300px] flex-col">
      <div className="mb-2 flex gap-1 rounded-lg bg-black/30 p-1 text-sm">
        <button onMouseDown={(e) => e.preventDefault()} onClick={() => setTab("rec")} className={cn("flex-1 rounded-md px-2 py-1.5", tab === "rec" ? "bg-emerald-500 font-semibold text-emerald-950" : "text-slate-300 hover:bg-white/10")}>📖 Receitas</button>
        {g.p.creative && <button onMouseDown={(e) => e.preventDefault()} onClick={() => setTab("cre")} className={cn("flex-1 rounded-md px-2 py-1.5", tab === "cre" ? "bg-emerald-500 font-semibold text-emerald-950" : "text-slate-300 hover:bg-white/10")}>✨ Criativo</button>}
      </div>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Buscar…"
        className="mb-2 rounded-lg border border-white/15 bg-black/40 px-3 py-1.5 text-sm text-white outline-none placeholder:text-white/35 focus:border-emerald-400"
      />
      <div className="grid max-h-[330px] grid-cols-6 content-start gap-1 overflow-y-auto pr-1">
        {tab === "rec"
          ? recipes
              .filter((r) => !qq || norm(itemDef(r.out).name).includes(qq))
              .map((r, i) => {
                const ok = canCraft(r, g.inv);
                const tip = [...r.needs].map(([id, n]) => `${n}× ${itemDef(id).name}`).join(" · ");
                return (
                  <div key={i} className="group relative">
                    <Slot stack={{ id: r.out, n: r.n }} dim={!ok} onDown={() => ok && g.craftRecipe(r)} />
                    <span className="pointer-events-none absolute left-1/2 top-full z-50 mt-1 hidden w-max max-w-[240px] -translate-x-1/2 rounded-md border border-white/15 bg-slate-950/95 px-2 py-1 text-[11px] text-slate-200 shadow-lg group-hover:block">{tip}</span>
                  </div>
                );
              })
          : creative
              .filter((it) => !qq || norm(it.name).includes(qq))
              .map((it) => <Slot key={it.id} stack={{ id: it.id, n: 1 }} onDown={(_b, shift) => g.giveCreative(it.id, shift || _b === 2)} />)}
      </div>
      <p className="mt-2 text-[11px] leading-snug text-slate-400">
        {tab === "rec" ? "Clique numa receita iluminada para fabricar usando os itens do inventário. Ou monte a receita na grade." : "Clique: 1 item · Shift/direito: pilha cheia."}
      </p>
    </div>
  );
}

export function ContainerScreen() {
  const g = useGame();
  const ov = g.overlay;
  const size = ov === "table" ? 3 : 2;
  const oc = g.openCont;
  const title = ov === "inventory" ? "Inventário" : ov === "table" ? "Bancada de Trabalho" : ov === "furnace" ? "Fornalha" : "Baú";
  const out = g.craftOut ? { id: g.craftOut.recipe.out, n: g.craftOut.recipe.n } : null;
  const f = oc?.furnace;
  return (
    <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-black/55 backdrop-blur-[2px]">
      <Panel className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold tracking-wide text-white">{title}</h2>
          <button onMouseDown={(e) => e.preventDefault()} onClick={() => g.closeUI()} className="rounded-lg px-2 py-1 text-slate-400 hover:bg-white/10 hover:text-white">✕</button>
        </div>
        <div className="flex gap-6">
          <div>
            {/* top area */}
            <div className="mb-4 flex min-h-[110px] items-center justify-center rounded-xl bg-black/25 p-3">
              {(ov === "inventory" || ov === "table") && (
                <div className="flex items-center gap-4">
                  <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${size}, 44px)` }}>
                    {Array.from({ length: size * size }, (_, i) => (
                      <Slot key={i} stack={g.grid[i]} onDown={(b, sh) => g.clickGrid(i, b, sh)} />
                    ))}
                  </div>
                  <span className="text-2xl text-slate-400">➜</span>
                  <Slot stack={out} size={54} onDown={(_b, sh) => g.clickOutput(sh)} />
                </div>
              )}
              {ov === "furnace" && f && (
                <div className="flex items-center gap-4">
                  <div className="flex flex-col items-center gap-2">
                    <Slot stack={f.slots[0]} onDown={(b, sh) => g.clickCont(0, b, sh)} />
                    <div className="relative h-5 w-5 overflow-hidden text-lg">
                      <span className="absolute inset-0 opacity-25 grayscale">🔥</span>
                      <span className="absolute bottom-0 left-0 right-0 overflow-hidden" style={{ height: `${f.burnMax ? Math.max(0, f.burn / f.burnMax) * 100 : 0}%` }}>
                        <span className="absolute bottom-0 left-0 text-lg leading-5">🔥</span>
                      </span>
                    </div>
                    <Slot stack={f.slots[1]} onDown={(b, sh) => g.clickCont(1, b, sh)} />
                  </div>
                  <div className="h-3 w-16 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full bg-gradient-to-r from-amber-400 to-orange-500" style={{ width: `${(f.prog / SMELT_TIME) * 100}%` }} />
                  </div>
                  <Slot stack={f.slots[2]} size={54} onDown={(b, sh) => g.clickCont(2, b, sh)} />
                </div>
              )}
              {ov === "chest" && oc && (
                <div className="grid grid-cols-9 gap-1">
                  {oc.slots.map((s, i) => <Slot key={i} stack={s} onDown={(b, sh) => g.clickCont(i, b, sh)} />)}
                </div>
              )}
            </div>
            {/* player inventory */}
            <div className="grid grid-cols-9 gap-1">
              {Array.from({ length: 27 }, (_, i) => <Slot key={i} stack={g.inv[i + 9]} onDown={(b, sh) => g.clickInv(i + 9, b, sh)} />)}
            </div>
            <div className="my-2 h-px bg-white/10" />
            <div className="grid grid-cols-9 gap-1">
              {Array.from({ length: 9 }, (_, i) => <Slot key={i} stack={g.inv[i]} onDown={(b, sh) => g.clickInv(i, b, sh)} />)}
            </div>
            <div className="mt-3 flex items-center justify-between text-[11px] text-slate-400">
              <span>Esquerdo: pegar/soltar · Direito: metade/um · Shift: mover rápido</span>
              {g.p.creative && (
                <button onMouseDown={(e) => e.preventDefault()} onClick={() => g.trashCursor()} className="rounded-md border border-rose-400/30 px-2 py-0.5 text-rose-300 hover:bg-rose-500/20">🗑 Descartar item da mão</button>
              )}
            </div>
          </div>
          {(ov === "inventory" || ov === "table") && <RightPanel size={size} />}
        </div>
      </Panel>
      <CursorItem />
    </div>
  );
}
