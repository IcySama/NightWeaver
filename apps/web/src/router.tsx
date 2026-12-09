import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, createRoute, createRouter, Outlet, redirect } from '@tanstack/react-router';
import { AppShell } from './components/AppShell.tsx';
import { ErrorScreen } from './components/ErrorScreen.tsx';
import { meQuery, setupStatusQuery } from './lib/auth.ts';
import { CharacterPage } from './pages/CharacterPage.tsx';
import { ChatPage } from './pages/ChatPage.tsx';
import { ChatsPage } from './pages/ChatsPage.tsx';
import { DiscoverPage } from './pages/DiscoverPage.tsx';
import { JoinPage } from './pages/JoinPage.tsx';
import { LibraryPage } from './pages/LibraryPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { SetupPage } from './pages/SetupPage.tsx';
import { YouPage } from './pages/YouPage.tsx';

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
  appRoute.addChildren([
    createRoute({ getParentRoute: () => appRoute, path: '/', component: DiscoverPage }),
    createRoute({ getParentRoute: () => appRoute, path: '/chats', component: ChatsPage }),
    createRoute({ getParentRoute: () => appRoute, path: '/library', component: LibraryPage }),
    createRoute({ getParentRoute: () => appRoute, path: '/you', component: YouPage }),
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
