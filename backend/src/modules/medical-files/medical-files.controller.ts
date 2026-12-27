import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Role, CLINICAL_ROLES } from '../../common/constants/role.enum';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { Paginated } from '../../common/dto/paginated';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { Actor } from '../../common/types/authenticated-user';
import {
  ListMedicalFilesQueryDto,
  UploadMedicalFileDto,
} from './dto/medical-file.dto';
import {
  DownloadUrlResponse,
  MedicalFileResponse,
} from './dto/medical-file.response';
import { MedicalFilesService } from './medical-files.service';

@ApiTags('Medical files')
@ApiBearerAuth()
@Controller('medical-files')
export class MedicalFilesController {
  constructor(private readonly files: MedicalFilesService) {}

  /** Multipart upload: `file` (PDF, JPEG, PNG or WebP) plus `visitId` and optional `description`. */
  @Roles(Role.Doctor, Role.Admin)
  @Post()
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'visitId'],
      properties: {
        file: { type: 'string', format: 'binary' },
        visitId: { type: 'string' },
        description: { type: 'string' },
      },
    },
  })
  upload(
    @CurrentUser() actor: Actor,
    @Body() dto: UploadMedicalFileDto,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<MedicalFileResponse> {
    return this.files.upload(actor, dto, file);
  }

  @Roles(...CLINICAL_ROLES)
  @Get()
  @ApiPaginatedResponse(MedicalFileResponse)
  list(
    @CurrentUser() actor: Actor,
    @Query() query: ListMedicalFilesQueryDto,
  ): Promise<Paginated<MedicalFileResponse>> {
    return this.files.list(actor, query);
  }

  @Roles(...CLINICAL_ROLES)
  @Get(':id')
  get(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<MedicalFileResponse> {
    return this.files.get(actor, id);
  }

  /** A short-lived signed URL for viewing or downloading the file. */
  @Roles(...CLINICAL_ROLES)
  @Get(':id/download')
  download(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<DownloadUrlResponse> {
    return this.files.downloadUrl(actor, id);
  }

  @Roles(Role.Doctor, Role.Admin)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<void> {
    return this.files.softDelete(actor, id);
  }
}
