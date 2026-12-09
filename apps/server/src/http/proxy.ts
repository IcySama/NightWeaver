import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context } from 'hono';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * True when forwarded headers (X-Forwarded-For/-Proto) on this request can be believed:
 * NW_TRUST_PROXY is on and the connection comes from this machine, where Tailscale Serve or
 * Caddy runs. Someone on the LAN talking to the port directly cannot fake them.
 */
export function viaTrustedProxy(c: Context, trustProxy: boolean): boolean {
  if (!trustProxy) return false;
  try {
    return LOOPBACK.has(getConnInfo(c).remote.address ?? '');
  } catch {
    return false;
  }
}
