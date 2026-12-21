import { describe, expect, it } from 'vitest';
import { parseSetupLink, receiverFor } from './Activate';

const A = 'a'.repeat(43);
const K = 'Kk_-0123456789'.padEnd(43, 'z');

describe('setup link', () => {
  it('gives the same receiver for the same link, on any browser', async () => {
    const r = await receiverFor(K);
    expect(r).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(await receiverFor(K)).toBe(r);
    expect(await receiverFor(K.replace(/z$/, 'y'))).not.toBe(r);
    expect(r).not.toContain(K.slice(0, 8)); // the key itself is never sent
  });

  it('finds the invite and key in pasted text, and refuses a cut-off link', () => {
    expect(parseSetupLink(`Here you go: https://x.github.io/01-book-app/#/activate/${A}/${K} enjoy`)).toEqual({ invite: A, key: K });
    expect(parseSetupLink(`https://x.github.io/01-book-app/#/activate/${A}/${K.slice(0, 40)}`)).toBeNull();
    expect(parseSetupLink(`https://x.github.io/01-book-app/#/activate/${A}/${K}extra`)).toBeNull();
    expect(parseSetupLink('hello')).toBeNull();
  });
});
