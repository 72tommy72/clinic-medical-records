import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { hmacSha256, safeEqualHex } from '../../common/utils/crypto.util';

/**
 * Hashes secrets that are stored for later comparison (refresh tokens, email
 * confirmation tokens, reset codes) with a server-side key.
 */
@Injectable()
export class SecretHasher {
  private readonly key: string;

  constructor(config: ConfigService<Env, true>) {
    this.key = config.get('TOKEN_HASH_SECRET', { infer: true });
  }

  hash(value: string): string {
    return hmacSha256(this.key, value);
  }

  matches(value: string, hash: string | undefined | null): boolean {
    return !!hash && safeEqualHex(this.hash(value), hash);
  }
}
