import type { Context } from 'hono';
import type { Config } from '../config.ts';
import type { Db } from '../db/index.ts';
import type { SessionUser } from '../auth/sessions.ts';
import type { RateLimiter } from '../auth/rate-limit.ts';

export interface SetupState {
  /** One-time code printed to the server console while no admin exists; null once setup is complete. */
  token: string | null;
}

export interface Deps {
  db: Db;
  config: Config;
  setup: SetupState;
  limits: {
    /** Auth attempts per client IP. */
    ip: RateLimiter;
    /** Failed logins per username. */
    username: RateLimiter;
  };
  /** Overridable for tests, where there is no socket. */
  clientIp: (c: Context) => string;
}

export type AppEnv = {
  Variables: {
    deps: Deps;
    user: SessionUser | null;
    sessionToken: string | null;
  };
};
