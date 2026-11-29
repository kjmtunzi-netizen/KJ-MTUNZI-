import { useCallback, useEffect, useRef, useState } from 'react';
import { getMemoryAuthToken } from '../lib/api.ts';

export type WsEvent =
  | { type: 'auth:ready'; userId: number; onlineUserIds: number[] }
  | { type: 'presence:update'; userId: number; online: boolean; lastSeenAt: string }
  | { type: 'chat:message'; message: any; sender?: any }
  | { type: 'chat:read_ack'; readerId: number; readAt: string }
  | { type: 'chat:typing'; senderId: number; recipientId?: number; groupId?: number; senderName?: string; isTyping: boolean }
  | { type: 'music:updated'; action: string; track?: any; trackId?: number }
  | { type: 'call:incoming'; callLogId: number | null; caller: any; sdp: RTCSessionDescriptionInit }
  | { type: 'call:answered'; callLogId: number | null; fromUserId: number; sdp: RTCSessionDescriptionInit }
  | { type: 'call:ice'; fromUserId: number; candidate: RTCIceCandidateInit }
  | { type: 'call:rejected'; callLogId: number | null; fromUserId: number }
  | { type: 'call:ended'; callLogId: number | null; fromUserId: number }
  | { type: 'call:unavailable'; targetUserId: number; reason: string };

export function useWebSocket(
  userId: number | null,
  onEvent: (event: WsEvent) => void,
  onReconnect?: () => void
) {
  const wsRef = useRef<WebSocket | null>(null);
  const onEventRef = useRef(onEvent);
  const onReconnectRef = useRef(onReconnect);
  onEventRef.current = onEvent;
  onReconnectRef.current = onReconnect;

  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!userId) {
      wsRef.current?.close();
      wsRef.current = null;
      setConnected(false);
      return;
    }

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let retryMs = 1000;
    let hasConnectedOnce = false;

    const connect = () => {
      if (cancelled) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      const socket = new WebSocket(url);
      wsRef.current = socket;

      socket.onopen = () => {
        retryMs = 1000;
        const token = getMemoryAuthToken();
        if (token) {
          socket.send(JSON.stringify({ type: 'auth', token }));
        }
      };

      socket.onmessage = (evt) => {
        try {
          const data = JSON.parse(evt.data) as WsEvent;
          if (data.type === 'auth:ready') {
            setConnected(true);
            if (hasConnectedOnce) {
              onReconnectRef.current?.();
            }
            hasConnectedOnce = true;
          }
          onEventRef.current(data);
        } catch {
          // ignore malformed messages
        }
      };

      socket.onclose = () => {
        setConnected(false);
        if (!cancelled) {
          reconnectTimer = setTimeout(() => {
            retryMs = Math.min(retryMs * 1.5, 10000);
            connect();
          }, retryMs);
        }
      };

      socket.onerror = () => {
        socket.close();
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [userId]);

  const sendWs = useCallback((payload: unknown) => {
    const sock = wsRef.current;
    if (sock && sock.readyState === WebSocket.OPEN) {
      sock.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  return { connected, sendWs };
}
