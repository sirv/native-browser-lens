// Run from the repository root with the extension's Playwright dependency installed.
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(new URL('../../extension/package.json', import.meta.url))('playwright-core');
const browser = await chromium.launch({ headless: true });
try {
  for (const fixed of [false, true]) {
    const shop = spawn(process.execPath, [fileURLToPath(new URL('./shop.mjs', import.meta.url)), ...(fixed ? ['--fixed'] : [])],
      { stdio: ['ignore', 'pipe', 'inherit'] });
    const closed = once(shop, 'exit');
    try {
      await Promise.race([once(shop.stdout, 'data'), closed.then(() => { throw Error('Shop exited'); })]);
      const page = await browser.newPage();
      await page.goto('http://127.0.0.1:4179/');
      const orders = [];
      page.on('request', r => { if (r.url().endsWith('/orders')) orders.push(r); });
      await page.getByRole('button').dblclick({ delay: 90 });
      const summary = fixed ? '1 order · $24' : '2 orders · $48';
      await page.getByText(summary, { exact: true }).waitFor({timeout: 4000});
      assert.equal(orders.length, fixed ? 1 : 2);
      await page.goto('http://127.0.0.1:4179/find');
      const input = page.getByRole('searchbox');
      const slow = page.waitForResponse(r => r.url().endsWith('?q=bl'));
      await input.pressSequentially('blue', { delay: 110 });
      await page.getByText('Blue', { exact: true }).waitFor({timeout: 1200});
      await (await slow).finished();
      await page.waitForLoadState('networkidle');
      const results = await page.getByRole('status').innerText();
      assert.equal(results, fixed ? 'Blue' : 'Black · Blue');
      console.log(fixed ? 'Fixed' : 'Broken', summary, results);
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/search-' + fixed + '.png' });
      await page.close();
    } finally {
      shop.kill();
      await closed;
    }
  }
} finally {
  await browser.close();
}
