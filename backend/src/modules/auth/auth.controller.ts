import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AllowWithoutTwoFactor } from '../../common/decorators/allow-without-2fa.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { StrictThrottle } from '../../common/decorators/strict-throttle.decorator';
import type { Actor } from '../../common/types/authenticated-user';
import { AuthService } from './auth.service';
import {
  AuthTokensResponse,
  MessageResponse,
  StreamTicketResponse,
} from './dto/auth.response';
import { ConfirmEmailQueryDto } from './dto/confirm-email-query.dto';
import { EmailDto } from './dto/email.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh.dto';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import {
  TwoFactorChallengeResponse,
  TwoFactorLoginDto,
} from './dto/two-factor.dto';
import { StreamTicketService } from './stream-ticket.service';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly tickets: StreamTicketService,
  ) {}

  /** Creates a patient account. Doctor and admin accounts are created by admins. */
  @Public()
  @StrictThrottle()
  @Post('register')
  register(
    @Body() dto: RegisterDto,
  ): Promise<MessageResponse & { email: string }> {
    return this.auth.register(dto);
  }

  /** Target of the link in the confirmation email (or called by the frontend with the same token). */
  @Public()
  @StrictThrottle()
  @Get('confirm-email')
  confirmEmail(@Query() query: ConfirmEmailQueryDto): Promise<MessageResponse> {
    return this.auth.confirmEmail(query.token);
  }

  @Public()
  @StrictThrottle()
  @Post('resend-confirmation')
  @HttpCode(HttpStatus.OK)
  resendConfirmation(@Body() dto: EmailDto): Promise<MessageResponse> {
    return this.auth.resendConfirmation(dto.email);
  }

  @Public()
  @StrictThrottle()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(
    @Body() dto: LoginDto,
    @Req() req: Request,
  ): Promise<AuthTokensResponse | TwoFactorChallengeResponse> {
    return this.auth.login(dto, {
      userAgent: req.get('user-agent'),
      ip: req.ip,
    });
  }

  /** Second sign-in step for accounts with two-factor authentication. */
  @Public()
  @StrictThrottle()
  @Post('login/2fa')
  @HttpCode(HttpStatus.OK)
  loginWithSecondFactor(
    @Body() dto: TwoFactorLoginDto,
    @Req() req: Request,
  ): Promise<AuthTokensResponse> {
    return this.auth.loginWithSecondFactor(dto, {
      userAgent: req.get('user-agent'),
      ip: req.ip,
    });
  }

  /** Exchanges a refresh token for a new access token and a new refresh token. */
  @Public()
  @StrictThrottle()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(@Body() dto: RefreshTokenDto): Promise<AuthTokensResponse> {
    return this.auth.refresh(dto.refreshToken);
  }

  @ApiBearerAuth()
  @AllowWithoutTwoFactor()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  logout(@CurrentUser() actor: Actor): Promise<void> {
    return this.auth.logout(actor.sessionId);
  }

  /**
   * A one-minute ticket for opening an event stream with EventSource, which can't
   * send the Authorization header: GET /appointments/queue/stream?ticket=….
   */
  @ApiBearerAuth()
  @Post('stream-ticket')
  @HttpCode(HttpStatus.OK)
  streamTicket(@CurrentUser() actor: Actor): Promise<StreamTicketResponse> {
    return this.tickets.issue(actor);
  }

  /** Signs out every device, including this one. */
  @ApiBearerAuth()
  @AllowWithoutTwoFactor()
  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  logoutAll(@CurrentUser() actor: Actor): Promise<void> {
    return this.auth.logoutAll(actor.id);
  }

  @Public()
  @StrictThrottle()
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  forgotPassword(@Body() dto: EmailDto): Promise<MessageResponse> {
    return this.auth.forgotPassword(dto.email);
  }

  /** Also used by newly invited doctors to choose their first password. */
  @Public()
  @StrictThrottle()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  resetPassword(@Body() dto: ResetPasswordDto): Promise<MessageResponse> {
    return this.auth.resetPassword(dto);
  }
}
