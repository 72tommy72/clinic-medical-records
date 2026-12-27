import {
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  generateTotpSecret,
  matchTotp,
  normalizeRecoveryCode,
  otpauthUri,
  timeStep,
  totpCode,
} from './totp';

describe('TOTP', () => {
  // RFC 6238 appendix B, SHA-1 secret "12345678901234567890"; last 6 digits of each value.
  const rfcSecret = Buffer.from('12345678901234567890', 'ascii');
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])('matches the RFC 6238 test vector at T=%i', (seconds, expected) => {
    expect(totpCode(rfcSecret, timeStep(new Date(seconds * 1000)))).toBe(
      expected,
    );
  });

  it('round-trips base32', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(secret))).toBe(secret);
    expect(base32Encode(rfcSecret)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  });

  it('accepts one step of drift, and never the same step twice', () => {
    const secret = generateTotpSecret();
    const at = new Date('2026-09-25T10:00:10Z');
    const step = timeStep(at);
    const bytes = base32Decode(secret);
    expect(matchTotp(secret, totpCode(bytes, step), 0, at)).toBe(step);
    expect(matchTotp(secret, totpCode(bytes, step - 1), 0, at)).toBe(step - 1);
    expect(matchTotp(secret, totpCode(bytes, step + 1), 0, at)).toBe(step + 1);
    expect(matchTotp(secret, totpCode(bytes, step - 2), 0, at)).toBeNull();
    expect(matchTotp(secret, totpCode(bytes, step), step, at)).toBeNull();
    expect(matchTotp(secret, 'abcdef', 0, at)).toBeNull();
  });

  it('builds an otpauth URI for authenticator apps', () => {
    expect(otpauthUri('My Clinic', 'a@b.c', 'ABC')).toBe(
      'otpauth://totp/My%20Clinic%3Aa%40b.c?secret=ABC&issuer=My+Clinic&algorithm=SHA1&digits=6&period=30',
    );
  });

  it('makes ten distinct recovery codes', () => {
    const codes = generateRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    codes.forEach((c) => expect(c).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/));
    expect(normalizeRecoveryCode(' 7kq2-m9xd ')).toBe('7KQ2M9XD');
  });
});
