import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type BetterSqlite3 from 'better-sqlite3';

export interface BackupInfo {
  name: string;
  bytes: number;
  createdAt: Date;
}

const DAY = 24 * 60 * 60 * 1000;
const NAME = /^nightweaver-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2})\.db$/;

/**
 * Daily snapshots of the database into <dataDir>/backups, keeping the newest `keep`.
 *
 * SQLite's online backup copies a consistent database while the app keeps running. Portraits
 * live in <dataDir>/assets, which is content-addressed and only ever grows, so any snapshot
 * plus the current assets folder restores cleanly.
 *
 * Backups stay on the host machine on purpose: the app has no way to download them, because
 * they contain everyone's chats and the admin must not be able to read those.
 */
export class Backups {
  readonly dir: string;
  readonly keep: number;
  private readonly sqlite: BetterSqlite3.Database;
  private running: Promise<BackupInfo> | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(sqlite: BetterSqlite3.Database, dataDir: string, keep: number) {
    this.sqlite = sqlite;
    this.dir = join(dataDir, 'backups');
    this.keep = keep;
  }

  get enabled() {
    return this.keep > 0;
  }

  async list(): Promise<BackupInfo[]> {
    let names: string[];
    try {
      names = await readdir(this.dir);
    } catch {
      return [];
    }
    const out: BackupInfo[] = [];
    for (const name of names) {
      const m = NAME.exec(name);
      if (!m) continue;
      const s = await stat(join(this.dir, name)).catch(() => null);
      if (!s) continue;
      const [date, time] = m[1]!.split('T');
      out.push({ name, bytes: s.size, createdAt: new Date(`${date}T${time!.replaceAll('-', ':')}Z`) });
    }
    return out.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  /** Takes a snapshot now. Concurrent calls share one run. */
  run(): Promise<BackupInfo> {
    this.running ??= this.snapshot().finally(() => (this.running = null));
    return this.running;
  }

  private async snapshot(): Promise<BackupInfo> {
    await mkdir(this.dir, { recursive: true });
    const createdAt = new Date();
    const name = `nightweaver-${createdAt.toISOString().slice(0, 19).replaceAll(':', '-')}.db`;
    const tmp = join(this.dir, `${name}.partial`);
    await this.sqlite.backup(tmp);
    await rename(tmp, join(this.dir, name));
    await this.prune();
    const { size } = await stat(join(this.dir, name));
    return { name, bytes: size, createdAt };
  }

  private async prune() {
    const all = await this.list();
    for (const old of all.slice(Math.max(this.keep, 1))) await rm(join(this.dir, old.name), { force: true });
  }

  /** Backs up when the newest snapshot is a day old (checked at start and every hour). */
  start(onError: (e: unknown) => void = console.error) {
    if (!this.enabled) return;
    const check = async () => {
      const [latest] = await this.list();
      if (!latest || Date.now() - latest.createdAt.getTime() >= DAY) await this.run();
    };
    const tick = () => void check().catch(onError);
    tick();
    this.timer = setInterval(tick, 60 * 60 * 1000);
    this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
  }
}
