import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import {
  CLINICAL_ROLES,
  RESULT_ENTRY_ROLES,
  Role,
} from '../../common/constants/role.enum';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { Paginated } from '../../common/dto/paginated';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { Actor } from '../../common/types/authenticated-user';
import { DiagnosticOrdersService } from './diagnostic-orders.service';
import { DiagnosticTestsService } from './diagnostic-tests.service';
import {
  CancelOrderDto,
  CreateDiagnosticTestDto,
  CreateOrderDto,
  ListDiagnosticTestsQueryDto,
  ListOrdersQueryDto,
  RecordResultDto,
  UpdateDiagnosticTestDto,
  UploadOrderFileDto,
} from './dto/diagnostics.dto';
import { MedicalFileResponse } from '../medical-files/dto/medical-file.response';
import {
  DiagnosticOrderResponse,
  DiagnosticTestResponse,
} from './dto/diagnostics.response';

/** The tests doctors can order: doctors and the lab read the list, admins keep it. */
@ApiTags('Diagnostics')
@ApiBearerAuth()
@Controller('diagnostics/tests')
export class DiagnosticTestsController {
  constructor(private readonly tests: DiagnosticTestsService) {}

  @Roles(Role.Doctor, Role.Lab, Role.Admin)
  @Get()
  list(
    @CurrentUser() actor: Actor,
    @Query() query: ListDiagnosticTestsQueryDto,
  ): Promise<DiagnosticTestResponse[]> {
    return this.tests.list(query, actor.role === Role.Admin);
  }

  @Roles(Role.Admin)
  @Post()
  create(
    @CurrentUser() actor: Actor,
    @Body() dto: CreateDiagnosticTestDto,
  ): Promise<DiagnosticTestResponse> {
    return this.tests.create(actor, dto);
  }

  @Roles(Role.Admin)
  @Patch(':id')
  update(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateDiagnosticTestDto,
  ): Promise<DiagnosticTestResponse> {
    return this.tests.update(actor, id, dto);
  }
}

/**
 * Lab and imaging orders and their results (clinical data: never the front desk). Lab
 * staff work the list (`?open=true&sort=urgent_first`) and enter results.
 */
@ApiTags('Diagnostics')
@ApiBearerAuth()
@Controller('diagnostics/orders')
export class DiagnosticOrdersController {
  constructor(private readonly orders: DiagnosticOrdersService) {}

  /** On a visit the doctor wrote. */
  @Roles(Role.Doctor)
  @Post()
  create(
    @CurrentUser() actor: Actor,
    @Body() dto: CreateOrderDto,
  ): Promise<DiagnosticOrderResponse> {
    return this.orders.create(actor, dto);
  }

  @Roles(...CLINICAL_ROLES, Role.Lab)
  @Get()
  @ApiPaginatedResponse(DiagnosticOrderResponse)
  list(
    @CurrentUser() actor: Actor,
    @Query() query: ListOrdersQueryDto,
  ): Promise<Paginated<DiagnosticOrderResponse>> {
    return this.orders.list(actor, query);
  }

  @Roles(...CLINICAL_ROLES, Role.Lab)
  @Get(':id')
  get(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<DiagnosticOrderResponse> {
    return this.orders.get(actor, id);
  }

  /**
   * The ordering doctor, lab staff or an admin enters (or corrects) one test's result.
   * A critical value or a completed urgent order entered by someone else alerts the
   * ordering doctor.
   */
  @Roles(...RESULT_ENTRY_ROLES)
  @Put(':id/items/:itemId/result')
  recordResult(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Param('itemId', ParseObjectIdPipe) itemId: string,
    @Body() dto: RecordResultDto,
  ): Promise<DiagnosticOrderResponse> {
    return this.orders.recordResult(actor, id, itemId, dto);
  }

  /**
   * Multipart upload (`file`: PDF, JPEG, PNG or WebP; optional `description`) of a scan
   * or lab sheet to the order's visit; attach it to a result with `fileIds`. The
   * patient sees it once the order is complete.
   */
  @Roles(...RESULT_ENTRY_ROLES)
  @Post(':id/files')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        description: { type: 'string' },
      },
    },
  })
  uploadFile(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UploadOrderFileDto,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<MedicalFileResponse> {
    return this.orders.uploadFile(actor, id, file, dto.description ?? null);
  }

  @Roles(Role.Doctor, Role.Admin)
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: CancelOrderDto,
  ): Promise<DiagnosticOrderResponse> {
    return this.orders.cancel(actor, id, dto.reason);
  }
}
