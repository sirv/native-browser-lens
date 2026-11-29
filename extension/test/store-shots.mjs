// Store screenshots from a real site: Shopify's Hydrogen demo store, where a discount code in the
// cart returns HTTP 500 (seen 2026-11-29). Lens records a session with a spoken description
// (espeak-ng), writes the words down with the in-browser speech model, and drafts the title through
// the local proxy (scripts/lens-local-proxy.mjs, your own Claude Code). Nothing is a stand-in.
//   pnpm build && node test/store-shots.mjs <folder> [profile]
// The profile folder keeps the 650 MB speech model between runs. Then: node test/store-frames.mjs <folder>
import { chromium } from 'playwright-core';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const out = resolve(process.argv[2] ?? 'store-shots');
const work = mkdtempSync(join(tmpdir(), 'lens-store-shots-'));
const profile = resolve(process.argv[3] ?? join(work, 'profile'));
mkdirSync(out, { recursive: true });
mkdirSync(profile, { recursive: true });
// A kept profile also keeps the background script of the build before: Chrome reads an unpacked
// extension's service worker from the profile while the version number stays the same.
rmSync(join(profile, 'Default/Service Worker'), { recursive: true, force: true });
const id = 'cggibhoaigdeemmdlfcncfkmoknndbfd';
const site = 'https://hydrogen.shop';
const proxyPort = 4000;

// A test cannot click Chrome's permission prompt: a copy of the build has the site granted.
const extension = join(work, 'extension');
cpSync(resolve(import.meta.dirname, '../.output/chrome-mv3'), extension, { recursive: true });
const manifest = JSON.parse(readFileSync(join(extension, 'manifest.json'), 'utf8'));
manifest.host_permissions = [`${site}/*`, 'http://127.0.0.1/*'];
writeFileSync(join(extension, 'manifest.json'), JSON.stringify(manifest));

// The voice: what a tester says while the defect happens.
const voice = join(work, 'voice.wav');
execFileSync('espeak-ng', ['-v', 'en-us', '-s', '135', '-w', join(work, 'say.wav'),
  'I add the Oxygen snowboard to the cart. Now I apply the discount code, winter twenty. And the whole page breaks. It says, something is wrong here. The cart should stay open, and tell me that the code is wrong.']);
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(work, 'say.wav'), '-af', 'adelay=1500,apad=pad_dur=2', '-ar', '48000', '-ac', '1', voice]);

// The local proxy, unless one runs already.
const proxy = (await fetch(`http://127.0.0.1:${proxyPort}/v1/models`).then((r) => r.ok, () => false))
  ? null
  : spawn('node', [resolve(import.meta.dirname, '../../scripts/lens-local-proxy.mjs')], { env: { ...process.env, PORT: String(proxyPort) }, stdio: 'ignore' });
