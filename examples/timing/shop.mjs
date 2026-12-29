// Two deterministic timing bugs for local browser recordings. No persistent data.
import { createServer } from 'node:http';

const fixed = process.argv.includes('--fixed');
const style = `<meta charset="utf-8"><link rel="icon" href="data:,">
<style>
* { box-sizing:border-box }
body { margin:0; background:#f0ede4; color:#17392f; font:20px/1.5 system-ui,sans-serif; min-height:100vh; display:grid; place-items:center }
main { width:min(520px,94%); padding:36px; background:#fffefa; border-radius:18px; box-shadow:0 8px 32px #3926050d }
h1 { font:40px/1.15 Georgia,serif; margin:12px 0 30px }
small { color:#52625a; font-weight:600; letter-spacing:.06em }
button,input { padding:14px 18px; width:100%; font:inherit; border-radius:10px; border:2px solid #174932 }
button { background:#174932; color:white; font-weight:600; cursor:pointer }
button:disabled { opacity:.7 }
p { padding:15px 0; margin:12px 0; border-top:1px solid #dedad0 }
b { float:right }
output { display:block; min-height:85px; padding-top:25px; font-weight:600 }
</style>`;
const checkout = `<!doctype html><title>Checkout · Journal Shop</title>${style}
<main><small>JOURNAL SHOP</small><h1>Confirm your order</h1>
<p>Field journal <b>$24</b></p>
<button>Place order</button><output></output></main>
<script>
const button = document.querySelector('button');
const result = document.querySelector('output');
let orders = 0;
button.onclick = async () => {
  ${fixed ? 'button.disabled = true;' : ''}
  result.textContent = 'Saving…';
  await fetch('/orders', {method:'POST'});
  result.textContent = ++orders === 1 ? '1 order · $24' : orders + ' orders · $' + 24 * orders;
};
</script>`;
const search = `<!doctype html><title>Search · Journal Shop</title>${style}
<main><small>JOURNAL SHOP</small><h1>Find a journal</h1>
<label>Colour<input type="search" autocomplete="off"></label>
<output></output></main>
<script>
const input = document.querySelector('input');
const result = document.querySelector('output');
let latest = 0;
input.oninput = async () => {
  const request = ++latest;
  result.textContent = 'Looking…';
  const response = await fetch('/search?q=' + encodeURIComponent(input.value));
  const matches = await response.text();
  ${fixed ? 'if (latest !== request) return;' : ''}
  result.textContent = matches;
};
</script>`;

createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET' && ['/', '/find'].includes(url.pathname)) {
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'});
    return res.end(url.pathname === '/' ? checkout : search);
  }
  if (req.method === 'POST' && url.pathname === '/orders') {
    return setTimeout(() => res.writeHead(201).end(), 600);
  }
  if (url.pathname === '/search') {
    const q = url.searchParams.get('q')?.toLowerCase() || '';
    const names = ['Black', 'Blue'].filter(name => name.toLowerCase().startsWith(q));
    return setTimeout(() => res.end(names.join(' · ') || 'No matches'), q === 'bl' ? 1600 : 120);
  }
  res.writeHead(404).end();
}).listen(4179, '127.0.0.1', () => console.log('Journal Shop on http://127.0.0.1:4179/'));
