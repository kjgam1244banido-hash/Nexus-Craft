import { useState } from "react";
import { useGame, Panel, Btn, Slider, Toggle, Segmented, Kbd } from "./kit";
import type { WorldType } from "../game/terrain";
import type { GameMode } from "../game/storage";
import type { TransportKind } from "../game/net";
import { loadMods, saveMods, parseModManifest, MOD_TEMPLATE, type NexusMod } from "../game/mods";
import { cn } from "../utils/cn";
import menuArt from "../assets/nexus-craft-display.svg";

// ------------------------------------------------------------------ settings
export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const g = useGame();
  const s = g.settings;
  const [tab, setTab] = useState<"gfx" | "ctl" | "aud" | "game">("gfx");
  return (
    <Panel className="w-[min(640px,94vw)] p-6">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-bold text-white">⚙️ Configurações</h2>
        <Btn small variant="ghost" onClick={onClose}>✕ Fechar</Btn>
      </div>
      <Segmented
        className="mb-5"
        value={tab}
        onChange={setTab}
        options={[
          { value: "gfx", label: "Gráficos" },
          { value: "ctl", label: "Controles" },
          { value: "aud", label: "Áudio" },
          { value: "game", label: "Jogo" },
        ]}
      />
      <div className="max-h-[52vh] space-y-3 overflow-y-auto pr-2">
        {tab === "gfx" && (
          <>
            <Slider label="Distância de renderização" value={s.renderDistance} min={2} max={14} onChange={(v) => g.setSetting("renderDistance", v)} format={(v) => `${v} chunks (${v * 16} blocos)`} />
            <div>
              <div className="mb-1 text-sm text-slate-300">Sombras dinâmicas (mapa de sombras do sol)</div>
              <Segmented value={s.shadows} onChange={(v) => g.setSetting("shadows", v as 0 | 1 | 2)} options={[{ value: 0, label: "Desligado" }, { value: 1, label: "Médio", hint: "1024px" }, { value: 2, label: "Alto", hint: "2048px" }]} />
            </div>
            <Slider label="Campo de visão" value={s.fov} min={50} max={110} onChange={(v) => g.setSetting("fov", v)} format={(v) => `${v}°`} />
            <Slider label="Escala de resolução" value={s.resolution} min={0.5} max={1} step={0.05} onChange={(v) => g.setSetting("resolution", v)} format={(v) => `${Math.round(v * 100)}%`} />
            <Slider label="Brilho" value={s.brightness} min={0.7} max={1.6} step={0.05} onChange={(v) => g.setSetting("brightness", v)} format={(v) => `${Math.round(v * 100)}%`} />
            <Toggle label="Nuvens" value={s.clouds} onChange={(v) => g.setSetting("clouds", v)} />
            <Toggle label="Partículas" value={s.particles} onChange={(v) => g.setSetting("particles", v)} />
            <Toggle label="Balanço da câmera" value={s.bobbing} onChange={(v) => g.setSetting("bobbing", v)} />
            <Toggle label="Minimapa" hint="Tecla M" value={s.minimap} onChange={(v) => g.setSetting("minimap", v)} />
            <Toggle label="Mostrar FPS" hint="F3 abre o painel de depuração completo" value={s.showFps} onChange={(v) => g.setSetting("showFps", v)} />
          </>
        )}
        {tab === "ctl" && (
          <>
            <Slider label="Sensibilidade do mouse" value={s.sensitivity} min={0.3} max={2.5} step={0.05} onChange={(v) => g.setSetting("sensitivity", v)} format={(v) => v.toFixed(2) + "×"} />
            <Toggle label="Inverter eixo Y" value={s.invertY} onChange={(v) => g.setSetting("invertY", v)} />
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-xl bg-white/5 p-4 text-sm text-slate-300">
              <span><Kbd>W A S D</Kbd> mover</span><span><Kbd>Espaço</Kbd> pular / nadar</span>
              <span><Kbd>Shift</Kbd> agachar</span><span><Kbd>Ctrl</Kbd>/<Kbd>R</Kbd>/<Kbd>W</Kbd>×2 correr</span>
              <span><Kbd>Clique esq.</Kbd> minerar/atacar</span><span><Kbd>Clique dir.</Kbd> colocar/usar/comer</span>
              <span><Kbd>1-9</Kbd>/roda hotbar</span><span><Kbd>E</Kbd> inventário</span>
              <span><Kbd>Q</Kbd> soltar item</span><span><Kbd>T</Kbd> chat · <Kbd>/</Kbd> comando</span>
              <span><Kbd>F</Kbd> voar (criativo)</span><span><Kbd>M</Kbd> minimapa · <Kbd>F3</Kbd> debug</span>
            </div>
          </>
        )}
        {tab === "aud" && <Slider label="Volume geral" value={s.volume} min={0} max={1} step={0.05} onChange={(v) => g.setSetting("volume", v)} format={(v) => `${Math.round(v * 100)}%`} />}
        {tab === "game" && (
          <label className="block">
            <div className="mb-1 text-sm text-slate-300">Nome do jogador (usado no multiplayer e nas proteções)</div>
            <input
              value={s.playerName}
              maxLength={16}
              onChange={(e) => g.setSetting("playerName", e.target.value.replace(/[^\p{L}\p{N}_-]/gu, ""))}
              className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-white outline-none focus:border-emerald-400"
            />
          </label>
        )}
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------------ main menu
type MenuScreen = "main" | "worlds" | "create" | "multi" | "settings" | "mods";

function ModsScreen({ onBack }: { onBack: () => void }) {
  const [mods, setMods] = useState<NexusMod[]>(loadMods);
  const [message, setMessage] = useState("");
  const inputId = "nexus-mod-file";

  const update = (next: NexusMod[]) => { setMods(next); saveMods(next); };
  const importMod = async (file?: File) => {
    if (!file) return;
    try {
      if (file.size > 1024 * 1024) throw new Error("O arquivo é grande demais (máximo 1 MB).");
      const mod = parseModManifest(JSON.parse(await file.text()));
      const exists = mods.some((m) => m.id === mod.id);
      update(exists ? mods.map((m) => m.id === mod.id ? mod : m) : [...mods, mod]);
      setMessage(exists ? `“${mod.name}” foi atualizado.` : `“${mod.name}” foi adicionado.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível ler esse arquivo.");
    }
  };
  const downloadTemplate = () => {
    const blob = new Blob([JSON.stringify(MOD_TEMPLATE, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = "modelo-mod-nexus.json"; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Panel className="w-[min(680px,94vw)] p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div><h2 className="text-xl font-bold text-white">🧩 Mods do Nexus Craft</h2><p className="mt-1 text-sm text-slate-300">Gerencie os complementos feitos para este jogo.</p></div>
        <Btn small variant="ghost" onClick={onBack}>← Voltar</Btn>
      </div>
      <div className="mb-4 rounded-lg border border-amber-200/20 bg-amber-950/25 p-3 text-sm leading-relaxed text-amber-100/90">
        Este gerenciador aceita manifestos <code>.json</code> do formato Nexus. Mods Java <code>.jar</code> (Forge/Fabric) e shaders do OptiFine/Iris não são compatíveis. Por enquanto, importar e ativar registra o complemento; os blocos, itens e efeitos de cada mod precisam ser implementados no jogo.
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <input id={inputId} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { void importMod(e.target.files?.[0]); e.currentTarget.value = ""; }} />
        <Btn variant="primary" onClick={() => document.getElementById(inputId)?.click()}>＋ Importar mod JSON</Btn>
        <Btn onClick={downloadTemplate}>Baixar modelo</Btn>
      </div>
      {message && <div role="status" className="mb-3 text-sm text-amber-200">{message}</div>}
      <div className="max-h-[38vh] space-y-2 overflow-y-auto pr-1">
        {mods.length === 0 ? <div className="rounded-lg border border-dashed border-white/20 p-7 text-center text-slate-300">Nenhum mod adicionado ainda.<div className="mt-1 text-sm text-slate-400">Baixe o modelo, preencha os dados e importe o arquivo JSON.</div></div> : mods.map((mod) => (
          <div key={mod.id} className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/5 p-3">
            <div className="min-w-0 flex-1"><div className="font-semibold text-white">{mod.name} <span className="text-xs font-normal text-slate-400">v{mod.version}</span></div><div className="text-xs text-slate-400">{mod.description}</div><div className="mt-1 text-[11px] text-slate-500">por {mod.author} · {mod.id}</div></div>
            <button type="button" aria-label={`${mod.enabled ? "Desativar" : "Ativar"} ${mod.name}`} aria-pressed={mod.enabled} onClick={() => update(mods.map((m) => m.id === mod.id ? { ...m, enabled: !m.enabled } : m))} className={`shrink-0 rounded border px-3 py-1.5 text-sm ${mod.enabled ? "border-emerald-300/40 bg-emerald-700/50 text-emerald-100" : "border-white/20 bg-black/20 text-slate-300"}`}>{mod.enabled ? "Ativado" : "Desativado"}</button>
            <button type="button" aria-label={`Remover ${mod.name}`} onClick={() => update(mods.filter((m) => m.id !== mod.id))} className="shrink-0 px-2 py-1 text-slate-400 hover:text-rose-300">✕</button>
          </div>
        ))}
      </div>
    </Panel>
  );
}

const TERRAINS: { value: WorldType; label: string; desc: string }[] = [
  { value: "normal", label: "Normal", desc: "Continentes, oceanos, montanhas e cavernas" },
  { value: "mountains", label: "Alpino", desc: "Picos altíssimos e vales profundos" },
  { value: "islands", label: "Arquipélago", desc: "Ilhas espalhadas por um oceano imenso" },
  { value: "flat", label: "Plano", desc: "Superfície plana — ideal para construir" },
  { value: "nexus", label: "Nexus", desc: "Planície branca infinita, coberta de símbolos Nexus" },
];

function Title() {
  return (
    <div className="nexus-title mb-10 text-center">
      <div className="nexus-logo font-pixel text-[clamp(34px,7.7vw,76px)] leading-tight tracking-wide">
        <span className="nexus-name">NEXUS</span>
        <span className="nexus-craft">CRAFT</span>
      </div>
      <p className="nexus-splash font-pixel text-[9px] sm:text-[11px]">BLOCOS, AVENTURAS E DESCOBERTAS!</p>
    </div>
  );
}

export function MenuRoot() {
  const g = useGame();
  const [screen, setScreen] = useState<MenuScreen>("main");
  return (
    <div className="nexus-main-menu absolute inset-0 flex items-center justify-center p-4 sm:p-8" style={{ backgroundImage: `linear-gradient(180deg, rgba(10,12,35,.24), rgba(5,9,22,.57)), url(${menuArt})` }}>
      {screen === "main" && (
        <div className="nexus-menu-layout w-full max-w-[610px]">
          <Title />
          <div className="mx-auto flex w-full max-w-[356px] flex-col gap-[7px]">
            <Btn className="nexus-menu-button" onClick={() => { void g.refreshWorlds(); setScreen("worlds"); }}>Jogar</Btn>
            <Btn className="nexus-menu-button" onClick={() => setScreen("multi")}>Multiplayer</Btn>
            <Btn className="nexus-menu-button" onClick={() => setScreen("create")}>Criar novo mundo</Btn>
            <Btn className="nexus-menu-button" onClick={() => setScreen("mods")}>Mods</Btn>
            <div className="mt-5 grid grid-cols-2 gap-[9px]">
              <Btn className="nexus-menu-button nexus-menu-small" onClick={() => setScreen("settings")}>Opções...</Btn>
              <Btn className="nexus-menu-button nexus-menu-small" onClick={() => window.close()}>Sair do jogo</Btn>
            </div>
          </div>
          <div className="nexus-corner nexus-version">Nexus Craft · Edição independente</div>
          <div className="nexus-corner nexus-copyright">Mundos, blocos e aventuras</div>
        </div>
      )}
      {screen === "worlds" && <WorldsScreen onBack={() => setScreen("main")} onCreate={() => setScreen("create")} />}
      {screen === "create" && <CreateScreen onBack={() => setScreen("main")} />}
      {screen === "multi" && <MultiScreen onBack={() => setScreen("main")} />}
      {screen === "settings" && <SettingsPanel onClose={() => setScreen("main")} />}
      {screen === "mods" && <ModsScreen onBack={() => setScreen("main")} />}
    </div>
  );
}

function WorldsScreen({ onBack, onCreate }: { onBack: () => void; onCreate: () => void }) {
  const g = useGame();
  const [confirm, setConfirm] = useState<string | null>(null);
  return (
    <Panel className="w-[min(680px,94vw)] p-6">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-bold text-white">Seus mundos</h2>
        <Btn small variant="ghost" onClick={onBack}>← Voltar</Btn>
      </div>
      <div className="max-h-[56vh] space-y-2 overflow-y-auto pr-1">
        {g.worlds.length === 0 && (
          <div className="rounded-xl border border-dashed border-white/15 p-8 text-center text-slate-300">
            Nenhum mundo salvo ainda.
            <div className="mt-4"><Btn variant="primary" onClick={onCreate}>Criar meu primeiro mundo</Btn></div>
          </div>
        )}
        {g.worlds.map((w) => (
          <div key={w.id} className="flex items-center gap-4 rounded-xl border border-white/10 bg-white/5 p-4 transition hover:bg-white/10">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 text-2xl">{w.type === "flat" ? "🟩" : w.type === "islands" ? "🏝️" : w.type === "mountains" ? "🏔️" : "🌍"}</div>
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold text-white">{w.name}</div>
              <div className="text-xs text-slate-400">
                {w.mode === "creative" ? "Criativo" : "Sobrevivência"} · {["Pacífico", "Normal", "Difícil"][w.difficulty]} · semente {w.seedText} · {new Date(w.played).toLocaleDateString("pt-BR")}
              </div>
            </div>
            {confirm === w.id ? (
              <div className="flex gap-2">
                <Btn small variant="danger" onClick={() => { void g.removeWorld(w.id); setConfirm(null); }}>Apagar</Btn>
                <Btn small variant="ghost" onClick={() => setConfirm(null)}>Não</Btn>
              </div>
            ) : (
              <div className="flex gap-2">
                <Btn small variant="primary" onClick={() => { g.requestLock(); void g.playWorld(w); }}>Jogar</Btn>
                <Btn small variant="ghost" onClick={() => setConfirm(w.id)}>🗑</Btn>
              </div>
            )}
          </div>
        ))}
      </div>
    </Panel>
  );
}

function CreateScreen({ onBack }: { onBack: () => void }) {
  const g = useGame();
  const [name, setName] = useState("Meu Mundo");
  const [seed, setSeed] = useState("");
  const [type, setType] = useState<WorldType>("normal");
  const [mode, setMode] = useState<GameMode>("survival");
  const [diff, setDiff] = useState(1);
  const [structures, setStructures] = useState(true);
  return (
    <Panel className="w-[min(680px,94vw)] p-6">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-bold text-white">Criar novo mundo</h2>
        <Btn small variant="ghost" onClick={onBack}>← Voltar</Btn>
      </div>
      <div className="max-h-[58vh] space-y-4 overflow-y-auto pr-2">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm text-slate-300">Nome do mundo
            <input value={name} maxLength={28} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-white outline-none focus:border-emerald-400" />
          </label>
          <label className="block text-sm text-slate-300">Semente (opcional)
            <input value={seed} placeholder="aleatória" onChange={(e) => setSeed(e.target.value)} className="mt-1 w-full rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-white outline-none placeholder:text-white/30 focus:border-emerald-400" />
          </label>
        </div>
        <div>
          <div className="mb-1 text-sm text-slate-300">Tipo de terreno</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {TERRAINS.map((t) => (
              <button key={t.value} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setType(t.value)}
                className={cn("rounded-xl border p-3 text-left transition", type === t.value ? "border-emerald-400 bg-emerald-500/15" : "border-white/10 bg-white/5 hover:bg-white/10")}>
                <div className="font-semibold text-white">{t.label}</div>
                <div className="text-xs text-slate-400">{t.desc}</div>
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <div className="mb-1 text-sm text-slate-300">Modo de jogo</div>
            <Segmented value={mode} onChange={setMode} options={[{ value: "survival", label: "Sobrevivência" }, { value: "creative", label: "Criativo" }]} />
          </div>
          <div>
            <div className="mb-1 text-sm text-slate-300">Dificuldade</div>
            <Segmented value={diff} onChange={setDiff} options={[{ value: 0, label: "Pacífico" }, { value: 1, label: "Normal" }, { value: 2, label: "Difícil" }]} />
          </div>
        </div>
        <Toggle label="Gerar estruturas" hint="Vilas, masmorras, pirâmides e cofres secretos" value={structures} onChange={setStructures} />
      </div>
      <div className="mt-5 flex justify-end">
        <Btn variant="primary" className="px-8" onClick={() => { g.requestLock(); void g.createWorld({ name, seedText: seed, type, mode, difficulty: diff, structures }); }}>Criar e jogar</Btn>
      </div>
    </Panel>
  );
}

function MultiScreen({ onBack }: { onBack: () => void }) {
  const g = useGame();
  const [code, setCode] = useState("");
  const [transport, setTransport] = useState<TransportKind>("peer");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const join = async () => {
    setBusy(true);
    setErr("");
    g.requestLock();
    try { await g.joinRoom(code, transport); } catch (e) { setErr((e as Error).message || "Falha ao conectar."); }
    setBusy(false);
  };
  return (
    <Panel className="w-[min(620px,94vw)] p-6">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-bold text-white">🌐 Multiplayer</h2>
        <Btn small variant="ghost" onClick={onBack}>← Voltar</Btn>
      </div>
      <div className="space-y-4">
        <label className="block text-sm text-slate-300">Seu nome
          <input value={g.settings.playerName} maxLength={16} onChange={(e) => g.setSetting("playerName", e.target.value.replace(/[^\p{L}\p{N}_-]/gu, ""))}
            className="mt-1 w-full rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-white outline-none focus:border-emerald-400" />
        </label>
        <div>
          <div className="mb-1 text-sm text-slate-300">Conexão</div>
          <Segmented value={transport} onChange={setTransport} options={[{ value: "peer", label: "Online (WebRTC)", hint: "entre computadores" }, { value: "local", label: "Mesmo navegador", hint: "outras abas" }]} />
        </div>
        <label className="block text-sm text-slate-300">Código da sala
          <input value={code} maxLength={6} placeholder="ABC123" onChange={(e) => setCode(e.target.value.toUpperCase())}
            className="mt-1 w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3 text-center font-mono text-2xl tracking-[0.4em] text-white outline-none placeholder:text-white/20 focus:border-emerald-400" />
        </label>
        {err && <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-200">{err}</div>}
        <Btn variant="primary" className="w-full" disabled={busy || code.length < 4} onClick={() => void join()}>{busy ? "Conectando…" : "Entrar na sala"}</Btn>
        <p className="rounded-xl bg-white/5 p-3 text-xs leading-relaxed text-slate-400">
          Para <b className="text-slate-200">hospedar</b>: abra um mundo, pressione <Kbd>Esc</Kbd> e escolha “Abrir para amigos”. Você recebe um código de 6 letras para compartilhar. O anfitrião é o servidor da sala: edições de blocos, chat e terrenos protegidos são sincronizados entre todos.
        </p>
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------------ loading
const TIPS = [
  "Dica: segure o clique esquerdo para minerar; ferramentas melhores quebram blocos mais rápido.",
  "Dica: Pedras de Proteção impedem que outros jogadores alterem seu terreno.",
  "Dica: monolitos solitários podem esconder cofres secretos logo abaixo deles.",
  "Dica: cave com cuidado — lava brilha nas profundezas.",
  "Dica: Estaladores explodem! Mantenha a distância e ataque primeiro.",
  "Dica: pressione E para abrir o inventário e fabricar itens.",
];
export function LoadingScreen() {
  const g = useGame();
  const tip = TIPS[Math.floor(g.loadProgress * 100) % TIPS.length];
  return (
    <div className="pointer-events-auto absolute inset-0 flex flex-col items-center justify-center bg-slate-950">
      <div className="font-pixel mb-8 text-3xl text-emerald-300">GERANDO MUNDO</div>
      <div className="h-3 w-[min(420px,80vw)] overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-300 transition-all" style={{ width: `${Math.max(4, g.loadProgress * 100)}%` }} />
      </div>
      <p className="mt-6 max-w-md px-6 text-center text-sm text-slate-400">{tip}</p>
    </div>
  );
}

// ------------------------------------------------------------------ in-game overlays
export function PauseMenu() {
  const g = useGame();
  const players = [...g.peers.values()];
  return (
    <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <Panel className="w-[min(420px,92vw)] p-6">
        <h2 className="mb-1 text-center font-pixel text-xl text-white">PAUSADO</h2>
        <p className="mb-5 text-center text-xs text-slate-400">{g.meta?.name}{g.net.role !== "none" ? " · sala " + g.roomCode : ""}</p>
        <div className="flex flex-col gap-2.5">
          <Btn variant="primary" onClick={() => g.resume()}>Continuar</Btn>
          <Btn onClick={() => g.setOverlay("settings")}>⚙️ Configurações</Btn>
          <Btn onClick={() => g.setOverlay("claims")}>🛡️ Proteção de terrenos</Btn>
          {g.net.role === "none" && <Btn onClick={() => g.setOverlay("host")}>🌐 Abrir para amigos</Btn>}
          {g.net.role === "host" && <Btn onClick={() => g.setOverlay("host")}>🌐 Sala: {g.roomCode}</Btn>}
          <Btn onClick={() => g.setOverlay("help")}>❓ Controles</Btn>
          {g.net.role !== "client" && <Btn onClick={() => { void g.saveNow().then(() => g.notify("Mundo salvo!")); }}>💾 Salvar mundo</Btn>}
          <Btn variant="danger" onClick={() => void g.quitToMenu()}>{g.net.role === "client" ? "Sair da sala" : "Salvar e sair"}</Btn>
        </div>
        {(g.net.role !== "none") && (
          <div className="mt-4 rounded-xl bg-white/5 p-3 text-xs text-slate-300">
            <div className="mb-1 font-semibold text-slate-100">Jogadores ({players.length + 1})</div>
            <div>🟡 {g.settings.playerName} (você)</div>
            {players.map((p, i) => <div key={i}>🔵 {p.name}</div>)}
          </div>
        )}
      </Panel>
    </div>
  );
}

export function SettingsOverlay() {
  const g = useGame();
  return (
    <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <SettingsPanel onClose={() => g.setOverlay("pause")} />
    </div>
  );
}

export function HostPanel() {
  const g = useGame();
  const [transport, setTransport] = useState<TransportKind>("peer");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const open = g.net.role === "host";
  const players = [...g.peers.values()];
  return (
    <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <Panel className="w-[min(520px,94vw)] p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-bold text-white">🌐 Abrir para amigos</h2>
          <Btn small variant="ghost" onClick={() => g.setOverlay("pause")}>← Voltar</Btn>
        </div>
        {!open ? (
          <div className="space-y-4">
            <Segmented value={transport} onChange={setTransport} options={[{ value: "peer", label: "Online (WebRTC)", hint: "amigos em outros PCs" }, { value: "local", label: "Mesmo navegador", hint: "teste com abas" }]} />
            <p className="text-xs leading-relaxed text-slate-400">Você será o anfitrião: seu mundo vira o servidor da sala. Edições de blocos, chat e terrenos protegidos são sincronizados com todos os jogadores. O mundo continua sendo salvo no seu navegador.</p>
            {err && <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-200">{err}</div>}
            <Btn variant="primary" className="w-full" disabled={busy} onClick={async () => {
              setBusy(true); setErr("");
              try { await g.hostRoom(transport); } catch (e) { setErr((e as Error).message || "Falha ao abrir a sala."); }
              setBusy(false);
            }}>{busy ? "Abrindo sala…" : "Abrir sala"}</Btn>
          </div>
        ) : (
          <div className="space-y-4 text-center">
            <div className="text-sm text-slate-300">Compartilhe este código ({g.net.transport === "peer" ? "online" : "mesmo navegador"}):</div>
            <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 py-5 font-mono text-5xl font-bold tracking-[0.35em] text-emerald-300">{g.roomCode}</div>
            <Btn small onClick={() => { void navigator.clipboard?.writeText(g.roomCode); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Copiado ✓" : "Copiar código"}</Btn>
            <div className="rounded-xl bg-white/5 p-3 text-left text-sm text-slate-300">
              <div className="mb-1 font-semibold text-slate-100">Jogadores na sala</div>
              <div>🟡 {g.settings.playerName} (anfitrião)</div>
              {players.map((p, i) => <div key={i}>🔵 {p.name}</div>)}
              {players.length === 0 && <div className="text-slate-500">Aguardando amigos…</div>}
            </div>
            <Btn variant="danger" small onClick={() => { g.leaveNet(); g.setOverlay("pause"); }}>Fechar sala</Btn>
          </div>
        )}
      </Panel>
    </div>
  );
}

export function ClaimsPanel() {
  const g = useGame();
  const me = g.settings.playerName;
  const [name, setName] = useState("");
  return (
    <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <Panel className="w-[min(620px,94vw)] p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-bold text-white">🛡️ Proteção de terrenos</h2>
          <Btn small variant="ghost" onClick={() => g.setOverlay("pause")}>← Voltar</Btn>
        </div>
        <p className="mb-4 rounded-xl bg-white/5 p-3 text-xs leading-relaxed text-slate-300">
          Fabrique uma <b className="text-emerald-300">Pedra de Proteção</b> (4 Pedregulho nos cantos, 4 Barras de Ferro em cruz e 1 Gema de Azurita no centro) e coloque-a no chão. Ela protege um quadrado de 25×25 blocos contra construção, mineração e explosões de outros jogadores. Use <code className="text-amber-300">/trust nome</code> para liberar amigos.
        </p>
        <div className="max-h-[40vh] space-y-2 overflow-y-auto pr-1">
          {g.claims.length === 0 && <div className="p-6 text-center text-slate-400">Nenhum terreno protegido neste mundo.</div>}
          {g.claims.map((c) => (
            <div key={c.id} className="rounded-xl border border-white/10 bg-white/5 p-3">
              <div className="flex items-center justify-between">
                <div className="text-sm text-white">{c.owner === me ? "Seu terreno" : `Terreno de ${c.owner}`} <span className="text-slate-400">· X {c.x} Z {c.z} · {c.r * 2 + 1}×{c.r * 2 + 1}</span></div>
                {c.owner === me && <Btn small variant="danger" onClick={() => g.removeClaim(c.id)}>Remover</Btn>}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-slate-400">Autorizados:</span>
                {c.trusted.length === 0 && <span className="text-slate-500">ninguém</span>}
                {c.trusted.map((t) => (
                  <span key={t} className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-emerald-200">{t}{c.owner === me && <button className="ml-1 text-emerald-100/70 hover:text-white" onClick={() => g.trust(c.id, t, false)}>×</button>}</span>
                ))}
                {c.owner === me && (
                  <form className="ml-auto flex gap-1" onSubmit={(e) => { e.preventDefault(); g.trust(c.id, name.trim(), true); setName(""); }}>
                    <input value={name} onChange={(e) => setName(e.target.value)} placeholder="nome" className="w-24 rounded-md border border-white/15 bg-black/40 px-2 py-1 text-white outline-none" />
                    <Btn small type="submit">Autorizar</Btn>
                  </form>
                )}
              </div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

export function DeathScreen() {
  const g = useGame();
  return (
    <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-gradient-to-b from-red-950/70 to-black/90">
      <div className="text-center">
        <div className="font-pixel text-4xl text-rose-300 drop-shadow-[0_4px_0_rgba(0,0,0,0.8)]">{g.dying || "Você morreu!"}</div>
        <p className="mt-3 text-slate-300">Seus itens ficaram no local da morte.</p>
        <div className="mx-auto mt-8 flex w-64 flex-col gap-3">
          <Btn variant="primary" onClick={() => g.respawn()}>Renascer</Btn>
          <Btn variant="danger" onClick={() => void g.quitToMenu()}>Sair para o menu</Btn>
        </div>
      </div>
    </div>
  );
}

export function HelpScreen() {
  const g = useGame();
  const touch = navigator.maxTouchPoints > 0 || window.matchMedia("(pointer: coarse)").matches;
  return (
    <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-black/55 backdrop-blur-sm">
      <Panel className="w-[min(560px,94vw)] p-7 text-center">
        <h2 className="font-pixel text-2xl text-emerald-300">{touch ? "CONTROLES DE TOQUE" : "CLIQUE PARA JOGAR"}</h2>
        {touch ? (
          <div className="mt-5 space-y-2 text-sm text-slate-300">
            <p>Direcional esquerdo: mover · arraste o lado direito: olhar</p>
            <p>↑ pular/nadar · ⛏ quebrar/atacar · ▣ colocar/usar</p>
            <p>Botão no canto superior esquerdo: inventário · II: pausar</p>
          </div>
        ) : (
          <>
            <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-2 text-left text-sm text-slate-300">
              <span><Kbd>W A S D</Kbd> mover</span><span><Kbd>Espaço</Kbd> pular</span>
              <span><Kbd>Shift</Kbd> agachar</span><span><Kbd>Ctrl</Kbd> correr</span>
              <span><Kbd>Esq.</Kbd> minerar / atacar</span><span><Kbd>Dir.</Kbd> colocar / usar</span>
              <span><Kbd>1-9</Kbd> hotbar</span><span><Kbd>E</Kbd> inventário</span>
              <span><Kbd>T</Kbd> chat</span><span><Kbd>Esc</Kbd> pausar</span>
            </div>
            <p className="mt-5 text-xs text-slate-400">Colete madeira (clique esq. num tronco), fabrique uma bancada e ferramentas, e sobreviva à noite!</p>
          </>
        )}
        <div className="mt-5 flex justify-center gap-3">
          {touch
            ? <Btn variant="primary" onClick={() => g.setOverlay(g.meta ? "pause" : "none")}>Voltar</Btn>
            : <Btn variant="primary" onClick={() => g.requestLock()}>Jogar</Btn>}
          {!touch && g.overlay === "help" && g.meta && <Btn variant="ghost" onClick={() => g.setOverlay("pause")}>Voltar</Btn>}
        </div>
      </Panel>
    </div>
  );
}

