import { assetUrl, type DeckCard, type ReactionKind } from '@nightweaver/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Heart, MessageCircle, RotateCcw, Search, Sparkles, Upload, X } from 'lucide-react';
import { animate, AnimatePresence, motion, useMotionValue, useTransform, type PanInfo } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, buttonClass, cx, PageHeader } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { discoverQuery, setReaction, useStartChat } from '../lib/queries.ts';

/** Distance or flick speed that commits a swipe. */
const SWIPE_DISTANCE = 110;
const SWIPE_VELOCITY = 600;

interface Swiped {
  card: DeckCard;
  kind: ReactionKind;
}

export function DiscoverPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 250);
    return () => clearTimeout(t);
  }, [query]);

  const { data, error, isPending, refetch } = useQuery(discoverQuery(debounced, tags));
  // Cards swiped in this session, hidden right away while the server catches up.
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [history, setHistory] = useState<Swiped[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const startChat = useStartChat();

  const deck = useMemo(() => (data?.deck ?? []).filter((c) => !gone.has(c.id)), [data, gone]);
  const top = deck[0];

  // Fetch more before the deck runs dry.
  useEffect(() => {
    if (data && deck.length < 3 && data.deck.length > deck.length) void refetch();
  }, [deck.length, data, refetch]);

  const swipe = useCallback(
    (card: DeckCard, kind: ReactionKind) => {
      setGone((g) => new Set(g).add(card.id));
      setHistory((h) => [...h.slice(-19), { card, kind }]);
      setFailed(null);
      setReaction(card.id, kind)
        .then(() => {
          if (kind === 'like') qc.invalidateQueries({ queryKey: ['characters'] });
        })
        .catch((e: Error) => {
          setFailed(e.message);
          setGone((g) => {
            const next = new Set(g);
            next.delete(card.id);
            return next;
          });
        });
    },
    [qc],
  );

  const undo = useCallback(() => {
    const last = history.at(-1);
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    setGone((g) => {
      const next = new Set(g);
      next.delete(last.card.id);
      return next;
    });
    // The card may have left the fetched deck; put it back on top.
    qc.setQueryData(discoverQuery(debounced, tags).queryKey, (old) =>
      old && !old.deck.some((c) => c.id === last.card.id) ? { ...old, deck: [last.card, ...old.deck] } : old,
    );
    setReaction(last.card.id, null).catch((e: Error) => setFailed(e.message));
    if (last.kind === 'like') qc.invalidateQueries({ queryKey: ['characters'] });
  }, [history, qc, debounced, tags]);

  const chat = useCallback(
    (card: DeckCard) =>
      startChat.mutate({ characterId: card.id, greetingIndex: 0 }, { onSuccess: ({ id }) => navigate({ to: '/chats/$chatId', params: { chatId: id } }) }),
    [startChat, navigate],
  );

  const [flying, setFlying] = useState<{ id: string; dir: -1 | 1 } | null>(null);
  const fling = useCallback(
    (kind: ReactionKind) => {
      if (!top || flying) return;
      setFlying({ id: top.id, dir: kind === 'like' ? 1 : -1 });
    },
    [top, flying],
  );

  // Keyboard: ← pass, → save, Enter chat, Backspace undo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Keys aimed at a control (typing, or Enter/Space on a focused button or link) are not shortcuts.
      const t = e.target as HTMLElement | null;
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (t?.closest('input, textarea, select, [role="dialog"], [contenteditable="true"]')) return;
      if (e.key === 'Enter' && t?.closest('button, a')) return;
      if (e.key === 'ArrowLeft') fling('pass');
      else if (e.key === 'ArrowRight') fling('like');
      else if (e.key === 'Enter' && top) chat(top);
      else if (e.key === 'Backspace') undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fling, chat, undo, top]);

  const filtering = tags.length > 0 || debounced.trim() !== '';
  const toggleTag = (tag: string) => {
    setGone(new Set());
    setTags((t) => (t.some((x) => x.toLowerCase() === tag.toLowerCase()) ? t.filter((x) => x.toLowerCase() !== tag.toLowerCase()) : [...t, tag]));
  };
  const resetPasses = async () => {
    await api<void>('/discover/passes', { method: 'DELETE' }).catch((e: Error) => setFailed(e.message));
    setGone(new Set());
    setHistory([]);
    await qc.invalidateQueries({ queryKey: ['discover'] });
  };

  return (
    <>
      <PageHeader title="Discover" subtitle="Swipe right to save, left to pass." />
      <div className="flex flex-col items-center px-5 landscape-phone:flex-row landscape-phone:items-start landscape-phone:justify-center landscape-phone:gap-8">
        <div className="w-full max-w-md landscape-phone:max-h-[calc(100dvh-110px)] landscape-phone:max-w-xs landscape-phone:overflow-y-auto landscape-phone:pt-2">
          <Filters
            tags={data?.tags ?? []}
            selected={tags}
            onToggle={toggleTag}
            query={query}
            onQuery={(q) => {
              setGone(new Set());
              setQuery(q);
            }}
            searchOpen={searchOpen}
            setSearchOpen={setSearchOpen}
          />
        </div>

        <div className="flex flex-col items-center landscape-phone:flex-row landscape-phone:items-center landscape-phone:gap-5">
          <div className="relative mt-4 aspect-[3/4] h-[min(560px,calc(100dvh-350px))] min-h-[240px] max-w-full landscape-phone:mt-2 landscape-phone:h-[calc(100dvh-110px)] landscape-phone:min-h-[200px]">
            {error ? (
              <EmptyCard title="Something went wrong">{error.message}</EmptyCard>
            ) : isPending ? (
              <div className="absolute inset-0 animate-pulse rounded-[28px] border border-ink-700 bg-ink-850" />
            ) : top ? (
              <AnimatePresence initial={false}>
                {deck
                  .slice(0, 3)
                  .reverse()
                  .map((card) => {
                    const depth = deck.indexOf(card);
                    return (
                      <SwipeCard
                        key={card.id}
                        card={card}
                        depth={depth}
                        fly={flying?.id === card.id ? flying.dir : 0}
                        onSwipe={(kind) => {
                          setFlying(null);
                          swipe(card, kind);
                        }}
                        onOpen={() => navigate({ to: '/characters/$characterId', params: { characterId: card.id } })}
                      />
                    );
                  })}
              </AnimatePresence>
            ) : data && data.total === 0 ? (
              <EmptyCard title="The deck is empty" action={<Link to="/library" className={buttonClass('ghost')}><Upload className="size-4" /> Go to library</Link>}>
                Import character cards into your library and they will appear here.
              </EmptyCard>
            ) : filtering ? (
              <EmptyCard
                title="No matches"
                action={
                  <button className={buttonClass('ghost')} onClick={() => { setTags([]); setQuery(''); setGone(new Set()); }}>
                    Clear filters
                  </button>
                }
              >
                Nothing left in the deck with these filters.
              </EmptyCard>
            ) : (
              <EmptyCard
                title="You've seen everyone"
                action={
                  data && data.passed > 0 ? (
                    <button className={buttonClass('ghost')} onClick={() => void resetPasses()}>
                      <RotateCcw className="size-4" /> Show {data.passed} passed again
                    </button>
                  ) : (
                    <Link to="/library" className={buttonClass('ghost')}><Upload className="size-4" /> Import more</Link>
                  )
                }
              >
                Your saved characters are in the library.
              </EmptyCard>
            )}
          </div>

          <div className="mt-[clamp(1rem,3dvh,1.75rem)] flex items-center gap-4 landscape-phone:mt-0 landscape-phone:flex-col landscape-phone:gap-2">
            <RoundButton label="Undo" size="sm" onClick={undo} disabled={!history.length}>
              <RotateCcw className="size-4" />
            </RoundButton>
            <RoundButton label="Pass" onClick={() => fling('pass')} disabled={!top} className="text-mist-200 hover:border-mist-400/60">
              <X className="size-6" strokeWidth={2.5} />
            </RoundButton>
            <RoundButton label="Start chat" size="lg" onClick={() => top && chat(top)} disabled={!top || startChat.isPending} className="border-transparent bg-thread text-ink-950">
              <MessageCircle className="size-6" strokeWidth={2.25} />
            </RoundButton>
            <RoundButton label="Save" onClick={() => fling('like')} disabled={!top} className="text-ember hover:border-ember/60">
              <Heart className="size-6 fill-current" />
            </RoundButton>
            <RoundButton label="Open profile" size="sm" onClick={() => top && navigate({ to: '/characters/$characterId', params: { characterId: top.id } })} disabled={!top}>
              <Sparkles className="size-4" />
            </RoundButton>
          </div>
          {(failed || startChat.error) && <div className="mt-3 w-full max-w-sm"><Alert>{failed ?? startChat.error!.message}</Alert></div>}
        </div>
      </div>
    </>
  );
}

