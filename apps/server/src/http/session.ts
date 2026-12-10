import type { Permission } from '@nightweaver/shared';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createSession, validateSession } from '../auth/sessions.ts';
import type { AppEnv } from './context.ts';
import { viaTrustedProxy } from './proxy.ts';
import { forbidden, unauthenticated } from './errors.ts';

export const SESSION_COOKIE = 'nw_session';

function isHttps(c: Context<AppEnv>): boolean {
  if (new URL(c.req.url).protocol === 'https:') return true;
  const { trustProxy, publicUrl } = c.var.deps.config;
  if (!viaTrustedProxy(c, trustProxy)) return false;
  if (c.req.header('x-forwarded-proto') === 'https') return true;
  // Not every proxy sends X-Forwarded-Proto; the configured public HTTPS address settles it.
  return publicUrl?.protocol === 'https:' && c.req.header('host') === publicUrl.host;
}

function writeCookie(c: Context<AppEnv>, token: string, expires: Date) {
  setCookie(c, SESSION_COOKIE, token, { httpOnly: true, sameSite: 'Lax', path: '/', secure: isHttps(c), expires });
}

/** Loads the signed-in user (if any) for every API request. */
export const loadSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set('user', null);
  c.set('sessionToken', null);
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    const result = validateSession(c.var.deps.db, token);
    if (result) {
      c.set('user', result.user);
      c.set('sessionToken', token);
      if (result.renewed) writeCookie(c, token, result.expiresAt);
    } else {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
    }
  }
  await next();
};

export function startSession(c: Context<AppEnv>, userId: string) {
  const { token, expiresAt } = createSession(c.var.deps.db, userId, c.req.header('user-agent') ?? '');
  writeCookie(c, token, expiresAt);
}

export function clearSessionCookie(c: Context<AppEnv>) {
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: isHttps(c) });
}

export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.var.user) throw unauthenticated();
  await next();
};

export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.var.user) throw unauthenticated();
  if (c.var.user.role !== 'admin') throw forbidden();
  await next();
};

/** Requires a permission the admin can grant to members (admins always have it). */
export const requirePermission =
  (permission: Permission): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    if (!c.var.user) throw unauthenticated();
    if (!c.var.user.permissions[permission]) throw forbidden();
    await next();
  };

/** The signed-in user; only call behind requireUser. */
export function currentUser(c: Context<AppEnv>) {
  const user = c.var.user;
  if (!user) throw unauthenticated();
  return user;
}
