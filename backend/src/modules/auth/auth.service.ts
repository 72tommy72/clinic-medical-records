import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Env } from '../../config/env';
import { Role } from '../../common/constants/role.enum';
import { randomNumericCode, randomToken } from '../../common/utils/crypto.util';
import { Lang, toLang } from '../../common/i18n/i18n';
import {
  accountExistsTemplate,
  accountInviteTemplate,
  confirmEmailTemplate,
  emailChangedTemplate,
  passwordResetTemplate,
} from '../../infrastructure/mail/mail-templates';
import { MailService } from '../../infrastructure/mail/mail.service';
import { DoctorsService } from '../doctors/doctors.service';
import { PatientsService } from '../patients/patients.service';
import { PasswordService } from '../security/password.service';
import { SecretHasher } from '../security/secret-hasher.service';
import {
  ActiveSession,
  SessionMeta,
  SessionsService,
} from '../sessions/sessions.service';
import { toUserResponse, UserLean } from '../users/users.mapper';
import { UsersService } from '../users/users.service';
import { AccessTokenPayload, ttlToSeconds } from './access-token';
import { AuthTokensResponse, MessageResponse } from './dto/auth.response';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import {
  TwoFactorChallengeResponse,
  TwoFactorLoginDto,
} from './dto/two-factor.dto';
import { TwoFactorPolicy } from './two-factor-policy';
import { TwoFactorService } from './two-factor.service';

const GENERIC_RESET_MESSAGE =
  'If an account exists for this email, a reset code has been sent. It expires shortly.';
const GENERIC_CONFIRM_MESSAGE =
  'If this email belongs to an unconfirmed account, a new confirmation link has been sent.';
const INVALID_CODE = 'Invalid or expired code';
const REGISTERED_MESSAGE =
  'Registration received. Check your email to confirm your account.';
