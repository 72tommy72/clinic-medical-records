import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, mongo, Types } from 'mongoose';
import type { Env } from '../../config/env';
import { Role } from '../../common/constants/role.enum';
import { buildPage, Paginated, skipFor } from '../../common/dto/paginated';
import { escapeRegex } from '../../common/utils/escape.util';
import { toE164 } from '../../common/utils/phone.util';
import { PasswordService } from '../security/password.service';
import { SessionsService } from '../sessions/sessions.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { UpdateMeDto } from './dto/update-me.dto';
import { UserResponse } from './dto/user.response';
import {
  Gender,
  Language,
  PasswordReset,
  TwoFactor,
  User,
} from './schemas/user.schema';
import { toUserResponse, UserLean } from './users.mapper';

export interface NewUser {
  name: string;
  /** Optional only for patients registered at the desk (they can't sign in without one). */
  email?: string | null;
  passwordHash: string;
  role: Role;
  isConfirmed?: boolean;
  phone?: string | null;
  gender?: Gender | null;
  dateOfBirth?: Date | null;
  address?: string | null;
  /** Defaults to the clinic's DEFAULT_LANGUAGE. */
  language?: Language;
  branch?: Types.ObjectId | null;
}

export interface UserSearch {
  role?: Role;
  search?: string;
  blocked?: boolean;
  page: number;
  limit: number;
}

/** Contact details staff (or the user) can change. */
export interface ProfileChanges {
  name?: string;
  email?: string;
  phone?: string | null;
  address?: string | null;
  gender?: Gender | null;
  /** YYYY-MM-DD, or null to clear. */
  dateOfBirth?: string | null;
  language?: Language;
}

/**
 * The start of a phone number as typed ("0100 12", "+2010", "00201") in E.164 form, so
 * it matches however the number was stored; null when the term isn't a phone prefix.
 */
export function phonePrefix(
  search: string,
  countryCode: string,
): string | null {
  const compact = search.trim().replace(/[\s\-().]/g, '');
  if (!/^\+?\d{3,}$/.test(compact)) return null;
  let digits: string;
  if (compact.startsWith('+')) digits = compact.slice(1);
  else if (compact.startsWith('00')) digits = compact.slice(2);
  else if (compact.startsWith('0')) digits = countryCode + compact.slice(1);
  else if (compact.startsWith(countryCode)) digits = compact;
  else digits = countryCode + compact;
  return `+${digits}`;
}

