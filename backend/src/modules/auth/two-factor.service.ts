import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Env } from '../../config/env';
import { Role } from '../../common/constants/role.enum';
import type { Actor } from '../../common/types/authenticated-user';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { DataEncryption } from '../security/data-encryption.service';
import { SecretHasher } from '../security/secret-hasher.service';
import {
  generateRecoveryCodes,
  generateTotpSecret,
  matchTotp,
  normalizeRecoveryCode,
  otpauthUri,
} from '../security/totp';
import { SessionsService } from '../sessions/sessions.service';
import { UsersService } from '../users/users.service';
import { TwoFactorPolicy } from './two-factor-policy';
import {
  RecoveryCodesResponse,
  TwoFactorChallengeResponse,
  TwoFactorSetupResponse,
} from './dto/two-factor.dto';

const CHALLENGE_TTL_SECONDS = 300;
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60_000;

interface ChallengePayload {
  sub: string;
  typ: 'two_factor';
}

/**
 * Optional two-factor authentication with an authenticator app (TOTP) and one-time
 * recovery codes. Secrets are encrypted at rest; each code is accepted once; five
 * wrong codes in a row lock the second step for 15 minutes.
 */
@Injectable()
export class TwoFactorService {
  private readonly logger = new Logger(TwoFactorService.name);
  private readonly challengeKey: string;
  private readonly issuer: string;

  constructor(
    private readonly users: UsersService,
    private readonly sessions: SessionsService,
    private readonly hasher: SecretHasher,
    private readonly encryption: DataEncryption,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly jwt: JwtService,
    private readonly policy: TwoFactorPolicy,
    config: ConfigService<Env, true>,
  ) {
    // Challenge tokens use their own key, so they can never pass as access tokens.
    this.challengeKey = hasher.hash('two-factor-challenge-signing-key');
    this.issuer = config.get('CLINIC_NAME', { infer: true });
  }

  // ── Settings (signed-in user) ────────────────────────────────────────────

  async setup(actor: Actor, password: string): Promise<TwoFactorSetupResponse> {
    await this.assertPassword(actor.id, password);
    const user = await this.users.getById(actor.id);
    if (user.twoFactorEnabled)
      throw new ConflictException('Two-factor authentication is already on');
    const secret = generateTotpSecret();
    await this.users.setPendingTwoFactor(
      user._id,
      this.encryption.encrypt(secret),
    );
    return {
      secret,
      otpauthUri: otpauthUri(this.issuer, user.email ?? user.name, secret),
    };
  }

  /** Confirms the setup with a first code; other devices are signed out. */
  async enable(actor: Actor, code: string): Promise<RecoveryCodesResponse> {
    const user = await this.users.findWithTwoFactor(actor.id);
    if (!user) throw new UnauthorizedException();
    if (user.twoFactorEnabled)
      throw new ConflictException('Two-factor authentication is already on');
    const pending = user.twoFactor?.pendingSecret;
    if (!pending)
      throw new BadRequestException('Start with POST /users/me/2fa/setup');
    const step = matchTotp(this.decrypt(pending), code);
    if (step === null)
      throw new BadRequestException(
        'Invalid code; check the time on your phone',
      );
    const recoveryCodes = generateRecoveryCodes();
    const enabled = await this.users.enableTwoFactor(
      user._id,
      pending,
      recoveryCodes.map((c) => this.hashRecoveryCode(c)),
      step,
    );
    if (!enabled)
      throw new ConflictException('The setup changed; start it again');
    await this.sessions.revokeAllForUser(
      actor.id,
      'two_factor_enabled',
      actor.sessionId,
    );
    // This session proved the new factor: it may now use everything.
    await this.sessions.markTwoFactorVerified(actor.sessionId);
    await this.audit.record(actor, {
      action: 'update',
      entity: 'user',
      entityId: actor.id,
      metadata: { twoFactor: 'enabled' },
    });
    this.notifications.twoFactorChanged(user, true);
    return { recoveryCodes };
  }

  async disable(actor: Actor, password: string, code: string): Promise<void> {
    if (this.policy.requiredFor(actor.role))
      throw new ForbiddenException(
        'Your role must use two-factor authentication; it cannot be turned off',
      );
    await this.assertPassword(actor.id, password);
    await this.verifySecondFactor(actor.id, code, 'settings');
    const user = await this.users.getById(actor.id);
    await this.users.disableTwoFactor(actor.id);
    await this.audit.record(actor, {
      action: 'update',
      entity: 'user',
      entityId: actor.id,
      metadata: { twoFactor: 'disabled' },
    });
    this.notifications.twoFactorChanged(user, false);
  }

