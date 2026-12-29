// Regenerate the example's social card from the actual screenshot in the evidence ZIP.
// Run node site/deploy.mjs --dry-run first.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const { chromium } = createRequire(join(import.meta.dirname, '../extension/package.json'))('playwright-core');
const assets = join(import.meta.dirname, 'public/assets');
const data = (name, type) => 'data:' + type + ';base64,' + readFileSync(join(assets, name)).toString('base64');
const { files } = JSON.parse(readFileSync(join(import.meta.dirname, 'dist/assets/checkout.json')));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.setContent(`<!doctype html><html lang="en"><meta charset="utf-8"><style>
    @font-face { font-family:Outfit; src:url(${data('outfit-latin-400-700.woff2','font/woff2')}) }
    * { box-sizing:border-box }
    body { margin:0; background:#f1f5ff; color:#101727; font:500 29px/1.25 Outfit; display:flex; align-items:center; height:630px; padding:64px; gap:40px }
    main { width:540px }
    header { display:flex; align-items:center; gap:14px; font-weight:650 }
    h1 { font-size:72px; line-height:1; letter-spacing:-.04em; margin:50px 0 32px; font-weight:650 }
    span { color:#0b55f0 }
    p { color:#43536c; margin:0; max-width:490px; font-weight:450 }
    aside { width:478px; border-radius:20px; overflow:hidden; box-shadow:0 24px 60px -22px #14376660; background:white }
    aside img { width:150%; margin-left:-20%; object-fit:cover; object-position:center top; height:452px; display:block }
    code { display:block; padding:22px 0; text-align:center; color:#ae2424; font:600 21px monospace }
  </style><main>
    <header><img src="${data('icon.svg','image/svg+xml')}" alt="" width="46" height="46">Sirv Lens</header>
    <h1>Checkout failed.<br><span>Only on<br>express delivery.</span></h1>
    <p>Inspect the failure and run the Playwright test.</p>
  </main>
  <aside><img src="data:image/png;base64,${files['capture-1.png'].body}" alt=""><code>HTTP 500 · POST /orders/express</code></aside></html>`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(assets, 'checkout-card.png') });
} finally {
  await browser.close();
}
