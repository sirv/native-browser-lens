// A share link: the review is packed and encrypted in the browser, and the key stays in the part of
// the link after the #, which a browser never sends. The server keeps bytes it cannot read. The
// extension seals; the viewer page on the website opens. Both use only what a browser has built in.

/** The first byte of a sealed review: how the rest is packed. */
const FORMAT = 1;
const IV_BYTES = 12;

const toBase64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const through = async (bytes: BufferSource, stream: GenericTransformStream) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

const aesKey = (raw: BufferSource, use: KeyUsage) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [use]);

/** Packs (gzip) and encrypts (AES-256-GCM) a value. `key` goes after the # of the link. */
export async function seal(value: unknown): Promise<{ blob: Uint8Array<ArrayBuffer>; key: string }> {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const packed = await through(new TextEncoder().encode(JSON.stringify(value)), new CompressionStream('gzip'));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(raw, 'encrypt'), packed));
  const blob = new Uint8Array(1 + IV_BYTES + sealed.byteLength);
  blob[0] = FORMAT;
  blob.set(iv, 1);
  blob.set(sealed, 1 + IV_BYTES);
  return { blob, key: toBase64Url(raw) };
}

/** Opens what `seal` made. Throws when the key is not this review's, or the bytes changed. */
export async function unseal<T>(blob: Uint8Array<ArrayBuffer>, key: string): Promise<T> {
  if (blob[0] !== FORMAT) throw new Error('This link was made by a newer Sirv Lens.');
  const packed = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: blob.subarray(1, 1 + IV_BYTES) },
    await aesKey(fromBase64Url(key), 'decrypt'),
    blob.subarray(1 + IV_BYTES),
  );
  return JSON.parse(new TextDecoder().decode(await through(packed, new DecompressionStream('gzip')))) as T;
}

/** The most characters of one Playwright script in a link: far above any recorded flow. */
export const MAX_SCRIPT_CHARS = 512 * 1024;
export const scriptName = (n: number) => `capture-${n}.spec.ts`;

/**
 * Code with every character that a reader cannot see written as its \u escape. Without this, a page
 * could hide or reorder code with zero-width and direction characters. In a string literal the
 * escape is the same character, so the script does the same thing.
 */
export const visibleCode = (code: string) =>
  code.replace(/(?![\n\t])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu, (hidden) =>
    hidden.replace(/[^]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`),
  );

/** The script of capture `n` as text to read; null when the sender did not include one. Anybody can make a link: its content is not trusted. */
export function sharedScript(files: SharedReview['files'], n: number): string | null {
  const file = files[scriptName(n)];
  if (file?.encoding !== 'utf8' || typeof file.body !== 'string' || !file.body || file.body.length > MAX_SCRIPT_CHARS) return null;
  return visibleCode(file.body);
}

/** What a share link holds: the reviewed report and the files a viewer shows. */
export interface SharedReview {
  v: 1;
  review: import('@/protocol/Review').Review;
  files: Record<string, { contentType: string; encoding: 'utf8' | 'base64'; body: string }>;
  /** Copies of the pictures and fonts of the recorded pages, by address (base64): the replay asks the site for nothing. */
  assets?: Record<string, { contentType: string; body: string }>;
  /** The person's voice (WAV, base64), silent where the person cut the recording. */
  voice?: { startedAt: number; durationMs: number; body: string }[];
}
