// The page behind a share link (lens.sirv.studio/s/<id>#<key>). It reads the encrypted review by its
// id, opens it with the key from the part of the address after the #, and shows it. Everything a
// recording holds is a website's text: it enters this page as text only, never as markup.
import rrwebPlayer from 'rrweb-player';
import 'rrweb-player/dist/style.css';
import { clock, describeStep } from '@/entrypoints/review/reviewHelpers';
import type { Action } from '@/protocol/Action';
import { type LocalAsset, offlineEvents } from '@/replay-offline';
import { scriptName, type SharedReview, sharedScript, unseal } from '@/share';
import './viewer.css';

/** The parts of capture-N.lens.json (engine/repro.ts) that this page shows. Times are from Record. */
interface LensCapture {
  capture: { startedAt: string; page: { url: string; title: string } };
  findings: { items: { text: string; kind: string }[] };
  notes: string;
  steps: ({ atMs: number } & Pick<Action, 'kind' | 'value' | 'target' | 'masked' | 'url'>)[];
  network: { atMs: number; method: string; url: string; status: number | null; failure?: string }[];
  console: { atMs: number; level: string; text: string }[];
  shots: { atMs: number; file: string }[];
}

interface Row {
  atMs: number;
  kind: 'say' | 'step' | 'fail';
  text: string;
}

function h<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

/** The host and path of an address, as text to read: never a link, the address is a website's. */
function place(address: string, withHost = true): string {
  try {
    const url = new URL(address);
    return (withHost ? url.host : '') + (url.pathname === '/' && withHost ? '' : url.pathname);
  } catch {
    return address;
  }
}

function rowsOf(lens: LensCapture): Row[] {
  const rows: Row[] = [];
  for (const step of lens.steps) {
    // 'say' is the person's voice; every other step is a recorded action.
    if ((step.kind as string) === 'say') rows.push({ atMs: step.atMs, kind: 'say', text: `“${step.value ?? ''}”` });
    else rows.push({ atMs: step.atMs, kind: 'step', text: describeStep({ ...step, timestamp: 0 } as Action, false) });
  }
  for (const request of lens.network) {
    if (!request.failure && (request.status ?? 0) < 400) continue;
    const what = request.failure ? `Failed (${request.failure})` : `HTTP ${request.status}`;
    rows.push({ atMs: request.atMs, kind: 'fail', text: `${what} · ${request.method} ${place(request.url, false)}` });
  }
  for (const entry of lens.console) if (entry.level === 'error') rows.push({ atMs: entry.atMs, kind: 'fail', text: entry.text });
  return rows.sort((a, b) => a.atMs - b.atMs);
}

/** A blob: address of a file that came base64 in the link: a picture, a font or the voice. */
function picture(file: { contentType: string; body: string }): string {
  const bytes = Uint8Array.from(atob(file.body), (c) => c.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: file.contentType }));
}

const SVG = 'http://www.w3.org/2000/svg';
const PLAY = 'M8 5.6v12.8a1 1 0 0 0 1.5.86l10.2-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z';
const PAUSE = 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z';
const FULL = 'M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4';

