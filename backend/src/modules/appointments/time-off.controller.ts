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
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { Actor } from '../../common/types/authenticated-user';
import { Public } from '../../common/decorators/public.decorator';
import {
  CreatedTimeOffResponse,
  CreateTimeOffDto,
  TimeOffQueryDto,
  TimeOffResponse,
  UpdateTimeOffDto,
} from './dto/time-off.dto';
import { TimeOffService } from './time-off.service';

/**
 * A doctor's leave and other absences. The `me` routes are declared first so that
 * `/doctors/me/time-off` never matches `/doctors/:id/time-off`.
 */
@ApiTags('Doctors')
@ApiBearerAuth()
@Controller('doctors')
export class TimeOffController {
  constructor(private readonly timeOff: TimeOffService) {}

  @Roles(Role.Doctor)
  @Get('me/time-off')
  async listMine(
    @CurrentUser() actor: Actor,
    @Query() query: TimeOffQueryDto,
  ): Promise<TimeOffResponse[]> {
    return this.timeOff.list(await this.timeOff.resolveDoctor(actor), query);
  }

  /** 409 with `details.conflicts` when appointments fall inside, unless `cancelAppointments` is true. */
  @Roles(Role.Doctor)
  @Post('me/time-off')
  async createMine(
    @CurrentUser() actor: Actor,
    @Body() dto: CreateTimeOffDto,
  ): Promise<CreatedTimeOffResponse> {
    return this.timeOff.create(
      actor,
      await this.timeOff.resolveDoctor(actor),
      dto,
    );
  }

  /** Moves or re-words a period; 409 for appointments now inside it, unless `cancelAppointments`. */
  @Roles(Role.Doctor)
  @Patch('me/time-off/:timeOffId')
  async updateMine(
    @CurrentUser() actor: Actor,
    @Param('timeOffId', ParseObjectIdPipe) timeOffId: string,
    @Body() dto: UpdateTimeOffDto,
  ): Promise<CreatedTimeOffResponse> {
    return this.timeOff.update(
      actor,
      await this.timeOff.resolveDoctor(actor),
      timeOffId,
      dto,
    );
  }

  @Roles(Role.Doctor)
  @Delete('me/time-off/:timeOffId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeMine(
    @CurrentUser() actor: Actor,
    @Param('timeOffId', ParseObjectIdPipe) timeOffId: string,
  ): Promise<void> {
    return this.timeOff.remove(
      actor,
      await this.timeOff.resolveDoctor(actor),
      timeOffId,
    );
  }

  @Roles(Role.Admin, Role.Receptionist)
  @Get(':id/time-off')
  async list(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: TimeOffQueryDto,
  ): Promise<TimeOffResponse[]> {
    return this.timeOff.list(
      await this.timeOff.resolveDoctor(actor, id),
      query,
    );
  }

  @Roles(Role.Admin, Role.Receptionist)
  @Post(':id/time-off')
  async create(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: CreateTimeOffDto,
  ): Promise<CreatedTimeOffResponse> {
    return this.timeOff.create(
      actor,
      await this.timeOff.resolveDoctor(actor, id),
      dto,
    );
  }

  @Roles(Role.Admin, Role.Receptionist)
  @Patch(':id/time-off/:timeOffId')
  async update(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Param('timeOffId', ParseObjectIdPipe) timeOffId: string,
    @Body() dto: UpdateTimeOffDto,
  ): Promise<CreatedTimeOffResponse> {
    return this.timeOff.update(
      actor,
      await this.timeOff.resolveDoctor(actor, id),
      timeOffId,
      dto,
    );
  }

  @Roles(Role.Admin, Role.Receptionist)
  @Delete(':id/time-off/:timeOffId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Param('timeOffId', ParseObjectIdPipe) timeOffId: string,
  ): Promise<void> {
    return this.timeOff.remove(
      actor,
      await this.timeOff.resolveDoctor(actor, id),
      timeOffId,
    );
  }
}

/**
 * Days the whole clinic is closed (public holidays): no doctor can be booked. Anyone
 * can read them; admins manage them, with the same conflict rule as time off.
 */
@ApiTags('Clinic')
@Controller('clinic/closures')
export class ClosuresController {
  constructor(private readonly timeOff: TimeOffService) {}

  @Public()
  @Get()
  list(@Query() query: TimeOffQueryDto): Promise<TimeOffResponse[]> {
    return this.timeOff.listClosures(query);
  }

  /** 409 with `details.conflicts` when appointments fall inside, unless `cancelAppointments` is true. */
  @ApiBearerAuth()
  @Roles(Role.Admin)
  @Post()
  create(
    @CurrentUser() actor: Actor,
    @Body() dto: CreateTimeOffDto,
  ): Promise<CreatedTimeOffResponse> {
    return this.timeOff.create(actor, null, dto);
  }

  @ApiBearerAuth()
  @Roles(Role.Admin)
  @Patch(':closureId')
  update(
    @CurrentUser() actor: Actor,
    @Param('closureId', ParseObjectIdPipe) closureId: string,
    @Body() dto: UpdateTimeOffDto,
  ): Promise<CreatedTimeOffResponse> {
    return this.timeOff.update(actor, null, closureId, dto);
  }

  @ApiBearerAuth()
  @Roles(Role.Admin)
  @Delete(':closureId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() actor: Actor,
    @Param('closureId', ParseObjectIdPipe) closureId: string,
  ): Promise<void> {
    return this.timeOff.remove(actor, null, closureId);
  }
}
