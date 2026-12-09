import type { CharacterDetail, CharacterSummary, ChatDetail, ChatSummary, DiscoverResponse, ImportResult, LlmSettings, LlmStatus, ReactionKind } from '@nightweaver/shared';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from './api.ts';

export const charactersQuery = queryOptions({
  queryKey: ['characters'],
  queryFn: () => api<{ characters: CharacterSummary[] }>('/characters').then((r) => r.characters),
});

export const characterQuery = (id: string) =>
  queryOptions({ queryKey: ['characters', id], queryFn: () => api<{ character: CharacterDetail }>(`/characters/${id}`).then((r) => r.character) });

export const discoverQuery = (q: string, tags: string[]) =>
  queryOptions({
    queryKey: ['discover', q, [...tags].sort()],
    queryFn: () => {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (tags.length) params.set('tags', tags.join(','));
      const qs = params.toString();
      return api<DiscoverResponse>(`/discover${qs ? `?${qs}` : ''}`);
    },
    placeholderData: (prev) => prev,
  });

/** Saves, passes or (kind = null) clears the reaction to a character. */
export const setReaction = (characterId: string, kind: ReactionKind | null) =>
  kind ? api<void>(`/characters/${characterId}/reaction`, { method: 'PUT', body: { kind } }) : api<void>(`/characters/${characterId}/reaction`, { method: 'DELETE' });

export function useSetSaved() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, saved }: { id: string; saved: boolean }) => setReaction(id, saved ? 'like' : null),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['characters'] });
      qc.invalidateQueries({ queryKey: ['discover'] });
    },
  });
}

export function useSetShared() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, shared }: { id: string; shared: boolean }) =>
      api<{ character: CharacterDetail }>(`/characters/${id}/visibility`, { method: 'PATCH', body: { visibility: shared ? 'public' : 'private' } }),
    onSuccess: ({ character }) => {
      qc.setQueryData(characterQuery(character.id).queryKey, character);
      qc.invalidateQueries({ queryKey: ['characters'] });
      qc.invalidateQueries({ queryKey: ['discover'] });
    },
  });
}

export const chatsQuery = queryOptions({
  queryKey: ['chats'],
  queryFn: () => api<{ chats: ChatSummary[] }>('/chats').then((r) => r.chats),
});

export const chatQuery = (id: string) => queryOptions({ queryKey: ['chats', id], queryFn: () => api<ChatDetail>(`/chats/${id}`) });

export const llmStatusQuery = queryOptions({
  queryKey: ['llm-status'],
  queryFn: () => api<LlmStatus>('/llm/status'),
  refetchInterval: 15_000,
});

/** Uploads one card file. JSON helper can't send FormData, so this is separate. */
export async function importCard(file: File, sourceUrl: string, shareWithEveryone = false): Promise<ImportResult> {
  const form = new FormData();
  form.append('file', file);
  if (sourceUrl) form.append('sourceUrl', sourceUrl);
  if (shareWithEveryone) form.append('shareWithEveryone', 'true');
  let res: Response;
  try {
    res = await fetch('/api/characters/import', { method: 'POST', body: form, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, { code: 'INTERNAL', message: 'Cannot reach NightWeaver. Is the server running?' });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error ?? { code: 'INTERNAL', message: `Upload failed (${res.status}).` });
  return data as ImportResult;
}

export function useDeleteCharacter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/characters/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['characters'] });
      qc.invalidateQueries({ queryKey: ['chats'] });
    },
  });
}

export function useStartChat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { characterId: string; greetingIndex: number }) => api<{ id: string }>('/chats', { body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: chatsQuery.queryKey }),
  });
}

export function useDeleteChat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/chats/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: chatsQuery.queryKey }),
  });
}

export function useSaveLlmSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (settings: LlmSettings) => api<{ settings: LlmSettings }>('/llm/settings', { method: 'PUT', body: settings }),
    onSuccess: () => qc.invalidateQueries({ queryKey: llmStatusQuery.queryKey }),
  });
}
