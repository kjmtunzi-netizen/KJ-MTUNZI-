import { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { callLogs, groupMembers, messages, users } from '../db/schema.ts';
import { authenticateToken, parseCookie, SafeUser } from './auth.ts';

interface AuthedSocket extends WebSocket {
  user?: SafeUser;
  isAlive?: boolean;
}

const userSockets = new Map<number, Set<AuthedSocket>>();

export function isUserOnline(userId: number): boolean {
  const set = userSockets.get(userId);
  return !!set && set.size > 0;
}

export function getOnlineUserIds(): number[] {
  return Array.from(userSockets.keys());
}

export function sendToUser(userId: number, payload: unknown) {
  const sockets = userSockets.get(userId);
  if (!sockets) return;
  const serialized = JSON.stringify(payload);
  for (const sock of sockets) {
    if (sock.readyState === WebSocket.OPEN) {
      sock.send(serialized);
    }
  }
}

export function broadcastAll(payload: unknown, excludeUserId?: number) {
  const serialized = JSON.stringify(payload);
  for (const [uid, sockets] of userSockets.entries()) {
    if (excludeUserId && uid === excludeUserId) continue;
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(serialized);
      }
    }
  }
}

export async function broadcastToGroup(groupId: number, payload: unknown) {
  try {
    const members = await db
      .select({ userId: groupMembers.userId })
      .from(groupMembers)
      .where(eq(groupMembers.groupId, groupId));
    const serialized = JSON.stringify(payload);
    for (const member of members) {
      const sockets = userSockets.get(member.userId);
      if (!sockets) continue;
      for (const sock of sockets) {
        if (sock.readyState === WebSocket.OPEN) {
          sock.send(serialized);
        }
      }
    }
  } catch (err) {
    console.error('Failed to broadcast to group:', err);
  }
}

