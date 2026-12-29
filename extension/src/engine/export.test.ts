import 'fake-indexeddb/auto';
import { unzipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Evidence } from '@/protocol/Evidence';
import { createCapture, getObservation, putBlob, resetDbForTests, saveAnnotations } from './db';
import { digestRecording, trimRecording, type RrEvent } from './digest';
import { buildEvidenceZip, buildReviewBundle, createReview, readAttachmentChunk } from './export';
import { buildHar, buildPlaywrightSpec } from './repro';
import { shouldAttachToVibeQ } from './vibeq';

beforeEach(async () => {
  resetDbForTests();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase('sirv-lens-v1');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
});

describe('engine/export + digest + repro', () => {
  it('freezes a review, generates Playwright spec + HAR + lens.json + ZIP', async () => {
    const rrEvents: RrEvent[] = [
      { type: 4, timestamp: 1000, data: { href: 'https://shop.test/checkout', width: 1280, height: 800 } },
      {
        type: 2,
        timestamp: 1000,
        data: {
          node: {
            id: 1,
            type: 0,
            childNodes: [
              {
                id: 2,
                type: 2,
                tagName: 'body',
                childNodes: [
                  { id: 3, type: 2, tagName: 'button', childNodes: [{ id: 4, type: 3, textContent: 'Pay now' }] },
                ],
              },
            ],
          },
        },
      },
      { type: 3, timestamp: 2000, data: { source: 2, type: 2, id: 3 } },
      {
        type: 3,
        timestamp: 2500,
        data: {
          source: 0,
          adds: [{ parentId: 2, nextId: null, node: { id: 5, type: 3, textContent: 'Payment failed' } }],
        },
      },
    ];
    const recRef = await putBlob(new TextEncoder().encode(JSON.stringify(rrEvents)), 'application/json');

    const cap = await createCapture({
      observation: null,
      pageUrl: 'https://shop.test/checkout',
      pageTitle: 'Checkout',
      screenshot: '',
      evidence: {
        mode: 'deep',
        events: [
          {
            timestamp: 2100,
            kind: 'request',
            data: { requestId: 'r1', method: 'POST', url: 'https://shop.test/api/pay', resourceType: 'Fetch' },
          },
          {
            timestamp: 2300,
            kind: 'response',
            data: { requestId: 'r1', status: 500, url: 'https://shop.test/api/pay', mimeType: 'application/json' },
          },
          {
            timestamp: 2310,
            kind: 'responseBody',
            data: { requestId: 'r1', format: 'json', body: '{"error":"card_declined"}' },
          },
        ],
        gaps: [],
        page: { viewport: { width: 1280, height: 800 } },
        actions: [
          {
            timestamp: 2000,
            kind: 'click',
            url: 'https://shop.test/checkout',
            target: {
              role: 'button',
              name: 'Pay now',
              text: 'Pay now',
              css: 'button.pay',
              testId: 'pay-btn',
              nth: 0,
            },
            value: null,
            masked: false,
          },
        ],
        elements: [],
        dropped: {},
      },
      recording: recRef,
      kind: 'session',
      startedAt: 1000,
      shots: [],
    });

    const obs = await getObservation(cap.observation);
    const review = await createReview({
      observation: obs.id,
      revision: obs.revision,
      captures: [cap.id],
      recordings: [cap.id],
      typedValues: true,
      screenshotsChecked: true,
    });

    expect(review.items).toHaveLength(1);
    expect(review.items[0]!.findings).toContain('HTTP 500 POST https://shop.test/api/pay');
    expect(review.items[0]!.screen.some((s) => s.text.includes('Pay now'))).toBe(true);

    const { filename, bytes } = await buildEvidenceZip(review.id);
    expect(filename).toBe(`lens-review-${review.id}-evidence.zip`);
    const entries = unzipSync(bytes);
    const names = Object.keys(entries);
    expect(names.some((n) => n.endsWith('/report.md'))).toBe(true);
    expect(names.some((n) => n.endsWith('/capture-1.spec.ts'))).toBe(true);
    expect(names.some((n) => n.endsWith('/capture-1.har'))).toBe(true);
    expect(names.some((n) => n.endsWith('/capture-1.lens.json'))).toBe(true);
    expect(names.some((n) => n.endsWith('/capture-1.rrweb.json'))).toBe(true);

    const specName = names.find((n) => n.endsWith('/capture-1.spec.ts'))!;
    const specText = new TextDecoder().decode(entries[specName]);
    expect(specText).toContain(`page.getByTestId("pay-btn").click()`);
  });

  it('omits recording and screen notes when screenshot has a privacy mask', async () => {
    const recRef = await putBlob(new TextEncoder().encode('[]'), 'application/json');
    const cap = await createCapture({
      observation: null,
      pageUrl: 'https://shop.test/account',
      pageTitle: 'Account',
      screenshot: '',
      evidence: { mode: 'deep', events: [], gaps: [], page: null, actions: [], elements: [], dropped: {} },
      recording: recRef,
      kind: 'moment',
      startedAt: 1000,
      shots: [],
    });
    await saveAnnotations(cap.id, [{ kind: 'mask', x: 0, y: 0, width: 50, height: 50 }]);
    const obs = await getObservation(cap.observation);
    const review = await createReview({
      observation: obs.id,
      revision: obs.revision,
      captures: [cap.id],
      recordings: [cap.id],
      typedValues: true,
      screenshotsChecked: true,
    });
    expect(review.items[0]!.recording).toBeNull();
    expect(review.items[0]!.screen).toEqual([]);
  });

  it('trims rrweb recordings with synthesized snapshot at kept entry', () => {
    const events: RrEvent[] = [
      { type: 4, timestamp: 100, data: { href: 'https://a.test', width: 800, height: 600 } },
      { type: 2, timestamp: 100, data: { node: { id: 1, type: 0, childNodes: [{ id: 2, type: 3, textContent: 'Hi' }] } } },
      { type: 3, timestamp: 200, data: { source: 0, texts: [{ id: 2, value: 'Updated' }] } },
      { type: 3, timestamp: 500, data: { source: 2, type: 2, id: 2 } },
    ];
    const trimmed = trimRecording(events, [{ from: 400, to: 600 }]);
    expect(trimmed[0]!.type).toBe(4);
    expect(trimmed[1]!.type).toBe(2);
    expect(trimmed.at(-1)!.data?.tag).toBe('lens-end');
    const notes = digestRecording(trimmed);
    expect(notes[0]!.text).toContain('Updated');
  });

  it('repeats radio and checkbox changes before submitting the form', () => {
    const url = 'https://shop.test/';
    const action = { url, value: null, masked: false };
    const target = { testId: null, nth: null, text: null, css: '' };
    const spec = buildPlaywrightSpec({
      mode: 'deep', events: [], gaps: [], page: null, elements: [], dropped: {},
      actions: [
        { ...action, timestamp: 10, kind: 'check', target: { ...target, role: 'radio', name: 'Express' } },
        { ...action, timestamp: 20, kind: 'uncheck', target: { ...target, role: 'checkbox', name: 'Gift wrap' } },
        { ...action, timestamp: 30, kind: 'click', target: { ...target, role: 'button', name: 'Place order' } },
      ],
    }, 1, 'Checkout', url);
    expect(spec).toContain([
      '  await page.getByRole("radio", { name: "Express", exact: true }).check();',
      '  await page.getByRole("checkbox", { name: "Gift wrap", exact: true }).uncheck();',
      '  await page.getByRole("button", { name: "Place order", exact: true }).click();',
    ].join('\n'));
  });

  it('text of a page cannot leave its string or comment in a script, or hide from a reader', async () => {
    const evil = 'Pay\u2028process.exit(1);//\u202e\u200b`${1}`"\\\n';
    const target = { testId: null, nth: null, text: null, css: '', role: 'button', name: evil };
    const action = { url: 'https://shop.test/', value: null, target };
    const spec = buildPlaywrightSpec({
      mode: 'deep', events: [], gaps: [], page: { locale: evil }, elements: [], dropped: {},
      actions: [
        { ...action, timestamp: 1, kind: 'click', masked: false },
        { ...action, timestamp: 2, kind: 'select', masked: true },
        { ...action, timestamp: 3, kind: 'fill', masked: false, value: evil },
      ],
    }, 1, evil, 'https://shop.test/');
    expect(spec).not.toMatch(/[\u2028\u2029\u202e\u200b\r]/);
    // Run against a page that only takes notes: each text comes back whole, and nothing else runs.
    const seen: unknown[] = [];
    const locator = { click: async () => {}, fill: async (value: string) => void seen.push(value) };
    const page = { goto: async () => {}, screenshot: async () => {}, getByRole: (_role: string, { name }: { name: string }) => (seen.push(name), locator) };
    const test = Object.assign((title: string, body: (args: { page: unknown }) => Promise<void>) => (seen.push(title), body({ page })), {
      use: ({ locale }: { locale: string }) => seen.push(locale),
    });
    const process = { exit: () => { throw new Error('The text of a page ran as code'); } };
    await new Function('test', 'process', spec.replace(/^import .*\n/, '').replace('\ntest(', '\nreturn test('))(test, process);
    expect(seen).toEqual([evil, evil, evil, evil, evil]);
  });

  it('generates project Playwright tests and HAR with origin rewrite', () => {
    const ev: Evidence = {
      mode: 'deep',
      events: [
        { timestamp: 10, kind: 'request', data: { requestId: '1', method: 'GET', url: 'https://prod.test/api/me' } },
        { timestamp: 20, kind: 'response', data: { requestId: '1', status: 200, url: 'https://prod.test/api/me' } },
        { timestamp: 21, kind: 'responseBody', data: { requestId: '1', format: 'json', body: '{"ok":true}' } },
      ],
      gaps: [],
      page: { viewport: { width: 1024, height: 768 } },
      actions: [],
      elements: [],
      dropped: {},
    };
    const spec = buildPlaywrightSpec(ev, 1, 'Me bug', 'https://prod.test/me', {
      baseUrl: 'http://localhost:3000',
      name: 'lens-review-1',
      hasHar: true,
    });
    expect(spec).toContain('http://localhost:3000/me');
    expect(spec).toContain('lensBlocked');
    const har = buildHar(ev, { from: 'https://prod.test', to: 'http://localhost:3000' });
    expect(har.log.entries).toHaveLength(1);
    expect(JSON.stringify(har)).toContain('http://localhost:3000/api/me');
  });

  it('emits lens-capture.v1 records matching VibeQ Worker & frontend contract', async () => {
    const pngRef = await putBlob(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]), 'image/png');
    const recRef = await putBlob(new TextEncoder().encode(JSON.stringify([])), 'application/json');
    const cap = await createCapture({
      observation: null,
      pageUrl: 'https://shop.test/pay',
      pageTitle: 'Pay',
      screenshot: '',
      screenshotBlob: pngRef,
      evidence: {
        mode: 'deep',
        events: [
          { timestamp: 1795790001000, kind: 'request', data: { requestId: 'r1', method: 'POST', url: 'https://shop.test/api/pay' } },
          { timestamp: 1795790001200, kind: 'response', data: { requestId: 'r1', status: 500 } },
          { timestamp: 1795790001250, kind: 'console', data: { level: 'error', text: 'Uncaught 500' } },
        ],
        gaps: [],
        page: { viewport: { width: 1280, height: 800, devicePixelRatio: 2 } },
        actions: [{ timestamp: 1795790000900, kind: 'click', url: 'https://shop.test/pay', target: { css: '#pay', role: 'button', name: 'Pay', testId: null, nth: null, text: 'Pay' }, value: null, masked: false }],
        elements: [],
        dropped: {},
      },
      recording: recRef,
      kind: 'moment',
      startedAt: 1795790000000,
      shots: [],
    });
    const obs = await getObservation(cap.observation);
    const review = await createReview({
      observation: obs.id,
      revision: obs.revision,
      captures: [cap.id],
      recordings: [cap.id],
      typedValues: true,
      screenshotsChecked: true,
    });
    const bundle = await buildReviewBundle(review);
    const parsed = JSON.parse(new TextDecoder().decode(bundle.files.get('capture-1.lens.json')!.bytes));
    expect(parsed.version).toBe(1);
    expect(typeof parsed.capture.startedAt).toBe('string');
    expect(parsed.capture.startedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(parsed.steps[0].seq).toBe(1);
    expect(parsed.network[0].id).toBe('s1r1');
    expect(parsed.shots[0]).toMatchObject({ id: 'end', file: 'capture-1.png', contentType: 'image/png' });
    expect(parsed.recording).toMatchObject({ file: 'capture-1.rrweb.json', sha256: recRef.sha256 });
  });

  it('a capture recorded in Video mode gives its tab video as an attachment; one without video refuses', async () => {
    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4, 5]);
    const videoRef = await putBlob(webm, 'video/webm');
    const reviewOf = async (events: Evidence['events']) => {
      const cap = await createCapture({
        observation: null,
        pageUrl: 'https://shop.test/pay',
        pageTitle: 'Pay',
        screenshot: '',
        evidence: { mode: 'deep', events, gaps: [], page: null, actions: [], elements: [], dropped: {} },
        recording: await putBlob(new TextEncoder().encode('[]'), 'application/json'),
        kind: 'session',
        startedAt: 1795790000000,
        shots: [],
      });
      const obs = await getObservation(cap.observation);
      const review = await createReview({
        observation: obs.id,
        revision: obs.revision,
        captures: [cap.id],
        recordings: [cap.id],
        typedValues: true,
        screenshotsChecked: true,
      });
      return { review: review.id, capture: cap.id };
    };

    const filmed = await reviewOf([
      { timestamp: 1795790000100, kind: 'video', data: { blob: videoRef, startedAt: 1795790000100, truncated: false } },
    ]);
    const chunk = await readAttachmentChunk(filmed.review, filmed.capture, 0);
    expect(chunk.totalSize).toBe(webm.byteLength);
    expect(Uint8Array.from(atob(chunk.data), (c) => c.charCodeAt(0))).toEqual(webm);

    const plain = await reviewOf([]);
    await expect(readAttachmentChunk(plain.review, plain.capture, 0)).rejects.toThrow();
  });

  it('drops cancelled network aborts from findings, timeline, and lens.json while keeping real failures and page console errors', async () => {
    const recRef = await putBlob(new TextEncoder().encode('[]'), 'application/json');
    const cap = await createCapture({
      observation: null,
      pageUrl: 'https://www.sirv.studio/create?tool=image-to-3d',
      pageTitle: 'Image to 3D',
      screenshot: '',
      evidence: {
        mode: 'limited',
        events: [
          { timestamp: 1796639570000, kind: 'request', data: { requestId: 'r-abort', method: 'GET', url: 'https://assets.sirv.studio/logo.webp', resourceType: 'image' } },
          { timestamp: 1796639570100, kind: 'networkFailure', data: { requestId: 'r-abort', url: 'https://assets.sirv.studio/logo.webp', errorText: 'NS_BINDING_ABORTED', resourceType: 'image' } },
          { timestamp: 1796639570200, kind: 'request', data: { requestId: 'r-ublock', method: 'GET', url: 'https://example.test/ad.js', resourceType: 'script' } },
          { timestamp: 1796639570250, kind: 'networkFailure', data: { requestId: 'r-ublock', url: 'https://example.test/ad.js', errorText: 'NS_ERROR_ABORT', resourceType: 'script' } },
          { timestamp: 1796639570300, kind: 'request', data: { requestId: 'r-real', method: 'POST', url: 'https://www.sirv.studio/api/generate', resourceType: 'fetch' } },
          { timestamp: 1796639570400, kind: 'networkFailure', data: { requestId: 'r-real', url: 'https://www.sirv.studio/api/generate', errorText: 'NS_ERROR_CONNECTION_REFUSED', resourceType: 'fetch' } },
          { timestamp: 1796639570500, kind: 'console', data: { level: 'error', text: 'Hydration mismatch in ImageTo3D', location: { url: 'https://www.sirv.studio/assets/create.js' }, source: 'page' } },
          { timestamp: 1796639570600, kind: 'console', data: { level: 'warning', text: 'Slow texture decode', source: 'page' } },
        ],
        gaps: [],
        page: { viewport: { width: 1100, height: 540 } },
        actions: [],
        elements: [],
        dropped: {},
      },
      recording: recRef,
      kind: 'session',
      startedAt: 1796639569000,
      shots: [],
    });
    const obs = await getObservation(cap.observation);
    const review = await createReview({
      observation: obs.id,
      revision: obs.revision,
      captures: [cap.id],
      recordings: [cap.id],
      typedValues: true,
      screenshotsChecked: true,
    });

    expect(review.items[0]!.findings).toEqual([
      'Network failure: https://www.sirv.studio/api/generate (NS_ERROR_CONNECTION_REFUSED)',
      'Console error: Hydration mismatch in ImageTo3D',
    ]);

    const bundle = await buildReviewBundle(review);
    const timeline = new TextDecoder().decode(bundle.files.get('capture-1-timeline.txt')!.bytes);
    expect(timeline).not.toContain('NS_BINDING_ABORTED');
    expect(timeline).not.toContain('NS_ERROR_ABORT');
    expect(timeline).toContain('NS_ERROR_CONNECTION_REFUSED');
    expect(timeline).toContain('Console error: Hydration mismatch in ImageTo3D');

    const lensJson = JSON.parse(new TextDecoder().decode(bundle.files.get('capture-1.lens.json')!.bytes));
    expect(lensJson.network).toEqual([
      expect.objectContaining({
        url: 'https://www.sirv.studio/api/generate',
        failure: 'NS_ERROR_CONNECTION_REFUSED',
      }),
    ]);
    expect(lensJson.console).toEqual([
      expect.objectContaining({ level: 'error', text: 'Hydration mismatch in ImageTo3D', source: 'https://www.sirv.studio/assets/create.js' }),
      expect.objectContaining({ level: 'warning', text: 'Slow texture decode' }),
    ]);

    expect(shouldAttachToVibeQ('capture-1.webm')).toBe(true);
    expect(shouldAttachToVibeQ('capture-1.lens.json')).toBe(true);
    expect(shouldAttachToVibeQ('capture-1-evidence.json')).toBe(false);
  });
});
