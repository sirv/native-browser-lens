import { describe, expect, it } from 'vitest';
import { MAX_SCRIPT_CHARS, seal, sharedScript, unseal } from './share';

describe('share link encryption', () => {
  const review = { title: 'The cart breaks', files: { 'capture-1.lens.json': 'x'.repeat(5000) } };

  it('a sealed review opens with its key and gives the same review back', async () => {
    const { blob, key } = await seal(review);
    expect(await unseal(blob, key)).toEqual(review);
  });

  it('the stored bytes do not show the review, and are smaller than its text', async () => {
    const { blob } = await seal(review);
    expect(new TextDecoder('latin1').decode(blob)).not.toContain('The cart breaks');
    expect(blob.byteLength).toBeLessThan(JSON.stringify(review).length);
  });

  it('another key, or changed bytes, does not open it', async () => {
    const { blob, key } = await seal(review);
    const other = await seal(review);
    await expect(unseal(blob, other.key)).rejects.toThrow();
    const changed = blob.slice();
    changed[changed.length - 1]! ^= 1;
    await expect(unseal(changed, key)).rejects.toThrow();
  });

  it('two links to the same review share no key and no bytes', async () => {
    const a = await seal(review);
    const b = await seal(review);
    expect(a.key).not.toBe(b.key);
    expect(Array.from(a.blob)).not.toEqual(Array.from(b.blob));
  });
});

describe('a Playwright script in a link', () => {
  const file = (body: unknown, encoding = 'utf8') => ({ 'capture-1.spec.ts': { contentType: 'text/typescript', encoding, body } }) as never;

  it('is text with its hidden characters written out', () => {
    expect(sharedScript(file('a();\n\tb("é 日本 👍");'), 1)).toBe('a();\n\tb("é 日本 👍");');
    expect(sharedScript(file('// ok\u2028evil()\u202e\u{e0041}'), 1)).toBe('// ok\\u2028evil()\\u202e\\udb40\\udc41');
  });

  it('is absent when the link has none, or has something else in its place', () => {
    expect(sharedScript({}, 1)).toBeNull();
    expect(sharedScript(file('a();'), 2)).toBeNull();
    for (const body of ['', null, { toString: 'x' }, 'x'.repeat(MAX_SCRIPT_CHARS + 1)]) expect(sharedScript(file(body), 1)).toBeNull();
    expect(sharedScript(file('YQ==', 'base64'), 1)).toBeNull();
  });
});
