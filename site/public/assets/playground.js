// A broken checkout that records the visitor's own steps, replays them and writes them as a Playwright test.
// Everything stays in this tab: no request, no storage. The failure is a real script error, not a made-up HTTP status.
const $ = (id) => document.getElementById(id);
const shop = $('shop');
const fixed = new URLSearchParams(location.search).has('fixed');
const CONFIRMED = 'Order confirmed';
const FAILED = 'Order failed. Please try again.';
const MAX_PAUSE = 2500;
const TAIL = 1200;

// The bug: nobody added a carrier for Express. /playground?fixed has one.
const carriers = { standard: { days: '3–5' }, ...(fixed && { express: { days: '1' } }) };
const createOrder = (delivery) => ({ delivery, days: carriers[delivery].days });

let steps, moves, origin, shot, cursor, time, frame, state;

/** Shows one state in the live shop or in its replay copy. */
function paint(root, { delivery, status }) {
  for (const radio of root.querySelectorAll('input')) radio.checked = radio.value === delivery;
  root.querySelector('[data-total]').textContent = delivery === 'express' ? '$30' : '$24';
  const line = root.querySelector('[data-status]');
  line.textContent = status;
  line.toggleAttribute('data-ok', status === CONFIRMED);
}

const format = (ms) => `${Math.floor(ms / 60000)}:${((Math.floor(ms / 100) / 10) % 60).toFixed(1).padStart(4, '0')}`;
const duration = () => steps.at(-1).t + TAIL;

/** Adds a step. A longer pause than MAX_PAUSE before it is cut out of the recording. */
function record(step) {
  let t = performance.now() - origin;
  const last = steps.at(-1)?.t ?? 0;
  const cut = Math.max(0, t - last - MAX_PAUSE);
  if (cut) {
    moves = moves.filter((move) => move.t <= last || move.t >= last + cut);
    for (const move of moves) if (move.t > last) move.t -= cut;
    origin += cut;
    t -= cut;
  }
  if (!steps.length) copyShop();
  const entry = { ...step, t, state: { ...state } };
  steps.push(entry);

  const button = document.createElement('button');
  button.type = 'button';
  const at = document.createElement('span');
  at.textContent = format(t);
  button.append(at, step.label);
  button.toggleAttribute('data-fail', Boolean(step.fail));
  button.onclick = () => { pause(); show(entry.t); };
  const item = document.createElement('li');
  item.append(button);
  $('log').append(item);
  $('log').scrollTop = $('log').scrollHeight;
  $('empty').hidden = true;
}

/** The replay is the shop's own markup at the size it had, hidden from assistive technology and from locators. */
function copyShop() {
  shot = shop.cloneNode(true);
  shot.removeAttribute('id');
  shot.inert = true;
  shot.ariaHidden = 'true';
  shot.querySelector('[data-status]').removeAttribute('role');
  for (const radio of shot.querySelectorAll('input')) radio.name = 'replay';
  shot.style.width = `${shop.offsetWidth}px`;
  cursor = document.createElement('i');
  cursor.className = 'replay-cursor';
  shot.append(cursor);
  $('replay').replaceChildren(shot);
}

function fit() {
  if (!shot || $('player').hidden) return;
  const scale = $('replay').clientWidth / shot.offsetWidth;
  shot.style.transform = `scale(${scale})`;
  $('replay').style.height = `${shot.offsetHeight * scale}px`;
}

/** Draws the recording at one moment. */
function show(t) {
  time = Math.min(t, duration());
  const now = steps.findLastIndex((step) => step.t <= time);
  paint(shot, steps[now]?.state ?? { delivery: 'standard', status: '' });
  const target = steps.findLast((step) => step.target && step.t <= time && time - step.t < 600)?.target;
  for (const el of shot.querySelectorAll('label, button')) el.toggleAttribute('data-hit', el.contains(shot.querySelector(target ?? '#none')));
  const move = moves.findLast((m) => m.t <= time);
  cursor.hidden = !move;
  if (move) {
    cursor.style.left = `${move.x * 100}%`;
    cursor.style.top = `${move.y * 100}%`;
  }
  $('seek').max = Math.ceil(duration());
  $('seek').value = time;
  $('seek').ariaValueText = `${format(time)} of ${format(duration())}`;
  $('clock').textContent = `${format(time)} / ${format(duration())}`;
  [...$('log').querySelectorAll('button')].forEach((button, i) => {
    if (i === now) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  });
}

function pause() {
  cancelAnimationFrame(frame);
  frame = 0;
  $('toggle').textContent = 'Play';
}

