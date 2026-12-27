import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Role, CLINICAL_ROLES } from '../../common/constants/role.enum';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { Paginated } from '../../common/dto/paginated';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { Actor } from '../../common/types/authenticated-user';
import {
  PatientListItemResponse,
  PatientResponse,
} from '../patients/dto/patient.response';
import { UpdatePatientDto } from '../patients/dto/update-patient.dto';
import { HistoryEntryResponse } from './dto/history.response';
import {
  ExportQueryDto,
  ListPatientsQueryDto,
} from './dto/patient-records.dto';
import { VitalsQueryDto } from '../medical-visits/dto/visit.dto';
import { VitalsEntryResponse } from '../medical-visits/dto/visit.response';
import { renderRecordHtml } from './record-export.template';
import { PatientRecordsService } from './patient-records.service';
import { ResultsQueryDto } from '../diagnostics/dto/diagnostics.dto';
import { ResultPointResponse } from '../diagnostics/dto/diagnostics.response';

/**
 * All /patients routes live in this one controller so `/patients/me` is always
 * matched before `/patients/:id`.
 */
@ApiTags('Patients')
@ApiBearerAuth()
@Controller('patients')
export class PatientRecordsController {
  constructor(private readonly records: PatientRecordsService) {}

  @Roles(Role.Doctor, Role.Admin)
  @Get()
  @ApiPaginatedResponse(PatientListItemResponse)
  list(
    @CurrentUser() actor: Actor,
    @Query() query: ListPatientsQueryDto,
  ): Promise<Paginated<PatientListItemResponse>> {
    return this.records.list(actor, query);
  }

  @Roles(Role.Patient)
  @Get('me')
  me(@CurrentUser() actor: Actor): Promise<PatientResponse> {
    return this.records.get(actor, this.ownId(actor));
  }

  @Roles(Role.Patient)
  @Patch('me')
  updateMe(
    @CurrentUser() actor: Actor,
    @Body() dto: UpdatePatientDto,
  ): Promise<PatientResponse> {
    return this.records.update(actor, this.ownId(actor), dto);
  }

  @Roles(Role.Patient)
  @Get('me/history')
  @ApiPaginatedResponse(HistoryEntryResponse)
  myHistory(
    @CurrentUser() actor: Actor,
    @Query() query: PaginationQueryDto,
  ): Promise<Paginated<HistoryEntryResponse>> {
    return this.records.history(
      actor,
      this.ownId(actor),
      query.page,
      query.limit,
    );
  }

  @Roles(Role.Patient)
  @Get('me/vitals')
  @ApiPaginatedResponse(VitalsEntryResponse)
  myVitals(
    @CurrentUser() actor: Actor,
    @Query() query: VitalsQueryDto,
  ): Promise<Paginated<VitalsEntryResponse>> {
    return this.records.vitals(actor, this.ownId(actor), query);
  }

  /** Lab and imaging results over time (of completed orders). */
  @Roles(Role.Patient)
  @Get('me/results')
  @ApiPaginatedResponse(ResultPointResponse)
  myResults(
    @CurrentUser() actor: Actor,
    @Query() query: ResultsQueryDto,
  ): Promise<Paginated<ResultPointResponse>> {
    return this.records.results(actor, this.ownId(actor), query);
  }

  /** The whole record: a print-ready page (default) or JSON. */
  @Roles(Role.Patient)
  @Get('me/export')
  @ApiProduces('text/html', 'application/json')
  async exportMine(
    @CurrentUser() actor: Actor,
    @Query() query: ExportQueryDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string | object> {
    return this.sendExport(actor, this.ownId(actor), query, res);
  }

  @Roles(...CLINICAL_ROLES)
  @Get(':id')
  get(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<PatientResponse> {
    return this.records.get(actor, id);
  }

  /** Treating doctors and admins update a patient's medical details. */
  @Roles(Role.Doctor, Role.Admin)
  @Patch(':id')
  update(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdatePatientDto,
  ): Promise<PatientResponse> {
    return this.records.update(actor, id, dto);
  }

  @Roles(...CLINICAL_ROLES)
  @Get(':id/history')
  @ApiPaginatedResponse(HistoryEntryResponse)
  history(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: PaginationQueryDto,
  ): Promise<Paginated<HistoryEntryResponse>> {
    return this.records.history(actor, id, query.page, query.limit);
  }

  @Roles(...CLINICAL_ROLES)
  @Get(':id/vitals')
  @ApiPaginatedResponse(VitalsEntryResponse)
  vitals(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: VitalsQueryDto,
  ): Promise<Paginated<VitalsEntryResponse>> {
    return this.records.vitals(actor, id, query);
  }

  @Roles(...CLINICAL_ROLES)
  @Get(':id/results')
  @ApiPaginatedResponse(ResultPointResponse)
  results(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: ResultsQueryDto,
  ): Promise<Paginated<ResultPointResponse>> {
    return this.records.results(actor, id, query);
  }

  /** The patient's own doctor prints the record too (for the consultation). */
  @Roles(Role.Admin, Role.Doctor)
  @Get(':id/export')
  @ApiProduces('text/html', 'application/json')
  async export(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: ExportQueryDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string | object> {
    return this.sendExport(actor, id, query, res);
  }

  private async sendExport(
    actor: Actor,
    patientId: string,
    query: ExportQueryDto,
    res: Response,
  ): Promise<string | object> {
    const record = await this.records.exportRecord(actor, patientId);
    const date = record.generatedAt.toISOString().slice(0, 10);
    res.setHeader('Cache-Control', 'no-store');
    if (query.format === 'json') {
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="medical-record-${date}.json"`,
      );
      return record;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="medical-record-${date}.html"`,
    );
    return renderRecordHtml(record);
  }

  private ownId(actor: Actor): string {
    if (!actor.patientId)
      throw new ForbiddenException('No patient profile for this account');
    return actor.patientId;
  }
}
