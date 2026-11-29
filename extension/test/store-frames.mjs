// Puts the store-shots.mjs output in 1280x800 store images: node test/store-frames.mjs <folder>.
// Writes site/store/1-record.png to 5-private.png in the look of lens.sirv.studio.
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = resolve(process.argv[2] ?? 'store-shots');
const root = resolve(import.meta.dirname, '../..');
const store = join(root, 'site', 'store');
const f = (name) => pathToFileURL(join(dir, name)).href;
const font = pathToFileURL(join(root, 'site/public/assets/libre-franklin-latin-wght.woff2')).href;
const img = (name, width) => `<img src="${f(name)}" width="${width}">`;
// Each window is whole in the image: a shot taller than 624 px is cut there, with a fade when
// the page goes on below (the settings).
const shots = [
  ['1-record', 'Record a bug with your voice', 'Use the site and say what is wrong.', 'hydrogen.shop', img('step-2-site.png', 855) + img('step-2-panel.png', 313)],
  ['2-replay', 'Replay it with your words', 'Your voice, your steps and the network errors on one timeline.', 'Sirv Lens · Recording', img('replay.png', 1124)],
  ['3-draft', 'A draft report from your recording', 'Your own AI model writes the title and findings. You check them.', 'Sirv Lens · Review', img('review-draft.png', 1092)],
  ['4-file', 'File a task that an agent can reproduce', 'Linear, GitHub Issues, Jira, Basecamp, or an evidence ZIP.', 'Sirv Lens · Review', img('review.png', 1092)],
  ['5-private', 'Private by default', 'Recordings and your voice stay in your browser.', 'Sirv Lens · Settings', img('settings.png', 1092), 'fade'],
];
const page = (title, sub, url, body, fade = '') => `<!doctype html><html><head><style>
@font-face{font-family:'Libre Franklin';src:url('${font}');font-weight:100 900}
*{box-sizing:border-box}
body{margin:0;width:1280px;height:800px;overflow:hidden;padding:36px 56px 0;background:oklch(0.985 0.004 258);color:oklch(0.2 0.03 262);font-family:'Libre Franklin',system-ui,sans-serif}
header{display:flex;align-items:baseline;gap:18px;height:48px;margin-bottom:20px;white-space:nowrap}
h1{margin:0;font-size:36px;font-weight:800;letter-spacing:-0.02em}
p{margin:0;font-size:19px;color:oklch(0.42 0.03 262)}
.win{width:fit-content;margin:0 auto;border:1px solid oklch(0.72 0.02 258);border-radius:8px;overflow:hidden;background:#fff;box-shadow:0 18px 40px -24px oklch(0.2 0.03 262 / 0.35)}
.bar{display:flex;align-items:center;gap:7px;height:34px;padding:0 13px;border-bottom:1px solid oklch(0.86 0.012 258);font-size:13px}
.bar i{width:10px;height:10px;border-radius:50%;background:oklch(0.86 0.012 258)}
.bar span{margin-left:12px;color:oklch(0.42 0.03 262)}
.body{position:relative;display:flex;max-height:624px;overflow:hidden}.body img{display:block;height:auto}.body img+img{border-left:1px solid oklch(0.86 0.012 258)}
.fade::after{content:'';position:absolute;inset:auto 0 0;height:90px;background:linear-gradient(transparent,#fff)}
</style></head><body><header><h1>${title}</h1><p>${sub}</p></header>
<div class="win"><div class="bar"><i></i><i></i><i></i><span>${url}</span></div><div class="body ${fade}">${body}</div></div></body></html>`;

const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
const tab = await browser.newPage({ viewport: { width: 1280, height: 800 } });
for (const [name, ...parts] of shots) {
  writeFileSync(join(dir, 'frame.html'), page(...parts));
  await tab.goto(pathToFileURL(join(dir, 'frame.html')).href);
  await tab.waitForLoadState('networkidle');
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path: join(store, `${name}.png`) });
}
await browser.close();
console.log(`store images in ${store}`);
