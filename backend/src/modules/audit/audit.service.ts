import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { buildPage, Paginated, skipFor } from '../../common/dto/paginated';
import { dateRange } from '../../common/mongo/date-range';
import type { Actor } from '../../common/types/authenticated-user';
import { PatientsService } from '../patients/patients.service';
import { UsersService } from '../users/users.service';
import { AuditLogResponse } from './dto/audit-log.response';
import { AuditChainReport } from './dto/audit-chain.response';
import { AuditQueryDto } from './dto/audit-query.dto';
import { AuditAction, AuditEntity, AuditLog } from './schemas/audit-log.schema';
import { chainBodyOf, chainHash, type ChainDocLike } from './audit-chain';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { StreamableFile } from '@nestjs/common';
import { batches, csvDateTime, csvFile } from '../../common/csv/csv';

type Id = Types.ObjectId | string | null | undefined;

export interface AuditEvent {
  action: AuditAction;
  entity: AuditEntity;
  entityId?: Id;
  patientId?: Id;
  metadata?: Record<string, unknown>;
}

const toId = (value: Id) =>
  value ? new Types.ObjectId(value.toString()) : null;

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  /** Tail of the chain-append queue; see serialize(). */
  private chainTail: Promise<void> = Promise.resolve();

  private readonly zone: string;

  constructor(
    @InjectModel(AuditLog.name) private readonly logs: Model<AuditLog>,
    private readonly users: UsersService,
    private readonly patients: PatientsService,
    config: ConfigService<Env, true>,
  ) {
    this.zone = config.get('APP_TIMEZONE', { infer: true });
  }

  /**
   * Records an access. A failure to write the audit entry is logged but never
   * fails the user's request.
   */
  async record(actor: Actor, event: AuditEvent): Promise<void> {
    try {
      // The chain head has to be read and the next entry written as one step, or two
      // concurrent writes would both claim the same seq.
      await this.serialize(async () => {
        const actorId = new Types.ObjectId(actor.id);
        const entityId = toId(event.entityId);
        const patient = toId(event.patientId);
        const requestId = actor.requestId ?? null;
        const ip = actor.ip ?? null;
        const metadata = event.metadata ?? null;
        const at = new Date();

        const head = await this.logs
          .findOne({ hash: { $type: 'string' } }, { seq: 1, hash: 1 })
          .sort({ seq: -1 })
          .lean<{ seq: number; hash: string }>();

        const seq = (head?.seq ?? 0) + 1;
        const prevHash = head?.hash ?? null;
        const hash = chainHash(prevHash, {
          seq,
          actor: actorId.toString(),
          actorRole: actor.role,
          action: event.action,
          entity: event.entity,
          entityId: entityId ? entityId.toString() : null,
          patient: patient ? patient.toString() : null,
          requestId,
          ip,
          metadata,
          at: at.toISOString(),
        });

        await this.logs.create({
          actor: actorId,
          actorRole: actor.role,
          action: event.action,
          entity: event.entity,
          entityId,
          patient,
          requestId,
          ip,
          metadata,
          at,
          seq,
          prevHash,
          hash,
        });
      });
    } catch (error) {
      this.logger.error(
        `Failed to write audit log (${event.entity}/${event.action})`,
        error as Error,
      );
    }
  }

  /** Serializes chain appends so concurrent writers cannot fork the chain. */
  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const run = this.chainTail.then(work, work);
    this.chainTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /**
   * Walks the hash chain oldest-first and reports the first entry that does not
   * verify. Entries written before the chain existed have no hash: they are counted
   * as unchained and the chain simply restarts after them. The same happens after the
   * retention job deletes old entries: the oldest surviving entry becomes the root.
   */
  async verify(): Promise<AuditChainReport> {
    const cursor = this.logs
      .find(
        {},
        {
          seq: 1,
          prevHash: 1,
          hash: 1,
          actor: 1,
          actorRole: 1,
          action: 1,
          entity: 1,
          entityId: 1,
          patient: 1,
          requestId: 1,
          ip: 1,
          metadata: 1,
          at: 1,
        },
      )
      .sort({ at: 1, _id: 1 })
      .lean<(ChainDocLike & { _id: unknown })[]>()
      .cursor();

    let checked = 0;
    let chained = 0;
    let unchained = 0;
    let previous: (ChainDocLike & { _id: unknown }) | null = null;
    let firstBreak: AuditChainReport['firstBreak'] = null;

    for await (const doc of cursor) {
      checked += 1;

      if (typeof doc.hash !== 'string' || typeof doc.seq !== 'number') {
        unchained += 1;
        previous = null;
        continue;
      }

      chained += 1;
      const expected = chainHash(doc.prevHash ?? null, chainBodyOf(doc));
      const reason =
        expected !== doc.hash
          ? 'hash_mismatch'
          : previous && doc.prevHash !== previous.hash
            ? 'broken_link'
            : previous && doc.seq !== Number(previous.seq) + 1
              ? 'sequence_gap'
              : null;

      if (reason) {
        firstBreak = {
          id: String(doc._id),
          seq: doc.seq,
          at: doc.at,
          reason,
        };
        break;
      }

      previous = doc;
    }

    return { valid: firstBreak === null, checked, chained, unchained, firstBreak };
  }

  /** Deletes entries older than `cutoff` (the retention job); returns how many. */
  async deleteBefore(cutoff: Date): Promise<number> {
    const { deletedCount } = await this.logs.deleteMany({
      at: { $lt: cutoff },
    });
    return deletedCount;
  }

  private filterFor(query: AuditQueryDto): FilterQuery<AuditLog> {
    const filter: FilterQuery<AuditLog> = {};
    if (query.patientId) filter.patient = new Types.ObjectId(query.patientId);
    if (query.actorId) filter.actor = new Types.ObjectId(query.actorId);
    if (query.entity) filter.entity = query.entity;
    if (query.entityId) filter.entityId = new Types.ObjectId(query.entityId);
    if (query.action) filter.action = query.action;
    if (query.from || query.to)
      filter.at = dateRange(query.from, query.to, this.zone);
    return filter;
  }

  /** The matching entries as CSV, oldest first (the export itself is logged too). */
  async exportCsv(actor: Actor, query: AuditQueryDto): Promise<StreamableFile> {
    const filter = this.filterFor(query);
    await this.record(actor, {
      action: 'export',
      entity: 'user',
      metadata: { csv: 'audit-logs', filter: { ...query } },
    });
    const cursor = this.logs
      .find(filter)
      .sort({ at: 1, _id: 1 })
      .lean()
      .cursor();
    const zone = this.zone;
    const users = this.users;
    const patients = this.patients;
    async function* rows() {
      for await (const batch of batches(cursor)) {
        const [actors, patientNames] = await Promise.all([
          users.findByIds(batch.map((r) => r.actor)),
          patients.summaries(
            batch.flatMap((r) => (r.patient ? [r.patient] : [])),
          ),
        ]);
        const names = new Map(actors.map((u) => [u._id.toString(), u.name]));
        for (const r of batch)
          yield [
            csvDateTime(r.at, zone),
            names.get(r.actor.toString()) ?? r.actor.toString(),
            r.actorRole,
            r.action,
            r.entity,
            r.entityId?.toString() ?? '',
            r.patient
              ? (patientNames.get(r.patient.toString())?.name ?? '')
              : '',
            r.ip ?? '',
            r.requestId ?? '',
          ];
      }
    }
    return csvFile(
      'audit-log.csv',
      [
        'Time',
        'Actor',
        'Role',
        'Action',
        'Entity',
        'Entity id',
        'Patient',
        'IP',
        'Request id',
      ],
      rows(),
    );
  }

  async search(query: AuditQueryDto): Promise<Paginated<AuditLogResponse>> {
    const filter = this.filterFor(query);
    const [rows, total] = await Promise.all([
      this.logs
        .find(filter)
        .sort({ at: -1, _id: -1 })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .lean(),
      this.logs.countDocuments(filter),
    ]);
    const [actors, patientNames] = await Promise.all([
      this.users.findByIds(rows.map((r) => r.actor)),
      this.patients.summaries(
        rows.flatMap((r) => (r.patient ? [r.patient] : [])),
      ),
    ]);
    const names = new Map(actors.map((u) => [u._id.toString(), u.name]));
    return buildPage(
      rows.map((r) => ({
        id: r._id.toString(),
        actorId: r.actor.toString(),
        actorName: names.get(r.actor.toString()) ?? null,
        actorRole: r.actorRole,
        action: r.action,
        entity: r.entity,
        entityId: r.entityId?.toString() ?? null,
        patientId: r.patient?.toString() ?? null,
        patientName: r.patient
          ? (patientNames.get(r.patient.toString())?.name ?? null)
          : null,
        requestId: r.requestId ?? null,
        ip: r.ip ?? null,
        metadata: r.metadata ?? null,
        at: r.at,
      })),
      total,
      query.page,
      query.limit,
    );
  }
}
