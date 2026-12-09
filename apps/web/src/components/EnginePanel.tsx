import type { LlmSettings } from '@nightweaver/shared';
import { useQuery } from '@tanstack/react-query';
import { Cpu } from 'lucide-react';
import { useEffect, useState } from 'react';
import { llmStatusQuery, useSaveLlmSettings } from '../lib/queries.ts';
import { Alert, Button, cx } from './ui.tsx';

/** LM Studio connection status and (for admins) generation settings. */
export function EnginePanel({ canEdit }: { canEdit: boolean }) {
  const { data: status, isPending } = useQuery(llmStatusQuery);
  const save = useSaveLlmSettings();
  const [draft, setDraft] = useState<LlmSettings | null>(null);
  useEffect(() => {
    if (status && !draft) setDraft(status.settings);
  }, [status, draft]);

  const active = status?.models.find((m) => m.key === status.activeModel);
  const dirty = draft && status && JSON.stringify(draft) !== JSON.stringify(status.settings);
  const set = <K extends keyof LlmSettings>(k: K, v: LlmSettings[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  return (
    <section className="rounded-3xl border border-ink-800 bg-ink-900/70 p-5">
      <h2 className="flex items-center gap-2 text-lg font-medium">
        <Cpu className="size-5 text-moon" /> AI engine
      </h2>

      <div className="mt-3 flex items-start gap-3 rounded-2xl bg-ink-850 p-3">
        <span className={cx('mt-1.5 size-2.5 shrink-0 rounded-full', isPending ? 'bg-mist-500' : status?.reachable ? 'bg-emerald-400 shadow-[0_0_10px] shadow-emerald-400/60' : 'bg-danger')} />
        <div className="min-w-0 text-sm">
          {isPending ? (
            <p className="text-mist-400">Checking LM Studio…</p>
          ) : status?.reachable ? (
            <>
              <p className="font-medium">LM Studio connected</p>
              <p className="text-mist-400">
                {active ? (
                  <>
                    {active.displayName} · {active.loaded ? `loaded, ${Math.round((active.loadedContext ?? 0) / 1024)}k context` : 'loads on first message'}
                  </>
                ) : (
                  'No chat model found. Download one in LM Studio.'
                )}
              </p>
            </>
          ) : (
            <>
              <p className="font-medium text-danger">LM Studio not reachable</p>
              <p className="text-mist-400">{status?.error} Start LM Studio and enable its local server (Developer tab).</p>
            </>
          )}
        </div>
      </div>

      {draft && status && (
        <div className="mt-5 flex flex-col gap-5">
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-mist-400">Model</span>
            <select
              disabled={!canEdit}
              value={draft.model}
              onChange={(e) => set('model', e.target.value)}
              className="h-12 rounded-xl border border-ink-700 bg-ink-900 px-3 text-[16px] disabled:opacity-60"
            >
              <option value="">Automatic (loaded model)</option>
              {status.models.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.displayName}
                  {m.loaded ? ' · loaded' : ''}
                </option>
              ))}
            </select>
          </label>

          <Slider label="Creativity" hint="Temperature" min={0} max={1.5} step={0.05} value={draft.temperature} format={(v) => v.toFixed(2)} disabled={!canEdit} onChange={(v) => set('temperature', v)} />
          <Slider label="Reply length" hint="Max tokens" min={128} max={2048} step={32} value={draft.maxTokens} format={(v) => `${v}`} disabled={!canEdit} onChange={(v) => set('maxTokens', v)} />

          <label className={cx('flex items-center justify-between gap-4', !canEdit && 'opacity-60')}>
            <span>
              <span className="block text-sm font-medium">Reasoning</span>
              <span className="block text-xs text-mist-500">Let the model think before replying. Slower; off is better for roleplay.</span>
            </span>
            <input type="checkbox" disabled={!canEdit} checked={draft.reasoning} onChange={(e) => set('reasoning', e.target.checked)} className="size-5 accent-[var(--color-moon)]" />
          </label>

          {save.error && <Alert>{save.error.message}</Alert>}
          {canEdit ? (
            <Button variant="ghost" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(draft, { onSuccess: (r) => setDraft(r.settings) })}>
              {dirty ? 'Save settings' : 'Saved'}
            </Button>
          ) : (
            <p className="text-xs text-mist-500">Only the admin can change these settings.</p>
          )}
        </div>
      )}
    </section>
  );
}

function Slider(p: { label: string; hint: string; min: number; max: number; step: number; value: number; format: (v: number) => string; disabled: boolean; onChange: (v: number) => void }) {
  return (
    <label className={cx('flex flex-col gap-2', p.disabled && 'opacity-60')}>
      <span className="flex items-baseline justify-between text-sm">
        <span className="font-medium">
          {p.label} <span className="text-xs font-normal text-mist-500">{p.hint}</span>
        </span>
        <span className="tabular-nums text-mist-200">{p.format(p.value)}</span>
      </span>
      <input type="range" min={p.min} max={p.max} step={p.step} value={p.value} disabled={p.disabled} onChange={(e) => p.onChange(Number(e.target.value))} className="accent-[var(--color-moon)]" />
    </label>
  );
}
