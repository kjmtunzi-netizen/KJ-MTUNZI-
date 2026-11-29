import crypto from 'crypto';
import { Express } from 'express';
import multer from 'multer';
import { and, asc, desc, eq, ilike, inArray, isNull, ne, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  appSettings,
  callLogs,
  groupMembers,
  groups,
  messages,
  musicTracks,
  users,
} from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  AuthRequest,
  clearSessionCookie,
  getAdminEmail,
  hashPassword,
  requireAuth,
  requireKjAdmin,
  sanitizeUser,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from './auth.ts';
import {
  broadcastAll,
  broadcastToGroup,
  getOnlineUserIds,
  isUserOnline,
  sendToUser,
} from './realtime.ts';
import { MediaCategory, saveMediaObject, streamMediaObject, validateMediaUpload } from './storage.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 48 * 1024 * 1024, // 48MB ceiling; exact category check follows
  },
});

async function isAdminClaimed(): Promise<boolean> {
  if (process.env.KJ_ADMIN_PASSCODE && process.env.KJ_ADMIN_PASSCODE.trim().length > 0) {
    return true;
  }
  const setting = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, 'kj_admin_claimed'))
    .limit(1);
  if (setting[0]?.value === 'true') return true;

  const admins = await db.select().from(users).where(eq(users.role, 'admin')).limit(1);
  return !!admins[0]?.passwordHash;
}

