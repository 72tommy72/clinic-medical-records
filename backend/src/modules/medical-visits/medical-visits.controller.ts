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
import { Role, CLINICAL_ROLES } from '../../common/constants/role.enum';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { Paginated } from '../../common/dto/paginated';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { Actor } from '../../common/types/authenticated-user';
import {
  CreateVisitDto,
  ListVisitsQueryDto,
  UpdateVisitDto,
  VisitContentDto,
} from './dto/visit.dto';
import { VisitResponse } from './dto/visit.response';
import { MedicalVisitsService } from './medical-visits.service';

@ApiTags('Medical visits')
@ApiBearerAuth()
@Controller()
export class MedicalVisitsController {
  constructor(private readonly visits: MedicalVisitsService) {}

  /** The appointment's doctor records the visit; the appointment becomes completed. */
  @Roles(Role.Doctor)
  @Post('appointments/:id/visit')
  createFromAppointment(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) appointmentId: string,
    @Body() dto: VisitContentDto,
  ): Promise<VisitResponse> {
    return this.visits.createFromAppointment(actor, appointmentId, dto);
  }

  @Roles(Role.Doctor)
  @Post('medical-visits')
  create(
    @CurrentUser() actor: Actor,
    @Body() dto: CreateVisitDto,
  ): Promise<VisitResponse> {
    return this.visits.create(actor, dto);
  }

  @Roles(...CLINICAL_ROLES)
  @Get('medical-visits')
  @ApiPaginatedResponse(VisitResponse)
  list(
    @CurrentUser() actor: Actor,
    @Query() query: ListVisitsQueryDto,
  ): Promise<Paginated<VisitResponse>> {
    return this.visits.list(actor, query);
  }

  @Roles(...CLINICAL_ROLES)
  @Get('medical-visits/:id')
  get(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<VisitResponse> {
    return this.visits.get(actor, id);
  }

  @Roles(Role.Doctor)
  @Patch('medical-visits/:id')
  update(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateVisitDto,
  ): Promise<VisitResponse> {
    return this.visits.update(actor, id, dto);
  }

  @Roles(Role.Doctor, Role.Admin)
  @Delete('medical-visits/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<void> {
    return this.visits.softDelete(actor, id);
  }
}
