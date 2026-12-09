import { useQuery } from '@tanstack/react-query';
import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import { LibraryBig, MessageCircle, Shield, Sparkles, UserRound, type LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import { meQuery } from '../lib/auth.ts';
import { AnnouncementBanner } from './AnnouncementBanner.tsx';
import { cx, Logo } from './ui.tsx';

type NavItem = { to: '/' | '/chats' | '/library' | '/you' | '/admin'; label: string; icon: LucideIcon };

const BASE_NAV: NavItem[] = [
  { to: '/', label: 'Discover', icon: Sparkles },
  { to: '/chats', label: 'Chats', icon: MessageCircle },
  { to: '/library', label: 'Library', icon: LibraryBig },
  { to: '/you', label: 'You', icon: UserRound },
];

function useActive() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  return { path, isActive: (to: string) => (to === '/' ? path === '/' : path.startsWith(to) || (to === '/library' && path.startsWith('/characters'))) };
}

const ADMIN_NAV: NavItem = { to: '/admin', label: 'Admin', icon: Shield };

export function AppShell() {
  const { path, isActive } = useActive();
  const { data: me } = useQuery(meQuery);
  const NAV = me?.role === 'admin' ? [...BASE_NAV, ADMIN_NAV] : BASE_NAV;
  // An open conversation takes the whole screen on phones.
  const immersive = /^\/chats\/[^/]+/.test(path);
  return (
    <div className={cx('min-h-dvh lg:pl-64', !immersive && 'landscape-phone:pl-[calc(76px+env(safe-area-inset-left))]')}>
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-ink-800 bg-ink-900/60 px-4 py-6 backdrop-blur lg:flex">
        <Logo className="mb-10 px-3" />
        <nav className="flex flex-col gap-1">
          {NAV.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className={cx(
                'relative flex h-11 items-center gap-3 rounded-xl px-3 text-[15px] transition',
                isActive(to) ? 'text-mist-50' : 'text-mist-400 hover:bg-ink-850 hover:text-mist-50',
              )}
            >
              {isActive(to) && (
                <motion.span layoutId="nav-desktop" className="absolute inset-0 rounded-xl bg-ink-800" transition={{ type: 'spring', bounce: 0.15, duration: 0.5 }} />
              )}
              <Icon className={cx('relative size-5', isActive(to) && 'text-moon')} />
              <span className="relative">{label}</span>
            </Link>
          ))}
        </nav>
      </aside>

      {/* Landscape phone rail */}
      <nav className={cx('fixed inset-y-0 left-0 z-40 hidden w-[calc(76px+env(safe-area-inset-left))] flex-col items-center justify-center gap-1 border-r border-ink-800 bg-ink-950/85 pl-[env(safe-area-inset-left)] backdrop-blur-xl', !immersive && 'landscape-phone:flex')}>
        {NAV.map(({ to, label, icon: Icon }) => (
          <Link key={to} to={to} aria-label={label} className="relative flex h-14 w-14 flex-col items-center justify-center gap-0.5 rounded-2xl">
            {isActive(to) && (
              <motion.span layoutId="nav-rail" className="absolute inset-0 rounded-2xl bg-ink-800" transition={{ type: 'spring', bounce: 0.15, duration: 0.5 }} />
            )}
            <Icon className={cx('relative size-5', isActive(to) ? 'text-moon' : 'text-mist-500')} />
            <span className={cx('relative text-[10px] font-medium', isActive(to) ? 'text-mist-50' : 'text-mist-500')}>{label}</span>
          </Link>
        ))}
      </nav>

      <main className={immersive ? 'landscape-phone:px-[env(safe-area-inset-left)]' : 'pt-safe pb-[calc(76px+env(safe-area-inset-bottom))] lg:pb-0 landscape-phone:pb-safe landscape-phone:pr-[env(safe-area-inset-right)]'}>
        {!immersive && <AnnouncementBanner />}
        <Outlet />
      </main>

      {/* Mobile tab bar */}
      <nav className={cx('fixed inset-x-0 bottom-0 z-40 border-t border-ink-800 bg-ink-950/85 pb-safe backdrop-blur-xl lg:hidden landscape-phone:hidden', immersive && 'hidden')}>
        <div className="mx-auto flex h-[68px] max-w-md items-stretch justify-around px-2">
          {NAV.map(({ to, label, icon: Icon }) => (
            <Link key={to} to={to} className="relative flex flex-1 flex-col items-center justify-center gap-1">
              {isActive(to) && (
                <motion.span layoutId="nav-mobile" className="absolute top-0 h-0.5 w-8 rounded-full bg-thread" transition={{ type: 'spring', bounce: 0.2, duration: 0.5 }} />
              )}
              <Icon className={cx('size-[22px] transition', isActive(to) ? 'text-moon' : 'text-mist-500')} strokeWidth={isActive(to) ? 2.2 : 1.8} />
              <span className={cx('text-[11px] font-medium', isActive(to) ? 'text-mist-50' : 'text-mist-500')}>{label}</span>
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
