import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { Env } from '../../config/env';
import { Role } from '../../common/constants/role.enum';
import { isValidObjectId } from '../../common/mongo/object-id';
import { randomToken } from '../../common/utils/crypto.util';
import { SecretHasher } from '../security/secret-hasher.service';
import { Session } from './schemas/session.schema';

export interface SessionClaims {
  userId: string;
  role: Role;
  patientId?: string | null;
  doctorId?: string | null;
}

export interface SessionMeta {
  userAgent?: string;
  ip?: string;
}

export interface ActiveSession {
  id: string;
  userId: string;
  role: Role;
  patientId?: string;
  doctorId?: string;
  /** Signed in with a second factor (or turned it on in this session). */
  twoFactorVerified: boolean;
}

/** Sessions that just ended (devices registered on them stop getting pushes). */
export type SessionsEnded =
  | { sessionIds: string[] }
  | { userId: string; exceptSessionId?: string };

export type RevokeReason =
  | 'logout'
  | 'logout_all'
  | 'password_changed'
  | 'password_reset'
  | 'blocked'
  | 'refresh_token_reuse'
  | 'revoked_by_user'
  | 'two_factor_enabled'
  | 'two_factor_reset'
  | 'revoked_by_admin'
  | 'email_changed';

/** Refresh tokens look like `<sessionId>.<secret>`; only the secret's hash is stored. */
function splitRefreshToken(
  token: string,
): { sessionId: string; secret: string } | null {
  const [sessionId, secret, ...rest] = token.split('.');
  if (rest.length || !secret || !isValidObjectId(sessionId)) return null;
  return { sessionId, secret };
}

@Injectable()
export class SessionsService {
  private readonly ttlMs: number;
  private readonly endedSubject = new Subject<SessionsEnded>();
  /** Emitted after sign-outs and revocations. */
  readonly ended$ = this.endedSubject.asObservable();