export function registerApiRoutes(app: Express) {
  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'KJ CONNECT' });
  });

  // --- AUTHENTICATION ---
  app.get('/api/auth/admin-status', async (_req, res) => {
    try {
      const claimed = await isAdminClaimed();
      res.json({
        adminClaimed: claimed,
        adminEmail: getAdminEmail(),
        hasEnvPasscode: Boolean(process.env.KJ_ADMIN_PASSCODE && process.env.KJ_ADMIN_PASSCODE.trim()),
      });
    } catch (error) {
      console.error('Admin status error:', error);
      res.status(500).json({ error: 'Unable to check admin status' });
    }
  });

  app.post('/api/auth/admin-claim', async (req, res) => {
    try {
      const { email, username, displayName, password } = req.body || {};
      const cleanEmail = String(email || getAdminEmail()).trim().toLowerCase();
      const expectedAdminEmail = getAdminEmail();

      if (cleanEmail !== expectedAdminEmail) {
        return res.status(403).json({
          error: `KJ Admin account is restricted to ${expectedAdminEmail}`,
        });
      }

      if (process.env.KJ_ADMIN_PASSCODE && process.env.KJ_ADMIN_PASSCODE.trim().length > 0) {
        return res.status(403).json({
          error: 'KJ Admin passcode is configured via environment secret. Sign in using your admin credentials.',
        });
      }

      if (!password || String(password).length < 8) {
        return res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
      }

      const cleanUsername = String(username || 'kj_admin')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '') || 'kj_admin';
      const cleanDisplay = String(displayName || 'KJ Admin').trim() || 'KJ Admin';

      const claimedUser = await db.transaction(async (tx) => {
        const setting = await tx
          .select()
          .from(appSettings)
          .where(eq(appSettings.key, 'kj_admin_claimed'))
          .limit(1);
        if (setting[0]?.value === 'true') {
          throw new Error('ALREADY_CLAIMED');
        }

        const existing = await tx
          .select()
          .from(users)
          .where(eq(users.email, cleanEmail))
          .limit(1);

        const passwordHash = hashPassword(String(password));
        let userRow;
        if (existing[0]) {
          const updated = await tx
            .update(users)
            .set({
              role: 'admin',
              passwordHash,
              displayName: existing[0].displayName || cleanDisplay,
            })
            .where(eq(users.id, existing[0].id))
            .returning();
          userRow = updated[0];
        } else {
          const inserted = await tx
            .insert(users)
            .values({
              uid: `local_${crypto.randomUUID()}`,
              email: cleanEmail,
              username: cleanUsername,
              displayName: cleanDisplay,
              passwordHash,
              bio: 'KJ CONNECT Founder & Music Curator',
              role: 'admin',
            })
            .returning();
          userRow = inserted[0];
        }

        await tx
          .insert(appSettings)
          .values({ key: 'kj_admin_claimed', value: 'true' })
          .onConflictDoUpdate({
            target: appSettings.key,
            set: { value: 'true', updatedAt: new Date() },
          });

        return userRow;
      });

      const safe = sanitizeUser(claimedUser);
      const token = signSessionToken(safe);
      setSessionCookie(req, res, token);
      return res.json({ user: safe, token });
    } catch (error: any) {
      if (error?.message === 'ALREADY_CLAIMED') {
        return res.status(409).json({ error: 'KJ Admin has already been claimed. Please sign in.' });
      }
      console.error('Admin claim error:', error);
      return res.status(500).json({ error: 'Failed to claim KJ Admin account' });
    }
  });

  app.post('/api/auth/register', async (req, res) => {
    try {
      const { email, username, displayName, password } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanUsername = String(username || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '');
      const cleanDisplay = String(displayName || '').trim();
      const rawPassword = String(password || '');

      if (!cleanEmail || !cleanEmail.includes('@')) {
        return res.status(400).json({ error: 'Please provide a valid email address.' });
      }
      if (cleanEmail === getAdminEmail()) {
        return res.status(403).json({
          error: 'This email is reserved for KJ Admin. Use KJ Admin sign-in or setup.',
        });
      }
      if (!cleanUsername || cleanUsername.length < 3) {
        return res.status(400).json({ error: 'Username must be at least 3 alphanumeric characters.' });
      }
      if (!cleanDisplay || cleanDisplay.length < 2) {
        return res.status(400).json({ error: 'Display name is required.' });
      }
      if (rawPassword.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters.' });
      }

      const existing = await db
        .select({ id: users.id, email: users.email, username: users.username })
        .from(users)
        .where(or(eq(users.email, cleanEmail), eq(users.username, cleanUsername)))
        .limit(1);

      if (existing[0]) {
        const conflict = existing[0].email === cleanEmail ? 'Email' : 'Username';
        return res.status(409).json({ error: `${conflict} is already registered.` });
      }

      const inserted = await db
        .insert(users)
        .values({
          uid: `local_${crypto.randomUUID()}`,
          email: cleanEmail,
          username: cleanUsername,
          displayName: cleanDisplay,
          passwordHash: hashPassword(rawPassword),
          role: 'member',
        })
        .returning();

      const safe = sanitizeUser(inserted[0]);
      const token = signSessionToken(safe);
      setSessionCookie(req, res, token);
      return res.status(201).json({ user: safe, token });
    } catch (error) {
      console.error('Register error:', error);
      return res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, password } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const rawPassword = String(password || '');

      if (!cleanEmail || !rawPassword) {
        return res.status(400).json({ error: 'Email and password are required.' });
      }

      const envPasscode = process.env.KJ_ADMIN_PASSCODE?.trim();
      const isAdminEmail = cleanEmail === getAdminEmail();

      // Check environment passcode override for KJ Admin
      if (isAdminEmail && envPasscode && rawPassword === envPasscode) {
        const existing = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
        let adminRow = existing[0];
        if (!adminRow) {
          const inserted = await db
            .insert(users)
            .values({
              uid: `local_${crypto.randomUUID()}`,
              email: cleanEmail,
              username: 'kj_admin',
              displayName: 'KJ Admin',
              passwordHash: hashPassword(rawPassword),
              bio: 'KJ CONNECT Founder & Music Curator',
              role: 'admin',
            })
            .returning();
          adminRow = inserted[0];
        } else if (adminRow.role !== 'admin') {
          const updated = await db
            .update(users)
            .set({ role: 'admin' })
            .where(eq(users.id, adminRow.id))
            .returning();
          adminRow = updated[0];
        }
        const safe = sanitizeUser(adminRow);
        const token = signSessionToken(safe);
        setSessionCookie(req, res, token);
        return res.json({ user: safe, token });
      }

      const rows = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
      const userRow = rows[0];
      if (!userRow || !userRow.passwordHash || !verifyPassword(rawPassword, userRow.passwordHash)) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      await db.update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, userRow.id));
      const safe = sanitizeUser(userRow);
      const token = signSessionToken(safe);
      setSessionCookie(req, res, token);
      return res.json({ user: safe, token });
    } catch (error) {
      console.error('Login error:', error);
      return res.status(500).json({ error: 'Sign-in failed. Please try again.' });
    }
  });

  app.post('/api/auth/firebase', async (req, res) => {
    try {
      const { idToken } = req.body || {};
      if (!idToken || typeof idToken !== 'string') {
        return res.status(400).json({ error: 'Firebase ID token is required.' });
      }

      const decoded = await adminAuth.verifyIdToken(idToken);
      const email = (decoded.email || '').trim().toLowerCase();
      if (!email) {
        return res.status(400).json({ error: 'Google account must include an email address.' });
      }

      const isDesignatedAdmin = email === getAdminEmail() && decoded.email_verified !== false;
      const role = isDesignatedAdmin ? 'admin' : 'member';
      const displayName = decoded.name || email.split('@')[0];
      const baseUsername = (email.split('@')[0] || 'user')
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '')
        .slice(0, 18);

      const existingByUid = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
      let userRow = existingByUid[0];

      if (!userRow) {
        const existingByEmail = await db.select().from(users).where(eq(users.email, email)).limit(1);
        if (existingByEmail[0]) {
          const updated = await db
            .update(users)
            .set({
              uid: decoded.uid,
              role: isDesignatedAdmin ? 'admin' : existingByEmail[0].role,
              avatarUrl: existingByEmail[0].avatarUrl || decoded.picture || null,
              lastSeenAt: new Date(),
            })
            .where(eq(users.id, existingByEmail[0].id))
            .returning();
          userRow = updated[0];
        } else {
          const uniqueSuffix = crypto.randomBytes(2).toString('hex');
          const candidateUsername = isDesignatedAdmin ? 'kj_admin' : `${baseUsername}_${uniqueSuffix}`;
          const inserted = await db
            .insert(users)
            .values({
              uid: decoded.uid,
              email,
              username: candidateUsername,
              displayName,
              avatarUrl: decoded.picture || null,
              role,
            })
            .onConflictDoUpdate({
              target: users.uid,
              set: { lastSeenAt: new Date() },
            })
            .returning();
          userRow = inserted[0];
        }
      } else {
        const updated = await db
          .update(users)
          .set({
            role: isDesignatedAdmin ? 'admin' : userRow.role,
            lastSeenAt: new Date(),
          })
          .where(eq(users.id, userRow.id))
          .returning();
        userRow = updated[0];
      }

      const safe = sanitizeUser(userRow);
      const token = signSessionToken(safe);
      setSessionCookie(req, res, token);
      return res.json({ user: safe, token });
    } catch (error) {
      console.error('Firebase auth error:', error);
      return res.status(401).json({ error: 'Google Sign-In verification failed.' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
    res.json({ user: req.user, onlineUserIds: getOnlineUserIds() });
  });

  app.patch('/api/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const { displayName, username, bio, avatarUrl } = req.body || {};

      const updates: Partial<typeof users.$inferInsert> = {};
      if (typeof displayName === 'string' && displayName.trim().length >= 2) {
        updates.displayName = displayName.trim().slice(0, 60);
      }
      if (typeof bio === 'string') {
        updates.bio = bio.trim().slice(0, 160);
      }
      if (typeof avatarUrl === 'string' || avatarUrl === null) {
        updates.avatarUrl = avatarUrl;
      }
      if (typeof username === 'string') {
        const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
        if (cleanUsername.length < 3) {
          return res.status(400).json({ error: 'Username must be at least 3 characters.' });
        }
        const conflict = await db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.username, cleanUsername), ne(users.id, me.id)))
          .limit(1);
        if (conflict[0]) {
          return res.status(409).json({ error: 'Username is already taken.' });
        }
        updates.username = cleanUsername;
      }

      const updated = await db
        .update(users)
        .set(updates)
        .where(eq(users.id, me.id))
        .returning();

      return res.json({ user: sanitizeUser(updated[0]) });
    } catch (error) {
      console.error('Profile update error:', error);
      return res.status(500).json({ error: 'Failed to update profile' });
    }
  });

  // --- MEDIA OBJECT STORAGE ---
  app.post('/api/media/upload', requireAuth, upload.single('file'), async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const file = req.file;
      const category = String(req.body?.category || '');

      if (!file) {
        return res.status(400).json({ error: 'No file attached' });
      }

      const validation = validateMediaUpload(category, file.mimetype, file.size, me.role);
      if (!validation.valid) {
        return res.status(validation.status || 400).json({ error: validation.error });
      }

      const saved = await saveMediaObject({
        uploaderId: me.id,
        filename: file.originalname,
        mimeType: file.mimetype,
        buffer: file.buffer,
        category: category as MediaCategory,
      });

      return res.status(201).json(saved);
    } catch (error: any) {
      console.error('Upload error:', error);
      return res.status(500).json({ error: error.message || 'Upload failed' });
    }
  });

  app.get('/api/media/:id', streamMediaObject);

  // --- USERS & DISCOVER ---
  app.get('/api/users/search', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const q = String(req.query.q || '').trim();
      const pattern = `%${q}%`;

      const rows = await db
        .select()
        .from(users)
        .where(
          q
            ? and(
                ne(users.id, me.id),
                or(ilike(users.displayName, pattern), ilike(users.username, pattern))
              )
            : ne(users.id, me.id)
        )
        .orderBy(desc(users.lastSeenAt))
        .limit(40);

      const list = rows.map((u) => ({
        ...sanitizeUser(u),
        online: isUserOnline(u.id),
      }));

      res.json({ users: list });
    } catch (error) {
      console.error('User search error:', error);
      res.status(500).json({ error: 'Failed to search users' });
    }
  });

  // --- DIRECT CONVERSATIONS & MESSAGES ---
  app.get('/api/conversations', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const dmRows = await db
        .select()
        .from(messages)
        .where(and(isNull(messages.groupId), or(eq(messages.senderId, me.id), eq(messages.recipientId, me.id))))
        .orderBy(desc(messages.createdAt));

      const peerMap = new Map<
        number,
        { lastMessage: typeof messages.$inferSelect; unreadCount: number }
      >();

      for (const m of dmRows) {
        const peerId = m.senderId === me.id ? m.recipientId : m.senderId;
        if (!peerId) continue;
        const existing = peerMap.get(peerId);
        const isUnread = m.recipientId === me.id && !m.readAt;
        if (!existing) {
          peerMap.set(peerId, {
            lastMessage: m,
            unreadCount: isUnread ? 1 : 0,
          });
        } else if (isUnread) {
          existing.unreadCount += 1;
        }
      }

      const peerIds = Array.from(peerMap.keys());
      if (peerIds.length === 0) {
        return res.json({ conversations: [] });
      }

      const peerUsers = await db.select().from(users).where(inArray(users.id, peerIds));
      const userById = new Map(peerUsers.map((u) => [u.id, sanitizeUser(u)]));

      const conversations = peerIds
        .map((peerId) => {
          const peer = userById.get(peerId);
          const entry = peerMap.get(peerId);
          if (!peer || !entry) return null;
          return {
            peer: { ...peer, online: isUserOnline(peer.id) },
            lastMessage: entry.lastMessage,
            unreadCount: entry.unreadCount,
          };
        })
        .filter(Boolean);

      res.json({ conversations });
    } catch (error) {
      console.error('Conversations fetch error:', error);
      res.status(500).json({ error: 'Failed to load conversations' });
    }
  });

  app.get('/api/messages/dm/:peerId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const peerId = Number(req.params.peerId);
      if (!peerId || isNaN(peerId)) {
        return res.status(400).json({ error: 'Invalid user ID' });
      }

      const peerRows = await db.select().from(users).where(eq(users.id, peerId)).limit(1);
      if (!peerRows[0]) {
        return res.status(404).json({ error: 'User not found' });
      }

      const rows = await db
        .select()
        .from(messages)
        .where(
          and(
            isNull(messages.groupId),
            or(
              and(eq(messages.senderId, me.id), eq(messages.recipientId, peerId)),
              and(eq(messages.senderId, peerId), eq(messages.recipientId, me.id))
            )
          )
        )
        .orderBy(asc(messages.createdAt))
        .limit(200);

      // Mark unread incoming messages as read
      const now = new Date();
      const hasUnread = rows.some((m) => m.senderId === peerId && !m.readAt);
      if (hasUnread) {
        await db
          .update(messages)
          .set({ readAt: now })
          .where(
            and(
              eq(messages.senderId, peerId),
              eq(messages.recipientId, me.id),
              isNull(messages.readAt)
            )
          );
        sendToUser(peerId, {
          type: 'chat:read_ack',
          readerId: me.id,
          readAt: now.toISOString(),
        });
      }

      res.json({
        peer: { ...sanitizeUser(peerRows[0]), online: isUserOnline(peerId) },
        messages: rows.map((m) =>
          m.senderId === peerId && !m.readAt ? { ...m, readAt: now } : m
        ),
      });
    } catch (error) {
      console.error('Fetch DM history error:', error);
      res.status(500).json({ error: 'Failed to load messages' });
    }
  });

  app.post('/api/messages/dm/:peerId/read', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const peerId = Number(req.params.peerId);
      const now = new Date();
      await db
        .update(messages)
        .set({ readAt: now })
        .where(
          and(
            eq(messages.senderId, peerId),
            eq(messages.recipientId, me.id),
            isNull(messages.readAt)
          )
        );
      sendToUser(peerId, {
        type: 'chat:read_ack',
        readerId: me.id,
        readAt: now.toISOString(),
      });
      res.json({ ok: true });
    } catch (error) {
      console.error('Mark read error:', error);
      res.status(500).json({ error: 'Failed to mark messages read' });
    }
  });

  app.post('/api/messages', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const { recipientId, groupId, type = 'text', content = '', mediaUrl = null, mediaDuration = null, clientMsgId = null } = req.body || {};

      const validTypes = ['text', 'image', 'video', 'voice'];
      if (!validTypes.includes(type)) {
        return res.status(400).json({ error: 'Invalid message type' });
      }
      if (type === 'text' && !String(content).trim()) {
        return res.status(400).json({ error: 'Message content cannot be empty' });
      }
      if (type !== 'text' && !mediaUrl) {
        return res.status(400).json({ error: 'Media attachment is required' });
      }

      // Idempotency check for offline sync queue
      if (clientMsgId) {
        const dup = await db
          .select()
          .from(messages)
          .where(and(eq(messages.senderId, me.id), eq(messages.clientMsgId, String(clientMsgId))))
          .limit(1);
        if (dup[0]) {
          return res.json({ message: dup[0] });
        }
      }

      if (groupId) {
        const gid = Number(groupId);
        const membership = await db
          .select()
          .from(groupMembers)
          .where(and(eq(groupMembers.groupId, gid), eq(groupMembers.userId, me.id)))
          .limit(1);
        if (!membership[0]) {
          return res.status(403).json({ error: 'Join this group before sending messages' });
        }

        const inserted = await db
          .insert(messages)
          .values({
            clientMsgId: clientMsgId ? String(clientMsgId) : null,
            senderId: me.id,
            groupId: gid,
            type,
            content: String(content || ''),
            mediaUrl,
            mediaDuration: mediaDuration ? Number(mediaDuration) : null,
          })
          .returning();

        const enriched = {
          ...inserted[0],
          sender: {
            id: me.id,
            displayName: me.displayName,
            username: me.username,
            avatarUrl: me.avatarUrl,
          },
        };

        await broadcastToGroup(gid, { type: 'chat:message', message: enriched });
        return res.status(201).json({ message: enriched });
      }

      if (recipientId) {
        const rid = Number(recipientId);
        const peer = await db.select({ id: users.id }).from(users).where(eq(users.id, rid)).limit(1);
        if (!peer[0]) {
          return res.status(404).json({ error: 'Recipient not found' });
        }

        const inserted = await db
          .insert(messages)
          .values({
            clientMsgId: clientMsgId ? String(clientMsgId) : null,
            senderId: me.id,
            recipientId: rid,
            type,
            content: String(content || ''),
            mediaUrl,
            mediaDuration: mediaDuration ? Number(mediaDuration) : null,
          })
          .returning();

        const created = inserted[0];
        sendToUser(rid, {
          type: 'chat:message',
          message: created,
          sender: {
            id: me.id,
            displayName: me.displayName,
            username: me.username,
            avatarUrl: me.avatarUrl,
          },
        });
        sendToUser(me.id, { type: 'chat:message', message: created });
        return res.status(201).json({ message: created });
      }

      return res.status(400).json({ error: 'Either recipientId or groupId is required' });
    } catch (error) {
      console.error('Send message error:', error);
      return res.status(500).json({ error: 'Failed to send message' });
    }
  });

  // --- GROUPS ---
  app.get('/api/groups', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const myMemberships = await db
        .select()
        .from(groupMembers)
        .where(eq(groupMembers.userId, me.id));

      if (myMemberships.length === 0) {
        return res.json({ groups: [] });
      }

      const groupIds = myMemberships.map((m) => m.groupId);
      const groupRows = await db
        .select()
        .from(groups)
        .where(inArray(groups.id, groupIds))
        .orderBy(desc(groups.createdAt));

      const allMembers = await db
        .select()
        .from(groupMembers)
        .where(inArray(groupMembers.groupId, groupIds));

      const latestMessages = await db
        .select()
        .from(messages)
        .where(inArray(messages.groupId, groupIds))
        .orderBy(desc(messages.createdAt));

      const roleMap = new Map(myMemberships.map((m) => [m.groupId, m.role]));
      const lastMsgByGroup = new Map<number, typeof messages.$inferSelect>();
      for (const msg of latestMessages) {
        if (msg.groupId && !lastMsgByGroup.has(msg.groupId)) {
          lastMsgByGroup.set(msg.groupId, msg);
        }
      }

      const enriched = groupRows.map((g) => {
        const gMembers = allMembers.filter((m) => m.groupId === g.id);
        const onlineCount = gMembers.filter((m) => isUserOnline(m.userId)).length;
        return {
          ...g,
          myRole: roleMap.get(g.id) || 'member',
          memberCount: gMembers.length,
          onlineCount,
          lastMessage: lastMsgByGroup.get(g.id) || null,
        };
      });

      res.json({ groups: enriched });
    } catch (error) {
      console.error('Groups list error:', error);
      res.status(500).json({ error: 'Failed to load groups' });
    }
  });

  app.get('/api/groups/discover', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const q = String(req.query.q || '').trim();
      const pattern = `%${q}%`;

      const publicGroups = await db
        .select()
        .from(groups)
        .where(
          q
            ? and(
                eq(groups.isPublic, true),
                or(ilike(groups.name, pattern), ilike(groups.description, pattern))
              )
            : eq(groups.isPublic, true)
        )
        .orderBy(desc(groups.createdAt))
        .limit(40);

      if (publicGroups.length === 0) {
        return res.json({ groups: [] });
      }

      const gIds = publicGroups.map((g) => g.id);
      const members = await db.select().from(groupMembers).where(inArray(groupMembers.groupId, gIds));

      const result = publicGroups.map((g) => {
        const gMembers = members.filter((m) => m.groupId === g.id);
        return {
          ...g,
          memberCount: gMembers.length,
          onlineCount: gMembers.filter((m) => isUserOnline(m.userId)).length,
          isMember: gMembers.some((m) => m.userId === me.id),
        };
      });

      res.json({ groups: result });
    } catch (error) {
      console.error('Discover groups error:', error);
      res.status(500).json({ error: 'Failed to search public groups' });
    }
  });

  app.post('/api/groups', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const { name, description = '', isPublic = true, avatarUrl = null } = req.body || {};
      const cleanName = String(name || '').trim();
      if (cleanName.length < 2) {
        return res.status(400).json({ error: 'Group name must be at least 2 characters.' });
      }

      const inviteCode = `KJ-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

      const created = await db.transaction(async (tx) => {
        const inserted = await tx
          .insert(groups)
          .values({
            name: cleanName.slice(0, 64),
            description: String(description || '').trim().slice(0, 240),
            avatarUrl,
            isPublic: Boolean(isPublic),
            inviteCode,
            createdBy: me.id,
          })
          .returning();
        const grp = inserted[0];
        await tx.insert(groupMembers).values({
          groupId: grp.id,
          userId: me.id,
          role: 'admin',
        });
        return grp;
      });

      return res.status(201).json({
        group: { ...created, myRole: 'admin', memberCount: 1, onlineCount: 1 },
      });
    } catch (error) {
      console.error('Create group error:', error);
      return res.status(500).json({ error: 'Failed to create group' });
    }
  });

  app.get('/api/groups/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const gid = Number(req.params.id);
      const groupRows = await db.select().from(groups).where(eq(groups.id, gid)).limit(1);
      const group = groupRows[0];
      if (!group) {
        return res.status(404).json({ error: 'Group not found' });
      }

      const memberRows = await db
        .select()
        .from(groupMembers)
        .where(eq(groupMembers.groupId, gid));

      const myMembership = memberRows.find((m) => m.userId === me.id);
      if (!group.isPublic && !myMembership) {
        return res.status(403).json({ error: 'Private group access requires an invite link' });
      }

      const memberUserIds = memberRows.map((m) => m.userId);
      const memberUsers = memberUserIds.length
        ? await db.select().from(users).where(inArray(users.id, memberUserIds))
        : [];
      const userMap = new Map(memberUsers.map((u) => [u.id, sanitizeUser(u)]));

      const members = memberRows
        .map((m) => {
          const u = userMap.get(m.userId);
          if (!u) return null;
          return {
            ...u,
            groupRole: m.role,
            online: isUserOnline(u.id),
            joinedAt: m.joinedAt,
          };
        })
        .filter(Boolean);

      res.json({
        group: {
          ...group,
          myRole: myMembership?.role || null,
          isMember: Boolean(myMembership),
          memberCount: members.length,
          onlineCount: members.filter((m: any) => m.online).length,
        },
        members,
      });
    } catch (error) {
      console.error('Get group error:', error);
      res.status(500).json({ error: 'Failed to load group details' });
    }
  });

  app.patch('/api/groups/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const gid = Number(req.params.id);
      const membership = await db
        .select()
        .from(groupMembers)
        .where(and(eq(groupMembers.groupId, gid), eq(groupMembers.userId, me.id)))
        .limit(1);

      if (!membership[0] || !['admin', 'moderator'].includes(membership[0].role)) {
        return res.status(403).json({ error: 'Only group admins or moderators can edit group settings' });
      }

      const { name, description, avatarUrl, isPublic } = req.body || {};
      const updates: Partial<typeof groups.$inferInsert> = {};
      if (typeof name === 'string' && name.trim().length >= 2) {
        updates.name = name.trim().slice(0, 64);
      }
      if (typeof description === 'string') {
        updates.description = description.trim().slice(0, 240);
      }
      if (typeof avatarUrl === 'string' || avatarUrl === null) {
        updates.avatarUrl = avatarUrl;
      }
      if (typeof isPublic === 'boolean') {
        updates.isPublic = isPublic;
      }

      const updated = await db
        .update(groups)
        .set(updates)
        .where(eq(groups.id, gid))
        .returning();

      res.json({ group: updated[0] });
    } catch (error) {
      console.error('Update group error:', error);
      res.status(500).json({ error: 'Failed to update group' });
    }
  });

  app.post('/api/groups/:id/join', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const gid = Number(req.params.id);
      const groupRows = await db.select().from(groups).where(eq(groups.id, gid)).limit(1);
      const group = groupRows[0];
      if (!group) {
        return res.status(404).json({ error: 'Group not found' });
      }
      if (!group.isPublic) {
        return res.status(403).json({ error: 'Private group requires an invite code' });
      }

      await db
        .insert(groupMembers)
        .values({ groupId: gid, userId: me.id, role: 'member' })
        .onConflictDoNothing();

      res.json({ ok: true, group });
    } catch (error) {
      console.error('Join group error:', error);
      res.status(500).json({ error: 'Failed to join group' });
    }
  });

  app.post('/api/groups/join-invite', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const rawCode = String(req.body?.inviteCode || '').trim();
      const code = rawCode.includes('invite=')
        ? new URLSearchParams(rawCode.split('?')[1]).get('invite') || rawCode
        : rawCode;

      const cleanCode = code.trim().toUpperCase();
      if (!cleanCode) {
        return res.status(400).json({ error: 'Invite code is required' });
      }

      const groupRows = await db
        .select()
        .from(groups)
        .where(eq(groups.inviteCode, cleanCode))
        .limit(1);

      const group = groupRows[0];
      if (!group) {
        return res.status(404).json({ error: 'Invalid or expired invite link' });
      }

      await db
        .insert(groupMembers)
        .values({ groupId: group.id, userId: me.id, role: 'member' })
        .onConflictDoNothing();

      res.json({ ok: true, group });
    } catch (error) {
      console.error('Join via invite error:', error);
      res.status(500).json({ error: 'Failed to join group with invite' });
    }
  });

  app.post('/api/groups/:id/leave', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const gid = Number(req.params.id);
      await db
        .delete(groupMembers)
        .where(and(eq(groupMembers.groupId, gid), eq(groupMembers.userId, me.id)));
      res.json({ ok: true });
    } catch (error) {
      console.error('Leave group error:', error);
      res.status(500).json({ error: 'Failed to leave group' });
    }
  });

  app.patch('/api/groups/:id/members/:memberId/role', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const gid = Number(req.params.id);
      const targetUserId = Number(req.params.memberId);
      const role = String(req.body?.role || '');
      if (!['admin', 'moderator', 'member'].includes(role)) {
        return res.status(400).json({ error: 'Invalid role' });
      }

      const myMembership = await db
        .select()
        .from(groupMembers)
        .where(and(eq(groupMembers.groupId, gid), eq(groupMembers.userId, me.id)))
        .limit(1);
      if (!myMembership[0] || myMembership[0].role !== 'admin') {
        return res.status(403).json({ error: 'Only group admins can change member roles' });
      }

      await db
        .update(groupMembers)
        .set({ role })
        .where(and(eq(groupMembers.groupId, gid), eq(groupMembers.userId, targetUserId)));

      res.json({ ok: true });
    } catch (error) {
      console.error('Update member role error:', error);
      res.status(500).json({ error: 'Failed to update member role' });
    }
  });

  app.get('/api/messages/group/:groupId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const gid = Number(req.params.groupId);
      const membership = await db
        .select()
        .from(groupMembers)
        .where(and(eq(groupMembers.groupId, gid), eq(groupMembers.userId, me.id)))
        .limit(1);
      if (!membership[0]) {
        return res.status(403).json({ error: 'Join this group to view messages' });
      }

      const rows = await db
        .select()
        .from(messages)
        .where(eq(messages.groupId, gid))
        .orderBy(asc(messages.createdAt))
        .limit(200);

      const senderIds = Array.from(new Set(rows.map((r) => r.senderId)));
      const senderRows = senderIds.length
        ? await db.select().from(users).where(inArray(users.id, senderIds))
        : [];
      const senderMap = new Map(
        senderRows.map((u) => [
          u.id,
          { id: u.id, displayName: u.displayName, username: u.username, avatarUrl: u.avatarUrl },
        ])
      );

      res.json({
        messages: rows.map((m) => ({
          ...m,
          sender: senderMap.get(m.senderId) || null,
        })),
      });
    } catch (error) {
      console.error('Fetch group messages error:', error);
      res.status(500).json({ error: 'Failed to load group messages' });
    }
  });

  // --- KJ MUSIC (SHARED LIBRARY; ADMIN-ONLY MUTATIONS) ---
  app.get('/api/music', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const tracks = await db
        .select()
        .from(musicTracks)
        .orderBy(desc(musicTracks.createdAt));

      res.json({ tracks });
    } catch (error) {
      console.error('Fetch music error:', error);
      res.status(500).json({ error: 'Failed to load KJ Music library' });
    }
  });

  app.post('/api/music', requireAuth, requireKjAdmin, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const { title, artist, album = 'KJ Studio', audioUrl, coverUrl = null, durationSeconds = 0 } = req.body || {};

      if (!title || !String(title).trim()) {
        return res.status(400).json({ error: 'Track title is required' });
      }
      if (!artist || !String(artist).trim()) {
        return res.status(400).json({ error: 'Artist name is required' });
      }
      if (!audioUrl || !String(audioUrl).startsWith('/api/media/')) {
        return res.status(400).json({ error: 'Valid uploaded audio file is required' });
      }

      const inserted = await db
        .insert(musicTracks)
        .values({
          title: String(title).trim().slice(0, 100),
          artist: String(artist).trim().slice(0, 100),
          album: String(album || 'KJ Studio').trim().slice(0, 100),
          audioUrl: String(audioUrl),
          coverUrl: coverUrl ? String(coverUrl) : null,
          durationSeconds: Math.max(0, Math.round(Number(durationSeconds) || 0)),
          uploadedBy: me.id,
        })
        .returning();

      broadcastAll({ type: 'music:updated', action: 'added', track: inserted[0] });
      return res.status(201).json({ track: inserted[0] });
    } catch (error) {
      console.error('Create music track error:', error);
      return res.status(500).json({ error: 'Failed to publish music track' });
    }
  });

  app.patch('/api/music/:id', requireAuth, requireKjAdmin, async (req: AuthRequest, res) => {
    try {
      const trackId = Number(req.params.id);
      const { title, artist, album, coverUrl } = req.body || {};
      const updates: Partial<typeof musicTracks.$inferInsert> = {};
      if (typeof title === 'string' && title.trim()) updates.title = title.trim().slice(0, 100);
      if (typeof artist === 'string' && artist.trim()) updates.artist = artist.trim().slice(0, 100);
      if (typeof album === 'string' && album.trim()) updates.album = album.trim().slice(0, 100);
      if (typeof coverUrl === 'string' || coverUrl === null) updates.coverUrl = coverUrl;

      const updated = await db
        .update(musicTracks)
        .set(updates)
        .where(eq(musicTracks.id, trackId))
        .returning();

      if (!updated[0]) {
        return res.status(404).json({ error: 'Track not found' });
      }

      broadcastAll({ type: 'music:updated', action: 'edited', track: updated[0] });
      return res.json({ track: updated[0] });
    } catch (error) {
      console.error('Update music error:', error);
      return res.status(500).json({ error: 'Failed to update track' });
    }
  });

  app.delete('/api/music/:id', requireAuth, requireKjAdmin, async (req: AuthRequest, res) => {
    try {
      const trackId = Number(req.params.id);
      const deleted = await db
        .delete(musicTracks)
        .where(eq(musicTracks.id, trackId))
        .returning();

      if (!deleted[0]) {
        return res.status(404).json({ error: 'Track not found' });
      }

      broadcastAll({ type: 'music:updated', action: 'deleted', trackId });
      return res.json({ ok: true });
    } catch (error) {
      console.error('Delete music error:', error);
      return res.status(500).json({ error: 'Failed to delete track' });
    }
  });

  // --- CALL LOGS & WEBRTC ICE CONFIG ---
  app.get('/api/calls/ice-config', requireAuth, (_req: AuthRequest, res) => {
    const iceServers: RTCIceServer[] = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ];
    const turnUrl = process.env.TURN_URL?.trim();
    const turnUser = process.env.TURN_USERNAME?.trim();
    const turnCred = process.env.TURN_CREDENTIAL?.trim();
    if (turnUrl) {
      iceServers.push({
        urls: turnUrl,
        ...(turnUser ? { username: turnUser } : {}),
        ...(turnCred ? { credential: turnCred } : {}),
      });
    }
    res.json({ iceServers, turnConfigured: Boolean(turnUrl) });
  });

  app.get('/api/calls/history', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = req.user!;
      const rows = await db
        .select()
        .from(callLogs)
        .where(or(eq(callLogs.callerId, me.id), eq(callLogs.calleeId, me.id)))
        .orderBy(desc(callLogs.startedAt))
        .limit(50);

      const peerIds = Array.from(
        new Set(rows.map((r) => (r.callerId === me.id ? r.calleeId : r.callerId)))
      );
      const peerUsers = peerIds.length
        ? await db.select().from(users).where(inArray(users.id, peerIds))
        : [];
      const userMap = new Map(peerUsers.map((u) => [u.id, sanitizeUser(u)]));

      res.json({
        calls: rows.map((c) => {
          const peerId = c.callerId === me.id ? c.calleeId : c.callerId;
          const peer = userMap.get(peerId);
          return {
            ...c,
            direction: c.callerId === me.id ? 'outgoing' : 'incoming',
            peer: peer ? { ...peer, online: isUserOnline(peer.id) } : null,
          };
        }),
      });
    } catch (error) {
      console.error('Fetch call logs error:', error);
      res.status(500).json({ error: 'Failed to load call history' });
    }
  });
}
