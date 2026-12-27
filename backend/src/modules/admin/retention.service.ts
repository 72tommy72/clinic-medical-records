import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import type { Env } from '../../config/env';
import { Role } from '../../common/constants/role.enum';
import type { Actor } from '../../common/types/authenticated-user';
import { AuditService } from '../audit/audit.service';
import { AdminService, PURGE_ORDER } from './admin.service';
import type { TrashEntity } from './dto/admin.dto';

/** The audit log names this id as the actor of automatic jobs. */
export const SYSTEM_ACTOR_ID = '000000000000000000000000';

const SYSTEM: Actor = {
  id: SYSTEM_ACTOR_ID,
  role: Role.Admin,
  sessionId: '',
  requestId: 'retention',
};

/** At most this many records of each kind are purged per run (the next run continues). */
const BATCH = 500;

export interface RetentionRunResult {
  auditLogsDeleted: number;
  purged: Record<TrashEntity, number>;
}

/**
 * Daily housekeeping (RETENTION_CRON): purges records left in the trash longer than
 * TRASH_RETENTION_DAYS (with their files, prescriptions and orders, as an admin's
 * purge would) and deletes audit entries older than AUDIT_RETENTION_DAYS. Both are off
 * (0) by default. Each run is itself recorded in the audit log, as the system actor.
 */
@Injectable()
export class RetentionService implements OnModuleInit {
  private readonly logger = new Logger(RetentionService.name);
  private readonly auditDays: number;
  private readonly trashDays: number;

  constructor(
    private readonly admin: AdminService,
    private readonly audit: AuditService,
    private readonly scheduler: SchedulerRegistry,
    private readonly config: ConfigService<Env, true>,
  ) {
    this.auditDays = config.get('AUDIT_RETENTION_DAYS', { infer: true });
    this.trashDays = config.get('TRASH_RETENTION_DAYS', { infer: true });
  }

  onModuleInit(): void {
    if (!this.auditDays && !this.trashDays) return;
    const job = CronJob.from({
      cronTime: this.config.get('RETENTION_CRON', { infer: true }),
      timeZone: this.config.get('APP_TIMEZONE', { infer: true }),
      onTick: () => {
        this.run().catch((error: unknown) =>
          this.logger.error('Retention run failed', error as Error),
        );
      },
    });
    this.scheduler.addCronJob('retention', job);
    job.start();
  }

  async run(now: Date = new Date()): Promise<RetentionRunResult> {
    const result: RetentionRunResult = {
      auditLogsDeleted: 0,
      purged: {
        'medical-visits': 0,
        prescriptions: 0,
        'medical-files': 0,
        appointments: 0,
      },
    };
    if (this.trashDays) {
      const cutoff = new Date(now.getTime() - this.trashDays * 86400_000);
      for (const entity of PURGE_ORDER) {
        const ids = await this.admin.trashedBefore(entity, cutoff, BATCH);
        for (const id of ids) {
          try {
            await this.admin.purge(SYSTEM, entity, id.toString());
            result.purged[entity]++;
          } catch (error) {
            // Purged with its visit a moment ago, or restored meanwhile.
            if (!(error instanceof NotFoundException)) throw error;
          }
        }
      }
    }
    if (this.auditDays) {
      const cutoff = new Date(now.getTime() - this.auditDays * 86400_000);
      result.auditLogsDeleted = await this.audit.deleteBefore(cutoff);
      if (result.auditLogsDeleted)
        await this.audit.record(SYSTEM, {
          action: 'purge',
          entity: 'audit_log',
          metadata: {
            before: cutoff.toISOString(),
            deleted: result.auditLogsDeleted,
          },
        });
    }
    const purged = Object.values(result.purged).reduce((a, b) => a + b, 0);
    if (purged || result.auditLogsDeleted)
      this.logger.log(
        `Retention: purged ${purged} trashed record(s), deleted ${result.auditLogsDeleted} audit entr(ies)`,
      );
    return result;
  }
}
