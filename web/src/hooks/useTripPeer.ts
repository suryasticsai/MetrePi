import { useCallback, useEffect, useRef, useState } from 'react';
import { TripPeer, makeHello } from '../lib/peer';
import type { PeerMessage, Role } from '../lib/types';

export interface UseTripPeer {
  peerId: string | null;
  ready: boolean;
  error: string | null;
  connectionCount: number;
  connectTo: (remotePeerId: string) => Promise<boolean>;
  send: (msg: PeerMessage) => void;
  /** Set a handler for incoming messages (replaces previous). */
  onMessage: (fn: (msg: PeerMessage) => void) => void;
}

/**
 * React wrapper around TripPeer. `role` + `tripId` used for hello.
 * Sends nothing automatically; caller drives the protocol.
 */
export function useTripPeer(role: Role, tripId: string | null, enabled = true): UseTripPeer {
  const peerRef = useRef<TripPeer | null>(null);
  const handlerRef = useRef<(msg: PeerMessage) => void>(() => {});
  const [peerId, setPeerId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connectionCount, setConnectionCount] = useState(0);

  useEffect(() => {
    if (!enabled || !tripId) return;
    let alive = true;
    const peer = new TripPeer((msg) => {
      handlerRef.current(msg);
      setConnectionCount(peer.connectionCount);
    });
    peer.onError = (err) => {
      if (alive) setError(err instanceof Error ? err.message : 'PeerJS error');
    };
    peerRef.current = peer;
    peer
      .start()
      .then((id) => {
        if (!alive) return;
        setPeerId(id);
        setReady(true);
      })
      .catch(() => alive && setError('Could not reach realtime service'));
    return () => {
      alive = false;
      peer.close();
      peerRef.current = null;
      setReady(false);
      setPeerId(null);
    };
  }, [enabled, tripId, role]);

  const connectTo = useCallback(
    async (remotePeerId: string): Promise<boolean> => {
      const peer = peerRef.current;
      if (!peer || !tripId) return false;
      try {
        await peer.connect(remotePeerId);
        peer.send(makeHello(role, tripId));
        setConnectionCount(peer.connectionCount);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Peer connect failed');
        return false;
      }
    },
    [role, tripId],
  );

  const send = useCallback((msg: PeerMessage) => {
    peerRef.current?.send(msg);
  }, []);

  const onMessage = useCallback((fn: (msg: PeerMessage) => void) => {
    handlerRef.current = fn;
  }, []);

  return { peerId, ready, error, connectionCount, connectTo, send, onMessage };
}
