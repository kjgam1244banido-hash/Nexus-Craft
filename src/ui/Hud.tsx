import { useEffect, useRef, useState } from "react";
import { useGame } from "./kit";
import { ItemIcon } from "./icons";
import { itemDef } from "../game/blocks";
import { BIOME_NAMES } from "../game/terrain";
import { cn } from "../utils/cn";

const HEART = [".XX.XX.", "XXXXXXX", "XXXXXXX", "XXXXXXX", ".XXXXX.", "..XXX..", "...X..."];
function Heart({ fill }: { fill: 0 | 1 | 2 }) {
  return (
    <svg width="20" height="20" viewBox="0 0 7 7" shapeRendering="crispEdges" style={{ filter: "drop-shadow(0 1px 0 rgba(0,0,0,.8))" }}>
      {HEART.map((row, y) =>
        [...row].map((c, x) => {
          if (c !== "X") return null;
          const full = fill === 2 || (fill === 1 && x < 3.5);
          const col = full ? (y === 1 && x < 3 ? "#ff8b8b" : "#e23b3b") : "#3a1d24";
          return <rect key={`${x}${y}`} x={x} y={y} width="1" height="1" fill={col} />;
        }),
      )}
    </svg>
  );
}
const MEAT = ["...XXX..", "..XXXXX.", "..XXXXX.", "..XXXXX.", "...XXX..", "..XX....", ".BB.....", "BB......"];
function Drum({ fill }: { fill: 0 | 1 | 2 }) {
  return (
    <svg width="20" height="20" viewBox="0 0 8 8" shapeRendering="crispEdges" style={{ filter: "drop-shadow(0 1px 0 rgba(0,0,0,.8))" }}>
      {MEAT.map((row, y) =>
        [...row].map((c, x) => {
          if (c === ".") return null;
          const on = fill === 2 || (fill === 1 && x < 4);
          const col = c === "B" ? (on ? "#f1e9d0" : "#3d3a2e") : on ? "#c9722a" : "#3b2a1c";
          return <rect key={`${x}${y}`} x={x} y={y} width="1" height="1" fill={col} />;
        }),
      )}
    </svg>
  );
}

function Bars() {
  const g = useGame();
  const p = g.p;
  if (p.creative) return null;
  const hearts = [];
  for (let i = 0; i < 10; i++) {
    const v = p.hp - i * 2;
    hearts.push(<Heart key={i} fill={v >= 2 ? 2 : v >= 1 ? 1 : 0} />);
  }
  const food = [];
  for (let i = 9; i >= 0; i--) {
    const v = p.food - i * 2;
    food.push(<Drum key={i} fill={v >= 2 ? 2 : v >= 1 ? 1 : 0} />);
  }
  const bubbles = p.air < 15 ? Math.ceil(p.air / 1.5) : 0;
  return (
    <div className="mb-1.5 flex w-[420px] flex-col gap-1">
      <div className="flex items-end justify-between">
        <div className={cn("flex gap-px", p.hp <= 6 && "animate-pulse")}>{hearts}</div>
        <div className="flex gap-px">{food}</div>
      </div>
      {bubbles > 0 && (
        <div className="flex justify-end gap-0.5">
          {Array.from({ length: 10 }, (_, i) => (
            <span key={i} className={cn("h-3.5 w-3.5 rounded-full border border-sky-200/80", i < bubbles ? "bg-sky-300/70" : "bg-transparent opacity-0")} />
          ))}
        </div>
      )}
    </div>
  );
}

