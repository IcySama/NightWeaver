import { llmSettingsSchema, type LlmStatus } from '@nightweaver/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../http/context.ts';
import { LlmError } from '../llm/lmstudio.ts';
import { getLlmSettings, pickModel, saveLlmSettings } from '../llm/settings.ts';
import { audit } from '../audit.ts';
import { currentUser, requireAdmin, requireUser } from '../http/session.ts';
import { jsonBody } from '../http/validate.ts';

export const llmRoutes = new Hono<AppEnv>()
  .use(requireUser)

  .get('/status', async (c) => {
    const { db, llm } = c.var.deps;
    const settings = getLlmSettings(db);
    try {
      const models = await llm.listModels();
      const status: LlmStatus = { reachable: true, error: null, models, activeModel: pickModel(models, settings.model)?.key ?? null, settings };
      return c.json(status);
    } catch (e) {
      const status: LlmStatus = { reachable: false, error: e instanceof LlmError ? e.message : 'Cannot reach LM Studio.', models: [], activeModel: null, settings };
      return c.json(status);
    }
  })

  // Generation settings apply to everyone on this NightWeaver, so only the admin changes them.
  .put('/settings', requireAdmin, jsonBody(llmSettingsSchema), (c) => {
    const settings = c.req.valid('json');
    saveLlmSettings(c.var.deps.db, settings);
    audit(c.var.deps.db, currentUser(c), 'engine.settings', null, { ...settings });
    return c.json({ settings });
  });
