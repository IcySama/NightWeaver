import type { LoginRequest, MeResponse, RegisterRequest, ResetPasswordRequest, SetupRequest } from '@nightweaver/shared';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from './api.ts';

export type Me = MeResponse['user'];

export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: async (): Promise<Me | null> => {
    try {
      return (await api<MeResponse>('/auth/me')).user;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return null;
      throw e;
    }
  },
  staleTime: 5 * 60 * 1000,
});

export const setupStatusQuery = queryOptions({
  queryKey: ['setup-status'],
  queryFn: () => api<{ needsSetup: boolean }>('/setup'),
  staleTime: Infinity,
});

function useSignedIn() {
  const qc = useQueryClient();
  return (res: MeResponse) => {
    qc.setQueryData(meQuery.queryKey, res.user);
    qc.setQueryData(setupStatusQuery.queryKey, { needsSetup: false });
  };
}

export function useLogin() {
  const onSuccess = useSignedIn();
  return useMutation({ mutationFn: (body: LoginRequest) => api<MeResponse>('/auth/login', { body }), onSuccess });
}

export function useSetup() {
  const onSuccess = useSignedIn();
  return useMutation({ mutationFn: (body: SetupRequest) => api<MeResponse>('/setup', { body }), onSuccess });
}

export function useRegister() {
  const onSuccess = useSignedIn();
  return useMutation({ mutationFn: (body: RegisterRequest) => api<MeResponse>('/auth/register', { body }), onSuccess });
}

/** New password from an admin's reset link. Whoever was signed in on this device is replaced. */
export function useResetPassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ResetPasswordRequest) => api<MeResponse>('/auth/reset', { body }),
    onSuccess: (res) => {
      qc.clear();
      qc.setQueryData(meQuery.queryKey, res.user);
      qc.setQueryData(setupStatusQuery.queryKey, { needsSetup: false });
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    onSuccess: () => {
      qc.clear();
      qc.setQueryData(meQuery.queryKey, null);
    },
  });
}