function play() {
  if (time >= duration()) show(0);
  $('toggle').textContent = 'Pause';
  let last = performance.now();
  const tick = (now) => {
    show(time + Math.max(0, now - last));
    last = now;
    if (time >= duration()) pause();
    else frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
}

/** The recorded actions as a test for this page. Every order gets the same expected result. */
function source() {
  const checks = $('assert').checked;
  const lines = [
    `import { test${checks ? ', expect' : ''} } from "@playwright/test";`,
    '',
    `test.use({ viewport: { width: ${innerWidth}, height: ${innerHeight} } });`,
    '',
    'test("Checkout confirms the order", async ({ page }) => {',
    `  await page.goto(${JSON.stringify(`${location.origin}/playground${fixed ? '?fixed' : ''}`)});`,
  ];
  for (const { role, name } of steps) {
    if (!role) continue;
    lines.push(`  await page.getByRole("${role}", { name: ${JSON.stringify(name)}, exact: true }).${role === 'radio' ? 'check' : 'click'}();`);
    if (role === 'button' && checks) lines.push(`  await expect(page.getByRole("status")).toHaveText("${CONFIRMED}");`);
  }
  lines.push('  await page.screenshot({ path: "checkout.png" });', '});', '');
  return lines.join('\n');
}

function writeTest() {
  $('copy').disabled = !steps.length;
  $('copy').textContent = 'Copy Playwright test';
  const orders = steps.filter((step) => step.outcome);
  const failed = orders.some((step) => step.outcome === FAILED);
  $('verdict').textContent = !orders.length ? 'Place an order to give the test something to check.'
    : !$('assert').checked ? 'Without the assertion, Playwright runs every step and reports a pass even when the order fails.'
    : failed ? 'This test fails because Express is broken. Change the address in it to /playground?fixed and it passes.'
    : 'This test passes, because every order you placed went through.';
  if (!steps.length) {
    $('spec').textContent = 'Your test is written here as you use the shop.';
    return;
  }
  $('spec').replaceChildren(...source().split(/("[^"]*"|\b(?:import|from|test|async|await|expect)\b|\b(?:true|\d+)\b)/).map((part) => {
    const kind = /^"/.test(part) ? 'str' : /^(true|\d+)$/.test(part) ? 'num' : /^(import|from|test|async|await|expect)$/.test(part) ? 'key' : '';
    if (!kind) return part;
    const span = document.createElement('span');
    span.className = kind;
    span.textContent = part;
    return span;
  }));
}

function reset() {
  pause();
  steps = [];
  moves = [];
  shot = null;
  time = 0;
  origin = performance.now();
  state = { delivery: 'standard', status: '' };
  paint(shop, state);
  $('log').replaceChildren();
  $('replay').replaceChildren();
  $('player').hidden = true;
  $('empty').hidden = false;
  $('badge').textContent = 'Ready';
  $('badge').removeAttribute('data-kind');
  $('hint').textContent = fixed ? 'Both delivery options work here.' : 'Standard works. Express has a bug. Try either one.';
  writeTest();
}

for (const type of ['pointermove', 'pointerdown']) {
  shop.addEventListener(type, (event) => {
    const t = performance.now() - origin;
    if (type === 'pointermove' && (event.pointerType === 'touch' || t - (moves.at(-1)?.t ?? -99) < 30)) return;
    const box = shop.getBoundingClientRect();
    moves.push({ t, x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height });
  });
}

shop.addEventListener('change', ({ target }) => {
  pause();
  state = { delivery: target.value, status: '' };
  paint(shop, state);
  const name = target.closest('label').textContent.trim().replace(/\s+/g, ' ');
  record({ label: `Selected “${name}”`, role: 'radio', name, target: `[value="${target.value}"]` });
  $('badge').textContent = 'Recording';
  $('badge').dataset.kind = 'live';
  if (!$('player').hidden) show(duration());
  writeTest();
});

shop.querySelector('[data-order]').addEventListener('click', () => {
  pause();
  const from = steps.length;
  state.status = '';
  record({ label: 'Clicked “Place order”', role: 'button', name: 'Place order', target: '[data-order]' });
  try {
    createOrder(state.delivery);
    state.status = CONFIRMED;
  } catch (error) {
    console.error(error);
    record({ label: String(error), fail: true });
    state.status = FAILED;
  }
  const ok = state.status === CONFIRMED;
  paint(shop, state);
  record({ label: `Page showed “${state.status}”`, fail: !ok, outcome: state.status });
  $('badge').textContent = ok ? 'Order confirmed' : 'Bug captured';
  $('badge').dataset.kind = ok ? 'ok' : 'fail';
  $('hint').textContent = ok
    ? (fixed || state.delivery === 'express' ? 'The order went through. ' : 'Standard went through. Now choose Express and order again. ')
    : 'Express failed. Your replay and test are ready. ';
  const link = document.createElement('a');
  link.href = '#session';
  link.textContent = 'Watch the replay';
  $('hint').append(link);
  $('player').hidden = false;
  fit();
  writeTest();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) show(duration());
  else {
    // A second order plays from just before its own steps, not from the start.
    show(from ? Math.max(0, steps[from].t - MAX_PAUSE) : 0);
    play();
  }
});

$('toggle').onclick = () => (frame ? pause() : play());
$('seek').oninput = () => { pause(); show(Number($('seek').value)); };
$('assert').onchange = writeTest;
$('reset').onclick = reset;
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(source());
    $('copy').textContent = 'Copied';
  } catch {
    getSelection().selectAllChildren($('spec'));
    $('copy').textContent = 'Selected. Press Ctrl or ⌘ + C';
  }
};
new ResizeObserver(fit).observe($('replay'));
$('fixed').hidden = !fixed;
reset();