/** One of this page's own icons: a solid shape, or a line. */
function icon(d: string, solid: boolean): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', d);
  for (const [name, value] of Object.entries(solid ? { fill: 'currentColor' } : { fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round' })) {
    path.setAttribute(name, value);
  }
  svg.append(path);
  return svg;
}

interface Replay {
  /** The first and the last moment of the replay, in Unix milliseconds. */
  start: number;
  end: number;
  /** Goes to a moment, in Unix milliseconds, and plays from it unless `play` is false. */
  seek(at: number, play?: boolean): void;
  pause(): void;
  /** Plays or pauses. At the end, it plays again from Record. */
  toggle(): void;
  speed(times: number): void;
  /** Takes the size again: the window changed to or from full screen. */
  refit(): void;
}

/**
 * The replay in `stage`, at the moment `startedAt`. `local` gives the copies of the page's pictures
 * that came with the link. `onTick` gets the moment the replay shows (Unix milliseconds), whether
 * it plays, and how fast.
 */
function replay(
  stage: HTMLElement,
  recorded: unknown[],
  startedAt: number,
  local: LocalAsset,
  voiced: boolean,
  onTick: (at: number, playing: boolean, speed: number) => void,
): Replay {
  const events = offlineEvents(recorded, local) as { type: number; data: { width?: number; height?: number } }[];
  const size = events.find((e) => e.type === 4 && e.data.width && e.data.height)?.data;
  let aspect = size ? size.height! / size.width! : 9 / 16;
  // As wide as the column, but never so tall that the controls below it leave the first view: the
  // room is what the window has under the title. In full screen, the address bar of the window and
  // the controls take the rest.
  const fit = () => {
    const above = Math.min(stage.getBoundingClientRect().top + window.scrollY, window.innerHeight * 0.45);
    const room = document.fullscreenElement ? window.innerHeight - 112 : Math.max(260, window.innerHeight - above - 92);
    const height = Math.min(stage.clientWidth * aspect, room);
    return { width: Math.round(height / aspect), height: Math.round(height) };
  };
  const player = new rrwebPlayer({
    target: stage,
    props: {
      events: events as never,
      ...fit(),
      autoPlay: false,
      // This page has its own controls (controls(), below): the look of the Lens editor.
      showController: false,
      // The person can talk while the page is still: with a voice, a still part is not skipped.
      skipInactive: !voiced,
      // A paused frame shows where each CSS animation ends: rrweb stops them at their start.
      insertStyleRules: [
        'html.rrweb-paused *, html.rrweb-paused *::before, html.rrweb-paused *::after { animation-duration: 0s !important; animation-delay: 0s !important; }',
      ],
    },
  });
  // A Svelte 4 component: $set is there at run time; its types need Svelte.
  const resize = () => {
    (player as unknown as { $set: (props: { width: number; height: number }) => void }).$set(fit());
    player.triggerResize();
  };
  player.getReplayer().on('resize', (recordedSize) => {
    const { width, height } = recordedSize as { width: number; height: number };
    if (!width || !height) return;
    aspect = height / width;
    resize();
  });
  new ResizeObserver(resize).observe(stage);
  // The observer sees the width only: a window that gets lower must fit the replay again too.
  window.addEventListener('resize', resize);
  // The replay starts at the snapshot before the recording; the recording starts at Record.
  const { startTime: start, endTime: end, totalTime: total } = player.getMetaData();
  const first = Math.max(0, startedAt - start);
  let playing = false;
  let offset = first;
  const tick = () => onTick(start + offset, playing, player.getReplayer().config.speed);
  player.addEventListener('ui-update-player-state', (event) => {
    playing = (event as { payload: string }).payload === 'playing';
    tick();
  });
  player.addEventListener('ui-update-current-time', (event) => {
    offset = (event as { payload: number }).payload;
    tick();
  });
  player.goto(offset, false);
  return {
    start,
    end,
    seek: (at, play = true) => player.goto(Math.min(Math.max(0, at - start), total), play),
    pause: () => player.pause(),
    toggle: () => (!playing && offset >= total - 50 ? player.goto(first, true) : player.toggle()),
    speed: (times) => player.setSpeed(times),
    refit: resize,
  };
}

/**
 * The controls under a replay, as the Lens editor has them: play, the clock, a line with the steps
 * and the failed requests, the speed and full screen. Returns what shows a moment on them.
 */
function controls(frame: HTMLElement, shown: Replay, startedAt: number, rows: Row[], kept: { from: number; to: number }[]) {
  const total = Math.max(1, shown.end - startedAt);
  const part = (ms: number) => `${Math.min(100, Math.max(0, (ms / total) * 100))}%`;
  const play = h('button', 'share-play', icon(PLAY, true));
  play.type = 'button';
  play.setAttribute('aria-label', 'Play');
  const now = h('span', '', clock(0));
  const time = h('span', 'share-clock', now, h('span', '', ` / ${clock(total)}`));

  const track = h('div', 'share-track', h('span', 'share-track-line'));
  // The parts the person cut: the replay goes over them.
  let edge = startedAt;
  for (const range of [...kept, { from: shown.end, to: shown.end }]) {
    if (kept.length && range.from - edge > 200) {
      const cut = h('span', 'share-track-cut');
      cut.style.left = part(edge - startedAt);
      cut.style.width = part(range.from - edge);
      track.append(cut);
    }
    edge = Math.max(edge, range.to);
  }
  const played = h('span', 'share-track-played');
  track.append(played);
  for (const row of rows) {
    if (row.kind === 'say') continue;
    const mark = h('i');
    mark.dataset.kind = row.kind;
    mark.title = row.text;
    mark.style.left = part(row.atMs);
    track.append(mark);
  }
  const knob = h('span', 'share-knob');
  track.append(knob);
  track.tabIndex = 0;
  track.setAttribute('role', 'slider');
  track.setAttribute('aria-label', 'Position in the recording');
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', String(Math.round(total / 1000)));

  const speed = h('select', 'share-speed');
  speed.setAttribute('aria-label', 'Playback speed');
  for (const times of [1, 1.5, 2]) {
    const option = h('option', '', `${times}x`);
    option.value = String(times);
    speed.append(option);
  }
  speed.addEventListener('change', () => shown.speed(Number(speed.value)));

  const full = h('button', 'share-full', icon(FULL, false));
  full.type = 'button';
  full.setAttribute('aria-label', 'Full screen');
  full.title = 'Full screen';
  // A phone browser without full screen for a page element has no such button.
  full.hidden = !document.fullscreenEnabled;
  full.addEventListener('click', () => void (document.fullscreenElement ? document.exitFullscreen() : frame.requestFullscreen()));
  document.addEventListener('fullscreenchange', () => shown.refit());

  let at = startedAt;
  let playing = false;
  play.addEventListener('click', () => shown.toggle());
  const toPointer = (event: PointerEvent) => {
    const box = track.getBoundingClientRect();
    shown.seek(startedAt + Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * total, playing);
  };
  track.addEventListener('pointerdown', (event) => {
    track.setPointerCapture(event.pointerId);
    toPointer(event);
  });
  track.addEventListener('pointermove', (event) => {
    if (track.hasPointerCapture(event.pointerId)) toPointer(event);
  });
  track.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 5000 : 1000;
    const to = { ArrowLeft: at - step, ArrowRight: at + step, Home: startedAt, End: shown.end }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    shown.seek(Math.min(shown.end, Math.max(startedAt, to)), playing);
  });

  const bar = h('div', 'share-controls', play, time, track, speed, full);
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Replay controls');
  frame.append(bar);

  return (moment: number, isPlaying: boolean) => {
    at = moment;
    const ms = Math.min(total, Math.max(0, moment - startedAt));
    now.textContent = clock(ms);
    played.style.width = knob.style.left = part(ms);
    track.setAttribute('aria-valuenow', String(Math.round(ms / 1000)));
    track.setAttribute('aria-valuetext', `${clock(ms)} of ${clock(total)}`);
    if (isPlaying === playing) return;
    playing = isPlaying;
    play.replaceChildren(icon(playing ? PAUSE : PLAY, true));
    play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  };
}

