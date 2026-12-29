// A deliberately broken shop for the Sirv Lens example. No payments, accounts or external requests.
import { createServer } from 'node:http';

const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Delivery · Journal Shop</title>
<link rel="icon" href="data:,">
<style>
* { box-sizing:border-box }
body { margin:0; min-height:100vh; display:grid; place-items:center; background:#f0ede4; color:#17392f; font:20px/1.4 system-ui,sans-serif }
main { width:min(560px,94%); padding:32px 38px; background:#fffefa; border-radius:16px; box-shadow:0 8px 32px #3926050d }
h1 { margin:0; font:normal 40px Georgia,serif; letter-spacing:-1px }
header, label, .total { display:flex; align-items:center; gap:12px }
header { padding-bottom:20px; border-bottom:1px solid #dcded8 }
header i { display:block; width:48px; height:62px; background:linear-gradient(90deg,#c55a25 12%,#f18244 12%); border-radius:2px 5px 5px 2px; transform:rotate(-8deg); margin-right:8px; box-shadow:inset 0 -4px #9f471f }
header span, small { font-size:16px; color:#52625a }
h2 { font-size:18px; margin:24px 0 12px }
label { padding:13px; border-radius:9px; border:2px solid #dcded8; cursor:pointer; margin:10px 0 }
label:has(:checked) { border-color:#1c654c; background:#eef7f1 }
input { accent-color:#176147; width:20px; height:20px; margin:0 }
b { margin-left:auto; font-weight:600 }
.total { margin:18px 0; font-weight:600 }
button { border:none; width:100%; padding:14px; background:#174932; color:white; font:600 20px system-ui; border-radius:9px; cursor:pointer }
button:hover { background:#216945 }
p { margin:15px 0 0; color:#a12c15; font-size:18px; text-align:center; min-height:26px; font-weight:600 }
</style></head><body><main>
<header><i></i><div><h1>Field journal</h1><span>Burnt orange · 160 pages</span></div><b>$24</b></header>
<h2>Choose delivery</h2>
<label><input type="radio" name="shipping" checked>Standard <small>3–5 days</small> <b>Free</b></label>
<label><input type="radio" name="shipping" id="express">Express <small>Tomorrow</small> <b>$6</b></label>
<div class="total">Total <b id="total">$24</b></div>
<button>Place order</button>
<p role="status"></p>
<script>
const express = document.querySelector('#express');
const statusLine = document.querySelector('p');
document.onchange = () => {
  document.querySelector('#total').textContent = express.checked ? '$30' : '$24';
  statusLine.textContent = '';
};
document.querySelector('button').onclick = async () => {
  const response = await fetch(express.checked ? '/orders/express' : '/orders/standard', {method: 'POST'});
  statusLine.textContent = response.ok ? 'Order confirmed' : 'Order failed. Please try again.';
};
</script></main></body></html>`;

createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(page);
  }
  if (req.method === 'POST' && ['/orders/express', '/orders/standard'].includes(req.url)) {
    const broken = req.url === '/orders/express' && !process.argv.includes('--fixed');
    res.writeHead(broken ? 500 : 201);
    return res.end();
  }
  res.writeHead(404).end();
}).listen(4178, '127.0.0.1', () => console.log('Demo checkout at http://127.0.0.1:4178/'));
