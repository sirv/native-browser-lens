import 'fake-indexeddb/auto';
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, expect, it } from 'vitest';
import worker, { type Env, type KVNamespaceLike } from '../../../site/worker/index';
import { unseal, type SharedReview } from '@/share';
import { encodeWav } from '@/voice';
import { addVoiceNote, createCapture, getObservation, patchVoiceNote, putBlob, saveEdits } from './db';
import { createReview } from './export';
import { saveRemoteMcpConfig } from './mcp-sync';
import { getShareLink, keptVoice, reviewScripts, shareReview, stopSharing } from './share';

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

it('a shared review carries copies of the pictures and of another site\'s style sheet, and the voice of the recording', async () => {
  await saveRemoteMcpConfig({ endpoint });
  // The recorded site: one picture, one address that is not a picture, and one that is gone.
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
  const site = createServer((req, res) => {
    if (req.url === '/pic.png') return void res.writeHead(200, { 'Content-Type': 'image/png' }).end(png);
    if (req.url === '/css/app.css') return void res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' }).end('b{background:url(../banner.png)}');
    if (req.url === '/banner.png') return void res.writeHead(200, { 'Content-Type': 'image/png' }).end(png);
    if (req.url === '/account.html') return void res.writeHead(200, { 'Content-Type': 'text/html' }).end('<p>private</p>');
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve));
  const shop = `http://127.0.0.1:${(site.address() as { port: number }).port}`;
  const img = (id: number, src: string) => ({ type: 2, id, tagName: 'img', attributes: { src }, childNodes: [] });
  const recording = [
    { type: 4, timestamp: 1000, data: { href: `${shop}/cart`, width: 1280, height: 800 } },
    {
      type: 2,
      timestamp: 1001,
      data: {
        node: { type: 0, id: 1, childNodes: [{ type: 2, id: 2, tagName: 'html', attributes: {}, childNodes: [{ type: 2, id: 3, tagName: 'body', attributes: {}, childNodes: [img(4, `${shop}/pic.png`), img(5, `${shop}/account.html`), img(6, `${shop}/gone.png`), { type: 2, id: 7, tagName: 'link', attributes: { rel: 'stylesheet', href: `${shop}/css/app.css` }, childNodes: [] }] }] }] },
        initialOffset: { left: 0, top: 0 },
      },
    },
  ];
  const cap = await createCapture({
    observation: null,
    pageUrl: `${shop}/cart`,
    pageTitle: 'Cart',
    screenshot: '',
    evidence: { mode: 'deep', events: [], gaps: [], page: null, actions: [], elements: [], dropped: {} },
    recording: await putBlob(new TextEncoder().encode(JSON.stringify(recording)), 'application/json'),
    kind: 'session',
    startedAt: 1000,
    shots: [],
  });
  const wav = new Uint8Array(await encodeWav(new Float32Array(16_000).fill(0.5)).arrayBuffer());
  const note = await addVoiceNote({ observation: cap.observation, startedAt: 2000, audio: await putBlob(wav, 'audio/wav') });
  await patchVoiceNote(note.id, { state: 'done', segments: [{ startMs: 0, endMs: 900, text: 'The cart breaks.', corrected: false }] });
  // A second voice with no words in the review: the review page does not show it, so its sound stays home.
  const quiet = await addVoiceNote({ observation: cap.observation, startedAt: 5000, audio: await putBlob(new Uint8Array(await encodeWav(new Float32Array(16_000).fill(0.25)).arrayBuffer()), 'audio/wav') });
  await patchVoiceNote(quiet.id, { state: 'done', segments: [] });
  const obs = await getObservation(cap.observation);
  const review = await createReview({ observation: obs.id, revision: obs.revision, captures: [cap.id], recordings: [cap.id], typedValues: true, screenshotsChecked: true });

  const link = await shareReview(review.id);
  const { hash, pathname } = new URL(link.url);
  const bytes = new Uint8Array(await (await fetch(`${endpoint}/api/share/${pathname.split('/').pop()}`)).arrayBuffer());
  const opened = await unseal<SharedReview>(bytes, hash.slice(1));

  // The picture, the sheet, and the picture that only the sheet names; not the page and not what is gone.
  expect(Object.keys(opened.assets!).sort()).toEqual([`${shop}/banner.png`, `${shop}/css/app.css`, `${shop}/pic.png`]);
  expect(Buffer.from(opened.assets![`${shop}/css/app.css`]!.body, 'base64').toString()).toBe(`b{background:url("${shop}/banner.png")}`);
  expect(opened.assets![`${shop}/pic.png`]).toEqual({ contentType: 'image/png', body: Buffer.from(png).toString('base64') });
  expect(opened.voice).toEqual([{ startedAt: 2000, durationMs: 1000, body: Buffer.from(wav).toString('base64') }]);

  // The person shares again without the sound of the voice: the words stay, as text.
  await stopSharing(review.id);
  const silent = await shareReview(review.id, false);
  const again = new Uint8Array(await (await fetch(`${endpoint}/api/share/${silent.id}`)).arrayBuffer());
  const reopened = await unseal<SharedReview>(again, new URL(silent.url).hash.slice(1));
  expect(reopened.voice).toEqual([]);
  expect(reopened.review.voice[0]!.segments[0]!.text).toBe('The cart breaks.');
  site.close();
});