/** The findings as one heading and a plain list. Only a finding that is not a defect has a label. */
function findingsBlock(findings: Map<string, string>): HTMLElement {
  const list = h('ul');
  for (const [text, kind] of findings) {
    const item = h('li', '', text);
    if (kind === 'praise' || kind === 'question') {
      const label = h('span', 'share-kind', kind === 'praise' ? 'Works well' : 'Question');
      label.dataset.kind = kind;
      item.prepend(label);
    }
    list.append(item);
  }
  const block = h('section', 'share-findings', h('h2', '', 'Findings'), list);
  block.setAttribute('aria-label', 'Findings');
  return block;
}

/** A Playwright script to read and copy. It is text from the sender: this page never runs it. */
function scriptBlock(script: string, title: string): HTMLElement {
  const status = h('span');
  status.setAttribute('role', 'status');
  const copy = h('button', 'btn btn-line', 'Copy script');
  copy.type = 'button';
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(script);
      status.textContent = 'Script copied.';
    } catch {
      status.textContent = 'Could not copy automatically. Select the code and copy it manually.';
    }
  });
  const code = h('pre', '', h('code', '', script));
  code.tabIndex = 0;
  code.setAttribute('role', 'region');
  code.setAttribute('aria-label', 'Exported Playwright test script');
  const block = h(
    'details',
    'share-shots share-script',
    h('summary', '', title),
    h('p', '', 'Generated from the recorded steps and saves a final screenshot. Add an assertion for the expected outcome to turn it into a regression check.'),
    h('p', '', h('strong', '', 'Read the script before you run it.'), ' It comes from the sender, and this page does not run or check it.'),
  );
  // The two comments that engine/repro.ts writes in place of a private value.
  if (/\/\/ (?:The person typed a private value here|Private selection on )/.test(script)) {
    block.append(h('p', '', 'Masked inputs were left blank for privacy. Fill in valid test values before running.'));
  }
  block.append(code, h('div', 'share-script-copy', copy, status));
  return block;
}

