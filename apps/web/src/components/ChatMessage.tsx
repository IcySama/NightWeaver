import type { ChatPathMessage } from '@nightweaver/shared';
import { ChevronLeft, ChevronRight, Pencil, RefreshCw } from 'lucide-react';
import { motion, useAnimationControls, type PanInfo } from 'motion/react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { LiveReply } from '../lib/useChatStream.ts';
import { Avatar } from './Avatar.tsx';
import { RoleplayText } from './RoleplayText.tsx';
import { cx } from './ui.tsx';

export interface MessageActions {
  /** Nothing can change while a reply is being written. */
  locked: boolean;
  select: (messageId: string) => void;
  regenerate: () => void;
  edit: (messageId: string, content: string) => Promise<boolean>;
}

interface Props {
  message: ChatPathMessage;
  live: LiveReply | null;
  isLast: boolean;
  characterName: string;
  avatar: string | null;
  actions: MessageActions;
}

/** How far a swipe must travel before it switches alternatives. */
const SWIPE_PX = 70;

export function ChatMessage({ message: m, live, isLast, characterName, avatar, actions }: Props) {
  const [editing, setEditing] = useState(false);
  const alts = m.siblingIds;
  const index = alts.indexOf(m.id);
  const prev = index > 0 ? alts[index - 1] : undefined;
  const next = index < alts.length - 1 ? alts[index + 1] : undefined;
  // Greetings have no parent and nothing to regenerate from; they only swipe between themselves.
  const canRegenerate = isLast && m.role === 'assistant' && m.parentId !== null;
  const idle = !actions.locked && !live;

  const nav = (alts.length > 1 || canRegenerate) && (
    <div className="flex items-center gap-0.5 text-mist-500">
      {alts.length > 1 && (
        <>
          <IconButton label="Previous version" disabled={!idle || !prev} onClick={() => prev && actions.select(prev)}>
            <ChevronLeft className="size-4" />
          </IconButton>
          <span className="min-w-8 text-center text-[11px] tabular-nums">
            {index + 1}/{alts.length}
          </span>
          <IconButton label="Next version" disabled={!idle || !next} onClick={() => next && actions.select(next)}>
            <ChevronRight className="size-4" />
          </IconButton>
        </>
      )}
      {canRegenerate && (
        <IconButton label="New version" disabled={!idle} onClick={actions.regenerate}>
          <RefreshCw className="size-3.5" />
        </IconButton>
      )}
    </div>
  );

  const editButton = !editing && m.status !== 'pending' && m.status !== 'streaming' && (
    <IconButton label="Edit" disabled={!idle} onClick={() => setEditing(true)} className="opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100">
      <Pencil className="size-3.5" />
    </IconButton>
  );

  const editor = editing && (
    <Editor
      initial={m.content}
      saveLabel={m.role === 'user' ? 'Send' : 'Save'}
      hint={m.role === 'user' ? 'Starts a new branch from here. The original stays as a version.' : undefined}
      onCancel={() => setEditing(false)}
      onSave={async (text) => {
        if (text === m.content) return setEditing(false);
        if (await actions.edit(m.id, text)) setEditing(false);
      }}
    />
  );

  if (m.role === 'user')
    return (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="group ml-auto flex max-w-[85%] flex-col items-end lg:max-w-[75%]">
        {editor || (
          <div className="rounded-3xl rounded-br-lg border border-ember/20 bg-gradient-to-br from-ember/15 to-violet/15 px-4 py-3 text-[15.5px] leading-relaxed text-mist-50">
            <RoleplayText text={m.content} />
          </div>
        )}
        {!editing && (
          <div className="mt-1 flex items-center gap-1">
            {editButton}
            {nav}
          </div>
        )}
      </motion.div>
    );

  const content = live ? live.content : m.content;
  const pending = live ? !live.content : m.status === 'pending' || (m.status === 'streaming' && !m.content);
  const swipeable = isLast && idle && !editing && (alts.length > 1 || canRegenerate);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="group flex max-w-full gap-3">
      <Avatar hash={avatar} name={characterName} className="mt-1 size-8" />
      <div className="min-w-0 flex-1">
        <p className="mb-1 text-xs font-medium text-mist-500">{characterName}</p>
        {editor ||
          (pending ? (
            <TypingDots />
          ) : (
            <Swipe
              enabled={swipeable}
              onLeft={() => (next ? actions.select(next) : canRegenerate && actions.regenerate())}
              onRight={() => prev && actions.select(prev)}
              hasLeft={Boolean(next) || canRegenerate}
              hasRight={Boolean(prev)}
            >
              <div className="text-[15.5px] leading-relaxed text-mist-200">
                <RoleplayText text={content} />
                {live && <span className="ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 animate-pulse rounded-full bg-moon/70" />}
              </div>
            </Swipe>
          ))}
        {!live && m.status === 'error' && <p className="mt-2 text-sm text-danger">{m.error ?? 'This reply failed.'}</p>}
        {!live && m.status === 'cancelled' && <p className="mt-1 text-xs text-mist-500">Stopped</p>}
        {!editing && !pending && (
          <div className="-ml-2 mt-1 flex items-center gap-1">
            {nav}
            {editButton}
          </div>
        )}
      </div>
    </motion.div>
  );
}