it('Playwright scripts go in a link only when the person includes them, as the person saw them, without private or cut steps', async () => {
  await saveRemoteMcpConfig({ endpoint });
  const field = (name: string) => ({ testId: null, role: 'textbox', name, nth: null, text: null, css: 'input' });
  const fill = (timestamp: number, name: string, value: string | null) => ({ timestamp, kind: 'fill' as const, url: 'https://shop.test/pay', target: field(name), value, masked: value === null });
  const capture = async (observation: number | null, actions: ReturnType<typeof fill>[]) =>
    createCapture({
      observation,
      pageUrl: 'https://shop.test/pay',
      pageTitle: 'Pay',
      screenshot: '',
      evidence: { mode: 'deep', events: [], gaps: [], page: null, actions, elements: [], dropped: {} },
      recording: await putBlob(new TextEncoder().encode('[]'), 'application/json'),
      kind: 'session',
      startedAt: 1000,
      shots: [],
    });
  const one = await capture(null, [fill(1100, 'City', 'Kyiv'), fill(1200, 'Card number', null), fill(5000, 'Coupon', 'CUT-ME')]);
  const two = await capture(one.observation, [fill(1100, 'Street', 'Main')]);
  await saveEdits(one.id, { ...one.edits, cuts: [{ from: 4000, to: 6000 }] });
  const freeze = async (typedValues: boolean) => {
    const obs = await getObservation(one.observation);
    return createReview({ observation: obs.id, revision: obs.revision, captures: [one.id, two.id], recordings: [], typedValues, screenshotsChecked: true });
  };
  const files = async (link: { id: string; url: string }) =>
    (await unseal<SharedReview>(new Uint8Array(await (await fetch(`${endpoint}/api/share/${link.id}`)).arrayBuffer()), new URL(link.url).hash.slice(1))).files;

  const review = await freeze(true);
  const scripts = await reviewScripts(review.id);
  expect(Object.keys(scripts)).toEqual(['capture-1.spec.ts', 'capture-2.spec.ts']);
  expect(scripts['capture-1.spec.ts']).toContain('.fill("Kyiv")');
  expect(scripts['capture-1.spec.ts']).toContain(`.fill(''); // The person typed a private value here`);
  expect(scripts['capture-1.spec.ts']).not.toContain('CUT-ME');
  expect(scripts['capture-2.spec.ts']).toContain('.fill("Main")');

  const plain = await shareReview(review.id);
  expect(plain.scripts).toBeUndefined();
  expect(Object.keys(await files(plain)).filter((name) => name.endsWith('.spec.ts'))).toEqual([]);
  // A link that is on does not change: the person stops it first.
  expect(await shareReview(review.id, true, scripts)).toEqual(plain);
  await stopSharing(review.id);

  // The texts the person read, to the letter: nothing makes them again.
  const seen = { ...scripts, 'capture-1.spec.ts': `${scripts['capture-1.spec.ts']}// seen\n` };
  const link = await shareReview(review.id, true, seen);
  expect((await getShareLink(review.id))!.scripts).toBe(true);
  const sent = await files(link);
  for (const [name, text] of Object.entries(seen)) expect(sent[name]!.body).toBe(text);

  // A review without typed values has none in its scripts.
  expect(Object.values(await reviewScripts((await freeze(false)).id)).join()).not.toMatch(/Kyiv|Main/);
});

it('a voice is silent where the person cut the recording, and is left out when nothing of it is kept', async () => {
  // Two seconds of sound from 10 s; the person kept only 10.5 s to 11 s.
  const wav = new Uint8Array(await encodeWav(new Float32Array(32_000).fill(0.5)).arrayBuffer());
  const cut = keptVoice(wav, 10_000, [{ from: 10_500, to: 11_000 }])!;
  const loud = (from: number, to: number) => cut.subarray(44 + from * 32, 44 + to * 32).some((byte) => byte !== 0);
  expect(cut.byteLength).toBe(wav.byteLength);
  expect(cut.subarray(0, 44)).toEqual(wav.subarray(0, 44));
  expect(loud(0, 500)).toBe(false);
  expect(cut.subarray(44 + 500 * 32, 44 + 1000 * 32)).toEqual(wav.subarray(44 + 500 * 32, 44 + 1000 * 32));
  expect(loud(1000, 2000)).toBe(false);

  expect(keptVoice(wav, 10_000, [{ from: 20_000, to: 30_000 }])).toBeNull();
  expect(keptVoice(new Uint8Array(100).fill(7), 10_000, [{ from: 0, to: 99_000 }])).toBeNull();
});
