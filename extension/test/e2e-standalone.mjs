// Standalone Extension-Only End-to-End Test:
// Launches real Chromium with ONLY the built browser extension (ZERO native binary, ZERO NativeMessagingHosts!)
// against a local failing fixture page, verifying:
//  1. Sidepanel connects immediately ("Ready · v...") with no companion app or Onboarding nag.
//  2. Options page renders Voice (WebGPU/WASM + Groq/OpenAI), AI model (BYOK), Remote HTTP MCP, Storage, Privacy.
//  3. Cancelling a recording saves nothing.
//  4. Recording a failing click on the fixture site saves to IndexedDB, opens Review, freezes a Review, and builds a valid ZIP.
//  5. A share link opens the review in a page that has only the link: the real Worker and the built
//     website (`node site/deploy.mjs --dry-run` first) run on a local port. LENS_E2E_SHOTS=<folder>
//     saves pictures of that page.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import worker from '../../site/worker/index.ts';

const extension = resolve(import.meta.dirname, '../.output/chrome-mv3');
const extensionId = 'cggibhoaigdeemmdlfcncfkmoknndbfd';

const dist = resolve(import.meta.dirname, '../../site/dist');
if (!existsSync(join(dist, 'assets/share.js'))) throw new Error('Build the website first: node site/deploy.mjs --dry-run');
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2' };
const asset = (pathname) => {
  const file = join(dist, pathname.includes('.') ? pathname : `${pathname}.html`);
  if (!file.startsWith(dist) || !existsSync(file)) return new Response('Not found', { status: 404 });
  return new Response(readFileSync(file), { headers: { 'Content-Type': TYPES[file.split('.').pop()] ?? 'application/octet-stream' } });
};
const kept = new Map();
const env = {
  LENS_MCP_KV: {
    get: async (key) => kept.get(key)?.value ?? null,
    getWithMetadata: async (key) => ({ value: kept.get(key)?.value ?? null, metadata: kept.get(key)?.metadata ?? null }),
    put: async (key, value, options) => void kept.set(key, { value, metadata: options?.metadata ?? null }),
    delete: async (key) => void kept.delete(key),
  },
  ASSETS: { fetch: async (request) => asset(new URL(request.url).pathname) },
};
const website = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const request = new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
  const { pathname } = new URL(request.url);
  const reply = pathname.startsWith('/s/') || pathname.startsWith('/api/') ? await worker.fetch(request, env) : asset(pathname);
  res.writeHead(reply.status, Object.fromEntries(reply.headers));
  res.end(Buffer.from(await reply.arrayBuffer()));
});
await new Promise((r) => website.listen(0, '127.0.0.1', r));
const shareOrigin = `http://127.0.0.1:${website.address().port}`;

const fixture = createServer((req, res) => {
  if (req.url === '/api/pay') {
    res.writeHead(500, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: 'payment_declined' }));
  }
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(`<!doctype html>
    <html><head><title>Standalone Fixture</title></head>
    <body>
      <h1>Checkout</h1>
      <button id="pay" data-testid="pay-now">Pay now</button>
      <p id="status"></p>
      <script>
        document.getElementById('pay').addEventListener('click', async () => {
          const r = await fetch('/api/pay', { method: 'POST' });
          document.getElementById('status').textContent = 'Status ' + r.status;
          console.error('Checkout failed with status', r.status);
        });
      </script>
    </body></html>`);
});

await new Promise((r) => fixture.listen(0, '127.0.0.1', r));
const { port } = fixture.address();
const siteUrl = `http://127.0.0.1:${port}/`;
const userDataDir = mkdtempSync(join(tmpdir(), 'lens-standalone-e2e-'));

