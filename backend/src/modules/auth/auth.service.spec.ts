import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import { Types } from 'mongoose';
import { Role } from '../../common/constants/role.enum';
import type { Env } from '../../config/env';
import type { MailService } from '../../infrastructure/mail/mail.service';
import type { DoctorsService } from '../doctors/doctors.service';
import type { PatientsService } from '../patients/patients.service';
import type { PasswordService } from '../security/password.service';
import type { SecretHasher } from '../security/secret-hasher.service';
import type { SessionsService } from '../sessions/sessions.service';
import type { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import type { TwoFactorService } from './two-factor.service';
import type { TwoFactorPolicy } from './two-factor-policy';

const CONFIG: Partial<Env> = { JWT_ACCESS_TTL: '15m', CLINIC_NAME: 'Clinic' };

function setup(user: Record<string, unknown> | null) {
  const users = {
    findWithPasswordByEmail: jest.fn().mockResolvedValue(user),
    findById: jest.fn().mockResolvedValue(user),
    touchLastLogin: jest.fn(),
  };
  const passwords = {
    verify: jest.fn((plain: string, hash: string) =>
      Promise.resolve(plain === 'right' && hash === 'HASH'),
    ),
    hash: jest.fn().mockResolvedValue('DUMMY'),
  };
  const doctors = { findIdByUserId: jest.fn().mockResolvedValue(null) };
  const patients = { findIdByUserId: jest.fn().mockResolvedValue('p1') };
  const sessions = {
    create: jest.fn().mockResolvedValue({
      session: { id: 's1', userId: 'u1', role: Role.Patient, patientId: 'p1' },
      refreshToken: 's1.secret',
    }),
    revoke: jest.fn(),
  };
  const twoFactor = {
    issueChallenge: jest.fn().mockResolvedValue({
      twoFactorRequired: true,
      challengeToken: 'challenge',
      expiresIn: 300,
    }),
  };
  const service = new AuthService(
    users as unknown as UsersService,
    patients as unknown as PatientsService,
    doctors as unknown as DoctorsService,
    sessions as unknown as SessionsService,
    passwords as unknown as PasswordService,
    {} as SecretHasher,
    { signAsync: jest.fn().mockResolvedValue('jwt') } as unknown as JwtService,
    {} as MailService,
    twoFactor as unknown as TwoFactorService,
    { setupRequired: () => false } as unknown as TwoFactorPolicy,
    { get: (key: keyof Env) => CONFIG[key] } as unknown as ConfigService<
      Env,
      true
    >,
  );
  return { service, users, passwords, sessions, twoFactor };
}

const account = (overrides: Record<string, unknown> = {}) => ({
  _id: new Types.ObjectId(),
  name: 'A',
  email: 'a@b.c',
  role: Role.Patient,
  passwordHash: 'HASH',
  isConfirmed: true,
  isBlocked: false,
  createdAt: new Date(),
  ...overrides,
});

describe('AuthService.login', () => {
  const meta = { ip: '127.0.0.1' };

  it('still runs a bcrypt comparison when the email is unknown (no timing oracle)', async () => {
    const { service, passwords } = setup(null);
    await expect(
      service.login({ email: 'x@y.z', password: 'right' }, meta),
    ).rejects.toThrow(UnauthorizedException);
    expect(passwords.verify).toHaveBeenCalledWith('right', 'DUMMY');
  });

  it('rejects a wrong password with the same error as an unknown email', async () => {
    const { service } = setup(account());
    await expect(
      service.login({ email: 'a@b.c', password: 'wrong' }, meta),
    ).rejects.toThrow('Invalid email or password');
  });

  it('checks blocked before unconfirmed, and only after the password', async () => {
    await expect(
      setup(account({ isBlocked: true, isConfirmed: false })).service.login(
        { email: 'a@b.c', password: 'right' },
        meta,
      ),
    ).rejects.toThrow('This account is blocked');
    await expect(
      setup(account({ isConfirmed: false })).service.login(
        { email: 'a@b.c', password: 'right' },
        meta,
      ),
    ).rejects.toThrow('Email address is not confirmed');
  });

  it('refuses doctor accounts without a profile', async () => {
    const { service } = setup(account({ role: Role.Doctor }));
    await expect(
      service.login({ email: 'a@b.c', password: 'right' }, meta),
    ).rejects.toThrow(ForbiddenException);
  });

  it('asks for the second factor instead of creating a session when 2FA is on', async () => {
    const { service, sessions, twoFactor } = setup(
      account({ twoFactorEnabled: true }),
    );
    await expect(
      service.login({ email: 'a@b.c', password: 'right' }, meta),
    ).resolves.toMatchObject({ twoFactorRequired: true });
    expect(twoFactor.issueChallenge).toHaveBeenCalled();
    expect(sessions.create).not.toHaveBeenCalled();
  });

  it('revokes the new session if the account was blocked while signing in', async () => {
    const { service, users, sessions } = setup(account());
    users.findById.mockResolvedValue(account({ isBlocked: true }));
    await expect(
      service.login({ email: 'a@b.c', password: 'right' }, meta),
    ).rejects.toThrow('This account is blocked');
    expect(sessions.revoke).toHaveBeenCalledWith('s1', 'blocked');
    expect(users.touchLastLogin).not.toHaveBeenCalled();
  });

  it('creates a session with the profile claims and returns both tokens', async () => {
    const { service, sessions } = setup(account());
    const result = await service.login(
      { email: 'a@b.c', password: 'right' },
      meta,
    );
    expect(sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ role: Role.Patient, patientId: 'p1' }),
      meta,
      // Signed in with the password alone.
      { twoFactorVerified: false },
    );
    expect(result).toMatchObject({
      accessToken: 'jwt',
      refreshToken: 's1.secret',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
  });
});
