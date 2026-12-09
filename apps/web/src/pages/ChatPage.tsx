import { assetUrl, type ChatDetail, type ChatMessageDto } from '@nightweaver/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { ArrowLeft, ArrowUp, Brain, Download, RotateCcw, Square, Trash } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Avatar } from '../components/Avatar.tsx';
import { ChatMessage, type MessageActions } from '../components/ChatMessage.tsx';
import { ExportChatSheet } from '../components/ExportChatSheet.tsx';
import { MemorySheet } from '../components/MemorySheet.tsx';
import { Alert, cx } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { chatQuery, chatsQuery, llmStatusQuery, useDeleteChat } from '../lib/queries.ts';
import { useChatStream, type LiveReply } from '../lib/useChatStream.ts';

export function ChatPage() {
  const { chatId } = useParams({ strict: false }) as { chatId: string };
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: chat, error } = useQuery(chatQuery(chatId));
  const { live, connect } = useChatStream(chatId, chat?.generating ?? false);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const del = useDeleteChat();
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const updateChat = (fn: (c: ChatDetail) => ChatDetail) => qc.setQueryData<ChatDetail>(chatQuery(chatId).queryKey, (old) => (old ? fn(old) : old));

  const send = useMutation({
    mutationFn: (content: string) => api<{ userMessage: ChatMessageDto; reply: ChatMessageDto }>(`/chats/${chatId}/messages`, { body: { content } }),
    onSuccess: ({ userMessage, reply }) => {
      stick.current = true;
      updateChat((c) => ({ ...c, generating: true, messages: [...c.messages, { ...userMessage, siblingIds: [userMessage.id] }, { ...reply, siblingIds: [reply.id] }] }));
      connect();
      qc.invalidateQueries({ queryKey: chatsQuery.queryKey, exact: true });
    },
  });
  const retry = useMutation({
    mutationFn: () => api<{ reply: ChatMessageDto }>(`/chats/${chatId}/retry`, { method: 'POST' }),
    onSuccess: ({ reply }) => {
      updateChat((c) => ({ ...c, generating: true, messages: c.messages.map((m) => (m.id === reply.id ? { ...m, ...reply } : m)) }));
      connect();
    },
  });

  // Versions and branches: each call returns the whole updated conversation.
  const applyDetail = (detail: ChatDetail) => {
    qc.setQueryData(chatQuery(chatId).queryKey, detail);
    if (detail.generating) {
      stick.current = true;
      connect();
    }
    qc.invalidateQueries({ queryKey: chatsQuery.queryKey, exact: true });
  };
  const regenerate = useMutation({
    mutationFn: () => api<ChatDetail>(`/chats/${chatId}/regenerate`, { method: 'POST' }),
    onSuccess: applyDetail,
  });
  const select = useMutation({
    mutationFn: (messageId: string) => api<ChatDetail>(`/chats/${chatId}/select`, { body: { messageId } }),
    onSuccess: applyDetail,
  });
  const edit = useMutation({
    mutationFn: ({ messageId, content }: { messageId: string; content: string }) => api<ChatDetail>(`/chats/${chatId}/messages/${messageId}`, { method: 'PATCH', body: { content } }),
    onSuccess: applyDetail,
  });
  const stop = useMutation({ mutationFn: () => api(`/chats/${chatId}/stop`, { method: 'POST' }) });

  // Follow the conversation as it grows, unless the reader scrolled up.
  const lastContent = live?.content.length ?? 0;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [chat?.messages.length, lastContent]);

  if (error) return <div className="p-6"><Alert>{error.message}</Alert></div>;

  const generating = (chat?.generating ?? false) || live !== null;
  const last = chat?.messages.at(-1);
  const actions: MessageActions = {
    locked: generating || regenerate.isPending || select.isPending || edit.isPending || send.isPending,
    select: (id) => select.mutate(id),
    regenerate: () => regenerate.mutate(),
    edit: (messageId, content) => edit.mutateAsync({ messageId, content }).then(() => true, () => false),
  };
  const canRetry = !generating && last?.role === 'assistant' && (last.status === 'error' || last.status === 'cancelled') && chat!.messages.length > 1;

  return (
    <div className="relative isolate flex h-dvh flex-col overflow-hidden">
      {/* Character ambience */}
      {chat?.character.avatar && (
        <img src={assetUrl(chat.character.avatar, 'card')} alt="" aria-hidden className="pointer-events-none absolute inset-0 -z-10 size-full scale-125 object-cover opacity-[0.12] blur-3xl" />
      )}

      {/* No backdrop-filter here or on the composer: nothing scrolls beneath them, and on iOS a
          backdrop blur over the blurred ambience above smears the header's own text. */}
      <header className="relative z-10 flex items-center gap-3 border-b border-ink-800/80 bg-ink-950/90 px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <Link to="/chats" aria-label="Back to chats" className="grid size-10 place-items-center rounded-full hover:bg-ink-800">
          <ArrowLeft className="size-5" />
        </Link>
        {chat && (
          <Link to="/characters/$characterId" params={{ characterId: chat.character.id }} className="flex min-w-0 flex-1 items-center gap-3">
            <Avatar hash={chat.character.avatar} name={chat.character.name} className="size-10" />
            <div className="min-w-0">
              <p className="truncate font-medium leading-tight">{chat.character.name}</p>
              <EngineStatus generating={generating} live={live} mood={latestMood(chat?.messages)} />
            </div>
          </Link>
        )}
        <button
          aria-label="Memory"
          title="Memory"
          onClick={() => setMemoryOpen(true)}
          className="grid size-10 place-items-center rounded-full text-mist-400 hover:bg-ink-800 hover:text-moon"
        >
          <Brain className="size-[18px]" />
        </button>
        <button
          aria-label="Export chat"
          title="Export chat"
          onClick={() => setExportOpen(true)}
          className="grid size-10 place-items-center rounded-full text-mist-400 hover:bg-ink-800 hover:text-moon"
        >
          <Download className="size-[18px]" />
        </button>
        <button
          aria-label="Delete chat"
          className="grid size-10 place-items-center rounded-full text-mist-500 hover:bg-ink-800 hover:text-danger"
          onClick={() => {
            if (confirm('Delete this conversation? This cannot be undone.')) del.mutate(chatId, { onSuccess: () => navigate({ to: '/chats' }) });
          }}
        >
          <Trash className="size-4" />
        </button>
      </header>

      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="relative flex-1 overflow-y-auto overscroll-contain"
      >
        <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6 lg:px-8">
          {chat?.messages.map((m, i) => (
            <ChatMessage
              key={m.id}
              message={m}
              live={live?.messageId === m.id ? live : null}
              isLast={i === chat.messages.length - 1}
              characterName={chat.character.name}
              avatar={chat.character.avatar}
              actions={actions}
            />
          ))}
          {canRetry && (
            <div className="flex justify-center">
              <button onClick={() => retry.mutate()} disabled={retry.isPending} className="inline-flex items-center gap-2 rounded-full border border-ink-700 bg-ink-900/80 px-4 py-2 text-sm text-mist-200 hover:border-moon/50">
                <RotateCcw className="size-4" /> Try again
              </button>
            </div>
          )}
          {(() => {
            const err = send.error ?? retry.error ?? regenerate.error ?? select.error ?? edit.error;
            return err && <Alert>{err.message}</Alert>;
          })()}
        </div>
      </div>

      <ExportChatSheet chatId={chatId} open={exportOpen} onClose={() => setExportOpen(false)} />
      {chat && <MemorySheet chatId={chatId} characterName={chat.character.name} open={memoryOpen} onClose={() => setMemoryOpen(false)} />}

      <Composer
        generating={generating}
        sending={send.isPending}
        onSend={(text) => send.mutateAsync(text).then(() => true, () => false)}
        onStop={() => stop.mutate()}
        placeholder={chat ? `Message ${chat.character.name}…` : ''}
      />
    </div>
  );
}

