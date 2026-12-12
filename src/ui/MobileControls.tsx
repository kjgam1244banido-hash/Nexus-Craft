import { useRef, useState, type PointerEvent } from "react";
import { useGame } from "./kit";

export function MobileControls() {
  const g = useGame();
  const look = useRef(new Map<number, { x: number; y: number }>());
  const stickPointer = useRef<number | null>(null);
  const [stick, setStick] = useState({ x: 0, y: 0 });

  const lookStart = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse") return;
    e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
    look.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const lookMove = (e: PointerEvent<HTMLDivElement>) => {
    const last = look.current.get(e.pointerId);
    if (!last) return;
    e.preventDefault();
    g.touchLook(e.clientX - last.x, e.clientY - last.y);
    look.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const lookEnd = (e: PointerEvent<HTMLDivElement>) => { look.current.delete(e.pointerId); };

  const updateStick = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const radius = Math.min(rect.width, rect.height) * 0.35;
    const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
    let x = (e.clientX - cx) / radius, y = (e.clientY - cy) / radius;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    setStick({ x, y }); g.touchMove(x, y);
  };
  const stickStart = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId);
    stickPointer.current = e.pointerId; updateStick(e);
  };
  const stickMove = (e: PointerEvent<HTMLDivElement>) => { if (stickPointer.current === e.pointerId) { e.preventDefault(); updateStick(e); } };
  const stickEnd = (e: PointerEvent<HTMLDivElement>) => {
    if (stickPointer.current !== e.pointerId) return;
    stickPointer.current = null; setStick({ x: 0, y: 0 }); g.touchMove(0, 0);
  };

  const holdButton = (label: string, className: string, down: () => void, up: () => void, title: string) => (
    <button type="button" title={title} aria-label={title} className={`nexus-mobile-button ${className}`}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); down(); }}
      onPointerUp={(e) => { e.preventDefault(); e.stopPropagation(); up(); }}
      onPointerCancel={up} onContextMenu={(e) => e.preventDefault()}>{label}</button>
  );
  const tapButton = (label: string, className: string, action: () => void, title: string) => (
    <button type="button" title={title} aria-label={title} className={`nexus-mobile-button ${className}`}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); action(); }}
      onContextMenu={(e) => e.preventDefault()}>{label}</button>
  );

  return (
    <div className="nexus-mobile-controls absolute inset-0 z-20 select-none" onContextMenu={(e) => e.preventDefault()}>
      <div className="nexus-look-zone" aria-label="Arraste para olhar" onPointerDown={lookStart} onPointerMove={lookMove} onPointerUp={lookEnd} onPointerCancel={lookEnd} />
      <div className="nexus-mobile-stick" onPointerDown={stickStart} onPointerMove={stickMove} onPointerUp={stickEnd} onPointerCancel={stickEnd}>
        <span className="nexus-mobile-stick-knob" style={{ transform: `translate(${stick.x * 35}px, ${stick.y * 35}px)` }} />
      </div>
      {tapButton("Ⅱ", "nexus-mobile-pause", () => g.touchMenu("pause"), "Pausar")}
      {tapButton("▣", "nexus-mobile-inventory", () => g.touchMenu("inventory"), "Inventário")}
      {tapButton("‹", "nexus-mobile-prev", () => g.touchMenu("previous"), "Slot anterior")}
      {tapButton("›", "nexus-mobile-next", () => g.touchMenu("next"), "Próximo slot")}
      {holdButton("⬆", "nexus-mobile-jump", () => g.touchKey("Space", true), () => g.touchKey("Space", false), "Pular / nadar")}
      {holdButton("⚔", "nexus-mobile-break", () => g.touchBreak(true), () => g.touchBreak(false), "Quebrar / atacar")}
      {holdButton("▧", "nexus-mobile-place", () => g.touchPlace(true), () => g.touchPlace(false), "Colocar / usar")}
      {holdButton("⬇", "nexus-mobile-sneak", () => g.touchKey("ShiftLeft", true), () => g.touchKey("ShiftLeft", false), "Agachar")}
    </div>
  );
}
