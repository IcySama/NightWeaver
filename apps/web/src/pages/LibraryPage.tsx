import { assetUrl, matchesCharacter, type CharacterSummary, type ImportResult } from '@nightweaver/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { BookHeart, Check, CircleAlert, FileUp, Heart, Search, Upload } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Sheet } from '../components/Sheet.tsx';
import { Button, cx, EmptyState, Field, PageHeader } from '../components/ui.tsx';
import { ApiError } from '../lib/api.ts';
import { charactersQuery, importCard } from '../lib/queries.ts';

export function LibraryPage() {
  const { data: characters, isPending } = useQuery(charactersQuery);
  const [importOpen, setImportOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [savedOnly, setSavedOnly] = useState(false);
  const shown = useMemo(
    () => (characters ?? []).filter((c) => (!savedOnly || c.saved) && matchesCharacter(c, query, tags)),
    [characters, query, tags, savedOnly],
  );
  const [dropped, setDropped] = useState<File[]>([]);
  const dragging = useWindowFileDrop((files) => {
    setDropped(files);
    setImportOpen(true);
  });

  const importButton = (
    <Button onClick={() => setImportOpen(true)} className="h-11 shrink-0 px-4">
      <Upload className="size-4" /> Import
    </Button>
  );

  return (
    <>
      <PageHeader title="Library" subtitle={characters?.length ? `${characters.length} character${characters.length === 1 ? '' : 's'}` : undefined} action={characters?.length ? importButton : undefined} />

      {!isPending && characters?.length === 0 && (
        <EmptyState icon={<BookHeart className="size-7" />} title="Your characters live here" action={importButton}>
          Import PNG or JSON character cards, for example ones you downloaded from Character Tavern.
        </EmptyState>
      )}

      {characters && characters.length > 0 && (
        <LibraryFilters characters={characters} query={query} setQuery={setQuery} tags={tags} setTags={setTags} savedOnly={savedOnly} setSavedOnly={setSavedOnly} />
      )}
      {characters && characters.length > 0 && shown.length === 0 && (
        <p className="px-5 py-10 text-center text-sm text-mist-400 lg:px-10">No characters match. Try fewer filters.</p>
      )}

      <div className="grid grid-cols-2 gap-3 px-5 pb-8 sm:grid-cols-3 lg:grid-cols-4 lg:gap-4 lg:px-10 xl:grid-cols-5 landscape-phone:grid-cols-4">
        {shown.map((c, i) => (
          <motion.div key={c.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.03 }}>
            <Link to="/characters/$characterId" params={{ characterId: c.id }} className="group relative block aspect-[3/4] overflow-hidden rounded-3xl border border-ink-800 bg-ink-850">
              {c.avatar ? (
                <img src={assetUrl(c.avatar, 'card')} alt="" loading="lazy" className="absolute inset-0 size-full object-cover object-top transition duration-500 group-hover:scale-[1.03]" />
              ) : (
                <div className="absolute inset-0 grid place-items-center font-display text-5xl text-ink-600">{c.name.slice(0, 1)}</div>
              )}
              {c.saved && (
                <span aria-label="Saved" className="absolute right-2.5 top-2.5 grid size-7 place-items-center rounded-full bg-ink-950/70 text-ember backdrop-blur">
                  <Heart className="size-3.5 fill-current" />
                </span>
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink-950 via-ink-950/70 to-transparent p-3 pt-12">
                <p className="truncate font-display text-lg leading-tight">{c.name}</p>
                {c.creator && <p className="truncate text-xs text-mist-400">by {c.creator}</p>}
              </div>
            </Link>
          </motion.div>
        ))}
      </div>

      <ImportSheet
        open={importOpen}
        initialFiles={dropped}
        onClose={() => {
          setImportOpen(false);
          setDropped([]);
        }}
      />

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-40 grid place-items-center bg-ink-950/80 backdrop-blur-sm">
          <div className="rounded-3xl border-2 border-dashed border-moon/60 px-10 py-8 text-center">
            <FileUp className="mx-auto mb-3 size-8 text-moon" />
            <p className="font-display text-2xl">Drop cards to import</p>
          </div>
        </div>
      )}
    </>
  );
}

function LibraryFilters(props: {
  characters: CharacterSummary[];
  query: string;
  setQuery: (q: string) => void;
  tags: string[];
  setTags: (t: string[]) => void;
  savedOnly: boolean;
  setSavedOnly: (s: boolean) => void;
}) {
  const { characters, query, setQuery, tags, setTags, savedOnly, setSavedOnly } = props;
  const topTags = useMemo(() => {
    const counts = new Map<string, { tag: string; n: number }>();
    for (const c of characters)
      for (const t of new Set(c.tags.map((x) => x.trim()).filter(Boolean))) {
        const e = counts.get(t.toLowerCase()) ?? { tag: t, n: 0 };
        e.n++;
        counts.set(t.toLowerCase(), e);
      }
    return [...counts.values()].sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag)).slice(0, 20).map((e) => e.tag);
  }, [characters]);
  const on = (t: string) => tags.some((x) => x.toLowerCase() === t.toLowerCase());
  const chip = (active: boolean) =>
    cx('h-9 shrink-0 rounded-full border px-3.5 text-sm transition', active ? 'border-transparent bg-thread font-medium text-ink-950' : 'border-ink-700 text-mist-300 hover:border-ink-600 hover:text-mist-100');
  const savedCount = characters.filter((c) => c.saved).length;
  return (
    <div className="mb-4 space-y-2 px-5 lg:px-10">
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-mist-500" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search your library…"
          className="h-11 w-full rounded-full border border-ink-700 bg-ink-900/90 pl-10 pr-4 text-[16px] text-mist-50 placeholder:text-mist-500 focus:border-moon/60 focus:outline-none"
        />
      </div>
      <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:px-0">
        <button onClick={() => setSavedOnly(!savedOnly)} className={chip(savedOnly)} disabled={!savedCount && !savedOnly}>
          <Heart className={cx('mr-1.5 inline size-3.5 -translate-y-px', savedOnly ? 'fill-current' : 'text-ember')} />
          Saved {savedCount > 0 && <span className={cx('ml-1 text-xs', savedOnly ? 'text-ink-950/60' : 'text-mist-500')}>{savedCount}</span>}
        </button>
        {topTags.map((t) => (
          <button key={t.toLowerCase()} onClick={() => setTags(on(t) ? tags.filter((x) => x.toLowerCase() !== t.toLowerCase()) : [...tags, t])} className={chip(on(t))}>
            {t}
          </button>
        ))}
      </div>
    </div>
  );
}