export function attachRealtimeServer(server: HttpServer) {
  const wss = new WebSocketServer({ server, path: '/ws' });

  const registerSocketUser = async (ws: AuthedSocket, user: SafeUser) => {
    if (ws.user && ws.user.id === user.id) return;
    ws.user = user;
    let set = userSockets.get(user.id);
    const wasOffline = !set || set.size === 0;
    if (!set) {
      set = new Set();
      userSockets.set(user.id, set);
    }
    set.add(ws);

    try {
      await db.update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, user.id));
    } catch {
      // Ignore non-critical timestamp update error
    }

    ws.send(
      JSON.stringify({
        type: 'auth:ready',
        userId: user.id,
        onlineUserIds: getOnlineUserIds(),
      })
    );

    if (wasOffline) {
      broadcastAll({
        type: 'presence:update',
        userId: user.id,
        online: true,
        lastSeenAt: new Date().toISOString(),
      });
    }
  };

  wss.on('connection', async (ws: AuthedSocket, req) => {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    // Try cookie auth on upgrade immediately
    const cookieToken = parseCookie(req.headers.cookie, 'kj_session');
    if (cookieToken) {
      const user = await authenticateToken(cookieToken);
      if (user) {
        await registerSocketUser(ws, user);
      }
    }

    ws.on('message', async (raw) => {
      let msg: any;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (msg.type === 'auth' && typeof msg.token === 'string') {
        const user = await authenticateToken(msg.token);
        if (user) {
          await registerSocketUser(ws, user);
        } else {
          ws.send(JSON.stringify({ type: 'auth:error', error: 'Invalid session token' }));
        }
        return;
      }

      if (!ws.user) {
        ws.send(JSON.stringify({ type: 'auth:error', error: 'Authentication required' }));
        return;
      }

      const sender = ws.user;

      if (msg.type === 'chat:typing') {
        if (msg.recipientId) {
          sendToUser(Number(msg.recipientId), {
            type: 'chat:typing',
            senderId: sender.id,
            isTyping: !!msg.isTyping,
          });
        } else if (msg.groupId) {
          await broadcastToGroup(Number(msg.groupId), {
            type: 'chat:typing',
            groupId: Number(msg.groupId),
            senderId: sender.id,
            senderName: sender.displayName,
            isTyping: !!msg.isTyping,
          });
        }
        return;
      }

      if (msg.type === 'chat:read' && msg.peerId) {
        const peerId = Number(msg.peerId);
        const now = new Date();
        try {
          await db
            .update(messages)
            .set({ readAt: now })
            .where(
              and(
                eq(messages.senderId, peerId),
                eq(messages.recipientId, sender.id),
                isNull(messages.readAt)
              )
            );
          sendToUser(peerId, {
            type: 'chat:read_ack',
            readerId: sender.id,
            readAt: now.toISOString(),
          });
        } catch (err) {
          console.error('Failed to mark messages read via WS:', err);
        }
        return;
      }

      // WebRTC 1-to-1 Video Call Signaling
      if (msg.type === 'call:offer' && msg.targetUserId) {
        const targetId = Number(msg.targetUserId);
        if (!isUserOnline(targetId)) {
          try {
            await db.insert(callLogs).values({
              callerId: sender.id,
              calleeId: targetId,
              callType: 'video',
              status: 'missed',
              endedAt: new Date(),
            });
          } catch {
            // ignore
          }
          sendToUser(sender.id, {
            type: 'call:unavailable',
            targetUserId: targetId,
            reason: 'User is currently offline',
          });
          return;
        }

        let callLogId: number | null = null;
        try {
          const inserted = await db
            .insert(callLogs)
            .values({
              callerId: sender.id,
              calleeId: targetId,
              callType: 'video',
              status: 'ringing',
            })
            .returning();
          callLogId = inserted[0]?.id ?? null;
        } catch {
          // ignore
        }

        sendToUser(targetId, {
          type: 'call:incoming',
          callLogId,
          caller: {
            id: sender.id,
            displayName: sender.displayName,
            username: sender.username,
            avatarUrl: sender.avatarUrl,
          },
          sdp: msg.sdp,
        });
        return;
      }

      if (msg.type === 'call:answer' && msg.targetUserId) {
        const targetId = Number(msg.targetUserId);
        if (msg.callLogId) {
          try {
            await db
              .update(callLogs)
              .set({ status: 'accepted' })
              .where(eq(callLogs.id, Number(msg.callLogId)));
          } catch {
            // ignore
          }
        }
        sendToUser(targetId, {
          type: 'call:answered',
          callLogId: msg.callLogId ?? null,
          fromUserId: sender.id,
          sdp: msg.sdp,
        });
        return;
      }

      if (msg.type === 'call:ice' && msg.targetUserId) {
        sendToUser(Number(msg.targetUserId), {
          type: 'call:ice',
          fromUserId: sender.id,
          candidate: msg.candidate,
        });
        return;
      }

      if (msg.type === 'call:reject' && msg.targetUserId) {
        const targetId = Number(msg.targetUserId);
        if (msg.callLogId) {
          try {
            await db
              .update(callLogs)
              .set({ status: 'rejected', endedAt: new Date() })
              .where(eq(callLogs.id, Number(msg.callLogId)));
          } catch {
            // ignore
          }
        }
        sendToUser(targetId, {
          type: 'call:rejected',
          callLogId: msg.callLogId ?? null,
          fromUserId: sender.id,
        });
        return;
      }

      if (msg.type === 'call:end' && msg.targetUserId) {
        const targetId = Number(msg.targetUserId);
        if (msg.callLogId) {
          try {
            await db
              .update(callLogs)
              .set({ status: 'ended', endedAt: new Date() })
              .where(eq(callLogs.id, Number(msg.callLogId)));
          } catch {
            // ignore
          }
        }
        sendToUser(targetId, {
          type: 'call:ended',
          callLogId: msg.callLogId ?? null,
          fromUserId: sender.id,
        });
        return;
      }
    });

    ws.on('close', async () => {
      if (!ws.user) return;
      const uid = ws.user.id;
      const set = userSockets.get(uid);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          userSockets.delete(uid);
          const now = new Date();
          try {
            await db.update(users).set({ lastSeenAt: now }).where(eq(users.id, uid));
          } catch {
            // ignore
          }
          broadcastAll({
            type: 'presence:update',
            userId: uid,
            online: false,
            lastSeenAt: now.toISOString(),
          });
        }
      }
    });
  });

  const heartbeat = setInterval(() => {
    wss.clients.forEach((client) => {
      const sock = client as AuthedSocket;
      if (sock.isAlive === false) {
        return sock.terminate();
      }
      sock.isAlive = false;
      sock.ping();
    });
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  return wss;
}
