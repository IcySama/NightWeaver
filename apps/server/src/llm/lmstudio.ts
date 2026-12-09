import type { LlmModel } from '@nightweaver/shared';
import type { ChatMessage } from '@nightweaver/prompt';

/** Error with a message that is safe to show to the user. */
export class LlmError extends Error {
  readonly code: 'UNREACHABLE' | 'NO_MODEL' | 'TIMEOUT' | 'UPSTREAM';
  constructor(code: LlmError['code'], message: string) {
    super(message);
    this.name = 'LlmError';
    this.code = code;
  }
}

export interface StreamParams {
  model: string;
  messages: ChatMessage[];
  temperature: number;
  topP: number;
  maxTokens: number;
  reasoning: boolean;
  signal: AbortSignal;
}

export type StreamEvent = { type: 'delta'; content: string; reasoning: string } | { type: 'finish'; reason: string | null };

export interface LlmClient {
  listModels(): Promise<LlmModel[]>;
  streamChat(params: StreamParams): AsyncGenerator<StreamEvent>;
}

/** A model that is just-in-time loaded can take a minute before the first token. */
const FIRST_TOKEN_TIMEOUT_MS = 180_000;
/** Once streaming, a long silence means something is stuck. */
const IDLE_TIMEOUT_MS = 60_000;

const unreachable = () =>
  new LlmError('UNREACHABLE', 'Cannot reach LM Studio. Make sure it is running and its local server is started.');

export class LmStudioClient implements LlmClient {
  private readonly base: string;
  constructor(baseUrl: string) {
    this.base = baseUrl.replace(/\/+$/, '');
  }

  async listModels(): Promise<LlmModel[]> {
    let res: Response;
    try {
      res = await fetch(`${this.base}/api/v1/models`, { signal: AbortSignal.timeout(5000) });
    } catch {
      throw unreachable();
    }
    if (res.ok) {
      const body = (await res.json()) as { models?: NativeModel[] };
      return (body.models ?? []).filter((m) => m.type === 'llm').map(fromNative);
    }
    // Older LM Studio versions: fall back to the OpenAI-compatible list (no load state).
    const fallback = await fetch(`${this.base}/v1/models`, { signal: AbortSignal.timeout(5000) }).catch(() => {
      throw unreachable();
    });
    if (!fallback.ok) throw new LlmError('UPSTREAM', `LM Studio answered with an error (${fallback.status}).`);
    const body = (await fallback.json()) as { data?: { id: string }[] };
    return (body.data ?? [])
      .filter((m) => !/embed/i.test(m.id))
      .map((m) => ({ key: m.id, displayName: m.id, loaded: false, loadedContext: null, maxContext: null, supportsReasoning: false }));
  }

  async *streamChat(p: StreamParams): AsyncGenerator<StreamEvent> {
    // One controller for caller cancellation and our own timeouts.
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort(p.signal.reason);
    p.signal.addEventListener('abort', onAbort, { once: true });
    let timedOut = false;
    let timer = setTimeout(() => ((timedOut = true), ctrl.abort()), FIRST_TOKEN_TIMEOUT_MS);
    const touch = () => {
      clearTimeout(timer);
      timer = setTimeout(() => ((timedOut = true), ctrl.abort()), IDLE_TIMEOUT_MS);
    };

    try {
      let res: Response;
      try {
        res = await fetch(`${this.base}/v1/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            model: p.model,
            messages: p.messages,
            stream: true,
            temperature: p.temperature,
            top_p: p.topP,
            max_tokens: p.maxTokens,
            ...(p.reasoning ? {} : { reasoning_effort: 'none' }),
          }),
        });
      } catch (e) {
        if (p.signal.aborted) return;
        if (timedOut) throw new LlmError('TIMEOUT', 'LM Studio took too long to respond.');
        throw unreachable();
      }
      if (!res.ok || !res.body) throw new LlmError('UPSTREAM', await describeHttpError(res));

      const decoder = new TextDecoder();
      let buf = '';
      try {
        for await (const chunk of res.body) {
          touch();
          buf += decoder.decode(chunk as Uint8Array, { stream: true });
          let nl: number;
          while ((nl = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim();
            if (data === '[DONE]') return;
            const event = parseChunk(data);
            if (event) yield event;
          }
        }
      } catch (e) {
        if (p.signal.aborted) return;
        if (timedOut) throw new LlmError('TIMEOUT', 'LM Studio stopped responding in the middle of a reply.');
        if (e instanceof LlmError) throw e;
        throw new LlmError('UPSTREAM', 'The connection to LM Studio broke during the reply.');
      }
    } finally {
      clearTimeout(timer);
      p.signal.removeEventListener('abort', onAbort);
    }
  }
}

function parseChunk(data: string): StreamEvent | null {
  let j: { error?: { message?: string } | string; choices?: { delta?: { content?: string; reasoning_content?: string; reasoning?: string }; finish_reason?: string | null }[] };
  try {
    j = JSON.parse(data);
  } catch {
    return null;
  }
  if (j.error) throw new LlmError('UPSTREAM', `LM Studio: ${typeof j.error === 'string' ? j.error : (j.error.message ?? 'error')}`);
  const choice = j.choices?.[0];
  if (!choice) return null;
  if (choice.finish_reason) return { type: 'finish', reason: choice.finish_reason };
  const content = choice.delta?.content ?? '';
  const reasoning = choice.delta?.reasoning_content ?? choice.delta?.reasoning ?? '';
  return content || reasoning ? { type: 'delta', content, reasoning } : null;
}

async function describeHttpError(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  let detail = text;
  try {
    const j = JSON.parse(text) as { error?: { message?: string } | string };
    detail = typeof j.error === 'string' ? j.error : (j.error?.message ?? text);
  } catch {
    /* plain text */
  }
  if (/model.*not.*found|no models? loaded|invalid model/i.test(detail))
    return 'The selected model is not available in LM Studio. Pick another model in settings.';
  if (/context|too long|exceed/i.test(detail))
    return 'The conversation is longer than the model can handle with its current context size.';
  return `LM Studio answered with an error (${res.status}): ${detail.slice(0, 200)}`;
}

interface NativeModel {
  type: string;
  key: string;
  display_name?: string;
  max_context_length?: number;
  loaded_instances?: { config?: { context_length?: number } }[];
  capabilities?: { reasoning?: unknown };
}

function fromNative(m: NativeModel): LlmModel {
  const inst = m.loaded_instances?.[0];
  return {
    key: m.key,
    displayName: m.display_name || m.key,
    loaded: Boolean(inst),
    loadedContext: inst?.config?.context_length ?? null,
    maxContext: m.max_context_length ?? null,
    supportsReasoning: Boolean(m.capabilities?.reasoning),
  };
}