const context = await chromium.launchPersistentContext(profile, {
  executablePath: '/usr/bin/chromium',
  headless: true,
  deviceScaleFactor: 2,
  args: [
    `--disable-extensions-except=${extension}`,
    `--load-extension=${extension}`,
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${voice}%noloop`,
  ],
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (page, name, options = {}) => page.screenshot({ path: join(out, `${name}.png`), ...options });
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));

  // Settings, as a person sets them once: destination, the speech model, the AI model.
  const options = await context.newPage();
  await options.setViewportSize({ width: 1280, height: 900 });
  await options.goto(`chrome-extension://${id}/options.html`);
  // The page reads the section from the address only when it loads.
  const section = async (name) => (await options.goto('about:blank'), await options.goto(`chrome-extension://${id}/options.html#${name}`));
  await options.getByRole('radiogroup', { name: 'Destination' }).getByRole('radio', { name: 'Linear' }).check();
  await section('voice');
  const speech = options.getByRole('status', { name: 'Speech model' });
  await speech.waitFor({ timeout: 20_000 });
  if (await speech.getByRole('button', { name: 'Download the speech model' }).count()) {
    await options.getByLabel('Language', { exact: true }).selectOption({ label: 'English' });
    await speech.getByRole('button', { name: 'Download the speech model' }).click();
    await options.getByText('The speech model is ready.').waitFor({ timeout: 1_800_000 });
  }
  await section('ai');
  const ai = options.getByRole('region', { name: 'AI draft' });
  await ai.getByLabel('Provider').selectOption('custom');
  if (!(await ai.getByLabel('Model name').inputValue())) {
    await ai.getByRole('button', { name: 'Local proxy' }).click();
    await ai.getByLabel('Model name').fill('claude-haiku');
    await ai.getByLabel('Model name').blur();
  }
  await wait(1000);

  const shop = await context.newPage();
  await shop.setViewportSize({ width: 1040, height: 640 });
  await shop.goto(`${site}/products/the-oxygen`, { waitUntil: 'domcontentloaded' });
  await shop.getByRole('button', { name: /add to cart/i }).first().waitFor();
  await wait(3000);
  const tabId = await worker.evaluate(async (u) => (await chrome.tabs.query({ url: `${u}/*` }))[0]?.id, site);

  const panel = await context.newPage();
  await panel.setViewportSize({ width: 380, height: 640 });
  await panel.goto(`chrome-extension://${id}/sidepanel.html?tab=${tabId}`);
  await panel.getByRole('status', { name: 'Status' }).filter({ hasText: /^Ready/ }).waitFor({ timeout: 20_000 });
  // A profile that read the site before shows "Record".
  await panel.getByRole('button', { name: /^Record( this site)?$/ }).click();
  await panel.getByRole('button', { name: 'Stop and open' }).waitFor({ timeout: 20_000 });

  // The session, in step with the voice.
  // The step-N stills are for the promo video: the product, the code typed, the broken page.
  const step = async (n) => (await shot(shop, `step-${n}-site`), await shot(panel, `step-${n}-panel`));
  const cart = shop.getByRole('dialog', { name: 'Cart' });
  await step(1);
  await wait(1100);
  await shop.getByRole('button', { name: /add to cart/i }).first().hover();
  await wait(1300);
  await shop.getByRole('button', { name: /add to cart/i }).first().click();
  await wait(3000);
  await cart.getByRole('textbox', { name: 'Discount code' }).click();
  await cart.getByRole('textbox', { name: 'Discount code' }).pressSequentially('WINTER20', { delay: 120 });
  await step(2);
  await wait(700);
  await cart.getByRole('button', { name: 'Apply Discount' }).click();
  await shop.getByRole('heading', { name: /wrong here/ }).waitFor({ timeout: 20_000 });
  await shop.mouse.move(430, 300, { steps: 12 });
  await wait(9000);
  await step(3);
  await panel.setViewportSize({ width: 380, height: 760 });
  await shot(panel, 'panel-recording');
  await wait(800);

  const [replay] = await Promise.all([
    context.waitForEvent('page', { predicate: (p) => p.url().includes('/replay.html') }),
    panel.getByRole('button', { name: 'Stop and open' }).click(),
  ]);
  // The store as the recording left it, at the height of the panel beside it.
  await shop.setViewportSize({ width: 1040, height: 760 });
  await wait(800);
  await shot(shop, 'site-recording');
  await replay.setViewportSize({ width: 1440, height: 1300 });
  await replay.getByRole('region', { name: 'Recording editor' }).waitFor({ timeout: 30_000 });
  const happened = replay.getByRole('region', { name: 'What happened' });
  await happened.getByText(/should stay open/i).waitFor({ timeout: 300_000 });
  await replay.locator('.view-menu summary').click();
  await replay.getByLabel(/^Show images from the site/).check();
  await replay.keyboard.press('Escape');
  // The frame where the page breaks, with a drawing and a note on it.
  await happened.getByRole('button', { name: /should stay open/i }).first().click();
  await wait(2500);
  const broken = await replay.frameLocator('.stage iframe').getByRole('heading', { name: /wrong here/ }).boundingBox();
  await replay.getByRole('button', { name: 'Draw' }).click();
  const [cx, cy, rx, ry] = [broken.x + broken.width / 2, broken.y + broken.height / 2, broken.width / 2 + 22, broken.height / 2 + 14];
  await replay.mouse.move(cx + rx, cy);
  await replay.mouse.down();
  for (let a = 0; a <= 2 * Math.PI + 0.3; a += 0.2) await replay.mouse.move(cx + rx * Math.cos(a), cy + ry * Math.sin(a), { steps: 2 });
  await replay.mouse.up();
  await replay.getByRole('button', { name: 'Done drawing' }).click();
  const draft = replay.getByRole('dialog', { name: 'New note' });
  await draft.getByLabel('Note').fill('The page breaks after Apply Discount');
  await draft.getByRole('button', { name: 'Add note' }).click();
  await replay.getByRole('status', { name: 'Edits' }).filter({ hasText: /1 note/ }).waitFor({ timeout: 15_000 });
  await replay.getByRole('status', { name: 'Save state' }).filter({ hasText: 'Saved' }).waitFor({ timeout: 15_000 });
  // The replay loads the site's large product pictures.
  await wait(8000);
  await replay.getByRole('region', { name: 'Recording editor' }).screenshot({ path: join(out, 'replay.png') });

  const [review] = await Promise.all([
    context.waitForEvent('page', { predicate: (p) => p.url().includes('/review.html') }),
    replay.getByRole('button', { name: 'Review and export' }).click(),
  ]);
  await review.setViewportSize({ width: 1040, height: 594 });
  await review.getByRole('button', { name: 'Create review' }).waitFor({ timeout: 30_000 });
  await review.getByRole('status', { name: 'Summary' }).filter({ hasText: /wrote|drafted/i }).waitFor({ timeout: 180_000 }).catch(() => {});
  await wait(1500);
  await shot(review, 'review-draft');
  await review.getByRole('button', { name: 'Create review' }).click();
  await review.getByRole('button', { name: 'Save evidence ZIP' }).waitFor({ timeout: 30_000 });
  await review.getByText(/^View shared evidence/).click();
  await wait(1500);
  await shot(review, 'review');
  // One of the ways out of a review, for the website: the share link.
  await review.setViewportSize({ width: 1040, height: 1600 });
  await review.getByRole('region', { name: 'Share link' }).screenshot({ path: join(out, 'review-send.png') });

  await options.bringToFront();
  await options.setViewportSize({ width: 1040, height: 594 });
  await section('voice');
  await options.getByRole('status', { name: 'Speech model' }).waitFor({ timeout: 20_000 });
  await wait(1500);
  await shot(options, 'settings');
  console.log(`shots in ${out}; profile ${profile}`);
} catch (error) {
  for (const [i, page] of context.pages().entries()) {
    console.log(`=== FAILED PAGE ${i} ${page.url()}\n` + (await page.locator('body').ariaSnapshot().catch(() => '')).slice(0, 6000));
    await page.screenshot({ path: join(out, `failed-${i}.png`) }).catch(() => {});
  }
  throw error;
} finally {
  await context.close();
  proxy?.kill();
}
