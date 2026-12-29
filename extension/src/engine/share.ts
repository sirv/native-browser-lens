import type { Evidence } from '@/protocol/Evidence';
import type { TimeRange } from '@/protocol/TimeRange';
import { absoluteCss, cssAssets, replayAssets } from '@/replay-offline';
import { MAX_SCRIPT_CHARS, scriptName, seal, type SharedReview } from '@/share';
import { getBlob, getBlobJson, getSetting, getStoredReview, setSetting } from './db';
import { bytesToBase64 } from './helpers';
import { getRemoteMcpConfig, reviewFiles } from './mcp-sync';
import { buildPlaywrightSpec } from './repro';

/** A share link of one review, as this browser keeps it: the key is in `url`, after the #. */
export interface ShareLink {
  id: string;
  url: string;
  deleteToken: string;
  expiresAt: number;
  /** The person included the Playwright scripts. Links from before this choice have none. */
  scripts?: boolean;
}

/** What a viewer shows: the replay, the record of steps and requests, and the pictures. */
const SHARED = /\.(?:rrweb\.json|lens\.json|png|webp)$/;
/** The server's limit (site/worker/index.ts). */
const MAX_BYTES = 20 * 1024 * 1024;
const settingOf = (reviewId: number) => `share:${reviewId}`;

/** The link of a review that is shared now; null when it never was, was stopped, or ended. */
export async function getShareLink(reviewId: number): Promise<ShareLink | null> {
  const link = await getSetting<ShareLink | null>(settingOf(reviewId), null);
  return link && link.expiresAt > Date.now() ? link : null;
}

/** One picture or font, and all of them, at most: the rest of the 20 MiB is for the replay and the voice. */
const ASSET_BYTES = 3 * 1024 * 1024;
const ASSETS_BYTES = 10 * 1024 * 1024;

/**
 * Copies of what the recorded pages showed and the recording has only the address of: pictures,
 * fonts, and the style sheets of other sites (a page cannot read those, so the recording has no
 * text of them). Lens reads them again here, in the person's browser: with the person's sign-in
 * for the recorded site itself, without it for every other site.
 */
async function pageAssets(files: SharedReview['files'], pages: Set<string>): Promise<NonNullable<SharedReview['assets']>> {
  const pictures = new Set<string>();
  const sheets = new Set<string>();
  for (const [name, file] of Object.entries(files)) {
    if (!name.endsWith('.rrweb.json')) continue;
    const found = replayAssets(JSON.parse(file.body));
    found.files.forEach((url) => pictures.add(url));
    found.sheets.forEach((url) => sheets.add(url));
  }
  const assets: NonNullable<SharedReview['assets']> = {};
  let left = ASSETS_BYTES;
  const read = async (url: string, sheet: boolean) => {
    try {
      const res = await fetch(url, { credentials: pages.has(new URL(url).origin) ? 'include' : 'omit', signal: AbortSignal.timeout(10_000) });
      const contentType = (res.headers.get('Content-Type') ?? '').split(';')[0]!.trim().toLowerCase();
      if (!res.ok || !(sheet ? contentType === 'text/css' : /^(?:image|font)\/|font/.test(contentType))) return;
      let bytes = new Uint8Array(await res.arrayBuffer());
      if (sheet) {
        // The sheet's own addresses count from where it was: full addresses, and copies of those too.
        const css = absoluteCss(new TextDecoder().decode(bytes), res.url || url);
        cssAssets(css).forEach((named) => pictures.add(named));
        bytes = new TextEncoder().encode(css);
      }
      if (bytes.byteLength > ASSET_BYTES || bytes.byteLength > left) return;
      left -= bytes.byteLength;
      assets[url] = { contentType, body: bytesToBase64(bytes) };
    } catch {
      // What does not load is left out: the replay shows an empty box, or no style, in its place.
    }
  };
  // ponytail: eight at a time, first come first kept, no resizing, and an @import inside a sheet
  // is not followed; resize large pictures if links get too big.
  const all = async (urls: Set<string>, sheet: boolean) => {
    const queue = [...urls];
    const worker = async () => {
      for (let url = queue.shift(); url; url = queue.shift()) await read(url, sheet);
    };
    await Promise.all(Array.from({ length: 8 }, worker));
  };
  // The sheets first: they name more pictures and fonts.
  await all(sheets, true);
  await all(pictures, false);
  return assets;
}

/**
 * A voice recording (WAV with 16-bit PCM, as voice.ts writes it) with silence outside `kept`: what
 * the person cut from the recording must not be heard. Null for another format, which cannot be
 * cut here, and when nothing of the voice is kept.
 */
export function keptVoice(wav: Uint8Array<ArrayBuffer>, startedAt: number, kept: TimeRange[]): Uint8Array<ArrayBuffer> | null {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const tag = (at: number) => String.fromCharCode(...wav.subarray(at, at + 4));
  if (wav.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || tag(12) !== 'fmt ' || view.getUint16(20, true) !== 1 || tag(36) !== 'data') return null;
  const bytesPerMs = view.getUint32(28, true) / 1000;
  const frame = view.getUint16(32, true);
  const offset = (at: number) => 44 + Math.round(((at - startedAt) * bytesPerMs) / frame) * frame;
  const out = wav.slice();
  out.fill(0, 44);
  let heard = false;
  for (const range of kept) {
    const from = Math.max(44, offset(range.from));
    const to = Math.min(wav.byteLength, offset(range.to));
    if (to <= from) continue;
    out.set(wav.subarray(from, to), from);
    heard = true;
  }
  return heard ? out : null;
}

