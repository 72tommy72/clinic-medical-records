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
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Role, CLINICAL_ROLES } from '../../common/constants/role.enum';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { Paginated } from '../../common/dto/paginated';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { Actor } from '../../common/types/authenticated-user';
import {
  CreatePrescriptionDto,
  ListPrescriptionsQueryDto,
  PrintQueryDto,
  UpdatePrescriptionDto,
} from './dto/prescription.dto';
import { PrescriptionResponse } from './dto/prescription.response';
import { PrescriptionsService } from './prescriptions.service';

/** Every prescription of a visit, printed on one page. */
@ApiTags('Prescriptions')
@ApiBearerAuth()
@Controller('medical-visits')
export class VisitPrescriptionsController {
  constructor(private readonly prescriptions: PrescriptionsService) {}

  /** Printable HTML (`?lang=en|ar`, default the patient's language); 404 without prescriptions. */
  @Roles(...CLINICAL_ROLES)
  @Get(':id/prescriptions/print')
  @ApiProduces('text/html')
  async print(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: PrintQueryDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const html = await this.prescriptions.printVisitHtml(actor, id, query.lang);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return html;
  }
}

@ApiTags('Prescriptions')
@ApiBearerAuth()
@Controller('prescriptions')
export class PrescriptionsController {
  constructor(private readonly prescriptions: PrescriptionsService) {}

  @Roles(Role.Doctor)
  @Post()
  create(
    @CurrentUser() actor: Actor,
    @Body() dto: CreatePrescriptionDto,
  ): Promise<PrescriptionResponse> {
    return this.prescriptions.create(actor, dto);
  }

  @Roles(...CLINICAL_ROLES)
  @Get()
  @ApiPaginatedResponse(PrescriptionResponse)
  list(
    @CurrentUser() actor: Actor,
    @Query() query: ListPrescriptionsQueryDto,
  ): Promise<Paginated<PrescriptionResponse>> {
    return this.prescriptions.list(actor, query);
  }

  @Roles(...CLINICAL_ROLES)
  @Get(':id')
  get(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<PrescriptionResponse> {
    return this.prescriptions.get(actor, id);
  }

  /** Printable HTML page (`?lang=en|ar`); use the browser's "Save as PDF" to get a PDF. */
  @Roles(...CLINICAL_ROLES)
  @Get(':id/print')
  @ApiProduces('text/html')
  async print(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: PrintQueryDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const html = await this.prescriptions.printHtml(actor, id, query.lang);
    // Set only on success, so an error keeps its JSON content type.
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return html;
  }

  @Roles(Role.Doctor)
  @Patch(':id')
  update(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdatePrescriptionDto,
  ): Promise<PrescriptionResponse> {
    return this.prescriptions.update(actor, id, dto);
  }

  @Roles(Role.Doctor, Role.Admin)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<void> {
    return this.prescriptions.softDelete(actor, id);
  }
}
