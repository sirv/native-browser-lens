// The Open Graph image, site/public/assets/og.png (1200x630), drawn with the site's own CSS: node site/og.mjs
import { join, extname } from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';

const root = join(import.meta.dirname, '..');
const { chromium } = createRequire(join(root, 'extension/package.json'))('playwright-core');
const pub = join(root, 'site/public');
const html = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/assets/site.css"><style>
body{width:1200px;height:630px;overflow:hidden;margin:0;background:radial-gradient(900px 520px at 80% 0,var(--tint-strong),transparent 70%),var(--bg)}
.og{display:grid;grid-template-columns:520px 1fr;gap:40px;padding:64px 0 0 64px;height:630px;box-sizing:border-box}
.og h1{font-size:62px;line-height:1.02;letter-spacing:-0.035em;margin-top:44px;white-space:nowrap}
.og h1 em{font-style:normal;color:var(--blue-ink);display:block}
.og .brand{font-size:28px}.og .brand img{width:42px;height:42px}
.og .url{margin-top:36px;font:500 22px var(--body);color:var(--soft)}
.og .stage{margin:48px 0 0;max-width:none;width:556px}
.og .window,.og .chip{animation:none}
.og .chip{position:absolute;z-index:2}
.og .window img{height:400px;object-fit:cover;object-position:0 0}
.og .chip-dark{left:-40px;top:402px}.og .chip-fail{left:196px;top:402px}
</style></head><body><div class="og"><div><span class="brand"><img src="/assets/icon.svg" alt="">Sirv Lens</span>
<h1>The page<br>just broke.<em>Send the replay<br>and test.</em></h1><p class="url">lens.sirv.studio · free browser extension</p></div>
<div class="stage"><span class="chip chip-dark">Click “Apply Discount”</span><span class="chip chip-fail">HTTP 500 · POST /cart</span>
<figure class="window"><div class="window-bar"><i></i><i></i><i></i><span>hydrogen.shop/products/the-oxygen</span></div><img src="/assets/hero-failure-phone.webp" alt=""></figure></div></div></body></html>`;
const types = { '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp' };
const server = createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (p === '/og') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(html); }
  const f = join(pub, p);
  if (!existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }); res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'light', reducedMotion: 'reduce' });
await page.goto(`http://127.0.0.1:${server.address().port}/og`, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: join(pub, 'assets/og.png') });
await browser.close(); server.close();
