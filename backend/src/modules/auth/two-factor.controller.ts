import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AllowWithoutTwoFactor } from '../../common/decorators/allow-without-2fa.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { StrictThrottle } from '../../common/decorators/strict-throttle.decorator';
import type { Actor } from '../../common/types/authenticated-user';
import {
  PasswordAndCodeDto,
  PasswordDto,
  RecoveryCodesResponse,
  TwoFactorCodeDto,
  TwoFactorSetupResponse,
} from './dto/two-factor.dto';
import { TwoFactorService } from './two-factor.service';

/**
 * Two-factor authentication for the signed-in account (any role):
 * setup → enable (returns recovery codes) → disable or new recovery codes. Reachable
 * before two-factor is on, for roles that must use it (REQUIRE_2FA_ROLES); those
 * roles can't turn it off.
 */
@ApiTags('Account')
@ApiBearerAuth()
@AllowWithoutTwoFactor()
@Controller('users/me/2fa')
export class TwoFactorController {
  constructor(private readonly twoFactor: TwoFactorService) {}

  /** Asks for the password again; returns the secret and a QR-code URI. */
  @StrictThrottle()
  @Post('setup')
  @HttpCode(HttpStatus.OK)
  setup(
    @CurrentUser() actor: Actor,
    @Body() dto: PasswordDto,
  ): Promise<TwoFactorSetupResponse> {
    return this.twoFactor.setup(actor, dto.password);
  }

  /** Confirms with the first code from the app. Other devices are signed out. */
  @StrictThrottle()
  @Post('enable')
  @HttpCode(HttpStatus.OK)
  enable(
    @CurrentUser() actor: Actor,
    @Body() dto: TwoFactorCodeDto,
  ): Promise<RecoveryCodesResponse> {
    return this.twoFactor.enable(actor, dto.code);
  }

  @StrictThrottle()
  @Post('disable')
  @HttpCode(HttpStatus.NO_CONTENT)
  disable(
    @CurrentUser() actor: Actor,
    @Body() dto: PasswordAndCodeDto,
  ): Promise<void> {
    return this.twoFactor.disable(actor, dto.password, dto.code);
  }

  /** Replaces all recovery codes (the old ones stop working). */
  @StrictThrottle()
  @Post('recovery-codes')
  @HttpCode(HttpStatus.OK)
  recoveryCodes(
    @CurrentUser() actor: Actor,
    @Body() dto: PasswordAndCodeDto,
  ): Promise<RecoveryCodesResponse> {
    return this.twoFactor.regenerateRecoveryCodes(
      actor,
      dto.password,
      dto.code,
    );
  }
}