type Mood = NonNullable<ChatMessageDto['mood']>;

/** The mood after the character's most recent finished reply. */
function latestMood(messages: ChatMessageDto[] | undefined): Mood | null {
  const last = messages?.findLast((m) => m.role === 'assistant' && m.status === 'complete');
  return last?.mood ?? null;
}

/** Loose families, so the header tints with the feeling without a fixed list of moods. Some models skip the emoji. */
const MOOD_FAMILIES: [RegExp, string, string][] = [
  [/angr|annoy|furious|irrit|frustrat|jealous|bitter|pout|grump|defian|hostil|indignan|outrag/, 'text-ember', '😤'],
  [/sad|lonely|hurt|melanchol|gloom|tear|heartbro|guilt|regret|wistful/, 'text-sky-300', '😢'],
  [/scared|afraid|fear|anxious|nervous|panic|uneasy|worried|tense|startl|shock/, 'text-amber-300', '😨'],
  [/love|flirt|affection|tender|smitten|blush|fluster|shy|bashful|romantic|adoring|embarrass/, 'text-pink-300', '😳'],
  [/happy|joy|cheer|excit|amused|playful|giddy|delight|content|proud|smug|mischiev|teas|confident|relieved/, 'text-moon', '😊'],
];
function moodLook(mood: Mood) {
  const [, tone, emoji] = MOOD_FAMILIES.find(([re]) => re.test(mood.label)) ?? [null, 'text-violet-300', '✨'];
  return { text: `${mood.emoji ?? emoji} ${mood.label}`, tone };
}

