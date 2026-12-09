import { Peer } from 'peerjs';
import type { DataConnection } from 'peerjs';
import { PEERJS_HOST, PEERJS_PATH, PEERJS_PORT, PEERJS_SECURE } from './constants';
import { randomId } from './ids';
import type { PeerMessage, Role } from './types';

export type PeerMessageHandler = (msg: PeerMessage, conn: DataConnection) => void;

/**
 * Thin wrapper over PeerJS for serverless P2P realtime on a static host.
 *
 * - Random, trip-scoped peer id (never phone number / vehicle number) per
 *   README security guidance.
 * - Signaling via the public PeerJS broker; media/data is peer-to-peer.
 * - Honest limitation (documented in README): most Indian mobile networks use
 *   CGNAT, so direct P2P frequently fails; production needs a TURN relay
 *   (LiveKit / coturn) + WebSocket fallback. We surface `onError` and the app
 *   degrades to manual/link negotiation + trip-share instead of dying.
 */
export class TripPeer {
  readonly peerId: string;
  private peer: Peer | null = null;
  private conns = new Set<DataConnection>();
  private pending: PeerMessage[] = [];
  private onMessage: PeerMessageHandler;
  onError: (err: unknown) => void = () => {};
  onOpen: (id: string) => void = () => {};
  onClose: () => void = () => {};

  constructor(onMessage: PeerMessageHandler) {
    this.peerId = `metrepi_${randomId(12)}`;
    this.onMessage = onMessage;
  }

  async start(): Promise<string> {
    const peer = new Peer(this.peerId, {
      host: PEERJS_HOST,
      port: PEERJS_PORT,
      secure: PEERJS_SECURE,
      path: PEERJS_PATH,
    });
    this.peer = peer;

    peer.on('open', (id) => this.onOpen(id));
    peer.on('error', (err) => this.onError(err));
    peer.on('disconnected', () => {
      // try to reconnect signaling
      try {
        peer.reconnect();
      } catch {
        /* ignore */
      }
    });
    peer.on('connection', (conn) => this.register(conn));

    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('PeerJS connect timeout')), 15000);
      peer.on('open', () => {
        clearTimeout(t);
        resolve();
      });
      peer.on('error', (err) => {
        clearTimeout(t);
        reject(err);
      });
    }).catch((err) => {
      // Don't hard-fail; app can still work in manual/link mode.
      this.onError(err);
    });

    return this.peerId;
  }

  private register(conn: DataConnection): void {
    this.conns.add(conn);
    conn.on('data', (data) => {
      if (isPeerMessage(data)) this.onMessage(data, conn);
    });
    conn.on('open', () => this.flush());
    conn.on('close', () => this.conns.delete(conn));
    conn.on('error', () => this.conns.delete(conn));
    // If already open, nothing else needed; PeerJS fires 'open' on conn.
  }

  /** Connect to a remote peer id. Resolves once the data channel opens. */
  async connect(remotePeerId: string): Promise<DataConnection> {
    if (!this.peer) throw new Error('Peer not started');
    const conn = this.peer.connect(remotePeerId, { reliable: true });
    this.register(conn);
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Peer connect timeout')), 15000);
      conn.on('open', () => {
        clearTimeout(t);
        resolve();
      });
      conn.on('error', (err) => {
        clearTimeout(t);
        reject(err);
      });
    });
    return conn;
  }

  send(msg: PeerMessage): void {
    let sent = false;
    for (const conn of this.conns) {
      if (conn.open) { conn.send(msg); sent = true; }
    }
    // keep messages until a channel is open (chat survives a slow connection)
    if (!sent) this.pending = [...this.pending, msg].slice(-50);
  }

  private flush(): void {
    if (!this.pending.length) return;
    const queue = this.pending;
    this.pending = [];
    for (const msg of queue) for (const conn of this.conns) if (conn.open) conn.send(msg);
  }

  sendTo(conn: DataConnection, msg: PeerMessage): void {
    if (conn.open) conn.send(msg);
  }

  broadcast(msg: PeerMessage): void {
    this.send(msg);
  }

  get connectionCount(): number {
    return this.conns.size;
  }

  close(): void {
    for (const conn of this.conns) conn.close();
    this.conns.clear();
    this.peer?.destroy();
    this.peer = null;
    this.onClose();
  }
}

function isPeerMessage(data: unknown): data is PeerMessage {
  return typeof data === 'object' && data !== null && typeof (data as { type?: unknown }).type === 'string';
}

export function makeHello(role: Role, tripId: string, name?: string): PeerMessage {
  return { type: 'hello', role, name, tripId };
}