type FileResult = { file: File; state: 'pending' | 'ok' | 'error'; result?: ImportResult; error?: string };

function ImportSheet({ open, onClose, initialFiles }: { open: boolean; onClose: () => void; initialFiles: File[] }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [sourceUrl, setSourceUrl] = useState('');
  const [results, setResults] = useState<FileResult[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setFiles(initialFiles);
      setResults(null);
      setSourceUrl('');
    }
  }, [open, initialFiles]);

  async function run() {
    setBusy(true);
    const out: FileResult[] = files.map((file) => ({ file, state: 'pending' }));
    setResults([...out]);
    for (const [i, file] of files.entries()) {
      try {
        out[i] = { file, state: 'ok', result: await importCard(file, files.length === 1 ? sourceUrl.trim() : '') };
      } catch (e) {
        out[i] = { file, state: 'error', error: e instanceof ApiError ? e.message : 'Import failed.' };
      }
      setResults([...out]);
    }
    setBusy(false);
    qc.invalidateQueries({ queryKey: charactersQuery.queryKey });
    // A single clean import goes straight to the new character.
    const only = out.length === 1 ? out[0] : null;
    if (only?.state === 'ok' && only.result && only.result.warnings.length === 0) {
      onClose();
      navigate({ to: '/characters/$characterId', params: { characterId: only.result.character.id } });
    }
  }

  return (
    <Sheet open={open} onClose={busy ? () => {} : onClose} title="Import characters">
      {!results ? (
        <div className="flex flex-col gap-4">
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-ink-600 px-4 py-8 text-center transition hover:border-moon/50 hover:bg-ink-850"
          >
            <FileUp className="size-7 text-moon" />
            <span className="font-medium">{files.length ? `${files.length} file${files.length > 1 ? 's' : ''} selected` : 'Choose card files'}</span>
            <span className="text-sm text-mist-500">{files.length ? files.map((f) => f.name).join(', ') : 'PNG or JSON · SillyTavern V1, V2 and V3'}</span>
          </button>
          <input
            ref={input}
            type="file"
            accept=".png,.json,image/png,application/json"
            multiple
            hidden
            onChange={(e) => {
              setFiles(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
          {files.length <= 1 && (
            <Field
              label="Source link (optional)"
              type="url"
              inputMode="url"
              placeholder="https://character-tavern.com/…"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              hint="Where you downloaded the card, so the creator stays credited."
            />
          )}
          <Button disabled={!files.length} onClick={run}>
            <Upload className="size-4" /> Import {files.length > 1 ? `${files.length} cards` : 'card'}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <ul className="flex flex-col gap-2">
            {results.map((r, i) => (
              <li key={i} className="rounded-2xl border border-ink-800 bg-ink-850 p-3">
                <div className="flex items-center gap-3">
                  {r.state === 'ok' ? (
                    <Check className="size-5 shrink-0 text-emerald-300" />
                  ) : r.state === 'error' ? (
                    <CircleAlert className="size-5 shrink-0 text-danger" />
                  ) : (
                    <span className="size-5 shrink-0 animate-pulse rounded-full bg-ink-600" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{r.result?.character.name ?? r.file.name}</p>
                    {r.error && <p className="text-sm text-danger">{r.error}</p>}
                  </div>
                  {r.result && (
                    <Link to="/characters/$characterId" params={{ characterId: r.result.character.id }} onClick={onClose} className="text-sm text-moon hover:underline">
                      Open
                    </Link>
                  )}
                </div>
                {r.result?.warnings.map((w) => (
                  <p key={w} className="mt-1 pl-8 text-xs text-mist-500">
                    {w}
                  </p>
                ))}
              </li>
            ))}
          </ul>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Done
          </Button>
        </div>
      )}
    </Sheet>
  );
}

/** True while files are dragged over the window; calls onDrop with dropped card files. */
function useWindowFileDrop(onDrop: (files: File[]) => void) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const callback = useRef(onDrop);
  callback.current = onDrop;
  useEffect(() => {
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current++;
      setDragging(true);
    };
    const leave = () => {
      depth.current = Math.max(0, depth.current - 1);
      if (!depth.current) setDragging(false);
    };
    const over = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setDragging(false);
      const files = Array.from(e.dataTransfer?.files ?? []).filter((f) => /\.(png|json)$/i.test(f.name));
      if (files.length) callback.current(files);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);
  return dragging;
}
