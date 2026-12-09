import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { MessageCircle } from 'lucide-react';
import { Avatar } from '../components/Avatar.tsx';
import { buttonClass, EmptyState, PageHeader } from '../components/ui.tsx';
import { chatsQuery } from '../lib/queries.ts';

function relativeTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60_000);
  if (min < 1) return 'now';
  if (min < 60) return `${min}m`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}h`;
  const d = Math.round(h / 24);
  return d < 7 ? `${d}d` : new Date(iso).toLocaleDateString();
}

/** Plain preview: drop roleplay asterisks and collapse whitespace. */
const preview = (s: string) => s.replace(/\*/g, '').replace(/\s+/g, ' ').trim();

export function ChatsPage() {
  const { data: chats, isPending } = useQuery(chatsQuery);
  return (
    <>
      <PageHeader title="Chats" />
      {!isPending && chats?.length === 0 && (
        <EmptyState
          icon={<MessageCircle className="size-7" />}
          title="No conversations yet"
          action={
            <Link to="/library" className={buttonClass('ghost')}>
              Open library
            </Link>
          }
        >
          Pick a character from your library to begin a story.
        </EmptyState>
      )}
      <ul className="mx-auto flex max-w-3xl flex-col px-3 pb-8 lg:px-8">
        {chats?.map((chat) => (
          <li key={chat.id}>
            <Link to="/chats/$chatId" params={{ chatId: chat.id }} className="flex items-center gap-3.5 rounded-2xl px-2 py-3 transition hover:bg-ink-900">
              <Avatar hash={chat.character.avatar} name={chat.character.name} className="size-14" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="truncate font-medium">{chat.character.name}</p>
                  <span className="shrink-0 text-xs text-mist-500">{relativeTime(chat.updatedAt)}</span>
                </div>
                <p className="truncate text-sm text-mist-400">
                  {chat.lastMessage ? `${chat.lastMessage.role === 'user' ? 'You: ' : ''}${preview(chat.lastMessage.content) || '…'}` : 'New conversation'}
                </p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
