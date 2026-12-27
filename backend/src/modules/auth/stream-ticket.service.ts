import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { AuthenticatedUser } from '../../common/types/authenticated-user';
import { SecretHasher } from '../security/secret-hasher.service';
import type { AccessTokenPayload } from './access-token';

export const STREAM_TICKET_TTL_SECONDS = 60;

interface TicketPayload extends AccessTokenPayload {
  typ: 'stream';
}

/**
 * Tickets for event streams. They carry the same session as the access token that
 * asked for them, are signed with their own key (so they can't pass as access tokens
 * anywhere else) and expire after a minute: long enough to open the stream.
 */
@Injectable()
export class StreamTicketService {
  private readonly key: string;

  constructor(
    private readonly jwt: JwtService,
    hasher: SecretHasher,
  ) {
    this.key = hasher.hash('stream-ticket-signing-key');
  }

  async issue(
    user: AuthenticatedUser,
  ): Promise<{ ticket: string; expiresIn: number }> {
    const payload: TicketPayload = {
      sub: user.id,
      sid: user.sessionId,
      role: user.role,
      typ: 'stream',
    };
    return {
      ticket: await this.jwt.signAsync(payload, {
        secret: this.key,
        expiresIn: STREAM_TICKET_TTL_SECONDS,
        algorithm: 'HS256',
      }),
      expiresIn: STREAM_TICKET_TTL_SECONDS,
    };
  }

  async verify(ticket: string): Promise<AccessTokenPayload> {
    try {
      const payload = await this.jwt.verifyAsync<TicketPayload>(ticket, {
        secret: this.key,
        algorithms: ['HS256'],
      });
      if (payload.typ !== 'stream') throw new Error('wrong token type');
      return payload;
    } catch {
      throw new UnauthorizedException('Invalid or expired stream ticket');
    }
  }
}
