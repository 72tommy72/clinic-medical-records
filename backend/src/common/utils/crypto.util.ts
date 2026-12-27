import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto';

/** URL-safe random token (default 32 bytes of entropy). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** Zero-padded numeric code such as an emailed 6-digit reset code. */
export function randomNumericCode(length = 6): string {
  return randomInt(0, 10 ** length)
    .toString()
    .padStart(length, '0');
}

/**
 * Keyed hash for secrets we must look up or compare later (refresh tokens,
 * confirmation tokens, reset codes). The key makes a leaked database useless for
 * offline guessing of short values such as 6-digit codes.
 */
export function hmacSha256(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('hex');
}

/** Constant-time comparison of two hex digests. */
export function safeEqualHex(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return (
    left.length === right.length &&
    left.length > 0 &&
    timingSafeEqual(left, right)
  );
}
