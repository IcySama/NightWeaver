import { BookHeart, Upload } from 'lucide-react';
import { Button, EmptyState, PageHeader } from '../components/ui.tsx';

export function LibraryPage() {
  return (
    <>
      <PageHeader title="Library" />
      <EmptyState
        icon={<BookHeart className="size-7" />}
        title="Your characters live here"
        action={
          <Button disabled title="Arrives in the next phase">
            <Upload className="size-4" /> Import a card
          </Button>
        }
      >
        Import PNG or JSON character cards, for example from Character Tavern. Card import is coming next.
      </EmptyState>
    </>
  );
}
