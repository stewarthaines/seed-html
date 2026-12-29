import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sha256Base64 } from './sha256.js';

describe('sha256Base64', () => {
  it('matches Node for every length around the block size, and for other alphabets', () => {
    const texts = Array.from({ length: 130 }, (_, n) => 'a'.repeat(n));
    texts.push('ჩემი სახელია — 📖', 'line\nline\n'.repeat(5000));
    for (const text of texts) {
      expect(sha256Base64(text)).toBe(createHash('sha256').update(text).digest('base64'));
    }
  });
});
