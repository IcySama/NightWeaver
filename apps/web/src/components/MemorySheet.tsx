import type { ChatMemoryInfo } from '@nightweaver/shared';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api.ts';
import { Sheet } from './Sheet.tsx';
import { Alert, Button, cx } from './ui.tsx';

export const chatMemoryQuery = (chatId: string) =>
  queryOptions({ queryKey: ['chats', chatId, 'memory'], queryFn: () => api<ChatMemoryInfo>(`/chats/${chatId}/memory`) });

/** What the character remembers: the story so far, lorebook hits, and how full the context is. */
export function MemorySheet({ chatId, characterName, open, onClose }: { chatId: string; characterName: string; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const { data, error, isPending } = useQuery({
    ...chatMemoryQuery(chatId),
    enabled: open,
    // While a summary is being written in the background, check back for it.
    refetchInterval: (q) => (q.state.data?.summarizing ? 2000 : false),
  });
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setDraft(data?.summary?.content ?? '');
  }, [data?.summary?.content, editing]);

  const set = (info: ChatMemoryInfo) => qc.setQueryData(chatMemoryQuery(chatId).queryKey, info);
  const summarize = useMutation({ mutationFn: () => api<ChatMemoryInfo>(`/chats/${chatId}/memory/summarize`, { method: 'POST' }), onSuccess: set });
  const save = useMutation({
    mutationFn: (content: string) => api<ChatMemoryInfo>(`/chats/${chatId}/memory`, { method: 'PUT', body: { content } }),
    onSuccess: (info) => {
      set(info);
      setEditing(false);
    },
  });
  const forget = useMutation({ mutationFn: () => api<ChatMemoryInfo>(`/chats/${chatId}/memory`, { method: 'DELETE' }), onSuccess: set });
  const failure = error ?? summarize.error ?? save.error ?? forget.error;

  return (
    <Sheet open={open} onClose={onClose} title="Memory">
      <div className="flex flex-col gap-6 pb-1">
        {failure && <Alert>{failure.message}</Alert>}
        {isPending && !error && <div className="h-40 animate-pulse rounded-2xl bg-ink-850" />}
        {data && (
          <>
            <ContextMeter info={data} />

            <section>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="font-display text-lg">Story so far</h3>
                {data.summary && !editing && (
                  <button onClick={() => setEditing(true)} className="text-sm text-moon hover:underline">
                    Edit
                  </button>
                )}
              </div>
              {data.summarizing || summarize.isPending ? (
                <p className="flex items-center gap-2 rounded-2xl border border-ink-800 bg-ink-850 p-4 text-sm text-mist-400">
                  <Sparkles className="size-4 animate-pulse text-moon" /> Writing the summary…
                </p>
              ) : editing ? (
                <div className="flex flex-col gap-2">
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    rows={8}
                    className="w-full resize-y rounded-2xl border border-moon/40 bg-ink-900 px-4 py-3 text-[16px] leading-relaxed text-mist-50 focus:border-moon/70 focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <Button variant="quiet" className="h-10 px-4" onClick={() => setEditing(false)}>
                      Cancel
                    </Button>
                    <Button className="h-10 px-4" loading={save.isPending} disabled={!draft.trim()} onClick={() => save.mutate(draft)}>
                      Save
                    </Button>
                  </div>
                </div>
              ) : data.summary ? (
                <>
                  <p className="whitespace-pre-wrap rounded-2xl border border-ink-800 bg-ink-850 p-4 text-[15px] leading-relaxed text-mist-200">{data.summary.content}</p>
                  <p className="mt-2 text-xs text-mist-500">
                    Covers the first {data.summary.coveredMessages} messages of this branch. {characterName} sees this instead of those messages.
                  </p>
                </>
              ) : (
                <p className="rounded-2xl border border-dashed border-ink-700 p-4 text-sm leading-relaxed text-mist-400">
                  No summary yet. When the conversation grows too long for the model, the older part is summarised automatically so {characterName} keeps track of
                  the story.
                </p>
              )}
              {!editing && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="ghost" className="h-10 px-4" loading={summarize.isPending} disabled={data.summarizing} onClick={() => summarize.mutate()}>
                    <Sparkles className="size-4" /> Summarise now
                  </Button>
                  {data.summary && (
                    <Button variant="quiet" className="h-10 px-4" loading={forget.isPending} onClick={() => confirm('Forget this summary?') && forget.mutate()}>
                      <Trash2 className="size-4" /> Forget
                    </Button>
                  )}
                </div>
              )}
            </section>

            <section>
              <h3 className="mb-2 flex items-center gap-2 font-display text-lg">
                <BookOpen className="size-4 text-moon" /> Lorebook
              </h3>
              {data.lore.entries === 0 ? (
                <p className="text-sm text-mist-400">This character's card has no lorebook.</p>
              ) : (
                <>
                  <p className="mb-2 text-sm text-mist-400">
                    {data.lore.entries} entries. These are triggered by words in the recent messages and included in the next reply:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {data.lore.used.length === 0 && <span className="text-sm text-mist-500">None right now.</span>}
                    {data.lore.used.map((n) => (
                      <span key={n} className="rounded-full border border-moon/30 bg-moon/10 px-2.5 py-1 text-xs text-moon">
                        {n}
                      </span>
                    ))}
                    {data.lore.skipped.map((n) => (
                      <span key={n} title="Matched, but there was no room" className="rounded-full border border-ink-700 px-2.5 py-1 text-xs text-mist-500 line-through">
                        {n}
                      </span>
                    ))}
                  </div>
                </>
              )}
            </section>
          </>
        )}
      </div>
    </Sheet>
  );
}

function ContextMeter({ info }: { info: ChatMemoryInfo }) {
  const share = Math.min(1, info.context.promptTokens / info.context.tokens);
  return (
    <section>
      <div className="mb-1.5 flex justify-between text-xs text-mist-400">
        <span>Context in use</span>
        <span className="tabular-nums">
          ~{info.context.promptTokens.toLocaleString()} / {info.context.tokens.toLocaleString()} tokens
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-ink-800">
        <div className={cx('h-full rounded-full', share > 0.85 ? 'bg-ember' : 'bg-thread')} style={{ width: `${Math.max(2, share * 100)}%` }} />
      </div>
      {info.context.droppedMessages > 0 && (
        <p className="mt-2 text-xs text-mist-400">
          {info.context.droppedMessages} older message{info.context.droppedMessages > 1 ? 's no longer fit' : ' no longer fits'}. Summarising keeps them in memory.
        </p>
      )}
    </section>
  );
}
