import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import type { Env } from '../../config/env';

/** bcrypt ignores input beyond 72 bytes; validation caps passwords at this length. */
export const MAX_PASSWORD_BYTES = 72;

/** Asynchronous bcrypt hashing: hashing runs in libuv's thread pool, not on the event loop. */
@Injectable()
export class PasswordService {
  private readonly rounds: number;

  constructor(config: ConfigService<Env, true>) {
    this.rounds = config.get('BCRYPT_SALT_ROUNDS', { infer: true });
  }

  hash(plain: string): Promise<string> {
    return bcrypt.hash(plain, this.rounds);
  }

  verify(plain: string, hash: string | undefined | null): Promise<boolean> {
    if (!hash) return Promise.resolve(false);
    return bcrypt.compare(plain, hash);
  }
}
