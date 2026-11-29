import { seal, type SharedReview } from '@/share';
import { getReview, getSetting, setSetting } from './db';
import { getRemoteMcpConfig, reviewFiles } from './mcp-sync';

/** A share link of one review, as this browser keeps it: the key is in `url`, after the #. */
export interface ShareLink {
  id: string;
  url: string;
  deleteToken: string;
  expiresAt: number;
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

/**
 * Makes a link that opens this review in any browser for 30 days. The review is encrypted here;
 * the server gets bytes it cannot read. A review that is shared already keeps its link.
 */
export async function shareReview(reviewId: number): Promise<ShareLink> {
  const shared = await getShareLink(reviewId);
  if (shared) return shared;
  const review = await getReview(reviewId);
  const { blob, key } = await seal({ v: 1, review, files: await reviewFiles(review, (name) => SHARED.test(name)) } satisfies SharedReview);
  if (blob.byteLength > MAX_BYTES) {
    throw new Error(`This review is too large for a share link (${Math.ceil(blob.byteLength / 1024 / 1024)} MiB of 20). Save the evidence ZIP instead.`);
  }
  const { endpoint } = await getRemoteMcpConfig();
  const res = await fetch(`${endpoint}/api/share`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: blob });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `The share link was not made (HTTP ${res.status}).`);
  const made = (await res.json()) as { id: string; deleteToken: string; expiresAt: number };
  const link: ShareLink = { id: made.id, url: `${endpoint}/s/${made.id}#${key}`, deleteToken: made.deleteToken, expiresAt: made.expiresAt };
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
