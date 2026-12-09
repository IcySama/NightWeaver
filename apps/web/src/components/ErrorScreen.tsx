import { Link } from '@tanstack/react-router';
import { useEffect } from 'react';
import { ApiError } from '../lib/api.ts';
import { Backdrop } from './Backdrop.tsx';
import { Button, buttonClass, Logo } from './ui.tsx';

/** Shown instead of a blank page when something breaks or a page does not exist. */
export function ErrorScreen({ error, notFound }: { error?: unknown; notFound?: boolean }) {
  // Status 0 means the request never reached the server (server off, or phone off the network).
  const unreachable = error instanceof ApiError && error.status === 0;
  if (error && !unreachable) console.error(error);
  useEffect(() => {
    if (!unreachable) return;
    // Try again by itself once the network or the server comes back.
    const retry = () => location.reload();
    window.addEventListener('online', retry);
    const timer = setInterval(() => {
      fetch('/api/health', { cache: 'no-store' }).then((r) => r.ok && retry(), () => undefined);
    }, 10_000);
    return () => {
      window.removeEventListener('online', retry);
      clearInterval(timer);
    };
  }, [unreachable]);
  const title = notFound ? 'This path leads nowhere' : unreachable ? "Can't reach NightWeaver" : 'Something unravelled';
  const text = notFound
    ? 'The page you were looking for does not exist.'
    : unreachable
      ? "The server isn't answering. Check that the computer running NightWeaver is on, and that you're on your home Wi-Fi or connected to Tailscale. This page retries by itself."
      : 'An unexpected error happened. Reloading usually helps.';
  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center px-safe py-10 pt-safe pb-safe text-center">
      <Backdrop />
      <div className="relative flex max-w-sm flex-col items-center">
        <Logo className="mb-8" />
        <h1 className="font-display text-3xl font-medium">{title}</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-mist-400">{text}</p>
        <div className="mt-8 flex gap-3">
          {!notFound && <Button onClick={() => location.reload()}>{unreachable ? 'Try again' : 'Reload'}</Button>}
          <Link to="/" className={buttonClass('ghost')}>
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}
