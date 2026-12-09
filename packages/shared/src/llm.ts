import { z } from 'zod';

export interface LlmModel {
  key: string;
  displayName: string;
  loaded: boolean;
  /** Context length of the loaded instance, if loaded. */
  loadedContext: number | null;
  maxContext: number | null;
  supportsReasoning: boolean;
}

export const llmSettingsSchema = z.object({
  /** Empty = use whichever chat model is loaded, else the first available. */
  model: z.string().max(300).default(''),
  temperature: z.number().min(0).max(2).default(0.9),
  topP: z.number().min(0.05).max(1).default(0.95),
  maxTokens: z.number().int().min(32).max(4096).default(600),
  reasoning: z.boolean().default(false),
});

export type LlmSettings = z.output<typeof llmSettingsSchema>;

export interface LlmStatus {
  reachable: boolean;
  /** User-safe explanation when not reachable. */
  error: string | null;
  models: LlmModel[];
  /** The model replies will use, or null if none is available. */
  activeModel: string | null;
  settings: LlmSettings;
}