function show(shared: SharedReview) {
  const { review, files } = shared;
  const captures = review.items.map((item, index) => {
    const lensFile = files[`capture-${index + 1}.lens.json`];
    return { item, n: index + 1, lens: lensFile ? (JSON.parse(lensFile.body) as LensCapture) : null };
  });
  const first = captures[0];
  const meta = h('p', 'share-meta');
  if (first) meta.append(h('span', '', place(first.item.pageUrl)));
  meta.append(h('span', '', new Date(review.createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' })));
  if (shared.voice?.length) meta.append(h('span', '', 'With the recorded voice'));
  for (const tag of review.tags) meta.append(h('span', 'share-tag', tag));
  const head = h('header', 'share-head', h('h1', '', review.title), meta);
  const notes = (first?.lens ? first.lens.notes : review.notes).trim();
  if (notes) head.append(h('p', 'share-notes', notes));

  const findings = new Map<string, string>();
  for (const { item, lens } of captures) {
    for (const finding of lens?.findings.items ?? item.findings.map((text) => ({ text, kind: 'defect' }))) findings.set(finding.text, finding.kind);
  }
  // One recording: the findings sit beside its replay (below), so the replay is in the first view.
  // More recordings: the findings are of all of them, and stay under the title.
  const beside = captures.length === 1 && findings.size > 0;
  if (findings.size && !beside) head.append(findingsBlock(findings));

  const view = document.getElementById('view')!;
  view.replaceChildren(head);

  // The copies of the pages' pictures and fonts that came with the link, each made once.
  const copies = new Map<string, string>();
  const local: LocalAsset = (url, sheet) => {
    const asset = shared.assets?.[url];
    // A style sheet is only ever text, and a picture or a font is never a style sheet.
    if (!asset || Boolean(sheet) !== (asset.contentType === 'text/css')) return undefined;
    if (sheet) return new TextDecoder().decode(Uint8Array.from(atob(asset.body), (c) => c.charCodeAt(0)));
    if (!/^(?:image|font)\/|font/.test(asset.contentType)) return undefined;
    if (!copies.has(url)) copies.set(url, picture(asset));
    return copies.get(url);
  };
  // The voice plays on the replay's clock (below). In the page, so that a test can see it play.
  const voices = (shared.voice ?? []).map((note) => {
    const audio = h('audio');
    audio.src = picture({ contentType: 'audio/wav', body: note.body });
    audio.preload = 'auto';
    view.append(audio);
    return { ...note, audio };
  });

  for (const { item, n, lens } of captures) {
    const section = h('section', 'share-capture');
    section.setAttribute('aria-label', `Recording ${n}`);
    if (captures.length > 1) section.append(h('h2', '', `${n}. ${item.pageTitle || place(item.pageUrl)}`));

    const stage = h('div', 'share-stage');
    const bar = h('div', 'window-bar', h('i'), h('i'), h('i'), h('span', '', place(item.pageUrl)));
    bar.setAttribute('aria-hidden', 'true');
    const frame = h('div', 'share-window', bar, stage);
    section.append(frame);

    const rows = lens ? rowsOf(lens) : [];
    const buttons: HTMLElement[] = [];
    let shown: Replay | null = null;
    let paint: ((at: number, playing: boolean) => void) | null = null;
    const recording = files[`capture-${n}.rrweb.json`];
    const screenshot = files[`capture-${n}.png`];
    const startedAt = lens ? Date.parse(lens.capture.startedAt) : item.startedAt;
    // The stage is in the page before the replay starts: the replay takes its width from it.
    view.append(section);
    if (recording) {
      shown = replay(stage, JSON.parse(recording.body), startedAt, local, voices.length > 0, (at, playing, speed) => {
        paint?.(at, playing);
        const current = rows.findLastIndex((row) => row.atMs <= at - startedAt);
        buttons.forEach((button, index) => (index === current ? button.setAttribute('aria-current', 'step') : button.removeAttribute('aria-current')));
        // A part the person cut plays as if it were not there: the replay goes to the next kept part.
        if (playing && item.kept.length && !item.kept.some((range) => at >= range.from && at < range.to)) {
          const next = item.kept.find((range) => range.from > at);
          if (next) shown?.seek(next.from + 1);
          else shown?.pause();
          return;
        }
        for (const voice of voices) {
          const offset = (at - voice.startedAt) / 1000;
          if (playing && offset >= 0 && offset < voice.durationMs / 1000) {
            voice.audio.playbackRate = Math.min(speed, 8);
            if (Math.abs(voice.audio.currentTime - offset) > 0.3 * speed) voice.audio.currentTime = offset;
            if (voice.audio.paused) void voice.audio.play().catch(() => {});
          } else if (!voice.audio.paused) voice.audio.pause();
        }
      });
      paint = controls(frame, shown, startedAt, rows, item.kept);
      paint(startedAt, false);
    } else if (screenshot) {
      const image = h('img');
      image.src = picture(screenshot);
      image.alt = `Screenshot of ${item.pageTitle || place(item.pageUrl)}`;
      stage.append(image);
    }

    // Beside the replay on a wide window: the findings, then what happened. With neither, the
    // replay has the full width.
    const side = h('div', 'share-side');
    if (beside) side.append(findingsBlock(findings));
    if (rows.length) {
      const list = h('ol', 'share-timeline');
      list.setAttribute('aria-label', 'What happened, in order');
      for (const row of rows) {
        const time = h('time', '', clock(row.atMs));
        const button = shown ? h('button', 'share-row', time, h('span', '', row.text)) : h('div', 'share-row', time, h('span', '', row.text));
        button.dataset.kind = row.kind;
        if (shown) {
          (button as HTMLButtonElement).type = 'button';
          button.addEventListener('click', () => shown!.seek(startedAt + row.atMs));
        }
        buttons.push(button);
        list.append(h('li', '', button));
      }
      side.append(list);
    }
    if (side.childElementCount) {
      section.dataset.side = '';
      section.append(side);
    }

    const script = sharedScript(files, n);
    if (script) section.append(scriptBlock(script, captures.length > 1 ? `Playwright test · Recording ${n}` : 'Playwright test script'));

    const shots = (lens?.shots ?? []).filter((shot) => files[shot.file] && !(shot.file === `capture-${n}.png` && !recording));
    if (shots.length) {
      const grid = h('div', 'share-shots-grid');
      for (const shot of shots) {
        const image = h('img');
        image.src = picture(files[shot.file]!);
        image.alt = `The page at ${clock(shot.atMs)}`;
        image.loading = 'lazy';
        grid.append(h('figure', '', image, h('figcaption', '', clock(shot.atMs))));
      }
      section.append(h('details', 'share-shots', h('summary', '', `Screenshots (${shots.length})`), grid));
    }
  }
}

function state(title: string, text: string) {
  const block = h('div', 'share-state', h('h1', '', title), h('p', '', text));
  block.setAttribute('role', 'status');
  document.getElementById('view')!.replaceChildren(block);
}

async function open() {
  // Only the public example uses a static recording. Private links always need the sender's key.
  const example = document.getElementById('example-spec');
  if (example) {
    const response = await fetch('/assets/checkout.json');
    if (!response.ok) throw new Error('Could not load the checkout example. Reload the page to try again.');
    const shared: SharedReview = await response.json();
    example.textContent = shared.files[scriptName(1)]!.body;
    // The example page shows its script in a section of its own.
    delete shared.files[scriptName(1)];
    return show(shared);
  }
  const id = location.pathname.split('/').filter(Boolean).pop() ?? '';
  const key = location.hash.slice(1);
  if (!key) return state('This link is not complete', 'The part after the # is the key that opens the recording. Ask the sender for the full link.');
  const response = await fetch(`/api/share/${encodeURIComponent(id)}`).catch(() => null);
  if (response?.status === 404) return state('This link ended', 'A share link works for 30 days, or until the person who made it stops it. Ask the sender for a new one.');
  if (!response?.ok) return state('The recording did not load', 'Check your connection, then load the page again.');
  let shared: SharedReview;
  try {
    shared = await unseal<SharedReview>(new Uint8Array(await response.arrayBuffer()), key);
  } catch (error) {
    const newer = (error as Error).message.includes('newer');
    return state(newer ? 'This link needs a newer page' : 'The key does not open this recording', newer ? 'Load the page again. If that does not help, ask the sender for a new link.' : 'The part after the # is not the key of this recording. Ask the sender for the full link.');
  }
  // Private links have a generic title until the report opens. The public demo has its own title.
  document.title = `${shared.review.title} · Sirv Lens`;
  show(shared);
}

void open().catch((error: Error) => state('The recording did not open', error.message));
