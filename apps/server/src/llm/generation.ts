import type { ChatMessageDto, GenerationEvent, GenerationPhase } from '@nightweaver/shared';
import { eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/index.ts';
import { chats, messages } from '../db/schema.ts';
import { toMessageDto } from '../http/dto.ts';
import { LlmError, type LlmClient, type StreamParams } from './lmstudio.ts';
import { buildMoodPrompt, parseMood, type Mood } from './mood.ts';

/** The mood is a nice-to-have; give up rather than keep an LM Studio slot busy. */
const MOOD_TIMEOUT_MS = 45_000;

type Listener = (e: GenerationEvent) => void;

interface Job {
  chatId: string;
  messageId: string;
  params: Omit<StreamParams, 'signal'>;
  characterName?: string;
  phase: GenerationPhase;
  content: string;
  reasoning: string;
  ctrl: AbortController;
  listeners: Set<Listener>;
  dirty: boolean;
}

export interface GenerationRequest {
  chatId: string;
  /** The assistant message (status 'pending') that will receive the reply. */
  messageId: string;
  params: Omit<StreamParams, 'signal'>;
  /** When set, the character's mood is read after the reply finishes. */
  characterName?: string;
}

/**
 * Runs replies on the server, independent of any HTTP connection: a phone that locks its
 * screen mid-reply can reconnect and pick up where it left off. At most `concurrency`
 * replies run at once (LM Studio's parallel slots); the rest wait in FIFO order.
 */
export class GenerationManager {
  private readonly jobs = new Map<string, Job>();
  private readonly queue: Job[] = [];
  private running = 0;
  private readonly db: Db;
  private readonly llm: LlmClient;
  private readonly concurrency: number;
  private readonly flushMs: number;
  private readonly onComplete: (chatId: string) => void;

  /** `onComplete` runs after each finished reply, e.g. to update the chat's memory. */
  constructor(opts: { db: Db; llm: LlmClient; concurrency: number; flushMs?: number; onComplete?: (chatId: string) => void }) {
    this.onComplete = opts.onComplete ?? (() => {});
    this.db = opts.db;
    this.llm = opts.llm;
    this.concurrency = Math.max(1, opts.concurrency);
    this.flushMs = opts.flushMs ?? 400;
  }

  /** Replies that were in flight when the server stopped can never finish; mark them failed. */
  static recoverInterrupted(db: Db) {
    db.update(messages)
      .set({ status: 'error', error: 'The server restarted before this reply finished.' })
      .where(inArray(messages.status, ['pending', 'streaming']))
      .run();
  }

  /** Replies being written now, waiting in line, and how many can run at once (for the admin overview). */
  stats() {
    return { running: this.running, waiting: this.queue.length, concurrency: this.concurrency };
  }

  isBusy(chatId: string) {
    return this.jobs.has(chatId);
  }

  enqueue(req: GenerationRequest) {
    if (this.jobs.has(req.chatId)) throw new Error('chat already generating');
    const job: Job = { ...req, phase: 'queued', content: '', reasoning: '', ctrl: new AbortController(), listeners: new Set(), dirty: false };
    this.jobs.set(req.chatId, job);
    this.queue.push(job);
    this.pump();
    this.broadcastQueuePositions();
  }

  /** Subscribes to a chat's reply. Returns null when nothing is generating. */
  subscribe(chatId: string, listener: Listener): { snapshot: GenerationEvent; unsubscribe: () => void } | null {
    const job = this.jobs.get(chatId);
    if (!job) return null;
    job.listeners.add(listener);
    return {
      snapshot: { type: 'snapshot', messageId: job.messageId, phase: job.phase, content: job.content, reasoning: job.reasoning, queuePosition: this.position(job) },
      unsubscribe: () => job.listeners.delete(listener),
    };
  }

  cancel(chatId: string): boolean {
    const job = this.jobs.get(chatId);
    if (!job) return false;
    const queued = this.queue.indexOf(job);
    if (queued >= 0) {
      this.queue.splice(queued, 1);
      this.finish(job, 'cancelled', null);
      this.broadcastQueuePositions();
    } else {
      job.ctrl.abort();
    }
    return true;
  }

  /** Aborts everything, e.g. on shutdown. */
  stopAll() {
    for (const chatId of [...this.jobs.keys()]) this.cancel(chatId);
  }

  private position(job: Job) {
    const i = this.queue.indexOf(job);
    return i < 0 ? 0 : i + 1;
  }

  private pump() {
    while (this.running < this.concurrency && this.queue.length) {
      const job = this.queue.shift()!;
      this.running++;
      void this.run(job).finally(() => {
        this.running--;
        this.pump();
        this.broadcastQueuePositions();
      });
    }
  }

  private broadcastQueuePositions() {
    for (const job of this.queue) this.emit(job, { type: 'phase', messageId: job.messageId, phase: 'queued', queuePosition: this.position(job) });
  }

  private setPhase(job: Job, phase: GenerationPhase) {
    if (job.phase === phase) return;
    job.phase = phase;
    this.emit(job, { type: 'phase', messageId: job.messageId, phase, queuePosition: 0 });
  }

  private async run(job: Job) {
    this.setPhase(job, 'waiting');
    this.db.update(messages).set({ status: 'streaming', model: job.params.model }).where(eq(messages.id, job.messageId)).run();
    const flusher = setInterval(() => this.flush(job), this.flushMs);
    try {
      for await (const ev of this.llm.streamChat({ ...job.params, signal: job.ctrl.signal })) {
        if (ev.type !== 'delta') continue;
        // Models often open with whitespace or newlines; drop it before the first visible text.
        const content = job.content ? ev.content : ev.content.trimStart();
        if (!content && !ev.reasoning) continue;
        this.setPhase(job, 'streaming');
        job.content += content;
        job.reasoning += ev.reasoning;
        job.dirty = true;
        this.emit(job, { type: 'delta', messageId: job.messageId, content, reasoning: ev.reasoning });
      }
      if (job.ctrl.signal.aborted) this.finish(job, 'cancelled', null);
      else if (!job.content.trim())
        this.finish(job, 'error', job.reasoning ? 'The model only produced reasoning and no reply. Try again, or raise the reply length.' : 'The model returned an empty reply. Try again.');
      else this.finish(job, 'complete', null);
    } catch (e) {
      const message = e instanceof LlmError ? e.message : 'Something went wrong while generating the reply.';
      if (!(e instanceof LlmError)) console.error(e);
      this.finish(job, job.ctrl.signal.aborted ? 'cancelled' : 'error', job.ctrl.signal.aborted ? null : message);
    } finally {
      clearInterval(flusher);
    }
  }

  /**
   * Asks the model, in a tiny separate request, how the character feels now. It runs after
   * 'done', so the chat is free again at once; listeners that stayed get a 'mood' event.
   * Any failure just means no mood.
   */
  private async readMood(job: Job, characterName: string) {
    const mood = await this.askMood(job, characterName);
    if (mood) this.db.update(messages).set({ mood: mood.label, moodEmoji: mood.emoji }).where(eq(messages.id, job.messageId)).run();
    this.emit(job, { type: 'mood', messageId: job.messageId, mood });
    job.listeners.clear();
  }

  private async askMood(job: Job, characterName: string): Promise<Mood | null> {
    const signal = AbortSignal.timeout(MOOD_TIMEOUT_MS);
    let raw = '';
    try {
      for await (const ev of this.llm.streamChat({
        model: job.params.model,
        messages: buildMoodPrompt(characterName, job.params.messages, job.content),
        temperature: 0.3,
        topP: 0.9,
        maxTokens: 16,
        reasoning: false,
        signal,
      })) {
        if (ev.type === 'delta') raw += ev.content;
      }
    } catch {
      return null;
    }
    return signal.aborted ? null : parseMood(raw);
  }

  private flush(job: Job) {
    if (!job.dirty) return;
    job.dirty = false;
    this.db.update(messages).set({ content: job.content, reasoning: job.reasoning }).where(eq(messages.id, job.messageId)).run();
  }

  private finish(job: Job, status: 'complete' | 'error' | 'cancelled', error: string | null) {
    const row = this.db
      .update(messages)
      .set({ content: job.content.trimEnd(), reasoning: job.reasoning, status, error })
      .where(eq(messages.id, job.messageId))
      .returning()
      .get();
    this.db.update(chats).set({ updatedAt: new Date() }).where(eq(chats.id, job.chatId)).run();
    this.jobs.delete(job.chatId);
    const moodFor = status === 'complete' && row ? job.characterName : undefined;
    if (row) {
      const message: ChatMessageDto = toMessageDto(row);
      this.emit(job, { type: 'done', message, moodPending: moodFor !== undefined });
    }
    if (moodFor) void this.readMood(job, moodFor);
    if (status === 'complete') this.onComplete(job.chatId);
    else job.listeners.clear();
  }

  private emit(job: Job, e: GenerationEvent) {
    for (const l of job.listeners) {
      try {
        l(e);
      } catch {
        job.listeners.delete(l);
      }
    }
  }
}