/** A new reset code can be requested at most once per minute per account. */
const RESET_CODE_COOLDOWN_MS = 60_000;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly accessTtlSeconds: number;
  private dummyHash?: Promise<string>;

  constructor(
    private readonly users: UsersService,
    private readonly patients: PatientsService,
    private readonly doctors: DoctorsService,
    private readonly sessions: SessionsService,
    private readonly passwords: PasswordService,
    private readonly hasher: SecretHasher,
    private readonly jwt: JwtService,
    private readonly mail: MailService,
    private readonly twoFactor: TwoFactorService,
    private readonly twoFactorPolicy: TwoFactorPolicy,
    private readonly config: ConfigService<Env, true>,
  ) {
    this.accessTtlSeconds = ttlToSeconds(
      config.get('JWT_ACCESS_TTL', { infer: true }),
    );
  }

  // ── Registration and email confirmation ────────────────────────────────────

  /**
   * Creates a patient account and its (empty) medical profile, then emails a
   * confirmation link. The answer is the same when the email is already registered
   * (the owner gets an email instead), so registration can't be used to find out
   * which addresses have accounts.
   */
  async register(
    dto: RegisterDto,
  ): Promise<MessageResponse & { email: string }> {
    let dateOfBirth: Date | null = null;
    if (dto.dateOfBirth) {
      dateOfBirth = new Date(`${dto.dateOfBirth}T00:00:00.000Z`);
      if (Number.isNaN(dateOfBirth.getTime()) || dateOfBirth > new Date()) {
        throw new BadRequestException('dateOfBirth must be a past date');
      }
    }
    const email = dto.email.trim().toLowerCase();
    let user: UserLean;
    try {
      user = await this.users.create({
        name: dto.name,
        email,
        passwordHash: await this.passwords.hash(dto.password),
        role: Role.Patient,
        isConfirmed: false,
        phone: dto.phone ?? null,
        gender: dto.gender ?? null,
        dateOfBirth,
        language: dto.language,
      });
    } catch (error) {
      if (!(error instanceof ConflictException)) throw error;
      await this.notifyExistingAccount(email);
      return { message: REGISTERED_MESSAGE, email };
    }
    try {
      await this.patients.createForUser(user._id);
    } catch (error) {
      await this.users.deleteById(user._id.toString());
      throw error;
    }
    await this.sendConfirmation(user);
    return { message: REGISTERED_MESSAGE, email };
  }

  /** Someone registered with an existing email: tell the owner, reveal nothing to the caller. */
  private async notifyExistingAccount(email: string): Promise<void> {
    const existing = await this.users.findByEmail(email);
    if (!existing || existing.isBlocked) return;
    if (!existing.isConfirmed) {
      await this.sendConfirmation(existing);
      return;
    }
    void this.mail.send({
      to: email,
      ...accountExistsTemplate(this.langOf(existing), {
        clinicName: this.clinicName(),
        name: existing.name,
      }),
    });
  }

  async confirmEmail(token: string): Promise<MessageResponse> {
    const user = await this.users.confirmEmail(this.hasher.hash(token));
    if (!user)
      throw new BadRequestException('Invalid or expired confirmation link');
    return { message: 'Email confirmed. You can now sign in.' };
  }

  async resendConfirmation(email: string): Promise<MessageResponse> {
    const user = await this.users.findByEmail(email);
    if (user && !user.isConfirmed && !user.isBlocked) {
      await this.sendConfirmation(user);
    }
    return { message: GENERIC_CONFIRM_MESSAGE };
  }

  private async sendConfirmation(user: UserLean): Promise<void> {
    const token = randomToken();
    const hours = this.config.get('EMAIL_CONFIRMATION_TTL_HOURS', {
      infer: true,
    });
    await this.users.setEmailConfirmation(
      user._id,
      this.hasher.hash(token),
      new Date(Date.now() + hours * 3600_000),
    );
    const frontendUrl = this.config.get('FRONTEND_URL', { infer: true });
    const link = frontendUrl
      ? `${frontendUrl.replace(/\/+$/, '')}/confirm-email?token=${encodeURIComponent(token)}`
      : `${this.config.get('APP_URL', { infer: true }).replace(/\/+$/, '')}/api/v1/auth/confirm-email?token=${encodeURIComponent(token)}`;
    // Not awaited: the caller's response time must not depend on the mail server
    // (it would reveal which emails have accounts). send() never rejects.
    if (!user.email) return;
    void this.mail.send({
      to: user.email,
      ...confirmEmailTemplate(this.langOf(user), {
        clinicName: this.clinicName(),
        name: user.name,
        link,
        hours,
      }),
    });
  }

  // ── Sign-in, token refresh, sign-out ───────────────────────────────────────

  /**
   * Checks the password. Accounts with two-factor authentication get a short-lived
   * challenge instead of tokens and finish with POST /auth/login/2fa.
   */
  async login(
    dto: LoginDto,
    meta: SessionMeta,
  ): Promise<AuthTokensResponse | TwoFactorChallengeResponse> {
    const user = await this.users.findWithPasswordByEmail(dto.email);
    // Compare against a dummy hash when the user doesn't exist, so response time
    // doesn't reveal which emails are registered.
    const hash = user?.passwordHash ?? (await this.getDummyHash());
    const valid = await this.passwords.verify(dto.password, hash);
    if (!user || !valid)
      throw new UnauthorizedException('Invalid email or password');
    if (user.isBlocked) throw new ForbiddenException('This account is blocked');
    if (!user.isConfirmed)
      throw new ForbiddenException('Email address is not confirmed');
    if (user.twoFactorEnabled)
      return this.twoFactor.issueChallenge(user._id.toString());
    return this.startSession(user, meta, false);
  }

  /** Second step of sign-in: the challenge from /auth/login plus a code. */
  async loginWithSecondFactor(
    dto: TwoFactorLoginDto,
    meta: SessionMeta,
  ): Promise<AuthTokensResponse> {
    const userId = await this.twoFactor.readChallenge(dto.challengeToken);
    const user = await this.users.findById(userId);
    if (!user) throw new UnauthorizedException('Invalid code');
    if (user.isBlocked) throw new ForbiddenException('This account is blocked');
    await this.twoFactor.verifySecondFactor(userId, dto.code);
    return this.startSession(user, meta, true);
  }

  private async startSession(
    user: UserLean,
    meta: SessionMeta,
    twoFactorVerified: boolean,
  ): Promise<AuthTokensResponse> {
    const claims = await this.resolveProfileClaims(user);
    const { session, refreshToken } = await this.sessions.create(claims, meta, {
      twoFactorVerified,
    });
    // An admin may have blocked the account (revoking its sessions) while this sign-in
    // was running; a session created after that revocation must not survive it.
    if ((await this.users.findById(user._id.toString()))?.isBlocked) {
      await this.sessions.revoke(session.id, 'blocked');
      throw new ForbiddenException('This account is blocked');
    }
    await this.users.touchLastLogin(user._id);
    return this.buildTokens(user, session, refreshToken);
  }

  async refresh(refreshToken: string): Promise<AuthTokensResponse> {
    const rotated = await this.sessions.rotate(refreshToken);
    if (!rotated)
      throw new UnauthorizedException('Invalid or expired refresh token');
    const user = await this.users.findById(rotated.session.userId);
    if (!user || user.isBlocked) {
      await this.sessions.revoke(rotated.session.id, 'blocked');
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    return this.buildTokens(user, rotated.session, rotated.refreshToken);
  }

  async logout(sessionId: string): Promise<void> {
    await this.sessions.revoke(sessionId, 'logout');
  }

  async logoutAll(userId: string): Promise<void> {
    await this.sessions.revokeAllForUser(userId, 'logout_all');
  }

  // ── Password reset and doctor invitations ──────────────────────────────────

  /** Always answers the same way, whether or not the email is registered. */
  async forgotPassword(email: string): Promise<MessageResponse> {
    const user = await this.users.findWithPasswordResetByEmail(email);
    const issuedAt = user?.passwordReset?.issuedAt;
    const coolingDown =
      issuedAt && Date.now() - issuedAt.getTime() < RESET_CODE_COOLDOWN_MS;
    if (user && !user.isBlocked && !coolingDown) {
      const minutes = this.config.get('PASSWORD_RESET_TTL_MINUTES', {
        infer: true,
      });
      const code = await this.issueResetCode(user, 'reset', minutes * 60_000);
      void this.mail.send({
        to: user.email!, // found by email
        ...passwordResetTemplate(this.langOf(user), {
          clinicName: this.clinicName(),
          name: user.name,
          code,
          minutes,
        }),
      });
    }
    return { message: GENERIC_RESET_MESSAGE };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<MessageResponse> {
    const user = await this.users.findWithPasswordResetByEmail(dto.email);
    const reset = user?.passwordReset;
    const maxAttempts = this.config.get('PASSWORD_RESET_MAX_ATTEMPTS', {
      infer: true,
    });
    if (!user || !reset || user.isBlocked) {
      throw new BadRequestException(INVALID_CODE);
    }
    // The attempt is counted before the comparison, atomically, so parallel
    // requests can't get more than maxAttempts guesses at one code.
    const claimed = await this.users.claimPasswordResetAttempt(
      user._id,
      reset.codeHash,
      maxAttempts,
    );
    if (!claimed) {
      await this.users.clearPasswordReset(user._id, reset.codeHash);
      throw new BadRequestException(INVALID_CODE);
    }
    if (!this.hasher.matches(this.codeInput(user, dto.code), reset.codeHash)) {
      throw new BadRequestException(INVALID_CODE);
    }
    const completed = await this.users.completePasswordReset(
      user._id,
      reset.codeHash,
      await this.passwords.hash(dto.newPassword),
    );
    if (!completed) throw new BadRequestException(INVALID_CODE);
    await this.sessions.revokeAllForUser(user._id.toString(), 'password_reset');
    return { message: 'Password updated. You can now sign in.' };
  }

  /** Emails a newly created doctor a code for choosing their password; false if sending failed. */
  /**
   * Emails an account created by staff (doctor, receptionist, or a patient registered
   * at the front desk) a code for choosing a password; false if sending failed.
   */
  /**
   * A set-password code by email for an account created by staff. False when the
   * account has no email (a desk-registered patient): nothing can be sent.
   * Admin accounts get one only from another admin creating them (`allowAdmin`).
   */
  async sendAccountInvite(
    user: UserLean,
    options: { allowAdmin?: boolean } = {},
  ): Promise<boolean> {
    if (user.role === Role.Admin && !options.allowAdmin)
      throw new BadRequestException('Admins set their password with the CLI');
    if (!user.email) return false;
    const hours = this.config.get('DOCTOR_INVITE_TTL_HOURS', { infer: true });
    const code = await this.issueResetCode(user, 'invite', hours * 3600_000);
    return this.mail.send({
      to: user.email,
      ...accountInviteTemplate(this.langOf(user), {
        clinicName: this.clinicName(),
        name: user.name,
        email: user.email,
        code,
        hours,
        role: user.role,
      }),
    });
  }

  /** Tells the previous address that the clinic moved the account to a new email. */
  notifyEmailChanged(user: UserLean, previousEmail: string): void {
    void this.mail.send({
      to: previousEmail,
      ...emailChangedTemplate(this.langOf(user), {
        clinicName: this.clinicName(),
        name: user.name,
        newEmail: user.email ?? '',
      }),
    });
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private langOf(user: Pick<UserLean, 'language'>): Lang {
    return toLang(
      user.language,
      this.config.get('DEFAULT_LANGUAGE', { infer: true }),
    );
  }

  private async issueResetCode(
    user: UserLean,
    purpose: 'reset' | 'invite',
    ttlMs: number,
  ): Promise<string> {
    const code = randomNumericCode(6);
    await this.users.setPasswordReset(user._id, {
      codeHash: this.hasher.hash(this.codeInput(user, code)),
      expiresAt: new Date(Date.now() + ttlMs),
      attempts: 0,
      purpose,
      issuedAt: new Date(),
    });
    return code;
  }

  /** Binding the code to the user id means equal codes never produce equal hashes. */
  private codeInput(user: UserLean, code: string): string {
    return `${user._id.toString()}:${code}`;
  }

  private async resolveProfileClaims(user: UserLean) {
    const claims = { userId: user._id.toString(), role: user.role } as {
      userId: string;
      role: Role;
      patientId?: string | null;
      doctorId?: string | null;
    };
    if (user.role === Role.Patient) {
      claims.patientId =
        (await this.patients.findIdByUserId(user._id)) ??
        (await this.patients.createForUser(user._id))._id.toString();
    } else if (user.role === Role.Doctor) {
      claims.doctorId = await this.doctors.findIdByUserId(user._id);
      if (!claims.doctorId) {
        this.logger.warn(
          `Doctor account ${user._id.toString()} has no doctor profile`,
        );
        throw new ForbiddenException(
          'This doctor account has no profile yet; contact an administrator',
        );
      }
    }
    return claims;
  }

  private async buildTokens(
    user: UserLean,
    session: ActiveSession,
    refreshToken: string,
  ): Promise<AuthTokensResponse> {
    const payload: AccessTokenPayload = {
      sub: session.userId,
      sid: session.id,
      role: session.role,
    };
    return {
      accessToken: await this.jwt.signAsync(payload),
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: this.accessTtlSeconds,
      twoFactorSetupRequired: this.twoFactorPolicy.setupRequired(
        session.role,
        session.twoFactorVerified,
      ),
      user: {
        ...toUserResponse(user),
        patientId: session.patientId,
        doctorId: session.doctorId,
      },
    };
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= this.passwords.hash(randomToken());
    return this.dummyHash;
  }

  private clinicName(): string {
    return this.config.get('CLINIC_NAME', { infer: true });
  }
}
