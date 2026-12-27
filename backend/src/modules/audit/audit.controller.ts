import { Controller, Get, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiProduces, ApiTags } from '@nestjs/swagger';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { Actor } from '../../common/types/authenticated-user';
import { Role } from '../../common/constants/role.enum';
import { Roles } from '../../common/decorators/roles.decorator';
import type { Paginated } from '../../common/dto/paginated';
import { AuditService } from './audit.service';
import { AuditLogResponse } from './dto/audit-log.response';
import { AuditChainReport } from './dto/audit-chain.response';
import { AuditQueryDto } from './dto/audit-query.dto';

@ApiTags('Admin')
@ApiBearerAuth()
@Roles(Role.Admin)
@Controller('admin/audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  /** The same entries as a CSV file (oldest first). */
  @Get('export.csv')
  @ApiProduces('text/csv')
  exportCsv(
    @CurrentUser() actor: Actor,
    @Query() query: AuditQueryDto,
  ): Promise<StreamableFile> {
    return this.audit.exportCsv(actor, query);
  }

  /** Walks the hash chain over the whole log and reports the first entry that breaks it. */
  @Get('verify')
  @ApiOkResponse({ type: AuditChainReport })
  verify(): Promise<AuditChainReport> {
    return this.audit.verify();
  }

  /** Who read or changed which patient's records, newest first. */
  @Get()
  @ApiPaginatedResponse(AuditLogResponse)
  search(@Query() query: AuditQueryDto): Promise<Paginated<AuditLogResponse>> {
    return this.audit.search(query);
  }
}