function EngineStatus({ generating, live, mood }: { generating: boolean; live: LiveReply | null; mood: Mood | null }) {
  const { data: status } = useQuery(llmStatusQuery);
  const [slow, setSlow] = useState(false);
  const waiting = live?.phase === 'waiting';
  useEffect(() => {
    setSlow(false);
    if (!waiting) return;
    const t = setTimeout(() => setSlow(true), 3500);
    return () => clearTimeout(t);
  }, [waiting]);

  let text = 'online';
  let tone = 'text-mist-500';
  if (status && !status.reachable) [text, tone] = ['LM Studio is offline', 'text-danger'];
  else if (live?.phase === 'queued') text = `waiting in line (${live.queuePosition})`;
  else if (waiting) [text, tone] = [slow ? 'waking up the model…' : 'thinking…', 'text-moon'];
  else if (generating) [text, tone] = ['typing…', 'text-moon'];
  else if (mood) ({ text, tone } = moodLook(mood));
  return (
    // A status region that stays mounted, so screen readers hear "thinking…", "typing…" and the new mood.
    <div role="status" className="min-w-0">
    <AnimatePresence mode="wait" initial={false}>
      <motion.p
        key={text}
        initial={{ opacity: 0, y: 3 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -3 }}
        transition={{ duration: 0.18 }}
        className={cx('truncate text-xs', tone)}
      >
        {text}
      </motion.p>
    </AnimatePresence>
    </div>
  );
}

function Composer({ generating, sending, onSend, onStop, placeholder }: { generating: boolean; sending: boolean; onSend: (t: string) => Promise<boolean>; onStop: () => void; placeholder: string }) {
  const [text, setText] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);
  // On touch devices Enter inserts a newline; on desktop it sends (Shift+Enter for a newline).
  const touch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  const submit = async () => {
    const t = text.trim();
    if (!t || generating || sending) return;
    setText('');
    if (!(await onSend(t))) setText(t); // keep the draft if sending failed
  };

  return (
    <div className="relative z-10 border-t border-ink-800/80 bg-ink-950/90 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
      <div className="mx-auto flex max-w-3xl items-end gap-2 lg:px-5">
        <textarea
          ref={area}
          rows={1}
          value={text}
          aria-label="Your message"
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !touch && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          className="max-h-[200px] min-h-12 flex-1 resize-none rounded-3xl border border-ink-700 bg-ink-900/90 px-4 py-3 text-[16px] leading-6 text-mist-50 placeholder:text-mist-500 focus:border-moon/60 focus:outline-none"
        />
        {generating ? (
          <button onClick={onStop} aria-label="Stop reply" className="grid size-12 shrink-0 place-items-center rounded-full border border-ink-600 bg-ink-850 text-mist-50 hover:border-danger/60">
            <Square className="size-4 fill-current" />
          </button>
        ) : (
          <button
            onClick={() => void submit()}
            disabled={!text.trim() || sending}
            aria-label="Send"
            className="grid size-12 shrink-0 place-items-center rounded-full bg-thread text-ink-950 transition disabled:opacity-40 active:scale-95"
          >
            <ArrowUp className="size-5" strokeWidth={2.5} />
          </button>
        )}
      </div>
    </div>
  );
}