  constructor(
    @InjectModel(Session.name) private readonly sessions: Model<Session>,
    private readonly hasher: SecretHasher,
    config: ConfigService<Env, true>,
  ) {
    this.ttlMs =
      config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true }) *
      24 *
      60 *
      60 *
      1000;
  }

  async create(
    claims: SessionClaims,
    meta: SessionMeta,
    options: { twoFactorVerified?: boolean } = {},
  ): Promise<{ session: ActiveSession; refreshToken: string }> {
    const twoFactorVerified = options.twoFactorVerified === true;
    const _id = new Types.ObjectId();
    const secret = randomToken();
    await this.sessions.create({
      _id,
      user: new Types.ObjectId(claims.userId),
      role: claims.role,
      patientId: claims.patientId ? new Types.ObjectId(claims.patientId) : null,
      doctorId: claims.doctorId ? new Types.ObjectId(claims.doctorId) : null,
      refreshTokenHash: this.hasher.hash(secret),
      expiresAt: new Date(Date.now() + this.ttlMs),
      lastUsedAt: new Date(),
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
      ip: meta.ip ?? null,
      twoFactorVerified,
    });
    return {
      session: {
        id: _id.toString(),
        userId: claims.userId,
        role: claims.role,
        patientId: claims.patientId ?? undefined,
        doctorId: claims.doctorId ?? undefined,
        twoFactorVerified,
      },
      refreshToken: `${_id.toString()}.${secret}`,
    };
  }

  /**
   * Exchanges a refresh token for a new one (rotation). Presenting the token that was
   * just rotated out means it leaked or was replayed: the whole session is revoked.
   * Any other wrong secret is simply refused, so knowing a session id (it is not a
   * secret) is not enough to end someone's session.
   */
  async rotate(
    refreshToken: string,
  ): Promise<{ session: ActiveSession; refreshToken: string } | null> {
    const parts = splitRefreshToken(refreshToken);
    if (!parts) return null;

    const current = await this.sessions
      .findById(parts.sessionId)
      .select('+refreshTokenHash +previousRefreshTokenHash')
      .lean();
    if (!current || current.revokedAt || current.expiresAt <= new Date())
      return null;

    if (!this.hasher.matches(parts.secret, current.refreshTokenHash)) {
      const replayed =
        current.previousRefreshTokenHash !== null &&
        current.previousRefreshTokenHash !== undefined &&
        this.hasher.matches(parts.secret, current.previousRefreshTokenHash);
      if (replayed) await this.revoke(parts.sessionId, 'refresh_token_reuse');
      return null;
    }

    const secret = randomToken();
    // Conditional on the old hash: of two concurrent refreshes with the same token, one wins.
    const result = await this.sessions.updateOne(
      {
        _id: current._id,
        refreshTokenHash: current.refreshTokenHash,
        revokedAt: null,
      },
      {
        $set: {
          refreshTokenHash: this.hasher.hash(secret),
          previousRefreshTokenHash: current.refreshTokenHash,
          lastUsedAt: new Date(),
        },
      },
    );
    if (result.modifiedCount !== 1) return null; // lost a race with another refresh or a revocation

    return {
      session: this.toActive(current),
      refreshToken: `${current._id.toString()}.${secret}`,
    };
  }

  /** The check behind every authenticated request: one lookup by primary key. */
  async findActive(
    sessionId: string,
    userId: string,
  ): Promise<ActiveSession | null> {
    if (!isValidObjectId(sessionId)) return null;
    const session = await this.sessions.findById(sessionId).lean();
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      session.user.toString() !== userId
    ) {
      return null;
    }
    return this.toActive(session);
  }

  async revoke(
    sessionId: string,
    reason: RevokeReason,
    userId?: string,
  ): Promise<boolean> {
    if (!isValidObjectId(sessionId)) return false;
    const filter: Record<string, unknown> = { _id: sessionId, revokedAt: null };
    if (userId) filter.user = new Types.ObjectId(userId);
    const result = await this.sessions.updateOne(filter, {
      $set: { revokedAt: new Date(), revokedReason: reason },
    });
    if (result.modifiedCount > 0)
      this.endedSubject.next({ sessionIds: [sessionId] });
    return result.modifiedCount > 0;
  }

  /** The user turned two-factor on in this session: it counts as verified. */
  async markTwoFactorVerified(sessionId: string): Promise<void> {
    if (!isValidObjectId(sessionId)) return;
    await this.sessions.updateOne(
      { _id: sessionId, revokedAt: null },
      { $set: { twoFactorVerified: true } },
    );
  }

  async revokeAllForUser(
    userId: string,
    reason: RevokeReason,
    exceptSessionId?: string,
  ): Promise<number> {
    const filter: Record<string, unknown> = {
      user: new Types.ObjectId(userId),
      revokedAt: null,
    };
    if (exceptSessionId)
      filter._id = { $ne: new Types.ObjectId(exceptSessionId) };
    const result = await this.sessions.updateMany(filter, {
      $set: { revokedAt: new Date(), revokedReason: reason },
    });
    if (result.modifiedCount > 0)
      this.endedSubject.next({ userId, exceptSessionId });
    return result.modifiedCount;
  }

  listActiveForUser(userId: string) {
    return this.sessions
      .find({
        user: new Types.ObjectId(userId),
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      })
      .sort({ lastUsedAt: -1 })
      .lean();
  }

  private toActive(session: {
    _id: Types.ObjectId;
    user: Types.ObjectId;
    role: Role;
    patientId?: Types.ObjectId | null;
    doctorId?: Types.ObjectId | null;
    twoFactorVerified?: boolean;
  }): ActiveSession {
    return {
      id: session._id.toString(),
      userId: session.user.toString(),
      role: session.role,
      patientId: session.patientId?.toString(),
      doctorId: session.doctorId?.toString(),
      twoFactorVerified: session.twoFactorVerified === true,
    };
  }
}
