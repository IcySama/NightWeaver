import { assetUrl } from '@nightweaver/shared';
import { useQuery } from '@tanstack/react-query';
import { Link, useCanGoBack, useNavigate, useParams, useRouter } from '@tanstack/react-router';
import { ArrowLeft, Download, ExternalLink, Heart, MessageCircle, Trash, Users } from 'lucide-react';
import { motion } from 'motion/react';
import { useState, type ReactNode } from 'react';
import { RoleplayText } from '../components/RoleplayText.tsx';
import { Alert, Button, buttonClass, cx } from '../components/ui.tsx';
import { meQuery } from '../lib/auth.ts';
import { characterQuery, chatsQuery, useDeleteCharacter, useSetSaved, useSetShared, useStartChat } from '../lib/queries.ts';

export function CharacterPage() {
  const { characterId } = useParams({ strict: false }) as { characterId: string };
  const { data: c, error } = useQuery(characterQuery(characterId));
  const { data: chats } = useQuery(chatsQuery);
  const { data: me } = useQuery(meQuery);
  const startChat = useStartChat();
  const del = useDeleteCharacter();
  const save = useSetSaved();
  const share = useSetShared();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const navigate = useNavigate();
  const [greeting, setGreeting] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (error) return <div className="p-6"><Alert>{error.message}</Alert></div>;
  if (!c) return <div className="h-dvh animate-pulse bg-ink-900" />;

  // Show card text the way the story will read it: with the real names filled in.
  const fill = (t: string) => t.replace(/\{\{char\}\}|<BOT>/gi, c.name).replace(/\{\{user\}\}|<USER>/gi, me?.displayName ?? 'you');
  const greetings = [c.firstMessage, ...c.alternateGreetings].filter((g) => g.trim()).map(fill);
  const existing = chats?.filter((ch) => ch.character.id === c.id) ?? [];

  const start = () =>
    startChat.mutate(
      { characterId: c.id, greetingIndex: greeting },
      { onSuccess: ({ id }) => navigate({ to: '/chats/$chatId', params: { chatId: id } }) },
    );

  return (
    <div className="relative min-h-dvh">
      {/* Portrait hero, fading into the page */}
      <div className="relative h-[min(62dvh,640px)] overflow-hidden lg:h-[min(70dvh,720px)] landscape-phone:h-[85dvh]">
        {c.avatar && (
          <>
            <img src={assetUrl(c.avatar, 'card')} alt="" className="absolute inset-0 size-full scale-110 object-cover opacity-40 blur-3xl" />
            <motion.img
              initial={{ opacity: 0, scale: 1.04 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
              src={assetUrl(c.avatar, 'card')}
              alt={c.name}
              className="absolute inset-0 mx-auto size-full max-w-2xl object-cover object-top"
            />
          </>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/40 to-ink-950/10" />
        {/* Back to wherever you came from (Discover, library, a chat); the library otherwise. */}
        <Link
          to="/library"
          onClick={(e) => {
            if (!canGoBack) return;
            e.preventDefault();
            router.history.back();
          }}
          aria-label="Back"
          className="absolute left-4 top-[max(1rem,env(safe-area-inset-top))] grid size-11 place-items-center rounded-full bg-ink-950/60 backdrop-blur"
        >
          <ArrowLeft className="size-5" />
        </Link>
        <button
          onClick={() => save.mutate({ id: c.id, saved: !c.saved })}
          disabled={save.isPending}
          aria-label={c.saved ? 'Remove from saved' : 'Save'}
          aria-pressed={c.saved}
          className={cx('absolute right-4 top-[max(1rem,env(safe-area-inset-top))] grid size-11 place-items-center rounded-full bg-ink-950/60 backdrop-blur transition active:scale-90', c.saved ? 'text-ember' : 'text-mist-200 hover:text-ember')}
        >
          <Heart className={cx('size-5', c.saved && 'fill-current')} />
        </button>
        <div className="absolute inset-x-0 bottom-0 mx-auto max-w-3xl px-5 pb-6 lg:px-10">
          <h1 className="font-display text-[clamp(2.25rem,1.6rem+3vw,3.5rem)] font-medium leading-none tracking-tight">{c.name}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-2 text-sm text-mist-400">
            {c.creator && <span>by {c.creator}</span>}
            {c.sharedBy && (
              <span className="inline-flex items-center gap-1 text-mist-300">
                <Users className="size-3.5" /> shared by {c.sharedBy}
              </span>
            )}
            {c.sourceUrl && (
              <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-mist-200 hover:text-moon">
                Source <ExternalLink className="size-3.5" />
              </a>
            )}
          </p>
          {c.tags.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {c.tags.slice(0, 12).map((t) => (
                <span key={t} className="rounded-full border border-ink-600 bg-ink-900/60 px-2.5 py-1 text-xs text-mist-200 backdrop-blur">
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto flex max-w-3xl flex-col gap-6 px-5 pb-40 lg:px-10">
        {greetings.length > 1 && (
          <Section title="Opening scene">
            <div className="-mx-5 mb-3 flex gap-2 overflow-x-auto px-5 pb-1">
              {greetings.map((_, i) => (
                <button
                  key={i}
                  onClick={() => setGreeting(i)}
                  className={cx('shrink-0 rounded-full border px-3.5 py-1.5 text-sm transition', greeting === i ? 'border-moon/60 bg-moon/10 text-moon' : 'border-ink-700 text-mist-400 hover:text-mist-50')}
                >
                  Scene {i + 1}
                </button>
              ))}
            </div>
            <RoleplayText text={greetings[greeting] ?? ''} className="line-clamp-[10] text-[15px] leading-relaxed text-mist-200" />
          </Section>
        )}

        {existing.length > 0 && (
          <Section title="Your conversations">
            <div className="flex flex-col gap-2">
              {existing.map((ch) => (
                <Link key={ch.id} to="/chats/$chatId" params={{ chatId: ch.id }} className="flex items-center gap-3 rounded-2xl border border-ink-800 bg-ink-900/70 p-3 hover:border-ink-600">
                  <MessageCircle className="size-4 shrink-0 text-moon" />
                  <span className="min-w-0 flex-1 truncate text-sm text-mist-400">{ch.lastMessage?.content ?? 'New conversation'}</span>
                  <span className="shrink-0 text-xs text-mist-500">{new Date(ch.updatedAt).toLocaleDateString()}</span>
                </Link>
              ))}
            </div>
          </Section>
        )}

        {c.description && <Collapsible title="About">{fill(c.description)}</Collapsible>}
        {c.personality && <Collapsible title="Personality">{fill(c.personality)}</Collapsible>}
        {c.scenario && <Collapsible title="Scenario">{fill(c.scenario)}</Collapsible>}
        {c.creatorNotes && <Collapsible title="Creator's notes">{fill(c.creatorNotes)}</Collapsible>}

        {c.mine && (me?.permissions.shareWithEveryone || c.shared) && (
          <Section title="Who can see this">
            <button
              type="button"
              role="switch"
              aria-checked={c.shared}
              disabled={share.isPending || (!c.shared && !me?.permissions.shareWithEveryone)}
              onClick={() => share.mutate({ id: c.id, shared: !c.shared })}
              className="flex w-full items-center gap-3 rounded-2xl border border-ink-800 bg-ink-900/70 p-4 text-left transition hover:border-ink-600 disabled:opacity-60"
            >
              <Users className={cx('size-5 shrink-0', c.shared ? 'text-moon' : 'text-mist-500')} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-mist-50">Share with everyone</span>
                <span className="block text-sm text-mist-400">
                  {c.shared ? "In everyone's Discover deck. Their chats stay private to them." : 'Only you can see this character.'}
                </span>
              </span>
              <span className={cx('relative h-7 w-12 shrink-0 rounded-full transition', c.shared ? 'bg-thread' : 'bg-ink-700')}>
                <span className={cx('absolute top-1 size-5 rounded-full bg-mist-50 shadow transition-all', c.shared ? 'left-6' : 'left-1')} />
              </span>
            </button>
            {share.error && <div className="mt-2"><Alert>{share.error.message}</Alert></div>}
          </Section>
        )}

        {c.mine && (
          <div className="flex flex-col items-start gap-2 border-t border-ink-800 pt-6">
            <a href={`/api/characters/${c.id}/card`} download className={buttonClass('quiet', 'h-10 px-3')}>
              <Download className="size-4" /> Export card
            </a>
            {!confirmDelete ? (
              <Button variant="danger" className="h-10 px-3" onClick={() => setConfirmDelete(true)}>
                <Trash className="size-4" /> Delete character
              </Button>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-mist-400">
                  Delete {c.name} and all chats with them{c.shared ? ', including other people’s chats' : ''}?
                </span>
                <Button
                  variant="danger"
                  className="h-10 px-3"
                  loading={del.isPending}
                  onClick={() => del.mutate(c.id, { onSuccess: () => navigate({ to: '/library' }) })}
                >
                  Delete
                </Button>
                <Button variant="quiet" className="h-10 px-3" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Primary action, always within thumb reach */}
      <div className="fixed inset-x-0 bottom-[calc(68px+env(safe-area-inset-bottom))] z-30 bg-gradient-to-t from-ink-950 via-ink-950/90 to-transparent px-5 pb-4 pt-8 lg:bottom-0 lg:left-64 landscape-phone:bottom-0 landscape-phone:left-[calc(76px+env(safe-area-inset-left))]">
        <div className="mx-auto max-w-3xl lg:px-5">
          {startChat.error && <Alert>{startChat.error.message}</Alert>}
          <Button className="w-full" loading={startChat.isPending} onClick={start}>
            <MessageCircle className="size-4" /> {existing.length ? 'Start a new chat' : `Chat with ${c.name}`}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-xs font-medium uppercase tracking-[0.14em] text-mist-500">{title}</h2>
      {children}
    </section>
  );
}

/** Long card text, collapsed to a few lines until opened. */
function Collapsible({ title, children }: { title: string; children: string }) {
  const [open, setOpen] = useState(false);
  const long = children.length > 400;
  return (
    <Section title={title}>
      <p className={cx('whitespace-pre-line break-words text-[15px] leading-relaxed text-mist-200', long && !open && 'line-clamp-6')}>{children}</p>
      {long && (
        <button onClick={() => setOpen(!open)} className="mt-2 text-sm font-medium text-moon hover:underline">
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </Section>
  );
}
