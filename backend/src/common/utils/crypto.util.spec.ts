import {
  hmacSha256,
  randomNumericCode,
  randomToken,
  safeEqualHex,
} from './crypto.util';

describe('crypto utilities', () => {
  it('generates zero-padded numeric codes of the requested length', () => {
    for (let i = 0; i < 200; i++)
      expect(randomNumericCode(6)).toMatch(/^\d{6}$/);
  });

  it('generates URL-safe, unique tokens', () => {
    const tokens = new Set(Array.from({ length: 100 }, () => randomToken()));
    expect(tokens.size).toBe(100);
    for (const t of tokens) expect(t).toMatch(/^[\w-]{43}$/);
  });

  it('keys the hash: same value, different secret → different digest', () => {
    expect(hmacSha256('a'.repeat(32), '123456')).not.toBe(
      hmacSha256('b'.repeat(32), '123456'),
    );
    expect(hmacSha256('k'.repeat(32), '123456')).toBe(
      hmacSha256('k'.repeat(32), '123456'),
    );
  });

  it('compares digests safely, including malformed input', () => {
    const d = hmacSha256('k'.repeat(32), 'x');
    expect(safeEqualHex(d, d)).toBe(true);
    expect(safeEqualHex(d, hmacSha256('k'.repeat(32), 'y'))).toBe(false);
    expect(safeEqualHex(d, 'abc')).toBe(false);
    expect(safeEqualHex('', '')).toBe(false);
  });
});
