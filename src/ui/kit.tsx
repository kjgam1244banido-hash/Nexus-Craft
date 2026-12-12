import { useSyncExternalStore, type ReactNode } from "react";
import { game } from "../game/game";
import { sfx } from "../game/audio";
import { cn } from "../utils/cn";

export function useGame() {
  useSyncExternalStore(game.subscribe, game.getVersion);
  return game;
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("nexus-panel rounded-none border border-white/25 bg-slate-950/55 shadow-2xl shadow-black/50 backdrop-blur-[3px]", className)}>{children}</div>
  );
}

type Variant = "primary" | "default" | "danger" | "ghost";
export function Btn({
  children, onClick, variant = "default", className, disabled, small, type = "button",
}: {
  children: ReactNode; onClick?: () => void; variant?: Variant; className?: string; disabled?: boolean; small?: boolean; type?: "button" | "submit";
}) {
  const base = "nexus-control relative select-none rounded-none font-semibold tracking-wide transition active:scale-[0.99] disabled:opacity-40 disabled:pointer-events-none outline-none focus-visible:ring-2 focus-visible:ring-amber-200/70";
  const v: Record<Variant, string> = {
    primary: "bg-gradient-to-b from-stone-200/80 to-stone-500/80 text-white border border-white/30 shadow-[inset_0_1px_rgba(255,255,255,.3),0_3px_0_rgba(0,0,0,.4)] hover:from-stone-100/90 hover:to-stone-400/90",
    default: "bg-gradient-to-b from-stone-300/30 to-stone-500/35 text-slate-100 border border-white/20 shadow-[inset_0_1px_rgba(255,255,255,.16),0_2px_0_rgba(0,0,0,.3)] hover:from-stone-200/45 hover:to-stone-400/50 hover:border-white/35",
    danger: "bg-rose-950/45 text-rose-100 border border-rose-200/30 hover:bg-rose-900/60",
    ghost: "text-slate-100 hover:text-white hover:bg-white/15",
  };
  return (
    <button
      type={type}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => { sfx.play("click"); onClick?.(); }}
      className={cn(base, v[variant], small ? "px-3 py-1.5 text-sm" : "px-5 py-3 text-base", className)}
    >
      {children}
    </button>
  );
}

export function Slider({
  label, value, min, max, step = 1, onChange, format,
}: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  return (
    <label className="block">
      <div className="mb-1 flex justify-between text-sm text-slate-300">
        <span>{label}</span>
        <span className="font-mono text-emerald-300">{format ? format(value) : value}</span>
      </div>
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="h-2 w-full cursor-pointer appearance-none rounded-full bg-white/10 accent-emerald-400"
      />
    </label>
  );
}

export function Toggle({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => { sfx.play("click"); onChange(!value); }}
      className="flex w-full items-center justify-between rounded-xl border border-white/8 bg-white/5 px-4 py-2.5 text-left transition hover:bg-white/10"
    >
      <span>
        <span className="block text-sm text-slate-100">{label}</span>
        {hint && <span className="block text-xs text-slate-400">{hint}</span>}
      </span>
      <span className={cn("relative h-6 w-11 shrink-0 rounded-full transition", value ? "bg-emerald-500" : "bg-white/15")}>
        <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", value ? "left-[22px]" : "left-0.5")} />
      </span>
    </button>
  );
}

export function Segmented<T extends string | number>({
  options, value, onChange, className,
}: { options: { value: T; label: string; hint?: string }[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={cn("grid gap-1 rounded-xl bg-black/30 p-1", className)} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => { sfx.play("click"); onChange(o.value); }}
          className={cn("rounded-lg px-3 py-2 text-sm font-medium transition", o.value === value ? "bg-emerald-500 text-emerald-950 shadow" : "text-slate-300 hover:bg-white/10")}
        >
          {o.label}
          {o.hint && <span className="block text-[10px] font-normal opacity-70">{o.hint}</span>}
        </button>
      ))}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-md border border-white/20 bg-white/10 px-1.5 py-0.5 font-mono text-xs text-slate-100">{children}</kbd>;
}
