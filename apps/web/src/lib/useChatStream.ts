import type { ChatDetail, ChatMessageDto, GenerationEvent, GenerationPhase } from '@nightweaver/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { chatQuery, chatsQuery } from './queries.ts';

export interface LiveReply {
  messageId: string;
  content: string;
  reasoning: string;
  phase: GenerationPhase;
  queuePosition: number;
}

/**
 * Follows a chat's reply over Server-Sent Events. The server keeps generating even if
 * this page goes away, so reconnecting (e.g. after unlocking a phone) catches up from
 * a snapshot rather than losing the reply.
 */
export function useChatStream(chatId: string, generating: boolean) {
  const qc = useQueryClient();
  const [live, setLive] = useState<LiveReply | null>(null);
  const source = useRef<EventSource | null>(null);

  const close = useCallback(() => {
    source.current?.close();
    source.current = null;
  }, []);

  const finish = useCallback(
    (message: ChatMessageDto) => {
      qc.setQueryData<ChatDetail>(chatQuery(chatId).queryKey, (old) =>
        old ? { ...old, generating: false, messages: old.messages.map((m) => (m.id === message.id ? { ...m, ...message } : m)) } : old,
      );
      qc.invalidateQueries({ queryKey: chatsQuery.queryKey, exact: true });
      setLive(null);
    },
    [qc, chatId],
  );

  const connect = useCallback(() => {
    close();
    const es = new EventSource(`/api/chats/${chatId}/events`);
    source.current = es;
    es.onmessage = (msg) => {
      const e = JSON.parse(msg.data) as GenerationEvent;
      switch (e.type) {
        case 'idle':
          close();
          setLive(null);
          // Nothing running: the reply may have finished while we were away.
          qc.invalidateQueries({ queryKey: chatQuery(chatId).queryKey });
          break;
        case 'snapshot':
          setLive({ messageId: e.messageId, content: e.content, reasoning: e.reasoning, phase: e.phase, queuePosition: e.queuePosition });
          break;
        case 'phase':
          setLive((l) => ({ messageId: e.messageId, content: l?.content ?? '', reasoning: l?.reasoning ?? '', phase: e.phase, queuePosition: e.queuePosition }));
          break;
        case 'delta':
          setLive((l) => (l ? { ...l, content: l.content + e.content, reasoning: l.reasoning + e.reasoning } : l));
          break;
        case 'done':
          // The mood follows on this stream a little later; keep listening for it.
          if (!e.moodPending) close();
          finish(e.message);
          break;
        case 'mood':
          close();
          qc.setQueryData<ChatDetail>(chatQuery(chatId).queryKey, (old) =>
            old ? { ...old, messages: old.messages.map((m) => (m.id === e.messageId ? { ...m, mood: e.mood } : m)) } : old,
          );
          break;
      }
    };
    // EventSource retries by itself; nothing else to do on error.
  }, [chatId, close, finish, qc]);

  // Connect when a reply starts. Not closed when it ends: the mood may still be on its way.
  useEffect(() => {
    if (generating) connect();
  }, [generating, connect]);
  useEffect(() => close, [chatId, close]);

  // Phones suspend connections in the background; resync when the page is visible again.
  useEffect(() => {
    const onVisible = async () => {
      if (document.visibilityState !== 'visible') return;
      const fresh = await qc.fetchQuery({ ...chatQuery(chatId), staleTime: 0 }).catch(() => null);
      if (fresh?.generating) connect();
      else {
        close();
        setLive(null);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [chatId, connect, qc]);

  return { live, connect, stop: close };
}
