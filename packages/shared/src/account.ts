/** Automatic database backups, as shown to the admin. Backups cannot be downloaded through the app. */
export interface BackupStatus {
  enabled: boolean;
  /** How many daily snapshots are kept. */
  keep: number;
  /** Where they are on the host machine. */
  folder: string;
  backups: { name: string; bytes: number; createdAt: string }[];
}