export function Hotbar() {
  const g = useGame();
  return (
    <div className="nexus-hotbar flex gap-1 rounded-xl border border-white/10 bg-black/50 p-1 shadow-xl backdrop-blur-md">
      {Array.from({ length: 9 }, (_, i) => {
        const s = g.inv[i];
        const d = s ? itemDef(s.id) : null;
        const dur = s && d?.tool ? 1 - (s.d ?? 0) / d.tool.dur : 1;
        return (
          <div key={i} className={cn("relative flex h-[46px] w-[46px] items-center justify-center rounded-lg border-2 bg-white/5 transition", g.sel === i ? "scale-110 border-white bg-white/20 shadow-[0_0_14px_rgba(255,255,255,.35)]" : "border-white/15")}>
            <span className="absolute left-1 top-0.5 text-[9px] text-white/40">{i + 1}</span>
            {s && <ItemIcon id={s.id} size={34} />}
            {s && s.n > 1 && <span className="absolute bottom-0 right-1 text-xs font-bold text-white [text-shadow:1px_1px_0_#000]">{s.n}</span>}
            {s && d?.tool && (s.d ?? 0) > 0 && (
              <span className="absolute bottom-0.5 left-1 right-1 h-[3px] overflow-hidden rounded bg-black/60">
                <span className="block h-full" style={{ width: `${dur * 100}%`, background: dur > 0.5 ? "#4ade80" : dur > 0.25 ? "#facc15" : "#f87171" }} />
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ChatBox() {
  const g = useGame();
  const [text, setText] = useState("");
  const open = g.overlay === "chat";
  useEffect(() => {
    if (open) setText(g.chatPrefill);
  }, [open, g]);
  const now = performance.now();
  const lines = open ? g.chat.slice(-14) : g.chat.filter((l) => now - l.t < 9000).slice(-7);
  return (
    <div className="pointer-events-none absolute bottom-28 left-3 w-[min(520px,60vw)]">
      <div className={cn("space-y-0.5 rounded-lg p-2 text-sm", open ? "bg-black/55" : "")}>
        {lines.map((l, i) => (
          <div key={i} className="rounded bg-black/35 px-2 py-0.5 text-white [text-shadow:1px_1px_0_#000]">
            {l.sys ? <span className="text-amber-300">{l.text}</span> : (<><span className="font-semibold text-emerald-300">&lt;{l.from}&gt;</span> {l.text}</>)}
          </div>
        ))}
      </div>
      {open && (
        <form
          className="pointer-events-auto mt-1"
          onSubmit={(e) => {
            e.preventDefault();
            g.sendChat(text);
            setText("");
            g.setOverlay("none");
          }}
        >
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={200}
            placeholder="Mensagem ou /comando (/help)"
            className="w-full rounded-lg border border-white/20 bg-black/70 px-3 py-2 text-white outline-none placeholder:text-white/40 focus:border-emerald-400"
          />
        </form>
      )}
    </div>
  );
}

function Minimap() {
  const g = useGame();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    const cv = g.minimapCanvas;
    if (el && cv && !el.contains(cv)) {
      cv.style.width = "100%";
      cv.style.height = "100%";
      cv.style.imageRendering = "pixelated";
      el.appendChild(cv);
    }
  }, [g]);
  if (!g.settings.minimap) return null;
  const hh = Math.floor((g.time * 24 + 6) % 24), mm = Math.floor((((g.time * 24 + 6) % 24) % 1) * 60);
  const c = g.world ? g.world.terrain.col(Math.floor(g.p.x), Math.floor(g.p.z)) : null;
  const wx = { clear: "☀️", rain: "🌧️", storm: "⛈️" }[g.weather.kind];
  return (
    <div className="nexus-minimap absolute right-3 top-3 w-[148px]">
      <div ref={ref} className="h-[148px] w-[148px] overflow-hidden rounded-2xl border-2 border-white/25 bg-black/60 shadow-xl" />
      <div className="mt-1 flex items-center justify-between rounded-lg bg-black/50 px-2 py-1 text-xs text-white">
        <span>{g.time > 0.0 && g.sky.env.day > 0.3 ? "🌞" : "🌙"} {String(hh).padStart(2, "0")}:{String(mm).padStart(2, "0")}</span>
        <span>{wx}</span>
        <span className="max-w-[60px] truncate">{c ? BIOME_NAMES[c.biome] : ""}</span>
      </div>
    </div>
  );
}

export function Hud() {
  const g = useGame();
  const now = performance.now();
  const showName = now - g.selChangedAt < 2000 && g.heldName();
  const toast = now - g.toast.t < 2800 ? g.toast.text : "";
  const players = g.peers.size + (g.net.role !== "none" ? 1 : 0);
  return (
    <div className="pointer-events-none absolute inset-0">
      {/* damage / water overlays */}
      <div className="absolute inset-0" style={{ opacity: g.damageFlash * 0.7, background: "radial-gradient(ellipse at center, rgba(180,0,0,0) 35%, rgba(200,0,0,.85) 100%)" }} />
      {g.underwater && <div className="absolute inset-0 bg-sky-500/25" />}
      {g.p.inLava && <div className="absolute inset-0 bg-orange-500/50" />}
      {/* crosshair */}
      {g.overlay === "none" && (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 mix-blend-difference">
          <div className="h-[2px] w-5 bg-white" />
          <div className="absolute left-1/2 top-1/2 h-5 w-[2px] -translate-x-1/2 -translate-y-1/2 bg-white" />
          {g.eatT > 0.05 && <div className="absolute left-1/2 top-4 h-1 w-10 -translate-x-1/2 overflow-hidden rounded bg-white/30"><div className="h-full bg-white" style={{ width: `${(g.eatT / 1.3) * 100}%` }} /></div>}
        </div>
      )}
      {/* toasts */}
      {toast && <div className="absolute left-1/2 top-6 -translate-x-1/2 rounded-xl border border-white/15 bg-black/70 px-5 py-2 text-white shadow-lg backdrop-blur">{toast}</div>}
      {g.net.role !== "none" && (
        <div className="absolute left-1/2 top-16 -translate-x-1/2 rounded-full border border-sky-400/30 bg-sky-950/70 px-4 py-1 text-xs text-sky-100">
          🌐 Sala <b className="font-mono tracking-widest">{g.roomCode}</b> · {players} jogador{players === 1 ? "" : "es"} · {g.net.role === "host" ? "anfitrião" : "convidado"}
        </div>
      )}
      {g.mode === "playing" && g.overlay === "none" && (
        <button type="button" onClick={() => g.pickSkin()} className="nexus-skin-import pointer-events-auto absolute right-3 bottom-3 rounded-lg border border-white/20 bg-black/55 px-3 py-1.5 text-xs text-white shadow-lg backdrop-blur hover:bg-black/75" title="Importar skin de imagem para o boneco quadrado">
          Importar skin · K
        </button>
      )}
      <Minimap />
      {g.showDebug && (
        <pre className="absolute left-3 top-3 rounded-lg bg-black/60 p-3 font-mono text-[11px] leading-4 text-white">{`FPS ${g.debug.fps}\n${g.debug.text}`}</pre>
      )}
      {!g.showDebug && g.settings.showFps && <div className="absolute left-3 top-3 rounded bg-black/60 px-2 py-1 font-mono text-xs text-white">{g.debug.fps} FPS</div>}
      <ChatBox />
      {/* bottom bars */}
      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 flex-col items-center">
        {showName && <div className="mb-2 rounded-md bg-black/55 px-3 py-0.5 text-sm text-white">{g.heldName()}</div>}
        <Bars />
        <Hotbar />
      </div>
    </div>
  );
}