  async regenerateRecoveryCodes(
    actor: Actor,
    password: string,
    code: string,
  ): Promise<RecoveryCodesResponse> {
    await this.assertPassword(actor.id, password);
    await this.verifySecondFactor(actor.id, code, 'settings');
    const recoveryCodes = generateRecoveryCodes();
    await this.users.replaceRecoveryCodes(
      actor.id,
      recoveryCodes.map((c) => this.hashRecoveryCode(c)),
    );
    return { recoveryCodes };
  }

  /**
   * Admin: for a user who lost both the phone and the recovery codes. The admin
   * confirms with their own password; admin accounts are reset with the CLI only, so
   * a stolen admin session can't strip other admins' second factor.
   */
  async adminReset(
    actor: Actor,
    userId: string,
    adminPassword: string,
  ): Promise<void> {
    await this.assertPassword(actor.id, adminPassword);
    const user = await this.users.getById(userId);
    if (user.role === Role.Admin)
      throw new BadRequestException(
        "An admin's two-factor authentication is reset with the CLI (npm run 2fa:reset)",
      );
    if (!user.twoFactorEnabled)
      throw new ConflictException('Two-factor authentication is not on');
    await this.users.disableTwoFactor(userId);
    await this.sessions.revokeAllForUser(userId, 'two_factor_reset');
    await this.audit.record(actor, {
      action: 'update',
      entity: 'user',
      entityId: userId,
      metadata: { twoFactor: 'reset_by_admin' },
    });
    this.notifications.twoFactorChanged(user, false);
  }

  // ── Sign-in ──────────────────────────────────────────────────────────────

  async issueChallenge(userId: string): Promise<TwoFactorChallengeResponse> {
    const payload: ChallengePayload = { sub: userId, typ: 'two_factor' };
    return {
      twoFactorRequired: true,
      challengeToken: await this.jwt.signAsync(payload, {
        secret: this.challengeKey,
        expiresIn: CHALLENGE_TTL_SECONDS,
        algorithm: 'HS256',
      }),
      expiresIn: CHALLENGE_TTL_SECONDS,
    };
  }

  /** The user id of a valid, unexpired challenge. */
  async readChallenge(token: string): Promise<string> {
    try {
      const payload = await this.jwt.verifyAsync<ChallengePayload>(token, {
        secret: this.challengeKey,
        algorithms: ['HS256'],
      });
      if (payload.typ !== 'two_factor' || typeof payload.sub !== 'string')
        throw new Error('wrong token type');
      return payload.sub;
    } catch {
      throw new UnauthorizedException(
        'The sign-in step expired; sign in again',
      );
    }
  }

  /**
   * Accepts an authenticator code or a recovery code, once. Every attempt is counted
   * before checking; after five without success the step locks for 15 minutes.
   * A wrong code is 401 while signing in and 400 on the signed-in settings routes
   * (where 401 would read as "your session ended").
   */
  async verifySecondFactor(
    userId: string,
    code: string,
    context: 'sign_in' | 'settings' = 'sign_in',
  ): Promise<void> {
    const invalid = () =>
      context === 'sign_in'
        ? new UnauthorizedException('Invalid code')
        : new BadRequestException('Invalid code');
    const user = await this.users.findWithTwoFactor(userId);
    const twoFactor = user?.twoFactor;
    if (!user?.twoFactorEnabled || !twoFactor?.secret) {
      if (context === 'settings')
        throw new BadRequestException('Two-factor authentication is not on');
      throw invalid();
    }
    if (
      !(await this.users.claimTwoFactorAttempt(user._id, MAX_FAILURES, LOCK_MS))
    ) {
      throw new HttpException(
        'Too many wrong codes. Try again in 15 minutes.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const trimmed = code.trim();
    if (/^\d{6}$/.test(trimmed)) {
      const step = matchTotp(
        this.decrypt(twoFactor.secret),
        trimmed,
        twoFactor.lastUsedStep,
      );
      if (step !== null && (await this.users.claimTotpStep(user._id, step)))
        return;
    } else if (
      await this.users.consumeRecoveryCode(
        user._id,
        this.hashRecoveryCode(trimmed),
      )
    ) {
      return;
    }
    throw invalid();
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  private async assertPassword(userId: string, password: string) {
    if (!(await this.users.verifyPassword(userId, password)))
      throw new BadRequestException('Password is incorrect');
  }

  /** A secret that can't be decrypted means DATA_ENCRYPTION_KEY changed. */
  private decrypt(sealed: string): string {
    try {
      return this.encryption.decrypt(sealed);
    } catch (error) {
      this.logger.error(
        'Cannot decrypt a two-factor secret (was DATA_ENCRYPTION_KEY changed?)',
        error as Error,
      );
      throw new ServiceUnavailableException(
        'Two-factor authentication is unavailable; contact the clinic',
      );
    }
  }

  private hashRecoveryCode(code: string): string {
    return this.hasher.hash(`recovery-code:${normalizeRecoveryCode(code)}`);
  }
}