/** Horizontal swipe on the latest reply: left for the next version (or a new one), right for the previous. */
function Swipe({ enabled, onLeft, onRight, hasLeft, hasRight, children }: { enabled: boolean; onLeft: () => void; onRight: () => void; hasLeft: boolean; hasRight: boolean; children: React.ReactNode }) {
  const controls = useAnimationControls();
  if (!enabled) return <>{children}</>;
  const onDragEnd = async (_: unknown, info: PanInfo) => {
    const dx = info.offset.x;
    const go = dx < -SWIPE_PX && hasLeft ? -1 : dx > SWIPE_PX && hasRight ? 1 : 0;
    if (!go) return void controls.start({ x: 0, transition: { type: 'spring', stiffness: 500, damping: 35 } });
    await controls.start({ x: go * 120, opacity: 0, transition: { duration: 0.15 } });
    if (go < 0) onLeft();
    else onRight();
    controls.set({ x: 0, opacity: 1 });
  };
  return (
    <motion.div
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={{ left: hasLeft ? 0.5 : 0.08, right: hasRight ? 0.5 : 0.08 }}
      dragDirectionLock
      onDragEnd={onDragEnd}
      animate={controls}
      className="touch-pan-y"
    >
      {children}
    </motion.div>
  );
}

function Editor({ initial, saveLabel, hint, onSave, onCancel }: { initial: string; saveLabel: string; hint?: string; onSave: (t: string) => Promise<void>; onCancel: () => void }) {
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 360)}px`;
  }, [text]);
  useLayoutEffect(() => {
    const el = area.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const save = async () => {
    if (!text.trim() || saving) return;
    setSaving(true);
    await onSave(text.trim());
    setSaving(false);
  };
  return (
    <div className="w-full min-w-[min(100%,20rem)]">
      <textarea
        ref={area}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel();
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void save();
        }}
        className="w-full resize-none rounded-2xl border border-moon/40 bg-ink-900/90 px-4 py-3 text-[16px] leading-relaxed text-mist-50 focus:border-moon/70 focus:outline-none"
      />
      {hint && <p className="mt-1 text-xs text-mist-500">{hint}</p>}
      <div className="mt-2 flex justify-end gap-2">
        <button onClick={onCancel} className="rounded-full px-4 py-1.5 text-sm text-mist-300 hover:bg-ink-800">
          Cancel
        </button>
        <button onClick={() => void save()} disabled={!text.trim() || saving} className="rounded-full bg-thread px-4 py-1.5 text-sm font-medium text-ink-950 disabled:opacity-40">
          {saveLabel}
        </button>
      </div>
    </div>
  );
}

function IconButton({ label, onClick, disabled, className, children }: { label: string; onClick: () => void; disabled?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cx('grid size-8 place-items-center rounded-full hover:bg-ink-800 hover:text-mist-100 disabled:pointer-events-none disabled:opacity-30', className)}
    >
      {children}
    </button>
  );
}

export function TypingDots() {
  return (
    <div className="flex h-6 items-center gap-1" aria-label="Writing">
      {[0, 1, 2].map((i) => (
        <motion.span key={i} className="size-2 rounded-full bg-mist-400" animate={{ opacity: [0.25, 1, 0.25] }} transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.18 }} />
      ))}
    </div>
  );
}
