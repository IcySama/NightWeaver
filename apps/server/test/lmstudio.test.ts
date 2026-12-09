import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { LmStudioClient, type StreamEvent } from '../src/llm/lmstudio.ts';

let server: Server | null = null;
afterEach(() => server?.close());

/** A tiny fake of LM Studio's HTTP API. */
async function fake(handler: Parameters<typeof createServer>[1]) {
  server = createServer(handler);
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  return new LmStudioClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
}

const sse = (chunks: object[]) => chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n';
const delta = (d: object) => ({ choices: [{ delta: d, finish_reason: null }] });

async function collect(gen: AsyncGenerator<StreamEvent>) {
  const out: StreamEvent[] = [];
  for await (const e of gen) out.push(e);
  return out;
}

const params = (signal = new AbortController().signal) => ({ model: 'm', messages: [{ role: 'user' as const, content: 'hi' }], temperature: 1, topP: 1, maxTokens: 10, reasoning: false, signal });

describe('LmStudioClient', () => {
  it('streams content and reasoning deltas, and disables reasoning when asked', async () => {
    let body: Record<string, unknown> = {};
    const client = await fake((req, res) => {
      let raw = '';
      req.on('data', (d) => (raw += d));
      req.on('end', () => {
        body = JSON.parse(raw);
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        // Split mid-line to exercise buffering.
        const out = sse([delta({ reasoning_content: 'hmm' }), delta({ content: 'Hel' }), delta({ content: 'lo' }), { choices: [{ delta: {}, finish_reason: 'stop' }] }]);
        res.write(out.slice(0, 30));
        res.end(out.slice(30));
      });
    });
    const events = await collect(client.streamChat(params()));
    expect(events).toEqual([
      { type: 'delta', content: '', reasoning: 'hmm' },
      { type: 'delta', content: 'Hel', reasoning: '' },
      { type: 'delta', content: 'lo', reasoning: '' },
      { type: 'finish', reason: 'stop' },
    ]);
    expect(body).toMatchObject({ model: 'm', stream: true, reasoning_effort: 'none', max_tokens: 10 });
  });

  it('turns HTTP errors into friendly messages', async () => {
    const client = await fake((_req, res) => {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Model "x" not found' } }));
    });
    await expect(collect(client.streamChat(params()))).rejects.toThrow(/not available in LM Studio/);
  });

  it('reports when LM Studio is not running', async () => {
    const client = new LmStudioClient('http://127.0.0.1:9');
    await expect(collect(client.streamChat(params()))).rejects.toMatchObject({ code: 'UNREACHABLE' });
    await expect(client.listModels()).rejects.toMatchObject({ code: 'UNREACHABLE' });
  });

  it('stops quietly when the caller aborts mid-stream', async () => {
    const client = await fake((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify(delta({ content: 'one' }))}\n\n`);
      // never ends
    });
    const ctrl = new AbortController();
    const out: StreamEvent[] = [];
    for await (const e of client.streamChat(params(ctrl.signal))) {
      out.push(e);
      ctrl.abort();
    }
    expect(out).toHaveLength(1);
  });

  it('lists chat models with their load state', async () => {
    const client = await fake((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          models: [
            { type: 'llm', key: 'g', display_name: 'Gemma', max_context_length: 262144, loaded_instances: [{ config: { context_length: 8192 } }], capabilities: { reasoning: {} } },
            { type: 'embedding', key: 'e' },
          ],
        }),
      );
    });
    expect(await client.listModels()).toEqual([{ key: 'g', displayName: 'Gemma', loaded: true, loadedContext: 8192, maxContext: 262144, supportsReasoning: true }]);
  });
});
