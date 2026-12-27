import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../constants/role.enum';
import { RolesGuard } from './roles.guard';

function context(user?: { role: Role }): ExecutionContext {
  return {
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  const reflector = new Reflector();
  const guard = new RolesGuard(reflector);

  afterEach(() => jest.restoreAllMocks());

  const withMetadata = (
    isPublic: boolean | undefined,
    roles: Role[] | undefined,
  ) =>
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockImplementation((key: unknown) =>
        key === 'isPublic' ? isPublic : roles,
      );

  it('allows routes without @Roles', () => {
    withMetadata(undefined, undefined);
    expect(guard.canActivate(context({ role: Role.Patient }))).toBe(true);
  });

  it('allows matching roles', () => {
    withMetadata(undefined, [Role.Doctor, Role.Admin]);
    expect(guard.canActivate(context({ role: Role.Admin }))).toBe(true);
  });

  it('answers 403 (not 401) for other roles', () => {
    withMetadata(undefined, [Role.Admin]);
    expect(() => guard.canActivate(context({ role: Role.Doctor }))).toThrow(
      ForbiddenException,
    );
  });

  it('skips public routes', () => {
    withMetadata(true, [Role.Admin]);
    expect(guard.canActivate(context())).toBe(true);
  });
});
