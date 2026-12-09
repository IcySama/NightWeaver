import { z } from 'zod';
import { passwordSchema } from './auth.ts';

/**
 * What a member may do beyond chatting. Admins can always do everything.
 * New members start with MEMBER_DEFAULT_PERMISSIONS.
 */
export const PERMISSIONS = ['importCharacters', 'shareWithEveryone', 'createInvites'] as const;
export type Permission = (typeof PERMISSIONS)[number];
export type Permissions = Record<Permission, boolean>;

export const MEMBER_DEFAULT_PERMISSIONS: Permissions = { importCharacters: true, shareWithEveryone: false, createInvites: false };
export const ALL_PERMISSIONS: Permissions = { importCharacters: true, shareWithEveryone: true, createInvites: true };

export const PERMISSION_LABELS: Record<Permission, { label: string; hint: string }> = {
  importCharacters: { label: 'Import characters', hint: 'Add character cards to their own library.' },
  shareWithEveryone: { label: 'Share with everyone', hint: "Put their characters into everyone's Discover deck." },
  createInvites: { label: 'Invite people', hint: 'Create invite codes for new accounts.' },
};

/** One account, as the admin sees it. Counts only: chat content is never shown to admins. */
export interface AdminUser {
  id: string;
  username: string;
  displayName: string;
  role: 'admin' | 'member';
  permissions: Permissions;
  disabled: boolean;
  createdAt: string;
  /** Latest activity on any of their sessions (about hourly precision). */
  lastActiveAt: string | null;
  sessions: number;
  characters: number;
  chats: number;
  messages: number;
  isYou: boolean;
}

export const updateUserRequest = z
  .object({
    role: z.enum(['admin', 'member']).optional(),
    permissions: z.object({ importCharacters: z.boolean(), shareWithEveryone: z.boolean(), createInvites: z.boolean() }).partial().optional(),
    disabled: z.boolean().optional(),
  })
  .refine((v) => v.role !== undefined || v.permissions !== undefined || v.disabled !== undefined, 'Nothing to change.');
export type UpdateUserRequest = z.input<typeof updateUserRequest>;

export interface PasswordResetLink {
  /** Path to open in the app, e.g. /reset?token=… */
  path: string;
  expiresAt: string;
}

export const resetPasswordRequest = z.object({ token: z.string().trim().min(10).max(200), password: passwordSchema });
export type ResetPasswordRequest = z.input<typeof resetPasswordRequest>;

export type AnnouncementLevel = 'info' | 'warning';

export interface Announcement {
  id: string;
  title: string;
  body: string;
  level: AnnouncementLevel;
  createdAt: string;
  expiresAt: string | null;
  author: string | null;
}

export const createAnnouncementRequest = z.object({
  title: z.string().trim().min(1, 'Give it a title.').max(80, 'At most 80 characters.'),
  body: z.string().trim().max(1000, 'At most 1000 characters.').default(''),
  level: z.enum(['info', 'warning']).default('info'),
  /** Hide it automatically after this many hours; omit to keep it until deleted. */
  expiresInHours: z.number().int().min(1).max(24 * 90).nullable().default(null),
});
export type CreateAnnouncementRequest = z.input<typeof createAnnouncementRequest>;

export interface AdminAnnouncement extends Announcement {
  /** How many people dismissed it. */
  dismissals: number;
  active: boolean;
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: string | null;
  action: string;
  target: string | null;
  details: Record<string, unknown>;
}

export interface ServerOverview {
  version: string;
  node: string;
  startedAt: string;
  users: { total: number; admins: number; disabled: number; activeLastWeek: number };
  content: { characters: number; sharedCharacters: number; chats: number; messages: number };
  llm: { reachable: boolean; model: string | null; error: string | null; running: number; waiting: number; concurrency: number };
  /** Bytes; null when it could not be measured. */
  storage: { database: number | null; assets: number | null; backups: number | null; diskFree: number | null; diskTotal: number | null };
  lastBackupAt: string | null;
}
