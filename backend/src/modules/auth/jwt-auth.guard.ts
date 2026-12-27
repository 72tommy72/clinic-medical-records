import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ALLOW_WITHOUT_2FA_KEY } from '../../common/decorators/allow-without-2fa.decorator';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ALL_ROLES } from '../../common/constants/role.enum';
import type { RequestWithUser } from '../../common/decorators/current-user.decorator';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator';
import { ALLOW_STREAM_TICKET_KEY } from '../../common/decorators/stream-ticket.decorator';
import { SessionsService } from '../sessions/sessions.service';
import type { AccessTokenPayload } from './access-token';
import { StreamTicketService } from './stream-ticket.service';
import { TwoFactorPolicy } from './two-factor-policy';

function extractBearer(header: string | undefined): string | null {
  if (!header) return null;
  const [scheme, token, ...rest] = header.trim().split(/\s+/);
  return scheme?.toLowerCase() === 'bearer' && token && rest.length === 0
    ? token
    : null;
}

/**
 * Global authentication guard: every route requires a valid access token unless it
 * is marked @Public(). The token must verify AND its session must still be active,
 * so logout, password changes and blocking take effect immediately. For roles that
 * must use two-factor authentication (REQUIRE_2FA_ROLES), a session signed in without
 * it reaches only the routes marked @AllowWithoutTwoFactor() until it is turned on.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly sessions: SessionsService,
    private readonly tickets: StreamTicketService,
    private readonly twoFactor: TwoFactorPolicy,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const token = extractBearer(request.headers.authorization);
    let payload: AccessTokenPayload;
    if (token) {
      try {
        payload = await this.jwt.verifyAsync<AccessTokenPayload>(token);
      } catch {
        throw new UnauthorizedException('Invalid or expired access token');
      }
    } else {
      // Event streams opened by EventSource (no headers) may use a stream ticket.
      const ticket = (request.query as Record<string, unknown> | undefined)
        ?.ticket;
      const allowsTicket = this.reflector.getAllAndOverride<boolean>(
        ALLOW_STREAM_TICKET_KEY,
        [context.getHandler(), context.getClass()],
      );
      if (!allowsTicket || typeof ticket !== 'string')
        throw new UnauthorizedException('Missing access token');
      payload = await this.tickets.verify(ticket);
    }
    if (
      typeof payload?.sub !== 'string' ||
      typeof payload.sid !== 'string' ||
      !ALL_ROLES.includes(payload.role)
    ) {
      throw new UnauthorizedException('Invalid access token');
    }

    const session = await this.sessions.findActive(payload.sid, payload.sub);
    if (!session) throw new UnauthorizedException('Session expired or revoked');
    if (
      this.twoFactor.setupRequired(session.role, session.twoFactorVerified) &&
      !this.reflector.getAllAndOverride<boolean>(ALLOW_WITHOUT_2FA_KEY, [
        context.getHandler(),
        context.getClass(),
      ])
    )
      throw new ForbiddenException({
        message:
          'Your role must use two-factor authentication: turn it on (POST /users/me/2fa/setup, then /users/me/2fa/enable) to continue',
        details: { reason: 'two_factor_required' },
      });

    request.user = {
      id: session.userId,
      role: session.role,
      sessionId: session.id,
      patientId: session.patientId,
      doctorId: session.doctorId,
      twoFactorVerified: session.twoFactorVerified,
    };
    return true;
  }
}
