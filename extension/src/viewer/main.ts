// The page behind a share link (lens.sirv.studio/s/<id>#<key>). It reads the encrypted review by its
// id, opens it with the key from the part of the address after the #, and shows it. Everything a
// recording holds is a website's text: it enters this page as text only, never as markup.
import rrwebPlayer from 'rrweb-player';
import 'rrweb-player/dist/style.css';
import { clock, describeStep } from '@/entrypoints/review/reviewHelpers';
import type { Action } from '@/protocol/Action';
import { type LocalAsset, offlineEvents } from '@/replay-offline';
import { type SharedReview, unseal } from '@/share';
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

interface Replay {
  /** Plays from a moment, in Unix milliseconds. */
  seek(at: number): void;
  pause(): void;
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
  // As wide as the column, but never taller than the window allows with the controls below it.
  const fit = () => {
    const height = Math.min(stage.clientWidth * aspect, Math.max(260, window.innerHeight - 230));
    return { width: Math.round(height / aspect), height: Math.round(height) };
  };
  const player = new rrwebPlayer({
    target: stage,
    props: {
      events: events as never,
      ...fit(),
      autoPlay: false,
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
  // The replay starts at the snapshot before the recording; the recording starts at Record.
  const start = player.getMetaData().startTime;
  let playing = false;
  let offset = Math.max(0, startedAt - start);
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
  return { seek: (at) => player.goto(Math.max(0, at - start), true), pause: () => player.pause() };
}

function show(shared: SharedReview) {
  const { review, files } = shared;
  const captures = review.items.map((item, index) => {
    const lensFile = files[`capture-${index + 1}.lens.json`];
    return { item, n: index + 1, lens: lensFile ? (JSON.parse(lensFile.body) as LensCapture) : null };
  });
  document.title = `${review.title} · Sirv Lens`;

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
  if (findings.size) {
    const list = h('ul', 'share-findings');
    list.setAttribute('aria-label', 'Findings');
    for (const [text, kind] of findings) {
      const label = h('span', 'share-kind', kind === 'praise' ? 'Works well' : kind === 'question' ? 'Question' : 'Defect');
      label.dataset.kind = kind;
      list.append(h('li', '', label, h('span', '', text)));
    }
    head.append(list);
  }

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
    section.append(h('div', 'share-window', bar, stage));

    const rows = lens ? rowsOf(lens) : [];
    const buttons: HTMLElement[] = [];
    let shown: Replay | null = null;
    const recording = files[`capture-${n}.rrweb.json`];
    const screenshot = files[`capture-${n}.png`];
    const startedAt = lens ? Date.parse(lens.capture.startedAt) : item.startedAt;
    // The stage is in the page before the replay starts: the replay takes its width from it.
    view.append(section);
    if (recording) {
      shown = replay(stage, JSON.parse(recording.body), startedAt, local, voices.length > 0, (at, playing, speed) => {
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
    } else if (screenshot) {
      const image = h('img');
      image.src = picture(screenshot);
      image.alt = `Screenshot of ${item.pageTitle || place(item.pageUrl)}`;
      stage.append(image);
    }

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
      section.append(list);
    }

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
  show(shared);
}

void open().catch((error: Error) => state('The recording did not open', error.message));
