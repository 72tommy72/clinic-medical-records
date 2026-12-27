import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/constants/role.enum';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { Paginated } from '../../common/dto/paginated';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { Actor } from '../../common/types/authenticated-user';
import { DoctorResponse } from './dto/doctor.response';
import { ListDoctorsQueryDto } from './dto/list-doctors-query.dto';
import { AdminUpdateDoctorDto, UpdateDoctorDto } from './dto/update-doctor.dto';
import { DoctorsService } from './doctors.service';

/**
 * The doctor directory is public (name, specialty, schedule — no personal data),
 * so patients can browse before signing in. Doctor accounts are created by admins
 * (POST /admin/doctors).
 */
@ApiTags('Doctors')
@Controller('doctors')
export class DoctorsController {
  constructor(private readonly doctors: DoctorsService) {}

  @Public()
  @Get()
  @ApiPaginatedResponse(DoctorResponse)
  list(
    @Query() query: ListDoctorsQueryDto,
  ): Promise<Paginated<DoctorResponse>> {
    return this.doctors.list(query);
  }

  @Public()
  @Get('specializations')
  specializations(): Promise<string[]> {
    return this.doctors.specializations();
  }

  @ApiBearerAuth()
  @Roles(Role.Doctor)
  @Get('me')
  async me(@CurrentUser() actor: Actor): Promise<DoctorResponse> {
    return this.doctors.toResponse(
      await this.doctors.getById(this.requireDoctorId(actor)),
    );
  }

  /** A doctor edits their own specialty, bio, slot length and weekly schedule. */
  @ApiBearerAuth()
  @Roles(Role.Doctor)
  @Patch('me')
  async updateMe(
    @CurrentUser() actor: Actor,
    @Body() dto: UpdateDoctorDto,
  ): Promise<DoctorResponse> {
    return this.doctors.toResponse(
      await this.doctors.update(actor, this.requireDoctorId(actor), dto),
    );
  }

  @Public()
  @Get(':id')
  async get(
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<DoctorResponse> {
    return this.doctors.toResponse(await this.doctors.getById(id));
  }

  @ApiBearerAuth()
  @Roles(Role.Admin)
  @Patch(':id')
  async update(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: AdminUpdateDoctorDto,
  ): Promise<DoctorResponse> {
    return this.doctors.toResponse(await this.doctors.update(actor, id, dto));
  }

  private requireDoctorId(actor: Actor): string {
    if (!actor.doctorId)
      throw new ForbiddenException('No doctor profile for this account');
    return actor.doctorId;
  }
}