/** Account data access. Authentication flows live in AuthService. */
@Injectable()
export class UsersService {
  private readonly defaultLanguage: Language;
  private readonly countryCode: string;

  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionsService,
    config: ConfigService<Env, true>,
  ) {
    this.defaultLanguage = config.get('DEFAULT_LANGUAGE', {
      infer: true,
    });
    this.countryCode = config.get('SMS_DEFAULT_COUNTRY_CODE', { infer: true });
  }

  /**
   * Prefix match on name, email or phone. Emails are stored lower-case, so that pattern
   * is case-sensitive and anchored (a bounded index range); names need a
   * case-insensitive match (an index-only scan). A phone term is also matched in E.164,
   * so "0100 123" finds "+201001234567" and "01001234567" alike.
   */
  private prefixConditions(search: string): FilterQuery<User>[] {
    const term = escapeRegex(search.trim());
    const conditions: FilterQuery<User>[] = [
      { name: new RegExp(`^${term}`, 'i') },
      { email: new RegExp(`^${term.toLowerCase()}`) },
      { phone: new RegExp(`^${term}`) },
    ];
    const phone = phonePrefix(search, this.countryCode);
    if (phone)
      conditions.push({ phoneE164: new RegExp(`^${escapeRegex(phone)}`) });
    return conditions;
  }

  private e164(phone: string | null | undefined): string | null {
    return phone ? toE164(phone, this.countryCode) : null;
  }

  // ── Lookups ─────────────────────────────────────────────────────────────────

  async findById(id: string): Promise<UserLean | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.users.findById(id).lean<UserLean>();
  }

  async getById(id: string): Promise<UserLean> {
    const user = await this.findById(id);
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  findByEmail(email: string): Promise<UserLean | null> {
    return this.users
      .findOne({ email: email.trim().toLowerCase() })
      .lean<UserLean>();
  }

  /** Includes the password hash; only for credential checks. */
  findWithPasswordByEmail(email: string) {
    return this.users
      .findOne({ email: email.trim().toLowerCase() })
      .select('+passwordHash')
      .lean<UserLean & { passwordHash: string }>();
  }

  findWithPasswordResetByEmail(email: string) {
    return this.users
      .findOne({ email: email.trim().toLowerCase() })
      .select('+passwordReset')
      .lean<UserLean & { passwordReset: PasswordReset | null }>();
  }

  findByIds(ids: Types.ObjectId[]): Promise<UserLean[]> {
    return this.users.find({ _id: { $in: ids } }).lean<UserLean[]>();
  }

  /** Ids of users whose name, email or phone starts with the search term. */
  async findIdsMatching(
    search: string,
    role?: Role,
    limit = 500,
  ): Promise<Types.ObjectId[]> {
    const filter: FilterQuery<User> = { $or: this.prefixConditions(search) };
    if (role) filter.role = role;
    const rows = await this.users
      .find(filter)
      .select('_id')
      .limit(limit)
      .lean();
    return rows.map((r) => r._id);
  }

  async search(query: UserSearch): Promise<Paginated<UserResponse>> {
    const filter: FilterQuery<User> = {};
    if (query.role) filter.role = query.role;
    if (query.blocked !== undefined) filter.isBlocked = query.blocked;
    if (query.search?.trim()) filter.$or = this.prefixConditions(query.search);
    const [rows, total] = await Promise.all([
      this.users
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .lean<UserLean[]>(),
      this.users.countDocuments(filter),
    ]);
    return buildPage(rows.map(toUserResponse), total, query.page, query.limit);
  }

  // ── Writes ──────────────────────────────────────────────────────────────────

  async create(data: NewUser): Promise<UserLean> {
    try {
      const { email, ...rest } = data;
      const created = await this.users.create({
        ...rest,
        ...(email ? { email: email.trim().toLowerCase() } : {}),
        phoneE164: this.e164(data.phone),
        language: data.language ?? this.defaultLanguage,
      });
      return this.getById(created._id.toString());
    } catch (error) {
      // email is the only unique field on users
      if (error instanceof mongo.MongoServerError && error.code === 11000) {
        throw new ConflictException(
          'An account with this email already exists',
        );
      }
      throw error;
    }
  }

  /** Removes an account that was created moments ago when a later step failed. */
  async deleteById(id: string): Promise<void> {
    await this.users.deleteOne({ _id: id });
  }

  async updateMe(userId: string, dto: UpdateMeDto): Promise<UserResponse> {
    const update: Partial<User> = this.profileUpdate({
      name: dto.name,
      phone: dto.phone,
      address: dto.address,
      gender: dto.gender,
      dateOfBirth: dto.dateOfBirth,
      language: dto.language,
    });
    if (dto.appointmentReminders !== undefined)
      update.appointmentReminders = dto.appointmentReminders;
    if (dto.smsNotifications !== undefined)
      update.smsNotifications = dto.smsNotifications;
    if (dto.phoneChannel !== undefined)
      update.phoneChannel = dto.phoneChannel ?? null;
    if (dto.pushNotifications !== undefined)
      update.pushNotifications = dto.pushNotifications;
    if (dto.scheduleAlerts !== undefined)
      update.scheduleAlerts = dto.scheduleAlerts;
    const result = await this.users.updateOne(
      { _id: userId },
      { $set: update },
      { runValidators: true },
    );
    if (result.matchedCount === 0)
      throw new NotFoundException('User not found');
    return toUserResponse(await this.getById(userId));
  }

  /**
   * Staff correcting someone's contact details (the desk for patients, admins for
   * anyone). Returns the account before and after, so the caller can react to an
   * email change. 409 when the new email belongs to another account.
   */
  async updateProfile(
    userId: string,
    changes: ProfileChanges,
  ): Promise<{ before: UserLean; after: UserLean }> {
    const before = await this.getById(userId);
    const update: Partial<User> = this.profileUpdate(changes);
    const taken = 'An account with this email already exists';
    if (changes.email !== undefined) {
      const email = changes.email.trim().toLowerCase();
      if (email !== before.email) {
        // Checked first for a clear answer; the unique index still decides a race.
        if (await this.users.exists({ email, _id: { $ne: before._id } }))
          throw new ConflictException(taken);
        update.email = email;
      }
    }
    try {
      await this.users.updateOne(
        { _id: userId },
        { $set: update },
        { runValidators: true },
      );
    } catch (error) {
      if (error instanceof mongo.MongoServerError && error.code === 11000)
        throw new ConflictException(taken);
      throw error;
    }
    return { before, after: await this.getById(userId) };
  }

  /** The $set for profile fields; the phone is also stored in E.164 for search. */
  private profileUpdate(changes: Omit<ProfileChanges, 'email'>): Partial<User> {
    const update: Partial<User> = {};
    if (changes.name !== undefined) update.name = changes.name;
    if (changes.phone !== undefined) {
      update.phone = changes.phone;
      update.phoneE164 = this.e164(changes.phone);
    }
    if (changes.address !== undefined) update.address = changes.address;
    if (changes.gender !== undefined) update.gender = changes.gender;
    if (changes.language !== undefined) update.language = changes.language;
    if (changes.dateOfBirth !== undefined) {
      if (changes.dateOfBirth === null) update.dateOfBirth = null;
      else {
        const dob = new Date(`${changes.dateOfBirth}T00:00:00.000Z`);
        if (Number.isNaN(dob.getTime()) || dob > new Date()) {
          throw new BadRequestException('dateOfBirth must be a past date');
        }
        update.dateOfBirth = dob;
      }
    }
    return update;
  }

  /** For sensitive changes (two-factor settings) that ask for the password again. */
  async verifyPassword(userId: string, password: string): Promise<boolean> {
    const user = await this.users
      .findById(userId)
      .select('+passwordHash')
      .lean();
    return !!user && this.passwords.verify(password, user.passwordHash);
  }

  /** Verifies the current password, stores the new hash and signs out every other device. */
  async changePassword(
    userId: string,
    sessionId: string,
    dto: ChangePasswordDto,
  ): Promise<void> {
    const user = await this.users
      .findById(userId)
      .select('+passwordHash')
      .lean();
    if (!user) throw new NotFoundException('User not found');
    if (
      !(await this.passwords.verify(dto.currentPassword, user.passwordHash))
    ) {
      throw new BadRequestException('Current password is incorrect');
    }
    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException(
        'New password must be different from the current one',
      );
    }
    await this.users.updateOne(
      { _id: userId },
      { $set: { passwordHash: await this.passwords.hash(dto.newPassword) } },
    );
    await this.sessions.revokeAllForUser(userId, 'password_changed', sessionId);
  }

  setEmailConfirmation(
    userId: Types.ObjectId | string,
    tokenHash: string,
    expiresAt: Date,
  ) {
    return this.users.updateOne(
      { _id: userId },
      { $set: { emailConfirmation: { tokenHash, expiresAt } } },
    );
  }

  /**
   * Confirms the account holding an unexpired token. The conditional update makes the
   * token single-use even if the link is clicked twice at the same moment.
   */
  async confirmEmail(tokenHash: string): Promise<UserLean | null> {
    const filter = {
      'emailConfirmation.tokenHash': tokenHash,
      'emailConfirmation.expiresAt': { $gt: new Date() },
    };
    const user = await this.users.findOne(filter).select('_id').lean();
    if (!user) return null;
    const result = await this.users.updateOne(
      { _id: user._id, ...filter },
      { $set: { isConfirmed: true }, $unset: { emailConfirmation: 1 } },
    );
    return result.modifiedCount === 1
      ? this.findById(user._id.toString())
      : null;
  }

  setPasswordReset(userId: Types.ObjectId | string, reset: PasswordReset) {
    return this.users.updateOne(
      { _id: userId },
      { $set: { passwordReset: reset } },
    );
  }

  /**
   * Uses up one attempt of the active code before it is compared, in a single
   * conditional update, so parallel guesses can't exceed the limit. False when the
   * code has expired, has no attempts left, or has been replaced.
   */
  async claimPasswordResetAttempt(
    userId: Types.ObjectId | string,
    codeHash: string,
    maxAttempts: number,
  ): Promise<boolean> {
    const result = await this.users.updateOne(
      {
        _id: userId,
        'passwordReset.codeHash': codeHash,
        'passwordReset.expiresAt': { $gt: new Date() },
        'passwordReset.attempts': { $lt: maxAttempts },
      },
      { $inc: { 'passwordReset.attempts': 1 } },
    );
    return result.modifiedCount === 1;
  }

  /** Removes the given code (only that one: a newer code stays valid). */
  clearPasswordReset(userId: Types.ObjectId | string, codeHash: string) {
    return this.users.updateOne(
      { _id: userId, 'passwordReset.codeHash': codeHash },
      { $unset: { passwordReset: 1 } },
    );
  }

  /**
   * Sets the new password and consumes the code in one conditional update, so a code
   * works once even under concurrent requests. Completing a reset proves ownership of
   * the mailbox, so it also confirms the email.
   */
  async completePasswordReset(
    userId: Types.ObjectId | string,
    codeHash: string,
    passwordHash: string,
  ): Promise<boolean> {
    const result = await this.users.updateOne(
      { _id: userId, 'passwordReset.codeHash': codeHash },
      {
        $set: { passwordHash, isConfirmed: true },
        $unset: { passwordReset: 1, emailConfirmation: 1 },
      },
    );
    return result.modifiedCount === 1;
  }

  // ── Two-factor authentication ───────────────────────────────────────────────

  findWithTwoFactor(userId: Types.ObjectId | string) {
    return this.users
      .findById(userId)
      .select('+twoFactor')
      .lean<UserLean & { twoFactor: TwoFactor | null }>();
  }

  /** Stores a new secret awaiting confirmation; the active setup (if any) is untouched. */
  async setPendingTwoFactor(
    userId: Types.ObjectId | string,
    encryptedSecret: string,
  ): Promise<void> {
    await this.users.updateOne(
      { _id: userId, twoFactorEnabled: { $ne: true } },
      {
        $set: {
          twoFactor: {
            secret: null,
            pendingSecret: encryptedSecret,
            recoveryCodeHashes: [],
            lastUsedStep: 0,
            enabledAt: null,
            failedAttempts: 0,
            lockedUntil: null,
          },
        },
      },
    );
  }

  /** Activates the pending secret; false if it was replaced or 2FA is already on. */
  async enableTwoFactor(
    userId: Types.ObjectId | string,
    pendingSecret: string,
    recoveryCodeHashes: string[],
    usedStep: number,
  ): Promise<boolean> {
    const result = await this.users.updateOne(
      {
        _id: userId,
        twoFactorEnabled: { $ne: true },
        'twoFactor.pendingSecret': pendingSecret,
      },
      {
        $set: {
          twoFactorEnabled: true,
          'twoFactor.secret': pendingSecret,
          'twoFactor.pendingSecret': null,
          'twoFactor.recoveryCodeHashes': recoveryCodeHashes,
          'twoFactor.lastUsedStep': usedStep,
          'twoFactor.enabledAt': new Date(),
          'twoFactor.failedAttempts': 0,
          'twoFactor.lockedUntil': null,
        },
      },
    );
    return result.modifiedCount === 1;
  }

  async disableTwoFactor(userId: Types.ObjectId | string): Promise<void> {
    await this.users.updateOne(
      { _id: userId },
      { $set: { twoFactorEnabled: false, twoFactor: null } },
    );
  }

  /** Accepts a code's time step once: false if that step (or a later one) was used. */
  async claimTotpStep(
    userId: Types.ObjectId | string,
    step: number,
  ): Promise<boolean> {
    const result = await this.users.updateOne(
      {
        _id: userId,
        twoFactorEnabled: true,
        'twoFactor.lastUsedStep': { $lt: step },
      },
      {
        $set: {
          'twoFactor.lastUsedStep': step,
          'twoFactor.failedAttempts': 0,
          'twoFactor.lockedUntil': null,
        },
      },
    );
    return result.modifiedCount === 1;
  }

  /** Uses up one recovery code; false if it isn't (or is no longer) valid. */
  async consumeRecoveryCode(
    userId: Types.ObjectId | string,
    codeHash: string,
  ): Promise<boolean> {
    const result = await this.users.updateOne(
      {
        _id: userId,
        twoFactorEnabled: true,
        'twoFactor.recoveryCodeHashes': codeHash,
      },
      {
        $pull: { 'twoFactor.recoveryCodeHashes': codeHash },
        $set: { 'twoFactor.failedAttempts': 0, 'twoFactor.lockedUntil': null },
      },
    );
    return result.modifiedCount === 1;
  }

  async replaceRecoveryCodes(
    userId: Types.ObjectId | string,
    codeHashes: string[],
  ): Promise<void> {
    await this.users.updateOne(
      { _id: userId, twoFactorEnabled: true },
      { $set: { 'twoFactor.recoveryCodeHashes': codeHashes } },
    );
  }

  /**
   * Counts an attempt before the code is checked, in one conditional update, so
   * parallel guesses can't get past the limit. A correct code resets the count
   * (claimTotpStep / consumeRecoveryCode). Once `max` attempts are used up, the
   * second step is locked for `lockMs`. Returns false while locked.
   */
  async claimTwoFactorAttempt(
    userId: Types.ObjectId | string,
    max: number,
    lockMs: number,
  ): Promise<boolean> {
    const now = new Date();
    const claimed = await this.users.updateOne(
      {
        _id: userId,
        twoFactorEnabled: true,
        'twoFactor.failedAttempts': { $lt: max },
        $or: [
          { 'twoFactor.lockedUntil': null },
          { 'twoFactor.lockedUntil': { $lte: now } },
        ],
      },
      {
        $inc: { 'twoFactor.failedAttempts': 1 },
        $set: { 'twoFactor.lockedUntil': null },
      },
    );
    if (claimed.modifiedCount === 1) return true;
    // Out of attempts: start (or keep) the lock, and give a fresh count afterwards.
    await this.users.updateOne(
      {
        _id: userId,
        twoFactorEnabled: true,
        'twoFactor.failedAttempts': { $gte: max },
      },
      {
        $set: {
          'twoFactor.failedAttempts': 0,
          'twoFactor.lockedUntil': new Date(now.getTime() + lockMs),
        },
      },
    );
    return false;
  }

  touchLastLogin(userId: Types.ObjectId | string) {
    return this.users.updateOne(
      { _id: userId },
      { $set: { lastLoginAt: new Date() } },
    );
  }

  async setBlocked(userId: string, blocked: boolean): Promise<UserResponse> {
    const result = await this.users.updateOne(
      { _id: userId },
      { $set: { isBlocked: blocked } },
    );
    if (result.matchedCount === 0)
      throw new NotFoundException('User not found');
    if (blocked) await this.sessions.revokeAllForUser(userId, 'blocked');
    return toUserResponse(await this.getById(userId));
  }

  /** Assigns a receptionist or lab account to a branch (null: all branches). */
  async setBranch(
    userId: string,
    branch: Types.ObjectId | null,
  ): Promise<UserResponse> {
    const result = await this.users.updateOne(
      { _id: userId, role: { $in: [Role.Receptionist, Role.Lab] } },
      { $set: { branch } },
    );
    if (result.matchedCount === 0)
      throw new NotFoundException('Receptionist or lab account not found');
    return toUserResponse(await this.getById(userId));
  }

  /** Patients who want reminder emails, among the given account ids. */
  async findReminderRecipients(ids: Types.ObjectId[]): Promise<UserLean[]> {
    return this.users
      .find({ _id: { $in: ids }, appointmentReminders: true, isBlocked: false })
      .lean<UserLean[]>();
  }
}
