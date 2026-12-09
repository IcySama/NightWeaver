import { resolve } from 'node:path';
import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NW_HOST: z.string().default('0.0.0.0'),
  NW_PORT: z.coerce.number().int().min(1).max(65535).default(8420),
  /** Where the database and uploaded assets live. */
  NW_DATA_DIR: z.string().default(resolve(import.meta.dirname, '../../../data')),
  NW_LMSTUDIO_URL: z.url().default('http://127.0.0.1:1234'),
  /** Only enable behind a reverse proxy you control (Tailscale Serve, Caddy). */
  NW_TRUST_PROXY: bool.default(false),
  /** The HTTPS address people use through the proxy, e.g. https://pc.tailnet.ts.net. */
  NW_PUBLIC_URL: z.url({ protocol: /^https?$/ }).optional(),
  /** Replies generated at the same time. LM Studio's default is 4 parallel slots. */
  /** Daily database snapshots to keep in <dataDir>/backups. 0 turns automatic backups off. */
  NW_BACKUP_KEEP: z.coerce.number().int().min(0).max(365).default(7),
  NW_LLM_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
});

export type Config = {
  host: string;
  port: number;
  dataDir: string;
  lmStudioUrl: string;
  trustProxy: boolean;
  publicUrl: URL | null;
  llmConcurrency: number;
  backupKeep: number;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  }
  const e = parsed.data;
  return { host: e.NW_HOST, port: e.NW_PORT, dataDir: resolve(e.NW_DATA_DIR), lmStudioUrl: e.NW_LMSTUDIO_URL, trustProxy: e.NW_TRUST_PROXY, publicUrl: e.NW_PUBLIC_URL ? new URL(e.NW_PUBLIC_URL) : null, llmConcurrency: e.NW_LLM_CONCURRENCY, backupKeep: e.NW_BACKUP_KEEP };
}
