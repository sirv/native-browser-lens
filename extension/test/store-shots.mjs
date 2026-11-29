// Store screenshots from a real site: the public practice shop of Testsmith, whose "with bugs"
// version has real defects. Lens records a session with a spoken description (espeak-ng), writes
// the words down with the in-browser speech model, and drafts the title through the local proxy
// (scripts/lens-local-proxy.mjs, your own Claude Code). Nothing is a stand-in.
//   pnpm build && node test/store-shots.mjs <folder> [profile]
// The profile folder keeps the 650 MB speech model between runs. Then: node test/store-frames.mjs <folder>
import { chromium } from 'playwright-core';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const out = resolve(process.argv[2] ?? 'store-shots');
const work = mkdtempSync(join(tmpdir(), 'lens-store-shots-'));
const profile = resolve(process.argv[3] ?? join(work, 'profile'));
mkdirSync(out, { recursive: true });
mkdirSync(profile, { recursive: true });
const id = 'cggibhoaigdeemmdlfcncfkmoknndbfd';
const site = 'https://with-bugs.practicesoftwaretesting.com';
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
  'I add the Thor Hammer to the cart. It says, something went wrong. But the cart count goes up. Now I open the cart. The line total shows zero dollars. It should be eleven dollars and fourteen cents.']);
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
  await options.getByRole('button', { name: 'All settings', exact: true }).click();
  const destination = options.getByRole('region', { name: 'Default destination' });
  if (await destination.getByRole('button', { name: 'Save default' }).count()) {
    await destination.getByLabel('Destination', { exact: true }).selectOption('linear');
    await destination.getByRole('button', { name: 'Save default' }).click();
  }
  const speech = options.getByRole('status', { name: 'Speech model' });
  if (await speech.getByRole('button', { name: 'Download the speech model' }).count()) {
    await options.getByLabel('Language', { exact: true }).selectOption({ label: 'English (en)' });
    await speech.getByRole('button', { name: 'Download the speech model' }).click();
    await options.getByText(/is ready\. Engine/).waitFor({ timeout: 1_800_000 });
  }
  const ai = options.getByRole('region', { name: 'AI model' });
  if (!(await ai.getByLabel(/^Model \(/).inputValue())) {
    await ai.getByRole('button', { name: 'Local proxy (:4000)' }).click();
    await ai.getByLabel(/^Model \(/).fill('claude-haiku');
    await ai.getByLabel(/^Model \(/).blur();
  }
  await wait(1000);

  const shop = await context.newPage();
  await shop.setViewportSize({ width: 1040, height: 640 });
  await shop.goto(`${site}/#/product/9`, { waitUntil: 'networkidle' });
  const tabId = await worker.evaluate(async (u) => (await chrome.tabs.query({ url: `${u}/*` }))[0]?.id, site);

  const panel = await context.newPage();
  await panel.setViewportSize({ width: 380, height: 640 });
  await panel.goto(`chrome-extension://${id}/sidepanel.html?tab=${tabId}`);
  await panel.getByRole('status', { name: 'Status' }).filter({ hasText: /^Ready/ }).waitFor({ timeout: 20_000 });
  await panel.getByRole('button', { name: 'Collect evidence on this site' }).click();
  await panel.getByRole('button', { name: 'Record', exact: true }).click({ timeout: 20_000 });
  await panel.getByRole('button', { name: /^Stop/ }).waitFor({ timeout: 15_000 });

  // The session, in step with the voice.
  await wait(1500);
  await shop.locator('[data-test="add-to-cart"]').hover();
  await wait(1200);
  await shop.locator('[data-test="add-to-cart"]').click();
  await wait(7500);
  await shop.locator('[data-test="nav-cart"]').click();
  await wait(1500);
  await shop.mouse.wheel(0, -600);
  await wait(1500);
  await shop.getByRole('cell', { name: '$00.00' }).hover();
  await wait(5500);
  // The whole cart page, and the panel at the same height beside it.
  await shot(shop, 'site-recording', { fullPage: true });
  await panel.setViewportSize({ width: 380, height: await shop.evaluate(() => document.documentElement.scrollHeight) });
  await shot(panel, 'panel-recording');
  await wait(1500);

  const [replay] = await Promise.all([
    context.waitForEvent('page', { predicate: (p) => p.url().includes('/replay.html') }),
    panel.getByRole('button', { name: /^Stop/ }).click(),
  ]);
  await replay.setViewportSize({ width: 1440, height: 1300 });
  await replay.getByRole('region', { name: 'Recording editor' }).waitFor({ timeout: 30_000 });
  const happened = replay.getByRole('region', { name: 'What happened' });
  await happened.getByText(/line total/i).waitFor({ timeout: 600_000 });
  await replay.getByLabel(/^Show images from the site/).check();
  // The frame where the cart shows the wrong total, with a drawing and a note on it.
  await happened.getByRole('button', { name: /^It should be/ }).click();
  await wait(2500);
  const total = await replay.frameLocator('.stage iframe').getByRole('cell', { name: '$00.00' }).boundingBox();
  await replay.getByRole('button', { name: 'Draw' }).click();
  const [cx, cy, rx, ry] = [total.x + 34, total.y + total.height / 2, 62, 26];
  await replay.mouse.move(cx + rx, cy);
  await replay.mouse.down();
  for (let a = 0; a <= 2 * Math.PI + 0.3; a += 0.25) await replay.mouse.move(cx + rx * Math.cos(a), cy + ry * Math.sin(a), { steps: 2 });
  await replay.mouse.up();
  await replay.getByRole('button', { name: 'Done drawing' }).click();
  const draft = replay.getByRole('dialog', { name: 'New note' });
  await draft.getByLabel('Note').fill('Line total is $00.00, expected $11.14');
  await draft.getByRole('button', { name: 'Add note' }).click();
  await replay.getByRole('status', { name: 'Edits' }).filter({ hasText: /1 note.*Saved/ }).waitFor({ timeout: 15_000 });
  await wait(1000);
  await replay.getByRole('region', { name: 'Recording editor' }).screenshot({ path: join(out, 'replay.png') });

  const [review] = await Promise.all([
    context.waitForEvent('page', { predicate: (p) => p.url().includes('/review.html') }),
    replay.getByRole('button', { name: 'Review and export' }).click(),
  ]);
  await review.setViewportSize({ width: 1280, height: 730 });
  await review.getByRole('button', { name: 'Create review' }).waitFor({ timeout: 30_000 });
  await review.getByRole('status', { name: 'Summary' }).filter({ hasText: /wrote|drafted/i }).waitFor({ timeout: 180_000 }).catch(() => {});
  await wait(1500);
  await shot(review, 'review-draft');
  await review.getByRole('button', { name: 'Create review' }).click();
  await review.getByRole('button', { name: 'Save evidence ZIP' }).waitFor({ timeout: 30_000 });
  await review.getByText(/^View shared evidence/).click();
  await wait(1500);
  await shot(review, 'review');

  await options.bringToFront();
  await options.reload();
  await options.getByRole('button', { name: 'All settings', exact: true }).click();
  await options.setViewportSize({ width: 1040, height: 594 });
  await options.getByRole('region', { name: 'Voice notes' }).evaluate((el) => scrollTo(0, el.getBoundingClientRect().top + scrollY - 10));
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
