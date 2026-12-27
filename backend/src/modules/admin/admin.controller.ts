import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/constants/role.enum';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { Paginated } from '../../common/dto/paginated';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { Actor } from '../../common/types/authenticated-user';
import {
  InviteSentResponse,
  RevokedSessionsResponse,
} from '../../common/dto/common.response';
import { AdminUserResponse, UserResponse } from '../users/dto/user.response';
import { PasswordDto } from '../auth/dto/two-factor.dto';
import { TwoFactorService } from '../auth/two-factor.service';
import { AdminService } from './admin.service';
import { TrashItemResponse } from './dto/trash.response';
import { AdminDoctorResponse } from '../doctors/dto/doctor.response';
import { ListDoctorsQueryDto } from '../doctors/dto/list-doctors-query.dto';
import {
  CreateAdminAccountDto,
  CreateDoctorAccountDto,
  CreateStaffAccountDto,
  SetBranchDto,
  UpdateUserByAdminDto,
  ListUsersQueryDto,
  SetBlockedDto,
  StatsQueryDto,
  TrashParamsDto,
  TrashQueryDto,
} from './dto/admin.dto';
import {
  ClinicIdentityResponse,
  UpdateClinicIdentityDto,
} from './dto/clinic-identity.dto';
import {
  CreatedAccountResponse,
  CreatedDoctorResponse,
  StatsResponse,
} from './dto/stats.response';
import { StatsService } from './stats.service';
import { ClinicSettingsService } from '../settings/clinic-settings.service';
import {
  RescheduleSettingsResponse,
  UpdateClinicRescheduleDto,
  UpdateDoctorRescheduleDto,
} from '../settings/dto/reschedule-settings.response';
import { DoctorsService } from '../doctors/doctors.service';

