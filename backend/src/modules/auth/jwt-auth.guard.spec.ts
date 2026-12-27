import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ALLOW_WITHOUT_2FA_KEY } from '../../common/decorators/allow-without-2fa.decorator';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Role } from '../../common/constants/role.enum';
import type { SessionsService } from '../sessions/sessions.service';
import type { SecretHasher } from '../security/secret-hasher.service';
import { ALLOW_STREAM_TICKET_KEY } from '../../common/decorators/stream-ticket.decorator';
import { JwtAuthGuard } from './jwt-auth.guard';
import { StreamTicketService } from './stream-ticket.service';
import { TwoFactorPolicy } from './two-factor-policy';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';

const SECRET = 's'.repeat(32);

describe('JwtAuthGuard', () => {
  const jwt = new JwtService({
    secret: SECRET,
    signOptions: { expiresIn: '5m' },
  });
  const reflector = new Reflector();
  const findActive = jest.fn();
  const tickets = new StreamTicketService(jwt, {
    hash: (v: string) => `hashed:${v}:with-a-long-enough-test-key`,
  } as unknown as SecretHasher);
  const guard = new JwtAuthGuard(
    reflector,
    jwt,
    { findActive } as unknown as SessionsService,
    tickets,
    new TwoFactorPolicy({
      get: () => 'admin',
    } as unknown as ConfigService<Env, true>),
  );

  const context = (
    authorization?: string,
    request: Record<string, unknown> = {},
  ) => {
    Object.assign(request, { headers: { authorization } }, request);
    return {
      getHandler: () => () => undefined,
      getClass: () => class {},
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
  };

  beforeEach(() => {
    findActive.mockReset();
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
  });

  it('lets public routes through without a token', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(true);
    await expect(guard.canActivate(context())).resolves.toBe(true);
  });

  it('rejects missing, malformed and wrongly signed tokens', async () => {
    await expect(guard.canActivate(context())).rejects.toThrow(
      'Missing access token',
    );
    await expect(guard.canActivate(context('Token abc'))).rejects.toThrow(
      UnauthorizedException,
    );
    const forged = new JwtService({ secret: 'x'.repeat(32) }).sign({
      sub: 'u',
      sid: 's',
      role: Role.Admin,
    });
    await expect(
      guard.canActivate(context(`Bearer ${forged}`)),
    ).rejects.toThrow('Invalid or expired access token');
  });

  it('rejects a valid token whose session was revoked', async () => {
    findActive.mockResolvedValue(null);
    const token = jwt.sign({ sub: 'u1', sid: 's1', role: Role.Patient });
    await expect(guard.canActivate(context(`Bearer ${token}`))).rejects.toThrow(
      'Session expired or revoked',
    );
    expect(findActive).toHaveBeenCalledWith('s1', 'u1');
  });

  it('attaches the caller from the session, not from token claims', async () => {
    findActive.mockResolvedValue({
      id: 's1',
      userId: 'u1',
      role: Role.Patient,
      patientId: 'p1',
    });
    const token = jwt.sign({ sub: 'u1', sid: 's1', role: Role.Admin }); // role claim is ignored
    const request: Record<string, unknown> = {};
    await expect(
      guard.canActivate(context(`Bearer ${token}`, request)),
    ).resolves.toBe(true);
    expect(request.user).toEqual({
      id: 'u1',
      role: Role.Patient,
      sessionId: 's1',
      patientId: 'p1',
      doctorId: undefined,
    });
  });

  it('accepts a stream ticket, only on stream routes and never as a bearer token', async () => {
    findActive.mockResolvedValue({ id: 's1', userId: 'u1', role: Role.Doctor });
    const { ticket } = await tickets.issue({
      id: 'u1',
      role: Role.Doctor,
      sessionId: 's1',
    });
    // A route that doesn't allow tickets.
    await expect(
      guard.canActivate(context(undefined, { query: { ticket } })),
    ).rejects.toThrow('Missing access token');
    // A stream route.
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockImplementation((key) =>
        key === ALLOW_STREAM_TICKET_KEY ? true : undefined,
      );
    const request: Record<string, unknown> = { query: { ticket } };
    await expect(guard.canActivate(context(undefined, request))).resolves.toBe(
      true,
    );
    expect(findActive).toHaveBeenCalledWith('s1', 'u1');
    // An access token is not a ticket, and a ticket is not an access token.
    const access = jwt.sign({ sub: 'u1', sid: 's1', role: Role.Doctor });
    await expect(
      guard.canActivate(context(undefined, { query: { ticket: access } })),
    ).rejects.toThrow('Invalid or expired stream ticket');
    await expect(
      guard.canActivate(context(`Bearer ${ticket}`)),
    ).rejects.toThrow('Invalid or expired access token');
  });

  it('keeps a role that must use two-factor on the setup routes until it is on', async () => {
    const token = jwt.sign({ sub: 'u1', sid: 's1', role: Role.Admin });
    findActive.mockResolvedValue({
      id: 's1',
      userId: 'u1',
      role: Role.Admin,
      twoFactorVerified: false,
    });
    await expect(guard.canActivate(context(`Bearer ${token}`))).rejects.toThrow(
      ForbiddenException,
    );
    // A route marked @AllowWithoutTwoFactor() (setup, GET /users/me, sign-out).
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockImplementation((key) =>
        key === ALLOW_WITHOUT_2FA_KEY ? true : undefined,
      );
    await expect(guard.canActivate(context(`Bearer ${token}`))).resolves.toBe(
      true,
    );
    // Verified sessions, and roles the policy doesn't name, go everywhere.
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
    findActive.mockResolvedValue({
      id: 's1',
      userId: 'u1',
      role: Role.Admin,
      twoFactorVerified: true,
    });
    await expect(guard.canActivate(context(`Bearer ${token}`))).resolves.toBe(
      true,
    );
    const doctor = jwt.sign({ sub: 'u2', sid: 's2', role: Role.Doctor });
    findActive.mockResolvedValue({
      id: 's2',
      userId: 'u2',
      role: Role.Doctor,
      twoFactorVerified: false,
    });
    await expect(guard.canActivate(context(`Bearer ${doctor}`))).resolves.toBe(
      true,
    );
  });
});
