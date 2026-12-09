import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { MotionConfig } from 'motion/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppStatus } from './components/AppStatus.tsx';
import { ApiError } from './lib/api.ts';
import { meQuery } from './lib/auth.ts';
import { startPwa } from './lib/pwa.ts';
import { makeRouter } from './router.tsx';
import './styles.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, e) => {
        if (!(e instanceof ApiError)) return count < 2;
        // Unreachable server: one quick retry, then the offline screen (which keeps retrying).
        if (e.status === 0) return count < 1;
        return !(e.status >= 400 && e.status < 500) && count < 2;
      },
      refetchOnWindowFocus: false,
    },
  },
});

const router = makeRouter(queryClient);

// A 401 anywhere means the session ended (expired or signed out elsewhere): go back to sign-in.
queryClient.getQueryCache().subscribe((event) => {
  const error = event.query.state.error;
  if (event.type === 'updated' && error instanceof ApiError && error.status === 401 && event.query.queryKey[0] !== 'me') {
    queryClient.setQueryData(meQuery.queryKey, null);
    router.navigate({ to: '/login' });
  }
});

startPwa();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {/* Honour the system's "reduce motion" setting in JS animations too (CSS ones are handled in styles.css). */}
      <MotionConfig reducedMotion="user">
        <RouterProvider router={router} />
        <AppStatus />
      </MotionConfig>
    </QueryClientProvider>
  </StrictMode>,
);