function SwipeCard({ card, depth, fly, onSwipe, onOpen }: { card: DeckCard; depth: number; fly: -1 | 0 | 1; onSwipe: (k: ReactionKind) => void; onOpen: () => void }) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-300, 0, 300], [-14, 0, 14]);
  const likeOpacity = useTransform(x, [20, SWIPE_DISTANCE], [0, 1]);
  const passOpacity = useTransform(x, [-SWIPE_DISTANCE, -20], [1, 0]);
  const dragged = useRef(false);
  const isTop = depth === 0;

  const leave = useCallback(
    async (dir: -1 | 1, velocity = 0) => {
      await animate(x, dir * (window.innerWidth + 200), { type: 'tween', duration: Math.max(0.18, 0.32 - Math.abs(velocity) / 6000), ease: 'easeIn' });
      onSwipe(dir > 0 ? 'like' : 'pass');
    },
    [x, onSwipe],
  );

  useEffect(() => {
    if (fly) void leave(fly);
  }, [fly, leave]);

  const onDragEnd = (_: unknown, info: PanInfo) => {
    const { offset, velocity } = info;
    if (offset.x > SWIPE_DISTANCE || velocity.x > SWIPE_VELOCITY) void leave(1, velocity.x);
    else if (offset.x < -SWIPE_DISTANCE || velocity.x < -SWIPE_VELOCITY) void leave(-1, velocity.x);
    else void animate(x, 0, { type: 'spring', stiffness: 500, damping: 32 });
  };

  return (
    <motion.div
      className={cx('absolute inset-0 select-none', isTop ? 'cursor-grab touch-none active:cursor-grabbing' : 'pointer-events-none')}
      style={{ x, rotate, zIndex: 10 - depth }}
      initial={{ scale: 0.9, y: 24, opacity: 0 }}
      animate={{ scale: 1 - depth * 0.045, y: depth * -14, opacity: depth > 1 ? 0.55 : 1 }}
      exit={{ opacity: 0, transition: { duration: 0.1 } }}
      transition={{ type: 'spring', stiffness: 300, damping: 30 }}
      drag={isTop ? 'x' : false}
      dragSnapToOrigin={false}
      onDragStart={() => (dragged.current = true)}
      onDragEnd={onDragEnd}
      onTap={() => {
        if (!dragged.current && isTop) onOpen();
        dragged.current = false;
      }}
    >
      <div className="relative size-full overflow-hidden rounded-[28px] border border-ink-700 bg-ink-850 shadow-2xl shadow-black/60">
        {card.avatar ? (
          <img src={assetUrl(card.avatar, 'card')} alt="" draggable={false} className="absolute inset-0 size-full object-cover" />
        ) : (
          <div className="absolute inset-0 flex justify-center bg-gradient-to-br from-violet/30 via-ink-850 to-ember/20 pt-[18%] font-display text-8xl text-mist-50/40">{card.name.slice(0, 1)}</div>
        )}
        <div className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-ink-950 via-ink-950/75 to-transparent" />

        {isTop && (
          <>
            <motion.div style={{ opacity: likeOpacity }} className="absolute left-5 top-6 -rotate-12 rounded-xl border-[3px] border-ember px-3 py-1 font-display text-2xl font-semibold tracking-wide text-ember">
              SAVE
            </motion.div>
            <motion.div style={{ opacity: passOpacity }} className="absolute right-5 top-6 rotate-12 rounded-xl border-[3px] border-mist-200 px-3 py-1 font-display text-2xl font-semibold tracking-wide text-mist-200">
              PASS
            </motion.div>
          </>
        )}

        <div className="absolute inset-x-0 bottom-0 p-5">
          <div className="flex items-end gap-2">
            <h2 className="min-w-0 truncate font-display text-[clamp(1.6rem,4.5dvh,2.1rem)] leading-tight text-mist-50">{card.name}</h2>
            {card.chatCount > 0 && <span className="mb-1.5 shrink-0 rounded-full bg-ink-950/70 px-2 py-0.5 text-[11px] text-mist-400">chatted</span>}
          </div>
          {card.creator && <p className="mt-0.5 text-xs text-mist-400">by {card.creator}</p>}
          {card.tagline && <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-mist-200 landscape-phone:line-clamp-2">{card.tagline}</p>}
          {card.tags.length > 0 && (
            <div className="mt-3 flex max-h-[3.6rem] flex-wrap gap-1.5 overflow-hidden">
              {card.tags.slice(0, 6).map((t) => (
                <span key={t} className="rounded-full border border-mist-50/10 bg-ink-950/60 px-2.5 py-0.5 text-[11px] text-mist-200 backdrop-blur">
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

function Filters({
  tags,
  selected,
  onToggle,
  query,
  onQuery,
  searchOpen,
  setSearchOpen,
}: {
  tags: { tag: string; count: number }[];
  selected: string[];
  onToggle: (t: string) => void;
  query: string;
  onQuery: (q: string) => void;
  searchOpen: boolean;
  setSearchOpen: (o: boolean) => void;
}) {
  const isOn = (t: string) => selected.some((s) => s.toLowerCase() === t.toLowerCase());
  // Keep chosen tags visible even when they no longer appear in the remaining deck.
  const shown = [...selected.filter((s) => !tags.some((t) => t.tag.toLowerCase() === s.toLowerCase())).map((tag) => ({ tag, count: 0 })), ...tags];
  return (
    <div className="space-y-2">
      <AnimatePresence initial={false}>
        {(searchOpen || query) && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-mist-500" />
              <input
                autoFocus
                type="search"
                value={query}
                onChange={(e) => onQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && (onQuery(''), setSearchOpen(false))}
                placeholder="Search names, creators, tags…"
                className="h-11 w-full rounded-full border border-ink-700 bg-ink-900/90 pl-10 pr-4 text-[16px] text-mist-50 placeholder:text-mist-500 focus:border-moon/60 focus:outline-none"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] landscape-phone:mx-0 landscape-phone:flex-wrap landscape-phone:px-0">
        <button
          aria-label="Search"
          onClick={() => (searchOpen && !query ? setSearchOpen(false) : setSearchOpen(true))}
          className={cx('grid size-9 shrink-0 place-items-center rounded-full border transition', searchOpen || query ? 'border-moon/60 text-moon' : 'border-ink-700 text-mist-400 hover:text-mist-100')}
        >
          <Search className="size-4" />
        </button>
        {shown.map(({ tag, count }) => (
          <button
            key={tag.toLowerCase()}
            onClick={() => onToggle(tag)}
            className={cx(
              'h-9 shrink-0 rounded-full border px-3.5 text-sm transition',
              isOn(tag) ? 'border-transparent bg-thread font-medium text-ink-950' : 'border-ink-700 text-mist-300 hover:border-ink-600 hover:text-mist-100',
            )}
          >
            {tag}
            {count > 0 && <span className={cx('ml-1.5 text-xs', isOn(tag) ? 'text-ink-950/60' : 'text-mist-500')}>{count}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

function EmptyCard({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="absolute inset-0 flex flex-col items-center justify-center rounded-[28px] border border-ink-700 bg-gradient-to-b from-ink-800 to-ink-900 px-8 text-center shadow-2xl shadow-black/50">
      <div className="mb-5 size-14 rounded-full bg-thread opacity-80 blur-[1px]" />
      <p className="font-display text-2xl">{title}</p>
      <p className="mt-2 text-sm leading-relaxed text-mist-400">{children}</p>
      {action && <div className="mt-6">{action}</div>}
    </motion.div>
  );
}

function RoundButton({ label, onClick, disabled, size = 'md', className, children }: { label: string; onClick: () => void; disabled?: boolean; size?: 'sm' | 'md' | 'lg'; className?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cx(
        'grid shrink-0 place-items-center rounded-full border border-ink-700 bg-ink-900/90 text-mist-400 shadow-lg shadow-black/30 transition active:scale-90 disabled:pointer-events-none disabled:opacity-35',
        size === 'sm' && 'size-11',
        size === 'md' && 'size-14',
        size === 'lg' && 'size-16',
        className,
      )}
    >
      {children}
    </button>
  );
}
