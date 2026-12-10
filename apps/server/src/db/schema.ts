import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { MEMBER_DEFAULT_PERMISSIONS, type Permissions } from '@nightweaver/shared';

const id = () => text('id').primaryKey().$defaultFn(() => crypto.randomUUID());
const createdAt = () => integer('created_at', { mode: 'timestamp_ms' }).notNull().default(sql`(unixepoch('subsec') * 1000)`);

export const users = sqliteTable('users', {
  id: id(),
  /** Lowercase login name, unique. */
  username: text('username').notNull().unique(),
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ['admin', 'member'] }).notNull().default('member'),
  /** What a member may do beyond chatting; admins can always do everything. */
  permissions: text('permissions', { mode: 'json' }).$type<Permissions>().notNull().default(MEMBER_DEFAULT_PERMISSIONS),
  /** Set when an admin disables the account: no sign-in, all sessions ended. */
  disabledAt: integer('disabled_at', { mode: 'timestamp_ms' }),
  createdAt: createdAt(),
});

/** One-time password reset links an admin creates for someone. Only the hash is stored. */
export const passwordResets = sqliteTable('password_resets', {
  id: id(),
  tokenHash: text('token_hash').notNull().unique(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  usedAt: integer('used_at', { mode: 'timestamp_ms' }),
});

/** Messages from the admin shown to everyone as a banner until dismissed or expired. */
export const announcements = sqliteTable('announcements', {
  id: id(),
  title: text('title').notNull(),
  body: text('body').notNull().default(''),
  level: text('level', { enum: ['info', 'warning'] }).notNull().default('info'),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
});

export const announcementDismissals = sqliteTable(
  'announcement_dismissals',
  {
    announcementId: text('announcement_id').notNull().references(() => announcements.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.announcementId, t.userId] })],
);

/** What admins did, and when. Never contains chat content. */
export const auditLog = sqliteTable(
  'audit_log',
  {
    id: id(),
    actorId: text('actor_id').references(() => users.id, { onDelete: 'set null' }),
    /** Kept so the log stays readable after an account is deleted. */
    actorName: text('actor_name').notNull().default(''),
    action: text('action').notNull(),
    targetUserId: text('target_user_id').references(() => users.id, { onDelete: 'set null' }),
    targetName: text('target_name'),
    details: text('details', { mode: 'json' }).$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index('audit_log_created_idx').on(t.createdAt)],
);

export const sessions = sqliteTable(
  'sessions',
  {
    /** SHA-256 of the session token; the raw token only ever lives in the cookie. */
    tokenHash: text('token_hash').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }).notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    userAgent: text('user_agent').notNull().default(''),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const invites = sqliteTable('invites', {
  id: id(),
  /** SHA-256 of the invite code; the code is shown once when created. */
  codeHash: text('code_hash').notNull().unique(),
  note: text('note').notNull().default(''),
  createdBy: text('created_by').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  usedBy: text('used_by').references(() => users.id, { onDelete: 'set null' }),
  usedAt: integer('used_at', { mode: 'timestamp_ms' }),
});

export type User = typeof users.$inferSelect;

export const characters = sqliteTable(
  'characters',
  {
    id: id(),
    ownerId: text('owner_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    nickname: text('nickname').notNull().default(''),
    description: text('description').notNull().default(''),
    personality: text('personality').notNull().default(''),
    scenario: text('scenario').notNull().default(''),
    firstMessage: text('first_message').notNull().default(''),
    alternateGreetings: text('alternate_greetings', { mode: 'json' }).$type<string[]>().notNull().default([]),
    exampleMessages: text('example_messages').notNull().default(''),
    systemPrompt: text('system_prompt').notNull().default(''),
    postHistoryInstructions: text('post_history_instructions').notNull().default(''),
    creatorNotes: text('creator_notes').notNull().default(''),
    creator: text('creator').notNull().default(''),
    characterVersion: text('character_version').notNull().default(''),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull().default([]),
    /** Where the card came from (e.g. its Character Tavern page), entered by the importer. */
    sourceUrl: text('source_url').notNull().default(''),
    /** Card format it was imported from. */
    sourceSpec: text('source_spec', { enum: ['v1', 'v2', 'v3'] }).notNull(),
    /** Original card JSON, kept for lossless export. */
    rawCard: text('raw_card', { mode: 'json' }).notNull(),
    characterBook: text('character_book', { mode: 'json' }),
    /** SHA-256 of the portrait in the asset store, if any. */
    avatarHash: text('avatar_hash'),
    visibility: text('visibility', { enum: ['private', 'friends', 'public'] }).notNull().default('private'),
    createdAt: createdAt(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull().default(sql`(unixepoch('subsec') * 1000)`),
  },
  (t) => [index('characters_owner_idx').on(t.ownerId)],
);

export const chats = sqliteTable(
  'chats',
  {
    id: id(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    characterId: text('character_id').notNull().references(() => characters.id, { onDelete: 'cascade' }),
    /** Leaf of the active conversation path. */
    headMessageId: text('head_message_id'),
    createdAt: createdAt(),
    /** Last activity, for sorting the chat list. */
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull().default(sql`(unixepoch('subsec') * 1000)`),
  },
  (t) => [index('chats_user_idx').on(t.userId, t.updatedAt)],
);

/**
 * Messages form a tree (parent_id) so regenerations and edits can become siblings later.
 * The visible conversation is the path from chats.head_message_id up to the root.
 */
export const messages = sqliteTable(
  'messages',
  {
    id: id(),
    chatId: text('chat_id').notNull().references(() => chats.id, { onDelete: 'cascade' }),
    parentId: text('parent_id'),
    /** The child on the path last shown, so returning to this branch restores what followed. */
    activeChildId: text('active_child_id'),
    role: text('role', { enum: ['user', 'assistant'] }).notNull(),
    content: text('content').notNull().default(''),
    /** Model reasoning, kept apart from the visible reply. */
    reasoning: text('reasoning').notNull().default(''),
    status: text('status', { enum: ['complete', 'pending', 'streaming', 'error', 'cancelled'] }).notNull().default('complete'),
    error: text('error'),
    model: text('model'),
    /** How the character feels after this reply, e.g. 'flustered'. Filled by a small follow-up request. */
    mood: text('mood'),
    moodEmoji: text('mood_emoji'),
    createdAt: createdAt(),
  },
  (t) => [index('messages_chat_idx').on(t.chatId), index('messages_parent_idx').on(t.parentId)],
);

/**
 * Rolling memory: a summary of a chat's story up to and including `upToMessageId`. Because it is
 * tied to a message, it only applies to branches that contain that message.
 */
export const chatSummaries = sqliteTable(
  'chat_summaries',
  {
    id: id(),
    chatId: text('chat_id').notNull().references(() => chats.id, { onDelete: 'cascade' }),
    upToMessageId: text('up_to_message_id').notNull().references(() => messages.id, { onDelete: 'cascade' }),
    content: text('content').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('chat_summaries_chat_idx').on(t.chatId)],
);

export type ChatSummaryRow = typeof chatSummaries.$inferSelect;

/**
 * How a user reacted to a character in Discover: 'like' saves it (bookmarks), 'pass' hides it
 * from the deck until passes are reset. One reaction per user and character.
 */
export const characterReactions = sqliteTable(
  'character_reactions',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    characterId: text('character_id').notNull().references(() => characters.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['like', 'pass'] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.characterId] })],
);

/** Small instance-wide settings stored as JSON (e.g. the selected model). */
export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).notNull(),
});

export type Character = typeof characters.$inferSelect;
export type Chat = typeof chats.$inferSelect;
export type Message = typeof messages.$inferSelect;
