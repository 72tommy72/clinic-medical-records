import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Param,
  Patch,
  Post,
  MessageEvent,
  Query,
  Sse,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/constants/role.enum';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { Paginated } from '../../common/dto/paginated';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { Actor } from '../../common/types/authenticated-user';
import { AppointmentsService } from './appointments.service';
import { AppointmentResponse, QueueResponse } from './dto/appointment.response';
import { CreateAppointmentDto } from './dto/create-appointment.dto';
import {
  ListAppointmentsQueryDto,
  QueueQueryDto,
} from './dto/list-appointments-query.dto';
import {
  CancelAppointmentDto,
  UpdateAppointmentDto,
} from './dto/update-appointment.dto';
import {
  debounceTime,
  filter,
  from,
  interval,
  map,
  merge,
  Observable,
  of,
  switchMap,
  takeWhile,
  timer,
} from 'rxjs';
import { AllowStreamTicket } from '../../common/decorators/stream-ticket.decorator';
import { AuditService } from '../audit/audit.service';
import { SessionsService } from '../sessions/sessions.service';
import type { QueueScope } from './appointments.service';
import { QueueEventsService } from './queue-events.service';

/** How often a live queue is refreshed even without a change (waiting times, other instances). */
const QUEUE_REFRESH_MS = 30_000;
/**
 * A live queue ends after this long; the client gets a new ticket and reconnects.
 * Picks up a changed branch or role, and bounds what a leaked ticket could see.
 */
export const QUEUE_STREAM_MAX_MS = 60 * 60_000;

type StreamEnd = 'signed_out' | 'expired';

/**
 * Results are scoped to the caller: patients see their own appointments, doctors
 * see theirs (their day view is `GET /appointments?from=…&to=…`), admins and
 * receptionists see the whole appointment book.
 */
@ApiTags('Appointments')
@ApiBearerAuth()
@Controller('appointments')
export class AppointmentsController {
  private readonly logger = new Logger(AppointmentsController.name);

  constructor(
    private readonly appointments: AppointmentsService,
    private readonly queueEvents: QueueEventsService,
    private readonly audit: AuditService,
    private readonly sessions: SessionsService,
  ) {}

  @Roles(Role.Patient, Role.Admin, Role.Receptionist)
  @Post()
  book(
    @CurrentUser() actor: Actor,
    @Body() dto: CreateAppointmentDto,
  ): Promise<AppointmentResponse> {
    return this.appointments.book(actor, dto);
  }

  @Roles(Role.Patient, Role.Doctor, Role.Receptionist, Role.Admin)
  @Get()
  @ApiPaginatedResponse(AppointmentResponse)
  list(
    @CurrentUser() actor: Actor,
    @Query() query: ListAppointmentsQueryDto,
  ): Promise<Paginated<AppointmentResponse>> {
    return this.appointments.list(actor, query);
  }

  /** The appointment book as a CSV file, with the list's filters (before `:id`). */
  @Roles(Role.Receptionist, Role.Admin)
  @Get('export.csv')
  @ApiProduces('text/csv')
  exportCsv(
    @CurrentUser() actor: Actor,
    @Query() query: ListAppointmentsQueryDto,
  ): Promise<StreamableFile> {
    return this.appointments.exportCsv(actor, query);
  }

  /** Today's waiting room (declared before `:id`, which would otherwise match "queue"). */
  @Roles(Role.Doctor, Role.Receptionist, Role.Admin)
  @Get('queue')
  queue(
    @CurrentUser() actor: Actor,
    @Query() query: QueueQueryDto,
  ): Promise<QueueResponse> {
    return this.appointments.queue(actor, query);
  }

