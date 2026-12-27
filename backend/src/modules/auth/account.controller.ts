import { changedFields } from '../../common/utils/changed-fields';
import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AllowWithoutTwoFactor } from '../../common/decorators/allow-without-2fa.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { Actor } from '../../common/types/authenticated-user';
import { AuditService } from '../audit/audit.service';
import { UpdateMeDto } from '../users/dto/update-me.dto';
import { MeResponse, UserResponse } from '../users/dto/user.response';
import { toUserResponse } from '../users/users.mapper';
import { UsersService } from '../users/users.service';
import { TwoFactorPolicy } from './two-factor-policy';

/** The signed-in user's own profile and notification settings. */
@ApiTags('Account')
@ApiBearerAuth()
@Controller('users/me')
export class AccountController {
  constructor(
    private readonly users: UsersService,
    private readonly audit: AuditService,
    private readonly twoFactor: TwoFactorPolicy,
  ) {}

  /** Also answers while two-factor setup is required (`twoFactorSetupRequired`). */
  @AllowWithoutTwoFactor()
  @Get()
  async me(@CurrentUser() actor: Actor): Promise<MeResponse> {
    const user = await this.users.getById(actor.id);
    return {
      ...toUserResponse(user),
      patientId: actor.patientId,
      doctorId: actor.doctorId,
      twoFactorSetupRequired: this.twoFactor.setupRequired(
        actor.role,
        actor.twoFactorVerified === true,
      ),
    };
  }

  /** Profile and notification settings (audited: which fields changed). */
  @Patch()
  async update(
    @CurrentUser() actor: Actor,
    @Body() dto: UpdateMeDto,
  ): Promise<UserResponse> {
    const updated = await this.users.updateMe(actor.id, dto);
    await this.audit.record(actor, {
      action: 'update',
      entity: 'user',
      entityId: actor.id,
      ...(actor.patientId ? { patientId: actor.patientId } : {}),
      metadata: { fields: changedFields(dto), self: true },
    });
    return updated;
  }
}