@ApiTags('Admin')
@ApiBearerAuth()
@Roles(Role.Admin)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly statsService: StatsService,
    private readonly twoFactor: TwoFactorService,
    private readonly settings: ClinicSettingsService,
    private readonly doctorsService: DoctorsService,
  ) {}

  /** Creates a doctor account + profile and emails the doctor a set-password code. */
  @Post('doctors')
  createDoctor(
    @CurrentUser() actor: Actor,
    @Body() dto: CreateDoctorAccountDto,
  ): Promise<CreatedDoctorResponse> {
    return this.admin.createDoctor(actor, dto);
  }

  @Post('doctors/:id/invite')
  @HttpCode(HttpStatus.OK)
  resendInvite(
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<InviteSentResponse> {
    return this.admin.resendDoctorInvite(id);
  }

  /** Every doctor, including blocked ones, with account state (invitation pending = never signed in). */
  @Get('doctors')
  @ApiPaginatedResponse(AdminDoctorResponse)
  listDoctors(
    @Query() query: ListDoctorsQueryDto,
  ): Promise<Paginated<AdminDoctorResponse>> {
    return this.admin.listDoctors(query);
  }

  /** Creates a front-desk account and emails a set-password code. */
  @Post('receptionists')
  createReceptionist(
    @CurrentUser() actor: Actor,
    @Body() dto: CreateStaffAccountDto,
  ): Promise<CreatedAccountResponse> {
    return this.admin.createReceptionist(actor, dto);
  }

  /** Creates a lab/imaging account (orders and results only) and emails a set-password code. */
  @Post('lab-staff')
  createLabStaff(
    @CurrentUser() actor: Actor,
    @Body() dto: CreateStaffAccountDto,
  ): Promise<CreatedAccountResponse> {
    return this.admin.createLabStaff(actor, dto);
  }

  /**
   * Another administrator (confirmed with your password); they set their own password
   * with the emailed code.
   */
  @Post('admins')
  createAdmin(
    @CurrentUser() actor: Actor,
    @Body() dto: CreateAdminAccountDto,
  ): Promise<CreatedAccountResponse> {
    return this.admin.createAdmin(actor, dto);
  }

  /** Emails a fresh set-password code (staff and desk-registered patients). */
  @Post('users/:id/invite')
  @HttpCode(HttpStatus.OK)
  resendAccountInvite(
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<InviteSentResponse> {
    return this.admin.resendInvite(id);
  }

  /**
   * Turns off two-factor authentication for a user who lost their phone and codes.
   * Confirmed with the admin's own password; not for admin accounts (use the CLI).
   */
  @Post('users/:id/2fa/reset')
  @HttpCode(HttpStatus.NO_CONTENT)
  resetTwoFactor(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: PasswordDto,
  ): Promise<void> {
    return this.twoFactor.adminReset(actor, id, dto.password);
  }

  @Get('users')
  @ApiPaginatedResponse(UserResponse)
  listUsers(
    @Query() query: ListUsersQueryDto,
  ): Promise<Paginated<UserResponse>> {
    return this.admin.listUsers(query);
  }

  @Get('users/:id')
  getUser(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<AdminUserResponse> {
    return this.admin.getUser(actor, id);
  }

  /**
   * Corrects any account's name, email, phone, address, gender, date of birth or
   * language. A new email for an account in use tells the old address and signs the
   * user out everywhere; an account not yet activated gets a fresh invitation.
   */
  @Patch('users/:id')
  updateUser(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateUserByAdminDto,
  ): Promise<AdminUserResponse> {
    return this.admin.updateUser(actor, id, dto);
  }

  /** Signs the user out on every device. */
  @Post('users/:id/sessions/revoke')
  @HttpCode(HttpStatus.OK)
  revokeSessions(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<RevokedSessionsResponse> {
    return this.admin.revokeSessions(actor, id);
  }

  /** A receptionist's or lab account's branch (their default view); null for all. */
  @Patch('users/:id/branch')
  setBranch(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: SetBranchDto,
  ): Promise<UserResponse> {
    return this.admin.setBranch(actor, id, dto.branchId ?? null);
  }

  @Patch('users/:id/block')
  setBlocked(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: SetBlockedDto,
  ): Promise<UserResponse> {
    return this.admin.setBlocked(actor, id, dto);
  }


  /** The clinic's own registration numbers and the line printed on its documents. */
  @Get('clinic-identity')
  clinicIdentity(): Promise<ClinicIdentityResponse> {
    return this.settings.identity();
  }

  /** Sets any of them; an empty string clears one. */
  @Patch('clinic-identity')
  updateClinicIdentity(
    @CurrentUser() actor: Actor,
    @Body() dto: UpdateClinicIdentityDto,
  ): Promise<ClinicIdentityResponse> {
    return this.settings.setIdentity(actor, dto);
  }

  /** How a reschedule behaves: the clinic default and each doctor's own setting. */
  @Get('reschedule-settings')
  async rescheduleSettings(): Promise<RescheduleSettingsResponse> {
    const clinicDefault = await this.settings.rescheduleMode();
    const page = await this.doctorsService.list({ page: 1, limit: 100 }, true);
    return {
      clinicDefault,
      doctors: page.data.map((doctor) => {
        const own = doctor.rescheduleMode ?? 'inherit';
        return {
          id: doctor.id,
          name: doctor.name,
          specialization: doctor.specialization,
          mode: own,
          effective: own === 'inherit' ? clinicDefault : own,
        };
      }),
    };
  }

  /** What a reschedule does for every doctor who follows the clinic setting. */
  @Patch('reschedule-settings')
  async setClinicReschedule(
    @CurrentUser() actor: Actor,
    @Body() dto: UpdateClinicRescheduleDto,
  ): Promise<RescheduleSettingsResponse> {
    await this.settings.setRescheduleMode(actor, dto.mode);
    return this.rescheduleSettings();
  }

  /** One doctor's own setting (`inherit` follows the clinic). */
  @Patch('doctors/:id/reschedule')
  async setDoctorReschedule(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateDoctorRescheduleDto,
  ): Promise<{ id: string; mode: string; effective: string }> {
    await this.doctorsService.setRescheduleMode(id, dto.mode);
    const clinicDefault = await this.settings.rescheduleMode();
    return {
      id,
      mode: dto.mode,
      effective: dto.mode === 'inherit' ? clinicDefault : dto.mode,
    };
  }

  @Get('stats')
  stats(@Query() query: StatsQueryDto): Promise<StatsResponse> {
    return this.statsService.stats(query);
  }

  /** Soft-deleted appointments, visits, prescriptions or files. */
  @Get('trash')
  @ApiPaginatedResponse(TrashItemResponse)
  listTrash(
    @CurrentUser() actor: Actor,
    @Query() query: TrashQueryDto,
  ): Promise<Paginated<unknown>> {
    return this.admin.listTrash(actor, query.entity, query.page, query.limit);
  }

  @Post('trash/:entity/:id/restore')
  @HttpCode(HttpStatus.OK)
  restore(
    @CurrentUser() actor: Actor,
    @Param() params: TrashParamsDto,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<unknown> {
    return this.admin.restore(actor, params.entity, id);
  }

  /** Permanent deletion (files are also removed from storage). */
  @Delete('trash/:entity/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  purge(
    @CurrentUser() actor: Actor,
    @Param() params: TrashParamsDto,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<void> {
    return this.admin.purge(actor, params.entity, id);
  }
}
