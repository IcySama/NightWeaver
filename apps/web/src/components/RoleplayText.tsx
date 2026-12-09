import { Fragment, type ReactNode } from 'react';

/** **bold**, *actions* in asterisks, "speech" in straight or curly quotes. */
const TOKEN = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|"[^"\n]+"|“[^”\n]+”)/g;

/**
 * Renders roleplay text with styled actions and dialogue. Builds React nodes only —
 * never HTML — so card or model output cannot inject markup.
 */
export function RoleplayText({ text, className }: { text: string; className?: string }) {
  const paragraphs = text.split(/\n{2,}/);
  return (
    <div className={className}>
      {paragraphs.map((p, i) => (
        <p key={i} className="mb-3 last:mb-0">
          {p.split('\n').map((line, j) => (
            <Fragment key={j}>
              {j > 0 && <br />}
              {renderLine(line)}
            </Fragment>
          ))}
        </p>
      ))}
    </div>
  );
}

function renderLine(line: string): ReactNode[] {
  return line.split(TOKEN).map((part, i) => {
    if (!part) return null;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4)
      return (
        <strong key={i} className="font-semibold text-mist-50">
          {part.slice(2, -2)}
        </strong>
      );
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2)
      return (
        <em key={i} className="text-mist-400 not-italic [font-style:italic]">
          {part.slice(1, -1)}
        </em>
      );
    if (/^["“]/.test(part)) return <span key={i} className="text-mist-50">{part}</span>;
    return <span key={i}>{part}</span>;
  });
}
