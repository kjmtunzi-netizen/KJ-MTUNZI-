import { relations } from 'drizzle-orm';
import {
  boolean,
  customType,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  username: text('username').notNull().unique(),
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash'),
  bio: text('bio').notNull().default('Available on KJ CONNECT'),
  avatarUrl: text('avatar_url'),
  role: text('role').notNull().default('member'),
  lastSeenAt: timestamp('last_seen_at').defaultNow(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const mediaObjects = pgTable('media_objects', {
  id: text('id').primaryKey(),
  uploaderId: integer('uploader_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  category: text('category').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const mediaChunks = pgTable('media_chunks', {
  id: serial('id').primaryKey(),
  mediaId: text('media_id')
    .references(() => mediaObjects.id, { onDelete: 'cascade' })
    .notNull(),
  chunkIndex: integer('chunk_index').notNull(),
  data: bytea('data').notNull(),
});

export const groups = pgTable('groups', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  avatarUrl: text('avatar_url'),
  isPublic: boolean('is_public').notNull().default(true),
  inviteCode: text('invite_code').notNull().unique(),
  createdBy: integer('created_by')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const groupMembers = pgTable(
  'group_members',
  {
    id: serial('id').primaryKey(),
    groupId: integer('group_id')
      .references(() => groups.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('member'),
    joinedAt: timestamp('joined_at').defaultNow(),
  },
  (table) => [uniqueIndex('group_members_group_user_idx').on(table.groupId, table.userId)]
);

export const messages = pgTable('messages', {
  id: serial('id').primaryKey(),
  clientMsgId: text('client_msg_id'),
  senderId: integer('sender_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  recipientId: integer('recipient_id').references(() => users.id, { onDelete: 'cascade' }),
  groupId: integer('group_id').references(() => groups.id, { onDelete: 'cascade' }),
  type: text('type').notNull().default('text'),
  content: text('content').notNull().default(''),
  mediaUrl: text('media_url'),
  mediaDuration: integer('media_duration'),
  readAt: timestamp('read_at'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const musicTracks = pgTable('music_tracks', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  artist: text('artist').notNull(),
  album: text('album').notNull().default('KJ Studio'),
  audioUrl: text('audio_url').notNull(),
  coverUrl: text('cover_url'),
  durationSeconds: integer('duration_seconds').notNull().default(0),
  uploadedBy: integer('uploaded_by')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const callLogs = pgTable('call_logs', {
  id: serial('id').primaryKey(),
  callerId: integer('caller_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  calleeId: integer('callee_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  callType: text('call_type').notNull().default('video'),
  status: text('status').notNull().default('ringing'),
  startedAt: timestamp('started_at').defaultNow(),
  endedAt: timestamp('ended_at'),
});

export const usersRelations = relations(users, ({ many }) => ({
  sentMessages: many(messages),
  groupMemberships: many(groupMembers),
  uploadedTracks: many(musicTracks),
}));

export const groupsRelations = relations(groups, ({ many, one }) => ({
  members: many(groupMembers),
  messages: many(messages),
  creator: one(users, {
    fields: [groups.createdBy],
    references: [users.id],
  }),
}));

export const groupMembersRelations = relations(groupMembers, ({ one }) => ({
  group: one(groups, {
    fields: [groupMembers.groupId],
    references: [groups.id],
  }),
  user: one(users, {
    fields: [groupMembers.userId],
    references: [users.id],
  }),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  sender: one(users, {
    fields: [messages.senderId],
    references: [users.id],
  }),
  group: one(groups, {
    fields: [messages.groupId],
    references: [groups.id],
  }),
}));
