import { MessageCircle } from 'lucide-react';
import { EmptyState, PageHeader } from '../components/ui.tsx';

export function ChatsPage() {
  return (
    <>
      <PageHeader title="Chats" />
      <EmptyState icon={<MessageCircle className="size-7" />} title="No conversations yet">
        Swipe right on a character in Discover, or open one from your library to begin.
      </EmptyState>
    </>
  );
}
