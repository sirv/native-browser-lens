// Standalone Extension-Only End-to-End Test:
// Launches real Chromium with ONLY the built browser extension (ZERO native binary, ZERO NativeMessagingHosts!)
// against a local failing fixture page, verifying:
//  1. Sidepanel connects immediately ("Ready") with no companion app or Onboarding nag.
//  2. Options page: the guided setup (destination, voice, AI draft, coding agents, finish) and all settings.
//  3. Cancelling a recording saves nothing.
//  4. Recording a failing click on the fixture site saves to IndexedDB, opens Review, freezes a Review, and builds a valid ZIP.
//  5. A share link opens the review in a page that has only the link: the real Worker and the built
//     website (`node site/deploy.mjs --dry-run` first) run on a local port. LENS_E2E_SHOTS=<folder>
//     saves pictures of the extension and the shared page.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import worker from '../../site/worker/index.ts';
import { seal, unseal } from '../src/share.ts';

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
  const reply = pathname === '/example' || pathname.startsWith('/s/') || pathname.startsWith('/api/') ? await worker.fetch(request, env) : asset(pathname);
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
  // The pictures of the site: an <img> and a CSS background. A share link must carry copies of them.
  if (req.url === '/logo.svg' || req.url === '/banner.svg') {
    res.writeHead(200, { 'content-type': 'image/svg+xml' });
    const fill = req.url === '/logo.svg' ? '#0b55f0' : '#f5c97a';
    return res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60" rx="8" fill="${fill}"/></svg>`);
  }
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(`<!doctype html>
    <html><head><title>Standalone Fixture</title>
    <style>#banner { height: 60px; background: url(/banner.svg) no-repeat; }</style></head>
    <body>
      <img id="logo" src="/logo.svg" alt="Shop" width="120" height="60">
      <div id="banner"></div>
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
    // Full Chromium supports unpacked extensions in headless mode. The headless shell does not.
    channel: 'chromium',
    headless: true,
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
  await options.getByRole('heading', { name: 'Set up Lens' }).waitFor({ timeout: 10_000 });
  // Step 1: Destination. A choice saves at once.
  await options.getByRole('heading', { name: 'Where do your bug reports go?' }).waitFor({ timeout: 5_000 });
  await options.getByRole('radiogroup', { name: 'Destination' }).getByRole('radio', { name: 'Linear' }).waitFor({ timeout: 5_000 });
  // Step 2: Voice
  await options.getByRole('button', { name: /Next: Voice/ }).click();
  await options.getByRole('radiogroup', { name: 'Who writes down your words' }).waitFor({ timeout: 5_000 });
  // Step 3: AI draft
  await options.getByRole('button', { name: /Next: AI draft/ }).click();
  await options.getByRole('region', { name: 'AI draft' }).getByLabel('Provider').waitFor({ timeout: 5_000 });
  // Step 4: Coding agents
  await options.getByRole('button', { name: /Next: Coding agents/ }).click();
  await options.getByRole('checkbox', { name: /Sync my reviews for coding agents/ }).waitFor({ timeout: 5_000 });
  // Step 5: Finish
  await options.getByRole('button', { name: /Next: Finish/ }).click();
  await options.getByRole('button', { name: 'Finish setup' }).waitFor({ timeout: 5_000 });
  // All settings: a list of sections, one section in view, and an address for each section.
  await options.getByRole('button', { name: 'All settings', exact: true }).click();
  const sections = options.getByRole('navigation', { name: 'Sections' });
  await sections.getByRole('button', { name: /^Storage/ }).click();
  await options.getByLabel('Keep recordings').waitFor({ timeout: 5_000 });
  await options.goto('about:blank');
  await options.goto(`chrome-extension://${extensionId}/options.html#about`);
  await options.getByRole('heading', { name: 'What Lens reads' }).waitFor({ timeout: 5_000 });
  await options.close();

  // 3. Open Sidepanel targeting the fixture tab and confirm instant Ready status (no companion app!)
  const panel = await context.newPage();
  // A normal Playwright tab is much wider than Chrome's side panel. Exercise the actual
  // controls at a narrow width, including the longer actions that replace Mark and Stop.
  await panel.setViewportSize({ width: 320, height: 680 });
  const shots = process.env.LENS_E2E_SHOTS;
  if (shots) mkdirSync(shots, { recursive: true });
  const checkPanel = async (state) => {
    const overflow = await panel.evaluate(async () => {
      await document.fonts.ready;
      return document.documentElement.scrollWidth - innerWidth;
    });
    if (shots) await panel.screenshot({ path: join(shots, `panel-${state}.png`), fullPage: true });
    if (overflow > 0) throw new Error(`Side panel overflows by ${overflow}px during ${state}`);
  };
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  const fixtureTabId = await panel.evaluate(async (url) => {
    const tabs = await chrome.tabs.query({});
    return tabs.find((t) => t.url === url)?.id ?? null;
  }, siteUrl);
  if (!fixtureTabId) throw new Error('Could not resolve fixture tab ID');
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tab=${fixtureTabId}`);
  await panel.getByRole('status', { name: 'Status' }).filter({ hasText: /^Ready$/ }).waitFor({ timeout: 10_000 });
  // Ensure no native-app "App not found" text exists
  const bodyText = await panel.locator('body').innerText();
  if (bodyText.includes('App not found') || bodyText.includes('Download Sirv Lens')) {
    throw new Error('Unexpected native-app onboarding text in sidepanel');
  }

  // 4. One button allows the site and starts the recording (no voice: the test runner has no audio device)
  await panel.getByRole('button', { name: 'Record this site' }).waitFor();
  const watchButton = panel.getByRole('button', { name: /Watch this site/ });
  await watchButton.waitFor({ timeout: 5_000 });
  await checkPanel('first-use');
  await panel.getByRole('checkbox', { name: /Record my voice/ }).uncheck();
  await panel.getByRole('button', { name: 'Record this site' }).click();
  const stopBtn = panel.getByRole('button', { name: 'Stop and open' });
  await stopBtn.waitFor({ timeout: 10_000 });
  await checkPanel('recording');
  const recordBtn = panel.getByRole('button', { name: 'Record', exact: true });

  // Cancel: a recording that the person cancels is not saved and opens no page.
  await panel.getByRole('button', { name: 'Cancel the recording' }).click();
  await panel.getByRole('button', { name: 'Discard it for good' }).waitFor();
  await checkPanel('confirm-discard');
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

  // Instant replay: the site stays watched after the first recording. A failure with no recording
  // running shows in the panel, and one button saves what just happened and opens it.
  const siteCard = panel.getByRole('region', { name: 'This site' });
  await appPage.getByTestId('pay-now').click();
  await appPage.getByText('Status 500').waitFor({ timeout: 5_000 });
  await siteCard.getByRole('status').filter({ hasText: 'HTTP 500' }).waitFor({ timeout: 10_000 });
  await checkPanel('instant-replay');
  const instantPromise = context.waitForEvent('page', { predicate: (p) => p.url().includes('/replay.html'), timeout: 15_000 });
  await siteCard.getByRole('button', { name: 'Instant replay' }).click();
  const instant = await instantPromise;
  await instant.getByRole('button', { name: 'Review and export' }).waitFor({ timeout: 15_000 });
  if (shots) await instant.screenshot({ path: join(shots, 'editor-instant-replay.png') });
  const moment = await panel.evaluate(
    () =>
      new Promise((done, fail) => {
        const open = indexedDB.open('sirv-lens-v1');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction('captures').objectStore('captures').getAll();
          all.onsuccess = () => done(all.result.map((c) => `${c.kind}:${Boolean(c.recording)}`).join());
          all.onerror = () => fail(all.error);
        };
      }),
  );
  if (moment !== 'moment:true') throw new Error(`An instant replay saved "${moment}", not one moment with a replay`);
  // A full-width screenshot used to be cropped by its card even when the page itself fit.
  const instantReviewPromise = context.waitForEvent('page', { predicate: (p) => p.url().includes('/review.html'), timeout: 15_000 });
  await instant.getByRole('button', { name: 'Review and export' }).click();
  const instantReview = await instantReviewPromise;
  await instantReview.setViewportSize({ width: 390, height: 760 });
  const preview = instantReview.getByRole('img', { name: /Capture .* before review/ }).first();
  await preview.waitFor({ timeout: 10_000 });
  const fits = await preview.evaluate(async (image) => {
    await image.decode();
    const shot = image.getBoundingClientRect();
    const card = image.parentElement.getBoundingClientRect();
    return shot.width > 0 && shot.left >= card.left && shot.right <= Math.min(card.right, innerWidth);
  });
  if (!fits) throw new Error('Instant replay screenshot is clipped in the review');
  if (shots) await instantReview.screenshot({ path: join(shots, 'instant-review-narrow.png') });
  await instantReview.close();
  await instant.close();
  await siteCard.getByRole('status').waitFor({ state: 'detached', timeout: 10_000 });
  await siteCard.getByRole('button', { name: 'Change the recording options' }).waitFor();
  await checkPanel('watched-compact');

  // The watched site is in Settings, and "Stop watching" in the panel ends the reading of it.
  const watched = await context.newPage();
  await watched.goto(`chrome-extension://${extensionId}/options.html#about`);
  const watchedSites = watched.getByRole('region', { name: 'Watched sites' });
  await watchedSites.getByRole('listitem').filter({ hasText: `127.0.0.1:${port}` }).waitFor({ timeout: 5_000 });
  if (shots) await watched.screenshot({ path: join(shots, 'settings-watched-sites.png') });
  await siteCard.getByRole('button', { name: 'Change the recording options' }).click();
  await checkPanel('options');
  await siteCard.getByRole('button', { name: /^Stop watching/ }).click();
  const watchAgain = siteCard.getByRole('button', { name: 'Record this site' });
  await watchAgain.waitFor({ timeout: 10_000 });
  await watchButton.waitFor({ timeout: 5_000 });
  await watched.reload();
  await watchedSites.waitFor({ timeout: 5_000 });
  if (await watchedSites.getByRole('listitem').count()) throw new Error('Settings still lists a site that Lens stopped watching');
  await watched.close();

  await watchAgain.click();
  await stopBtn.waitFor({ timeout: 10_000 });

  // Trigger failing action on fixture site
  await appPage.bringToFront();
  await appPage.getByTestId('pay-now').click();
  await appPage.getByText('Status 500').waitFor({ timeout: 5_000 });
  // Long enough for a voice to play in the shared replay (below).
  await appPage.waitForTimeout(3000);

  // Stop recording and wait for Replay (recording editor) tab to open
  await panel.bringToFront();
  const replayPromise = context.waitForEvent('page', {
    predicate: (p) => p.url().includes('/replay.html'),
    timeout: 15_000,
  });
  await stopBtn.click();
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
  /** Pictures of the review page for a look at its design: a desktop window in both themes, and a phone width. */
  const reviewShots = async (name) => {
    for (const [suffix, width, colorScheme] of [['dark', 1032, 'dark'], ['light', 1032, 'light'], ['phone', 400, 'light']]) {
      await reviewPage.setViewportSize({ width, height: 900 });
      await reviewPage.emulateMedia({ colorScheme });
      // The buttons change colour over 120 ms.
      await reviewPage.waitForTimeout(400);
      await reviewPage.screenshot({ path: join(shots, `review-${name}-${suffix}.png`), fullPage: true });
    }
    await reviewPage.setViewportSize({ width: 1280, height: 900 });
  };
  if (shots) {
    // A report as a model writes it: a title, tags and findings in front of the notes.
    await reviewPage.getByRole('textbox', { name: 'Title' }).fill("Checkout: 'Pay now' answers with HTTP 500");
    await reviewPage.getByRole('textbox', { name: 'Add a tag' }).fill('checkout');
    await reviewPage.keyboard.press('Enter');
    await reviewPage.getByRole('textbox', { name: 'Add a tag' }).fill('payments');
    await reviewPage.keyboard.press('Enter');
    await reviewPage.getByRole('textbox', { name: 'Notes' }).fill(
      'Findings (written by Claude Haiku from the recording; check them):\n- The person pressed Pay now. The page showed Status 500 and no order.\n- POST /api/pay answered with HTTP 500.\n- The console logged: Checkout failed with status 500.',
    );
    await reviewPage.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
    await reviewShots('draft');
  }
  await createBtn.click();

  // Verify review froze cleanly and shows Save evidence ZIP + Hand off to a coding agent
  await reviewPage.getByRole('button', { name: 'Save evidence ZIP' }).waitFor({ timeout: 15_000 });
  await reviewPage.getByRole('heading', { name: 'Hand off to a coding agent' }).waitFor({ timeout: 5_000 });
  if (shots) await reviewShots('frozen');
  await reviewPage.getByText(/View shared evidence/).click();
  await reviewPage.getByRole('list', { name: /^Findings of capture/ }).getByText(/HTTP 500/).waitFor({ timeout: 5_000 });
  await reviewPage.getByRole('button', { name: 'Save evidence ZIP' }).click();
  await reviewPage.getByText(/Downloaded lens-review-.*-evidence\.zip/).waitFor({ timeout: 10_000 });

  // Saving the choice removes the radio. Assert the resulting action instead of asking
  // Playwright to read the checked state of an element that may already be gone.
  const destinationForm = reviewPage.getByRole('region', { name: 'Destination' });
  await destinationForm.getByRole('radio', { name: /^Clipboard/ }).click();
  await destinationForm.waitFor({ state: 'detached', timeout: 5_000 });
  await reviewPage.getByRole('button', { name: 'Copy summary' }).waitFor({ timeout: 5_000 });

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
  // The person can include the Playwright script only after its text is on the page.
  const withScript = reviewPage.getByRole('checkbox', { name: /Include Playwright test script/ });
  if ((await withScript.isChecked()) || (await withScript.isEnabled())) throw new Error('The script choice must be off, and closed until the script is on the page');
  await reviewPage.getByText('Review Playwright test script').click();
  const script = await reviewPage.locator('.share-scripts code').innerText();
  if (!script.includes("import { test } from '@playwright/test'")) throw new Error(`Not a Playwright script: ${script}`);
  await withScript.check();
  if (shots) await reviewShots('script');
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
  await viewer.goto(link, { waitUntil: 'domcontentloaded' });
  await viewer.frameLocator('.rr-player iframe').getByRole('heading', { name: 'Checkout' }).waitFor({ timeout: 15_000 });
  if (await viewer.title() !== `${await viewer.locator('h1').innerText()} · Sirv Lens`) throw new Error('Shared page lost its report title');
  // The pictures of the page are in the replay, as copies that came with the link.
  const replayed = viewer.frameLocator('.rr-player iframe');
  await viewer.waitForFunction(() => document.querySelector('.rr-player iframe')?.contentDocument?.querySelector('#logo')?.naturalWidth > 0, null, { timeout: 10_000 });
  const pictures = await replayed.locator('body').evaluate((body) => ({
    logo: body.querySelector('#logo').src.split(':')[0],
    banner: getComputedStyle(body.querySelector('#banner')).backgroundImage.slice(0, 10),
  }));
  if (pictures.logo !== 'blob' || !pictures.banner.startsWith('url("blob:')) throw new Error(`The shared replay lacks the page's pictures: ${JSON.stringify(pictures)}`);
  const failure = viewer.getByRole('button', { name: /HTTP 500/ });
  await failure.click();
  await viewer.locator('.share-row[aria-current]').first().waitFor({ timeout: 10_000 });
  await viewer.frameLocator('.rr-player iframe').getByText('Status 500').waitFor({ timeout: 10_000 });
  // The controls are the page's own, with a mark for the failed request; the stock ones are gone.
  const controls = viewer.getByRole('group', { name: 'Replay controls' });
  await controls.getByRole('slider', { name: 'Position in the recording' }).waitFor({ timeout: 5_000 });
  if ((await controls.locator('.share-track i[data-kind="fail"]').count()) === 0) throw new Error('The line of the shared replay has no mark for the failed request');
  if (await viewer.locator('.rr-controller').count()) throw new Error('The stock player controls are on the share page');
  await viewer.getByText('Playwright test script', { exact: true }).click();
  const received = await viewer.getByRole('region', { name: 'Exported Playwright test script' }).innerText();
  if (received.trim() !== script.trim()) throw new Error(`The recipient got another script: ${received}`);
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

  // A review with a voice: the voice plays with the replay. This runner has no microphone, so the
  // same review gets three seconds of a tone as its voice, and goes to the server as a second link.
  const opened = await unseal(new Uint8Array([...kept.values()][0].value), link.split('#')[1]);
  const tone = new DataView(new ArrayBuffer(44 + 16_000 * 3 * 2));
  [...'RIFF'].forEach((c, i) => tone.setUint8(i, c.charCodeAt(0)));
  tone.setUint32(4, tone.byteLength - 8, true);
  [...'WAVEfmt '].forEach((c, i) => tone.setUint8(8 + i, c.charCodeAt(0)));
  tone.setUint32(16, 16, true);
  tone.setUint16(20, 1, true);
  tone.setUint16(22, 1, true);
  tone.setUint32(24, 16_000, true);
  tone.setUint32(28, 32_000, true);
  tone.setUint16(32, 2, true);
  tone.setUint16(34, 16, true);
  [...'data'].forEach((c, i) => tone.setUint8(36 + i, c.charCodeAt(0)));
  tone.setUint32(40, tone.byteLength - 44, true);
  for (let i = 0; i < 16_000 * 3; i++) tone.setInt16(44 + i * 2, Math.sin(i / 6) * 8000, true);
  const voiced = await seal({ ...opened, voice: [{ startedAt: opened.review.items[0].startedAt, durationMs: 3000, body: Buffer.from(tone.buffer).toString('base64') }] });
  kept.set('share:voicedvoicedvoicedvoic', { value: voiced.blob.buffer, metadata: null });
  // The player rebuilds a child document. Wait for the decrypted view instead of
  // using the window load event of the whole frame tree as a readiness signal.
  await viewer.goto(`${shareOrigin}/s/voicedvoicedvoicedvoic#${voiced.key}`, { waitUntil: 'domcontentloaded' });
  await viewer.getByText('With the recorded voice').waitFor({ timeout: 15_000 });
  await viewer.reload({ waitUntil: 'domcontentloaded' });
  await viewer.getByText('With the recorded voice').waitFor({ timeout: 15_000 });
  await viewer.getByRole('button', { name: 'Play', exact: true }).click();
  await viewer.waitForFunction(() => document.querySelector('audio')?.currentTime > 0.3, null, { timeout: 10_000 });
  if (errors.length) throw new Error(`The shared page with a voice had errors: ${JSON.stringify(errors)}`);
  kept.delete('share:voicedvoicedvoicedvoic');

  // A link without its key opens nothing, and so does a link that its owner stopped.
  await viewer.goto(`${link.slice(0, -4)}AAAA`);
  await viewer.reload();
  await viewer.getByRole('heading', { name: 'The key does not open this recording' }).waitFor({ timeout: 10_000 });
  if (shots) await viewer.screenshot({ path: join(shots, 'share-wrong-key.png') });
  await reviewPage.getByRole('button', { name: 'Stop sharing' }).click();
  await reviewPage.getByRole('button', { name: 'Create share link' }).waitFor({ timeout: 10_000 });
  if ((await withScript.isChecked()) || (await withScript.isEnabled())) throw new Error('A new link kept the script choice of the stopped one');
  if (kept.size !== 0) throw new Error('A stopped share is still on the server');
  await viewer.goto(link);
  await viewer.reload();
  await viewer.getByRole('heading', { name: 'This link ended' }).waitFor({ timeout: 10_000 });

  // Public example. It plays from a fixture export, even with an empty share store.
  errors.length = 0; // The stopped share above intentionally returned HTTP 404.
  for (const width of [1280, 375]) {
    await viewer.setViewportSize({ width, height: 850 });
    const example = await viewer.goto(`${shareOrigin}/example`, { waitUntil: 'domcontentloaded' });
    await viewer.locator('#example-spec').filter({ hasText: '.check()' }).waitFor({ timeout: 5_000 });
    const exampleTitle = await viewer.evaluate((html) => new DOMParser().parseFromString(html, 'text/html').title, await example.text());
    if (!exampleTitle || await viewer.title() !== exampleTitle) throw new Error('Demo replaced its page title with the fixture title');
    await viewer.getByRole('button', { name: /HTTP 500 .*POST \/orders\/express/ }).click();
    await viewer.frameLocator('.rr-player iframe').getByText('Order failed. Please try again.').waitFor({ timeout: 5_000 });
    if (await viewer.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error(`Example overflows at ${width}px`);
    if (shots) await viewer.screenshot({ path: join(shots, `example-${width}.png`), fullPage: true });
  }
  if (outside.length || errors.length) throw new Error(`Unexpected viewer requests or errors: ${JSON.stringify({ outside, errors })}`);

  console.log('PASS: Standalone extension-only E2E succeeded (zero companion app, IndexedDB + Review + HTTP 500 + ZIP download + share link verified).');
} finally {
  await context?.close().catch(() => {});
  website.close();
  fixture.close();
  rmSync(userDataDir, { recursive: true, force: true });
}
