import { llmSettingsSchema, type LlmModel, type LlmSettings } from '@nightweaver/shared';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/index.ts';
import { appSettings } from '../db/schema.ts';

const KEY = 'llm';

export function getLlmSettings(db: Db): LlmSettings {
  const row = db.select().from(appSettings).where(eq(appSettings.key, KEY)).get();
  const parsed = llmSettingsSchema.safeParse(row?.value ?? {});
  return parsed.success ? parsed.data : llmSettingsSchema.parse({});
}

export function saveLlmSettings(db: Db, settings: LlmSettings) {
  db.insert(appSettings).values({ key: KEY, value: settings }).onConflictDoUpdate({ target: appSettings.key, set: { value: settings } }).run();
}

/** The chosen model if it exists; otherwise a loaded chat model; otherwise the first one. */
export function pickModel(models: LlmModel[], preferred: string): LlmModel | null {
  return models.find((m) => m.key === preferred) ?? models.find((m) => m.loaded) ?? models[0] ?? null;
}

/** LM Studio loads models just-in-time with this context unless configured otherwise. */
export const DEFAULT_LOADED_CONTEXT = 8192;
