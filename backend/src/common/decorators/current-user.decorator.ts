import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Actor, AuthenticatedUser } from '../types/authenticated-user';

export type RequestWithUser = Request & {
  user?: AuthenticatedUser;
  id?: string | number;
};

/**
 * Injects the authenticated caller together with the request id and client IP,
 * which services pass on to the audit log.
 */
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Actor => {
    const request = ctx.switchToHttp().getRequest<RequestWithUser>();
    if (!request.user) {
      throw new UnauthorizedException();
    }
    return {
      ...request.user,
      requestId: request.id !== undefined ? String(request.id) : undefined,
      ip: request.ip,
    };
  },
);
