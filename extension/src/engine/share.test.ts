import 'fake-indexeddb/auto';
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, expect, it } from 'vitest';
import worker, { type Env, type KVNamespaceLike } from '../../../site/worker/index';
import { unseal, type SharedReview } from '@/share';
import { createCapture, getObservation, putBlob } from './db';
import { createReview } from './export';
import { saveRemoteMcpConfig } from './mcp-sync';
import { getShareLink, shareReview, stopSharing } from './share';

// The real Worker behind a real local HTTP server: the extension talks to it as it does to lens.sirv.studio.
let server: Server;
let endpoint: string;
beforeAll(async () => {
  const stored = new Map<string, { value: string | ArrayBuffer; metadata: unknown }>();
  const kv: KVNamespaceLike = {
    get: async (key) => stored.get(key)?.value ?? null,
    getWithMetadata: async (key) => ({ value: (stored.get(key)?.value as ArrayBuffer | undefined) ?? null, metadata: stored.get(key)?.metadata ?? null }),
    put: async (key, value, options) => void stored.set(key, { value, metadata: options?.metadata ?? null }),
    delete: async (key) => void stored.delete(key),
  };
  const env: Env = { LENS_MCP_KV: kv };
  server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const reply = await worker.fetch(
      new Request(`http://${req.headers.host}${req.url}`, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }),
      env,
    );
    res.writeHead(reply.status, Object.fromEntries(reply.headers));
    res.end(Buffer.from(await reply.arrayBuffer()));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  endpoint = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  await saveRemoteMcpConfig({ endpoint });
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

it('a shared review opens from the link alone, keeps one link, and stops when the person stops it', async () => {
  const recording = [{ type: 4, timestamp: 1000, data: { href: 'https://shop.test/cart', width: 1280, height: 800 } }];
  const cap = await createCapture({
    observation: null,
    pageUrl: 'https://shop.test/cart',
    pageTitle: 'Cart',
    screenshot: '',
    evidence: { mode: 'deep', events: [], gaps: [], page: null, actions: [], elements: [], dropped: {} },
    recording: await putBlob(new TextEncoder().encode(JSON.stringify(recording)), 'application/json'),
    kind: 'session',
    startedAt: 1000,
    shots: [],
  });
  const obs = await getObservation(cap.observation);
  const review = await createReview({ observation: obs.id, revision: obs.revision, captures: [cap.id], recordings: [cap.id], typedValues: true, screenshotsChecked: true });

  const link = await shareReview(review.id);
  expect(link.url.startsWith(`${endpoint}/s/${link.id}#`)).toBe(true);
  expect(await shareReview(review.id)).toEqual(link);
  expect(await getShareLink(review.id)).toEqual(link);

  // Another browser: only the link. The id reads the bytes; the part after the # opens them.
  const { hash, pathname } = new URL(link.url);
  const bytes = new Uint8Array(await (await fetch(`${endpoint}/api/share/${pathname.split('/').pop()}`)).arrayBuffer());
  const opened = await unseal<SharedReview>(bytes, hash.slice(1));
  expect(opened.review.id).toBe(review.id);
  expect(Object.keys(opened.files).sort()).toEqual(['capture-1.lens.json', 'capture-1.rrweb.json']);
  expect(JSON.parse(opened.files['capture-1.rrweb.json']!.body)).toEqual(recording);

  // The person changed the server in Settings after sharing: the link still ends on the server
  // that holds it. The new server knows no such link, and its 404 must not pass for "deleted".
  const other = createServer((_req, res) => void res.writeHead(404).end());
  await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
  await saveRemoteMcpConfig({ endpoint: `http://127.0.0.1:${(other.address() as { port: number }).port}` });

  await stopSharing(review.id);
  other.close();
  expect(await getShareLink(review.id)).toBeNull();
  expect((await fetch(`${endpoint}/api/share/${link.id}`)).status).toBe(404);
});