  /**
   * Today's waiting room, live (Server-Sent Events): a `queue` event right away, then
   * after every check-in, visit, no-show, booking or change, and every 30 seconds.
   * Browsers' EventSource can't send headers: get a ticket from POST /auth/stream-ticket
   * and pass `?ticket=`. The stream ends with an `end` event — `signed_out` when the
   * session was revoked (sign in again), `expired` after an hour (get a new ticket and
   * reconnect); on a dropped connection, too, get a new ticket before reconnecting.
   */
  @Roles(Role.Doctor, Role.Receptionist, Role.Admin)
  @AllowStreamTicket()
  @Sse('queue/stream')
  async queueStream(
    @CurrentUser() actor: Actor,
    @Query() query: QueueQueryDto,
  ): Promise<Observable<MessageEvent>> {
    const scope = await this.appointments.queueScope(actor, query);
    await this.audit.record(actor, {
      action: 'list',
      entity: 'appointment',
      metadata: {
        queueStream: true,
        doctorId: scope.doctor?.toString(),
        branchId: scope.branch?.toString(),
      },
    });
    const updates = merge(
      of(null),
      this.queueEvents.forScope(scope).pipe(debounceTime(250)),
      interval(QUEUE_REFRESH_MS),
    ).pipe(
      switchMap(() => from(this.refreshQueue(actor, scope))),
      filter((update) => update !== undefined),
    );
    return merge(
      updates,
      timer(QUEUE_STREAM_MAX_MS).pipe(map((): StreamEnd => 'expired')),
    ).pipe(
      // Ends after sending the `end` event.
      takeWhile((update) => typeof update === 'object', true),
      map((update) =>
        typeof update === 'object'
          ? { type: 'queue', data: update }
          : { type: 'end', data: { reason: update } },
      ),
    );
  }

  /**
   * The queue, if the session is still active ('signed_out' ends the stream: signing
   * out, blocking or a password change take effect on open streams too); undefined
   * skips this refresh when the database fails for a moment.
   */
  private async refreshQueue(
    actor: Actor,
    scope: QueueScope,
  ): Promise<QueueResponse | StreamEnd | undefined> {
    try {
      if (!(await this.sessions.findActive(actor.sessionId, actor.id)))
        return 'signed_out';
      return await this.appointments.queueFor(scope);
    } catch (error) {
      this.logger.warn(
        `Live queue refresh failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return undefined;
    }
  }

  @Roles(Role.Patient, Role.Doctor, Role.Receptionist, Role.Admin)
  @Get(':id')
  get(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<AppointmentResponse> {
    return this.appointments.get(actor, id);
  }

  /** Reschedule to another free slot or edit the reason. */
  @Roles(Role.Patient, Role.Admin, Role.Receptionist)
  @Patch(':id')
  update(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateAppointmentDto,
  ): Promise<AppointmentResponse> {
    return this.appointments.update(actor, id, dto);
  }

  @Roles(Role.Patient, Role.Doctor, Role.Receptionist, Role.Admin)
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: CancelAppointmentDto,
  ): Promise<AppointmentResponse> {
    return this.appointments.cancel(actor, id, dto);
  }

  @Roles(Role.Doctor, Role.Admin)
  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  complete(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<AppointmentResponse> {
    return this.appointments.complete(actor, id);
  }

  @Roles(Role.Doctor, Role.Admin)
  @Post(':id/no-show')
  @HttpCode(HttpStatus.OK)
  noShow(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<AppointmentResponse> {
    return this.appointments.markNoShow(actor, id);
  }

  /** The patient has arrived (front desk, on the day of the appointment). */
  @Roles(Role.Receptionist, Role.Admin)
  @Post(':id/check-in')
  @HttpCode(HttpStatus.OK)
  checkIn(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<AppointmentResponse> {
    return this.appointments.checkIn(actor, id);
  }

  @Roles(Role.Receptionist, Role.Admin)
  @Delete(':id/check-in')
  @HttpCode(HttpStatus.OK)
  undoCheckIn(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<AppointmentResponse> {
    return this.appointments.undoCheckIn(actor, id);
  }

  /** Moves the appointment to the trash (restorable by an admin). */
  @Roles(Role.Admin)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<void> {
    return this.appointments.softDelete(actor, id);
  }
}
