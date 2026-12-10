import type { Permissions } from './admin.ts';
import { z } from 'zod';

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,24}$/, 'Use 3–24 letters, numbers or underscores.');

export const displayNameSchema = z.string().trim().min(1, 'Enter a display name.').max(40, 'At most 40 characters.');

/** Length matters more than composition rules (NIST SP 800-63B). */
export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters.')
  .max(256, 'At most 256 characters.');

export const setupRequest = z.object({
  setupToken: z.string().trim().min(1, 'Enter the setup code from the server console.'),
  username: usernameSchema,
  displayName: displayNameSchema,
  password: passwordSchema,
});

export const loginRequest = z.object({
  username: z.string().trim().toLowerCase().min(1, 'Enter your username.').max(64),
  password: z.string().min(1, 'Enter your password.').max(256),
});

export const registerRequest = z.object({
  inviteCode: z.string().trim().min(1, 'Enter your invite code.').max(128),
  username: usernameSchema,
  displayName: displayNameSchema,
  password: passwordSchema,
});

export const createInviteRequest = z.object({
  note: z.string().trim().max(100).default(''),
  expiresInDays: z.number().int().min(1).max(30).default(7),
});

export type SetupRequest = z.input<typeof setupRequest>;
export type LoginRequest = z.input<typeof loginRequest>;
export type RegisterRequest = z.input<typeof registerRequest>;
export type CreateInviteRequest = z.input<typeof createInviteRequest>;

export interface MeResponse {
  user: {
    id: string;
    username: string;
    displayName: string;
    role: 'admin' | 'member';
    /** What this person may do (admins: everything). */
    permissions: Permissions;
  };
}

export interface InviteSummary {
  id: string;
  note: string;
  createdAt: string;
  expiresAt: string;
  usedBy: string | null;
  usedAt: string | null;
  status: 'active' | 'used' | 'expired';
}