/**
 * The Playwright script of each capture, by file name, for the person to read before sharing. It
 * comes from the frozen evidence of the review: without what the person cut or masked. No HAR goes
 * with a link, so the scripts do not name one.
 */
export async function reviewScripts(reviewId: number): Promise<Record<string, string>> {
  const review = await getStoredReview(reviewId);
  const scripts: Record<string, string> = {};
  for (const [index, item] of review.items.entries()) {
    const n = index + 1;
    const script = buildPlaywrightSpec(await getBlobJson<Evidence>(item.evidence), n, review.title, item.pageUrl);
    if (script.length > MAX_SCRIPT_CHARS) throw new Error(`The Playwright script of recording ${n} is too large for a share link. Save the evidence ZIP instead.`);
    scripts[scriptName(n)] = script;
  }
  return scripts;
}

/**
 * Makes a link that opens this review in any browser for 30 days. The review is encrypted here;
 * the server gets bytes it cannot read. A review that is shared already keeps its link.
 * `withVoice`: the sound of the person's voice goes too. The review page shows that a review has a
 * voice from `review.voice`, and asks the person on that ground, so the sound is only ever of the
 * notes in `review.voice`.
 * `scripts`: the texts from `reviewScripts` that the person read and included. They go as they are,
 * and are not made again here: the link holds what the person saw.
 */
export async function shareReview(reviewId: number, withVoice = true, scripts: Record<string, string> = {}): Promise<ShareLink> {
  const shared = await getShareLink(reviewId);
  if (shared) return shared;
  const { mp4Voice, ...review } = await getStoredReview(reviewId);
  const files = await reviewFiles(review, (name) => SHARED.test(name));
  for (const [name, body] of Object.entries(scripts)) files[name] = { contentType: 'text/typescript; charset=utf-8', encoding: 'utf8', body };
  // What the review keeps of the voice (export.ts): the kept parts of each recording, or all of a
  // recording without cuts.
  const kept = review.items
    .filter((item) => item.kind === 'session' && item.recording)
    .flatMap((item) => (item.kept.length ? item.kept : [{ from: item.startedAt, to: item.capturedAt }]));
  const voice: NonNullable<SharedReview['voice']> = [];
  for (const note of withVoice ? (mp4Voice ?? []) : []) {
    if (!review.voice.some((spoken) => spoken.startedAt === note.startedAt)) continue;
    const audio = await getBlob(note.audio.sha256);
    const wav = audio && keptVoice(audio.bytes, note.startedAt, kept);
    if (wav) voice.push({ startedAt: note.startedAt, durationMs: note.durationMs, body: bytesToBase64(wav) });
  }
  const pages = new Set(review.items.map((item) => URL.parse(item.pageUrl)?.origin ?? ''));
  const whole: SharedReview = { v: 1, review, files, voice, assets: await pageAssets(files, pages) };
  let { blob, key } = await seal(whole);
  // Too large with the pictures of the pages: the replay goes without them, with empty boxes.
  if (blob.byteLength > MAX_BYTES) ({ blob, key } = await seal({ ...whole, assets: {} } satisfies SharedReview));
  if (blob.byteLength > MAX_BYTES) {
    throw new Error(`This review is too large for a share link (${Math.ceil(blob.byteLength / 1024 / 1024)} MiB of 20). Save the evidence ZIP instead.`);
  }
  const { endpoint } = await getRemoteMcpConfig();
  const res = await fetch(`${endpoint}/api/share`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: blob });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `The share link was not made (HTTP ${res.status}).`);
  const made = (await res.json()) as { id: string; deleteToken: string; expiresAt: number };
  const link: ShareLink = {
    id: made.id,
    url: `${endpoint}/s/${made.id}#${key}`,
    deleteToken: made.deleteToken,
    expiresAt: made.expiresAt,
    ...(Object.keys(scripts).length ? { scripts: true } : {}),
  };
  await setSetting(settingOf(reviewId), link);
  return link;
}

/** Ends the link: the server deletes the bytes, and the link opens nothing any more. */
export async function stopSharing(reviewId: number): Promise<void> {
  const link = await getSetting<ShareLink | null>(settingOf(reviewId), null);
  if (!link) return;
  // The server that holds this link, not the one in Settings now: the person can change that one
  // after sharing, and another server's "not found" must not count as deleted.
  const res = await fetch(`${new URL(link.url).origin}/api/share/${link.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${link.deleteToken}` } });
  // Gone already (the 30 days passed) is as good as deleted.
  if (!res.ok && res.status !== 404) throw new Error(`The link is still on: the server did not delete it (HTTP ${res.status}).`);
  await setSetting(settingOf(reviewId), null);
}
