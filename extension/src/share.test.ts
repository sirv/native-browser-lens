import { describe, expect, it } from 'vitest';
import { seal, unseal } from './share';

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
