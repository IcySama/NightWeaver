import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, createRoute, createRouter, lazyRouteComponent, Outlet, redirect } from '@tanstack/react-router';
import { AppShell } from './components/AppShell.tsx';
import { ErrorScreen } from './components/ErrorScreen.tsx';
import { meQuery, setupStatusQuery } from './lib/auth.ts';

// Each page is its own chunk, loaded on first visit (and preloaded on hover or touch).
const CharacterPage = lazyRouteComponent(() => import('./pages/CharacterPage.tsx'), 'CharacterPage');
const ChatPage = lazyRouteComponent(() => import('./pages/ChatPage.tsx'), 'ChatPage');
const ChatsPage = lazyRouteComponent(() => import('./pages/ChatsPage.tsx'), 'ChatsPage');
const DiscoverPage = lazyRouteComponent(() => import('./pages/DiscoverPage.tsx'), 'DiscoverPage');
const JoinPage = lazyRouteComponent(() => import('./pages/JoinPage.tsx'), 'JoinPage');
const LibraryPage = lazyRouteComponent(() => import('./pages/LibraryPage.tsx'), 'LibraryPage');
const LoginPage = lazyRouteComponent(() => import('./pages/LoginPage.tsx'), 'LoginPage');
const AdminPage = lazyRouteComponent(() => import('./pages/AdminPage.tsx'), 'AdminPage');
const ResetPage = lazyRouteComponent(() => import('./pages/ResetPage.tsx'), 'ResetPage');
const SetupPage = lazyRouteComponent(() => import('./pages/SetupPage.tsx'), 'SetupPage');
const YouPage = lazyRouteComponent(() => import('./pages/YouPage.tsx'), 'YouPage');

interface RouterContext {
  queryClient: QueryClient;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  errorComponent: ({ error }) => <ErrorScreen error={error} />,
  notFoundComponent: () => <ErrorScreen notFound />,
  beforeLoad: async ({ context, location }) => {
    const { needsSetup } = await context.queryClient.ensureQueryData(setupStatusQuery);
    if (needsSetup && location.pathname !== '/setup') throw redirect({ to: '/setup' });
    if (!needsSetup && location.pathname === '/setup') throw redirect({ to: '/' });
  },
});

/** Pages for signed-out visitors; signed-in users are sent into the app. */
const publicRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'public',
  component: Outlet,
  beforeLoad: async ({ context }) => {
    if (await context.queryClient.ensureQueryData(meQuery)) throw redirect({ to: '/' });
  },
});

const setupRoute = createRoute({ getParentRoute: () => publicRoute, path: '/setup', component: SetupPage });

const loginRoute = createRoute({
  getParentRoute: () => publicRoute,
  path: '/login',
  component: LoginPage,
  validateSearch: (s: Record<string, unknown>): { redirect?: string } => (typeof s.redirect === 'string' ? { redirect: s.redirect } : {}),
});

const joinRoute = createRoute({
  getParentRoute: () => publicRoute,
  path: '/join',
  component: JoinPage,
  validateSearch: (s: Record<string, unknown>): { code?: string } => (typeof s.code === 'string' ? { code: s.code } : {}),
});

/** Works signed in or out: a reset link replaces whoever is signed in on this device. */
const resetRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reset',
  component: ResetPage,
  validateSearch: (s: Record<string, unknown>): { token?: string } => (typeof s.token === 'string' ? { token: s.token } : {}),
});

/** Everything behind sign-in. */
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  component: AppShell,
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (!me) throw redirect({ to: '/login', search: location.pathname === '/' ? {} : { redirect: location.href } });
  },
});

const routeTree = rootRoute.addChildren([
  publicRoute.addChildren([setupRoute, loginRoute, joinRoute]),
  resetRoute,
  appRoute.addChildren([
    createRoute({ getParentRoute: () => appRoute, path: '/', component: DiscoverPage }),
    createRoute({ getParentRoute: () => appRoute, path: '/chats', component: ChatsPage }),
    createRoute({ getParentRoute: () => appRoute, path: '/library', component: LibraryPage }),
    createRoute({ getParentRoute: () => appRoute, path: '/you', component: YouPage }),
    createRoute({
      getParentRoute: () => appRoute,
      path: '/admin',
      component: AdminPage,
      validateSearch: (s: Record<string, unknown>): { tab?: 'overview' | 'users' | 'announcements' | 'log' } =>
        s.tab === 'users' || s.tab === 'announcements' || s.tab === 'log' || s.tab === 'overview' ? { tab: s.tab } : {},
      beforeLoad: async ({ context }) => {
        const me = await context.queryClient.ensureQueryData(meQuery);
        if (me?.role !== 'admin') throw redirect({ to: '/' });
      },
    }),
    createRoute({ getParentRoute: () => appRoute, path: '/characters/$characterId', component: CharacterPage }),
    createRoute({ getParentRoute: () => appRoute, path: '/chats/$chatId', component: ChatPage }),
  ]),
]);

export function makeRouter(queryClient: QueryClient) {
  return createRouter({ routeTree, context: { queryClient }, defaultPreload: 'intent', scrollRestoration: true });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof makeRouter>;
  }
}
