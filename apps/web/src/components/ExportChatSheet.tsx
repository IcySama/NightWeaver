import { Download, FileText, Sparkles } from 'lucide-react';
import { Sheet } from './Sheet.tsx';

/** Download the conversation as shown, for reading or for other roleplay apps. */
export function ExportChatSheet({ chatId, open, onClose }: { chatId: string; open: boolean; onClose: () => void }) {
  const options = [
    { format: 'md', icon: FileText, title: 'Readable (Markdown)', text: 'The conversation as you see it now, easy to read or share.' },
    { format: 'jsonl', icon: Sparkles, title: 'SillyTavern (.jsonl)', text: 'Opens in SillyTavern. Alternative replies come along as swipes.' },
  ];
  return (
    <Sheet open={open} onClose={onClose} title="Export chat">
      <ul className="flex flex-col gap-2">
        {options.map(({ format, icon: Icon, title, text }) => (
          <li key={format}>
            <a
              href={`/api/chats/${chatId}/export?format=${format}`}
              download
              onClick={onClose}
              className="flex items-center gap-3 rounded-2xl border border-ink-800 bg-ink-850/60 p-4 transition hover:border-ink-600"
            >
              <Icon className="size-5 shrink-0 text-moon" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-medium text-mist-50">{title}</span>
                <span className="block text-sm text-mist-400">{text}</span>
              </span>
              <Download className="size-4 shrink-0 text-mist-500" aria-hidden />
            </a>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-mist-500">Only the branch currently shown is exported. Your full history, every branch included, is in You → Your data.</p>
    </Sheet>
  );
}
