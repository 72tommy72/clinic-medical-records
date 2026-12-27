import {
  Body,
  ConflictException,
  Controller,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/constants/role.enum';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { Actor } from '../../common/types/authenticated-user';
import { BranchesService } from '../branches/branches.service';
import { CreateBranchDto, UpdateBranchDto } from '../branches/dto/branch.dto';
import { BranchResponse } from '../branches/dto/branch.response';
import { AppointmentsService } from '../appointments/appointments.service';
import { DoctorsService } from '../doctors/doctors.service';

/** The clinic's locations: public list; admins add, edit and deactivate them. */
@ApiTags('Clinic')
@Controller('branches')
export class BranchesController {
  constructor(
    private readonly branches: BranchesService,
    private readonly doctors: DoctorsService,
    private readonly appointments: AppointmentsService,
  ) {}

  @Public()
  @Get()
  list(): Promise<BranchResponse[]> {
    return this.branches.list();
  }

  /** Admins: every branch, inactive ones included. */
  @ApiBearerAuth()
  @Roles(Role.Admin)
  @Get('all')
  listAll(): Promise<BranchResponse[]> {
    return this.branches.list(true);
  }

  @ApiBearerAuth()
  @Roles(Role.Admin)
  @Post()
  create(
    @CurrentUser() actor: Actor,
    @Body() dto: CreateBranchDto,
  ): Promise<BranchResponse> {
    return this.branches.create(actor, dto);
  }

  /**
   * Deactivating is refused while doctors' weekly hours still use the branch, or
   * patients are booked there.
   */
  @ApiBearerAuth()
  @Roles(Role.Admin)
  @Patch(':id')
  async update(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateBranchDto,
  ): Promise<BranchResponse> {
    if (dto.active === false) {
      await this.branches.getById(id);
      const [doctors, appointments] = await Promise.all([
        this.doctors.namesUsingBranch(id),
        this.appointments.upcomingAtBranch(id),
      ]);
      if (doctors.length)
        throw new ConflictException({
          message: `${doctors.length} doctor(s) still work at this branch. Move their weekly hours first.`,
          details: { doctors, appointments },
        });
      if (appointments)
        throw new ConflictException({
          message: `${appointments} upcoming appointment(s) are still at this branch. Reschedule or cancel them first.`,
          details: { doctors, appointments },
        });
    }
    const updated = await this.branches.update(actor, id, dto);
    // A doctor's hours may have been moved here while it was being closed: reopen it.
    if (dto.active === false) {
      const doctors = await this.doctors.namesUsingBranch(id);
      if (doctors.length) {
        await this.branches.update(actor, id, { active: true });
        throw new ConflictException({
          message: `${doctors.length} doctor(s) were just given hours at this branch; it stays open.`,
          details: { doctors, appointments: 0 },
        });
      }
    }
    return updated;
  }
}
