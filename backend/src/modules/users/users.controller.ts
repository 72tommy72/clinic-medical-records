import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { Actor } from '../../common/types/authenticated-user';
import { SessionsService } from '../sessions/sessions.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { SessionResponse } from './dto/user.response';
import { UsersService } from './users.service';

/**
 * The signed-in user's password and sessions. Reading and editing the profile
 * (GET/PATCH /users/me) is in the auth module's AccountController, which also knows
 * the two-factor policy and audits the change. Admin user management is under /admin.
 */
@ApiTags('Account')
@ApiBearerAuth()
@Controller('users/me')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly sessions: SessionsService,
  ) {}

  /** Changes the password and signs out every other device. */
  @Patch('password')
  @HttpCode(HttpStatus.NO_CONTENT)
  async changePassword(
    @CurrentUser() actor: Actor,
    @Body() dto: ChangePasswordDto,
  ): Promise<void> {
    await this.users.changePassword(actor.id, actor.sessionId, dto);
  }

  /** Devices where this account is signed in. */
  @Get('sessions')
  async listSessions(@CurrentUser() actor: Actor): Promise<SessionResponse[]> {
    const sessions = await this.sessions.listActiveForUser(actor.id);
    return sessions.map((s) => ({
      id: s._id.toString(),
      current: s._id.toString() === actor.sessionId,
      userAgent: s.userAgent ?? null,
      ip: s.ip ?? null,
      createdAt: s.createdAt,
      lastUsedAt: s.lastUsedAt ?? null,
      expiresAt: s.expiresAt,
    }));
  }

  /** Signs out one device. */
  @Delete('sessions/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revokeSession(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<void> {
    const revoked = await this.sessions.revoke(id, 'revoked_by_user', actor.id);
    if (!revoked) throw new NotFoundException('Session not found');
  }
}
