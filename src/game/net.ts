// Multiplayer transport. Star topology: one host (authoritative for edits/claims), many clients.
// Two transports: WebRTC through PeerJS (online, room codes) and BroadcastChannel (same browser, other tabs).
export interface Link {
  id: string;
  send(m: unknown): void;
  close(): void;
}
export type TransportKind = "peer" | "local";
export type Role = "none" | "host" | "client";

const withTimeout = <T,>(p: Promise<T>, ms: number, msg: string) =>
  new Promise<T>((res, rej) => {
    const t = setTimeout(() => rej(new Error(msg)), ms);
    p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); });
  });

export class Net {
  role: Role = "none";
  transport: TransportKind = "peer";
  code = "";
  selfId = "";
  links = new Map<string, Link>();
  onMessage: (from: string, m: any) => void = () => {};
  onLeave: (id: string) => void = () => {};
  onClosed: (reason: string) => void = () => {};
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private peer: any = null;
  private bc: BroadcastChannel | null = null;
  private hostId = "";

  static makeCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let s = "";
    for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }

  async host(code: string, transport: TransportKind) {
    this.close();
    this.transport = transport;
    this.code = code;
    if (transport === "local") {
      this.selfId = "H" + Math.random().toString(36).slice(2, 8);
      const bc = new BroadcastChannel("terraforge-" + code);
      this.bc = bc;
      bc.onmessage = (e) => {
        const m = e.data;
        if (m.k === "hello") {
          if (this.links.has(m.from)) return;
          const link: Link = {
            id: m.from,
            send: (d) => bc.postMessage({ k: "d", from: this.selfId, to: m.from, d }),
            close: () => bc.postMessage({ k: "bye", from: this.selfId, to: m.from }),
          };
          this.links.set(m.from, link);
          bc.postMessage({ k: "ack", from: this.selfId, to: m.from });
        } else if (m.to === this.selfId) {
          if (m.k === "d") this.onMessage(m.from, m.d);
          else if (m.k === "bye") {
            this.links.delete(m.from);
            this.onLeave(m.from);
          }
        }
      };
    } else {
      const { Peer } = await import("peerjs");
      const peer = new Peer("terraforge-" + code.toLowerCase());
      this.peer = peer;
      await withTimeout(
        new Promise<void>((res, rej) => {
          peer.on("open", () => res());
          peer.on("error", (e: Error) => rej(e));
        }),
        15000,
        "Não foi possível contatar o servidor de sinalização.",
      );
      this.selfId = peer.id;
      peer.on("connection", (conn) => {
        conn.on("open", () => {
          const link: Link = { id: conn.peer, send: (d) => conn.open && conn.send(d), close: () => conn.close() };
          this.links.set(conn.peer, link);
        });
        conn.on("data", (d) => this.onMessage(conn.peer, d));
        conn.on("close", () => {
          if (this.links.delete(conn.peer)) this.onLeave(conn.peer);
        });
      });
      peer.on("disconnected", () => {
        try { peer.reconnect(); } catch { /* ignore */ }
      });
    }
    this.role = "host";
  }

  async join(code: string, transport: TransportKind) {
    this.close();
    this.transport = transport;
    this.code = code;
    if (transport === "local") {
      this.selfId = "C" + Math.random().toString(36).slice(2, 8);
      const bc = new BroadcastChannel("terraforge-" + code);
      this.bc = bc;
      await withTimeout(
        new Promise<void>((res) => {
          bc.onmessage = (e) => {
            const m = e.data;
            if (m.to !== this.selfId) return;
            if (m.k === "ack") {
              this.hostId = m.from;
              this.links.set("host", {
                id: "host",
                send: (d) => bc.postMessage({ k: "d", from: this.selfId, to: this.hostId, d }),
                close: () => bc.postMessage({ k: "bye", from: this.selfId, to: this.hostId }),
              });
              res();
            } else if (m.k === "d") this.onMessage("host", m.d);
            else if (m.k === "bye") this.onClosed("O anfitrião encerrou a sala.");
          };
          bc.postMessage({ k: "hello", from: this.selfId });
        }),
        3500,
        "Sala não encontrada (abra o mundo como anfitrião em outra aba).",
      );
    } else {
      const { Peer } = await import("peerjs");
      const peer = new Peer();
      this.peer = peer;
      await withTimeout(
        new Promise<void>((res, rej) => {
          peer.on("open", () => res());
          peer.on("error", (e: Error) => rej(e));
        }),
        15000,
        "Não foi possível contatar o servidor de sinalização.",
      );
      this.selfId = peer.id;
      const conn = peer.connect("terraforge-" + code.toLowerCase(), { reliable: true, serialization: "json" });
      await withTimeout(
        new Promise<void>((res, rej) => {
          conn.on("open", () => res());
          conn.on("error", (e: Error) => rej(e));
          peer.on("error", (e: Error) => rej(e));
        }),
        14000,
        "Sala não encontrada ou anfitrião offline.",
      );
      conn.on("data", (d) => this.onMessage("host", d));
      conn.on("close", () => this.onClosed("Conexão com o anfitrião perdida."));
      this.links.set("host", { id: "host", send: (d) => conn.open && conn.send(d), close: () => conn.close() });
    }
    this.role = "client";
  }

  /** client → host, or host → nobody */
  send(m: unknown) {
    if (this.role === "client") this.links.get("host")?.send(m);
  }
  broadcast(m: unknown, except?: string) {
    if (this.role !== "host") return;
    this.links.forEach((l, id) => {
      if (id !== except) l.send(m);
    });
  }
  sendTo(id: string, m: unknown) {
    this.links.get(id)?.send(m);
  }

  close() {
    try {
      this.links.forEach((l) => l.close());
    } catch { /* ignore */ }
    this.links.clear();
    try { this.peer?.destroy(); } catch { /* ignore */ }
    this.peer = null;
    try { this.bc?.close(); } catch { /* ignore */ }
    this.bc = null;
    this.role = "none";
  }
}