let context;
try {
  context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });

  // 1. Open fixture page
  const appPage = await context.newPage();
  await appPage.goto(siteUrl);

  // 2. Open Options page and verify guided wizard + all-settings mode
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.getByRole('heading', { name: 'Settings' }).waitFor({ timeout: 10_000 });
  // Step 1: Destination
  await options.getByRole('heading', { name: 'Default destination' }).waitFor({ timeout: 5_000 });
  // Step 2: Voice notes
  await options.getByRole('button', { name: /Next: Voice/ }).click();
  await options.getByRole('heading', { name: 'Voice notes' }).waitFor({ timeout: 5_000 });
  // Step 3: AI summaries
  await options.getByRole('button', { name: /Next: AI summaries/ }).click();
  await options.getByRole('heading', { name: 'AI model (BYOK)' }).waitFor({ timeout: 5_000 });
  // Step 4: Coding agents
  await options.getByRole('button', { name: /Next: Coding agents/ }).click();
  await options.getByRole('heading', { name: 'Coding agents (Remote HTTP MCP)' }).waitFor({ timeout: 5_000 });
  // Step 5: Privacy & Storage
  await options.getByRole('button', { name: /Next: Privacy/ }).click();
  await options.getByRole('heading', { name: 'Setup checklist' }).waitFor({ timeout: 5_000 });
  await options.getByRole('heading', { name: 'Storage and retention' }).waitFor({ timeout: 5_000 });
  // Switch to All settings view and confirm all sections appear together
  await options.getByRole('button', { name: 'All settings', exact: true }).click();
  await options.getByRole('heading', { name: 'AI model (BYOK)' }).waitFor({ timeout: 5_000 });
  await options.getByRole('heading', { name: 'Voice notes' }).waitFor({ timeout: 5_000 });
  await options.close();

  // 3. Open Sidepanel targeting the fixture tab and confirm instant Ready status (no companion app!)
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  const fixtureTabId = await panel.evaluate(async (url) => {
    const tabs = await chrome.tabs.query({});
    return tabs.find((t) => t.url === url)?.id ?? null;
  }, siteUrl);
  if (!fixtureTabId) throw new Error('Could not resolve fixture tab ID');
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tab=${fixtureTabId}`);
  await panel.getByText(/Ready · v/).waitFor({ timeout: 10_000 });
  // Ensure no native-app "App not found" text exists
  const bodyText = await panel.locator('body').innerText();
  if (bodyText.includes('App not found') || bodyText.includes('Download Sirv Lens')) {
    throw new Error('Unexpected native-app onboarding text in sidepanel');
  }

  // 4. Add site project and record a session (uncheck mic since CI/test runner has no audio device)
  const collectBtn = panel.getByRole('button', { name: 'Collect evidence on this site' });
  await collectBtn.waitFor({ timeout: 10_000 });
  await collectBtn.click();
  await panel.getByText('Collecting', { exact: true }).waitFor({ timeout: 10_000 });

  const micToggle = panel.getByRole('checkbox', { name: /microphone|voice/i });
  if ((await micToggle.count()) > 0 && (await micToggle.isChecked())) {
    await micToggle.uncheck();
  }

  const recordBtn = panel.getByRole('button', { name: /^Record$/ });
  await recordBtn.waitFor({ timeout: 10_000 });

  // Cancel: a recording that the person cancels is not saved and opens no page.
  await recordBtn.click();
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
  const pagesBefore = context.pages().length;
  await panel.getByRole('button', { name: 'Discard it for good' }).click();
  await recordBtn.waitFor({ timeout: 10_000 });
  await panel.waitForTimeout(1000);
  const saved = await panel.evaluate(
    () =>
      new Promise((done, fail) => {
        const open = indexedDB.open('sirv-lens-v1');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const count = open.result.transaction('captures').objectStore('captures').count();
          count.onsuccess = () => done(count.result);
          count.onerror = () => fail(count.error);
        };
      }),
  );
  if (saved !== 0 || context.pages().length !== pagesBefore) {
    throw new Error(`A cancelled recording left ${saved} capture(s) and ${context.pages().length - pagesBefore} new page(s)`);
  }

  await recordBtn.click();
  await panel.getByRole('button', { name: /^Stop$/ }).waitFor({ timeout: 10_000 });

  // Trigger failing action on fixture site
  await appPage.bringToFront();
  await appPage.getByTestId('pay-now').click();
  await appPage.getByText('Status 500').waitFor({ timeout: 5_000 });
  await appPage.waitForTimeout(500);

  // Stop recording and wait for Replay (recording editor) tab to open
  await panel.bringToFront();
  const replayPromise = context.waitForEvent('page', {
    predicate: (p) => p.url().includes('/replay.html'),
    timeout: 15_000,
  });
  await panel.getByRole('button', { name: /^Stop$/ }).click();
  const replayPage = await replayPromise;
  await replayPage.waitForLoadState('domcontentloaded');

  // Open Review from the recording page's "Review and export" button
  const reviewPromise = context.waitForEvent('page', {
    predicate: (p) => p.url().includes('/review.html'),
    timeout: 15_000,
  });
  await replayPage.getByRole('button', { name: 'Review and export' }).click();
  const reviewPage = await reviewPromise;
  await reviewPage.waitForLoadState('domcontentloaded');

  // Create frozen review
  const createBtn = reviewPage.getByRole('button', { name: 'Create review' });
  await createBtn.waitFor({ timeout: 10_000 });
  await createBtn.click();

  // Verify review froze cleanly and shows Save evidence ZIP + Hand off to a coding agent
  await reviewPage.getByRole('button', { name: 'Save evidence ZIP' }).waitFor({ timeout: 15_000 });
  await reviewPage.getByRole('heading', { name: 'Hand off to a coding agent' }).waitFor({ timeout: 5_000 });
  await reviewPage.getByText(/View shared evidence/).click();
  await reviewPage.getByText(/HTTP 500/).waitFor({ timeout: 5_000 });
  await reviewPage.getByRole('button', { name: 'Save evidence ZIP' }).click();
  await reviewPage.getByText(/Downloaded lens-review-.*-evidence\.zip/).waitFor({ timeout: 10_000 });

  // 5. Share link. Lens talks to the local website in place of lens.sirv.studio.
  await reviewPage.evaluate(
    (endpoint) =>
      new Promise((done, fail) => {
        const open = indexedDB.open('sirv-lens-v1');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('settings', 'readwrite');
          tx.objectStore('settings').put({ key: 'mcp.remote', value: { endpoint } });
          tx.oncomplete = () => done();
          tx.onerror = () => fail(tx.error);
        };
      }),
    shareOrigin,
  );
  await reviewPage.getByRole('button', { name: 'Create share link' }).click();
  const linkBox = reviewPage.getByRole('textbox', { name: 'Share link' });
  await linkBox.waitFor({ timeout: 15_000 });
  const link = await linkBox.inputValue();
  if (!link.startsWith(`${shareOrigin}/s/`) || !link.includes('#')) throw new Error(`Not a share link: ${link}`);
  const sealed = new TextDecoder('latin1').decode(new Uint8Array([...kept.values()][0].value));
  if (sealed.includes('Checkout') || sealed.includes('pay-now')) throw new Error('The server holds the review as readable text');

  // Another person: a page with only the link. It may load nothing from outside the website.
  const viewer = await context.newPage();
  const outside = [];
  const errors = [];
  viewer.on('request', (r) => {
    if (!r.url().startsWith(shareOrigin) && !/^(?:data|blob|about):/.test(r.url())) outside.push(r.url());
  });
  viewer.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  viewer.on('pageerror', (e) => errors.push(e.message));
  await viewer.setViewportSize({ width: 1440, height: 900 });
  await viewer.goto(link);
  await viewer.frameLocator('.rr-player iframe').getByRole('heading', { name: 'Checkout' }).waitFor({ timeout: 15_000 });
  const failure = viewer.getByRole('button', { name: /HTTP 500/ });
  await failure.click();
  await viewer.locator('.share-row[aria-current]').first().waitFor({ timeout: 10_000 });
  await viewer.frameLocator('.rr-player iframe').getByText('Status 500').waitFor({ timeout: 10_000 });
  const shots = process.env.LENS_E2E_SHOTS;
  if (shots) {
    await viewer.waitForTimeout(1500);
    await viewer.screenshot({ path: join(shots, 'share-desktop.png'), fullPage: true });
    await viewer.setViewportSize({ width: 390, height: 844 });
    await viewer.waitForTimeout(800);
    await viewer.screenshot({ path: join(shots, 'share-phone.png'), fullPage: true });
    await viewer.emulateMedia({ colorScheme: 'dark' });
    await viewer.setViewportSize({ width: 1440, height: 900 });
    await viewer.waitForTimeout(800);
    await viewer.screenshot({ path: join(shots, 'share-dark.png'), fullPage: true });
  }
  if (outside.length || errors.length) throw new Error(`The shared page loaded from outside or had errors: ${JSON.stringify({ outside, errors })}`);

  // A link without its key opens nothing, and so does a link that its owner stopped.
  await viewer.goto(`${link.slice(0, -4)}AAAA`);
  await viewer.reload();
  await viewer.getByRole('heading', { name: 'The key does not open this recording' }).waitFor({ timeout: 10_000 });
  if (shots) await viewer.screenshot({ path: join(shots, 'share-wrong-key.png') });
  await reviewPage.getByRole('button', { name: 'Stop sharing' }).click();
  await reviewPage.getByRole('button', { name: 'Create share link' }).waitFor({ timeout: 10_000 });
  if (kept.size !== 0) throw new Error('A stopped share is still on the server');
  await viewer.goto(link);
  await viewer.reload();
  await viewer.getByRole('heading', { name: 'This link ended' }).waitFor({ timeout: 10_000 });

  console.log('PASS: Standalone extension-only E2E succeeded (zero companion app, IndexedDB + Review + HTTP 500 + ZIP download + share link verified).');
} finally {
  await context?.close().catch(() => {});
  website.close();
  fixture.close();
  rmSync(userDataDir, { recursive: true, force: true });
}
