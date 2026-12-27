import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { Role } from '../../common/constants/role.enum';

/** Which roles must use two-factor authentication (REQUIRE_2FA_ROLES). */
@Injectable()
export class TwoFactorPolicy {
  private readonly roles: ReadonlySet<string>;

  constructor(config: ConfigService<Env, true>) {
    this.roles = new Set(
      config
        .get('REQUIRE_2FA_ROLES', { infer: true })
        .split(',')
        .map((r) => r.trim())
        .filter(Boolean),
    );
  }

  requiredFor(role: Role): boolean {
    return this.roles.has(role);
  }

  /** Signed in without a second factor although the role requires one. */
  setupRequired(role: Role, twoFactorVerified: boolean): boolean {
    return this.requiredFor(role) && !twoFactorVerified;
  }
}
