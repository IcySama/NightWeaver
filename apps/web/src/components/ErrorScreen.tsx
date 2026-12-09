import { Link } from '@tanstack/react-router';
import { Backdrop } from './Backdrop.tsx';
import { Button, buttonClass, Logo } from './ui.tsx';

/** Shown instead of a blank page when something breaks or a page does not exist. */
export function ErrorScreen({ error, notFound }: { error?: unknown; notFound?: boolean }) {
  if (error) console.error(error);
  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center px-safe py-10 pt-safe pb-safe text-center">
      <Backdrop />
      <div className="relative flex max-w-sm flex-col items-center">
        <Logo className="mb-8" />
        <h1 className="font-display text-3xl font-medium">{notFound ? 'This path leads nowhere' : 'Something unravelled'}</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-mist-400">
          {notFound ? 'The page you were looking for does not exist.' : 'An unexpected error happened. Reloading usually helps.'}
        </p>
        <div className="mt-8 flex gap-3">
          {!notFound && <Button onClick={() => location.reload()}>Reload</Button>}
          <Link to="/" className={buttonClass('ghost')}>
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}
