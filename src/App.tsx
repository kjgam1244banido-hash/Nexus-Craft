import { useEffect, useRef, useState } from "react";
import { game } from "./game/game";
import { useGame } from "./ui/kit";
import { Hud } from "./ui/Hud";
import { ContainerScreen } from "./ui/Containers";
import { MenuRoot, LoadingScreen, PauseMenu, SettingsOverlay, HostPanel, ClaimsPanel, DeathScreen, HelpScreen } from "./ui/Menus";
import splashArt from "./assets/nexus-craft-nft.png";
import { MobileControls } from "./ui/MobileControls";
import { Capacitor } from "@capacitor/core";

function Overlays() {
  const g = useGame();
  switch (g.overlay) {
    case "pause": return <PauseMenu />;
    case "settings": return <SettingsOverlay />;
    case "host": return <HostPanel />;
    case "claims": return <ClaimsPanel />;
    case "dead": return <DeathScreen />;
    case "help": return <HelpScreen />;
    case "inventory": case "table": case "furnace": case "chest": return <ContainerScreen />;
    default: return null;
  }
}

export default function App() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState("");
  const [showIntro, setShowIntro] = useState(true);
  const [touchDevice, setTouchDevice] = useState(false);
  const isAndroidApp = Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  const g = useGame();

  useEffect(() => {
    try {
      if (!game.canvas) game.init(ref.current!);
      game.startBackdrop();
    } catch (e) {
      console.error(e);
      setError(String((e as Error)?.message ?? e));
    }
  }, []);

  useEffect(() => {
    if (!showIntro) return;
    const timer = window.setTimeout(() => setShowIntro(false), 3200);
    return () => window.clearTimeout(timer);
  }, [showIntro]);

  useEffect(() => {
    setTouchDevice(isAndroidApp || navigator.maxTouchPoints > 0 || window.matchMedia("(pointer: coarse)").matches);
    document.documentElement.classList.toggle("nexus-android", isAndroidApp);
    return () => document.documentElement.classList.remove("nexus-android");
  }, [isAndroidApp]);

  return (
    <div className={`nexus-app fixed inset-0 overflow-hidden bg-black text-slate-100 select-none${isAndroidApp ? " nexus-app-android" : ""}`}>
      <canvas ref={ref} className="absolute inset-0 block h-full w-full" />
      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950 p-8 text-center">
          <div>
            <div className="font-pixel text-2xl text-rose-300">WebGL indisponível</div>
            <p className="mt-4 max-w-md text-sm text-slate-400">Este jogo precisa de um navegador com WebGL2 habilitado e aceleração gráfica ativa.<br />{error}</p>
          </div>
        </div>
      )}
      {!error && g.mode === "menu" && <MenuRoot />}
      {!error && g.mode === "loading" && <LoadingScreen />}
      {!error && g.mode === "playing" && (
        <>
          <Hud />
          <Overlays />
          {touchDevice && g.overlay === "none" && <MobileControls />}
        </>
      )}
      {!error && showIntro && g.mode === "menu" && (
        <div className="nexus-intro absolute inset-0 z-50 flex items-center justify-center" style={{ backgroundImage: `linear-gradient(180deg, rgba(3,10,24,.18), rgba(2,8,20,.54)), url(${splashArt})` }} onClick={() => setShowIntro(false)}>
          <div className="nexus-intro-brand text-center">
            <div className="font-pixel text-[clamp(30px,8vw,76px)] font-black tracking-wider text-white">NEXUS</div>
            <div className="-mt-1 font-pixel text-[clamp(15px,3.5vw,30px)] font-black tracking-[.42em] text-amber-300">CRAFT</div>
            <div className="mx-auto mt-7 h-[3px] w-44 overflow-hidden bg-white/25"><div className="nexus-intro-progress h-full bg-cyan-300" /></div>
            <div className="mt-3 font-pixel text-[8px] text-white/80">UM NOVO MUNDO COMEÇA AQUI</div>
          </div>
          <div className="absolute bottom-5 font-pixel text-[7px] text-white/60">Clique para continuar</div>
        </div>
      )}
    </div>
  );
}
