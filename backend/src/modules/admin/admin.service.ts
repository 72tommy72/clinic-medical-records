import { changedFields } from '../../common/utils/changed-fields';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { Role } from '../../common/constants/role.enum';
import type { Paginated } from '../../common/dto/paginated';
import type { DeletionInfo } from '../../common/mongo/soft-delete';
import type { Actor } from '../../common/types/authenticated-user';
import { randomToken } from '../../common/utils/crypto.util';
import { AppointmentsService } from '../appointments/appointments.service';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { DoctorsService } from '../doctors/doctors.service';
import { MedicalFilesService } from '../medical-files/medical-files.service';
import { MedicalVisitsService } from '../medical-visits/medical-visits.service';
import { PrescriptionsService } from '../prescriptions/prescriptions.service';
import { PasswordService } from '../security/password.service';
import { AdminUserResponse, UserResponse } from '../users/dto/user.response';
import { toUserResponse } from '../users/users.mapper';
import { UsersService } from '../users/users.service';
import { AdminDoctorResponse } from '../doctors/dto/doctor.response';
import { ListDoctorsQueryDto } from '../doctors/dto/list-doctors-query.dto';
import {
  CreateAdminAccountDto,
  CreateDoctorAccountDto,
  CreateStaffAccountDto,
  ListUsersQueryDto,
  SetBlockedDto,
  TrashEntity,
  UpdateUserByAdminDto,
} from './dto/admin.dto';
import { PatientsService } from '../patients/patients.service';
import { SessionsService } from '../sessions/sessions.service';
import {
  CreatedAccountResponse,
  CreatedDoctorResponse,
} from './dto/stats.response';
import { BranchesService } from '../branches/branches.service';
import { DiagnosticOrdersService } from '../diagnostics/diagnostic-orders.service';

const TRASH_AUDIT_ENTITY = {
  appointments: 'appointment',
  'medical-visits': 'medical_visit',
  prescriptions: 'prescription',
  'medical-files': 'medical_file',
} as const;

/** Trash entities in the order the retention job purges them (visits take their records along). */
export const PURGE_ORDER: readonly TrashEntity[] = [
  'medical-visits',
  'prescriptions',
  'medical-files',
  'appointments',
];

@Injectable()
export class AdminService {
  constructor(
    private readonly users: UsersService,
    private readonly doctors: DoctorsService,
    private readonly auth: AuthService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly appointments: AppointmentsService,
    private readonly visits: MedicalVisitsService,
    private readonly prescriptions: PrescriptionsService,
    private readonly files: MedicalFilesService,
    private readonly branches: BranchesService,
    private readonly patients: PatientsService,
    private readonly sessions: SessionsService,
    private readonly orders: DiagnosticOrdersService,
  ) {}

  /**
   * Creates a doctor account and profile. The account gets an unusable random
   * password; the doctor chooses a real one with the emailed invitation code.
   */
  async createDoctor(
    actor: Actor,
    dto: CreateDoctorAccountDto,
  ): Promise<CreatedDoctorResponse> {
    const user = await this.users.create({
      name: dto.name,
      email: dto.email,
      phone: dto.phone ?? null,
      passwordHash: await this.passwords.hash(randomToken()),
      role: Role.Doctor,
      isConfirmed: true,
      language: dto.language,
    });
    let doctorId: string;
    try {
      const doctor = await this.doctors.createForUser(user._id, {
        specialization: dto.specialization,
        bio: dto.bio,
        licenseNumber: dto.licenseNumber,
        syndicateNumber: dto.syndicateNumber,
        consultationFee: dto.consultationFee,
      });
      doctorId = doctor._id.toString();
    } catch (error) {
      await this.users.deleteById(user._id.toString());
      throw error;
    }
    const inviteSent = await this.sendInvite(user._id.toString());
    await this.audit.record(actor, {
      action: 'create',
      entity: 'doctor',
      entityId: doctorId,
      metadata: { userId: user._id.toString() },
    });
    return {
      id: doctorId,
      userId: user._id.toString(),
      name: user.name,
      email: dto.email,
      specialization: dto.specialization,
      inviteSent,
    };
  }

  /** Sends a fresh set-password code to a doctor (for example when the first one expired). */
  async resendDoctorInvite(doctorId: string): Promise<{ inviteSent: boolean }> {
    const doctor = await this.doctors.getById(doctorId);
    return { inviteSent: await this.sendInvite(doctor.user.toString()) };
  }

  /** Creates a front-desk account and emails the receptionist a set-password code. */
  createReceptionist(
    actor: Actor,
    dto: CreateStaffAccountDto,
  ): Promise<CreatedAccountResponse> {
    return this.createStaff(actor, dto, Role.Receptionist);
  }

  /** Creates a lab/imaging account (orders and results only) and emails a set-password code. */
  createLabStaff(
    actor: Actor,
    dto: CreateStaffAccountDto,
  ): Promise<CreatedAccountResponse> {
    return this.createStaff(actor, dto, Role.Lab);
  }

  private async createStaff(
    actor: Actor,
    dto: CreateStaffAccountDto,
    role: Role.Receptionist | Role.Lab,
  ): Promise<CreatedAccountResponse> {
    const branch = dto.branchId
      ? (await this.branches.assertActive([dto.branchId])).get(dto.branchId)!
      : null;
    const user = await this.users.create({
      name: dto.name,
      email: dto.email,
      phone: dto.phone ?? null,
      passwordHash: await this.passwords.hash(randomToken()),
      role,
      isConfirmed: true,
      language: dto.language,
      branch,
    });
    const inviteSent = await this.sendInvite(user._id.toString());
    await this.audit.record(actor, {
      action: 'create',
      entity: 'user',
      entityId: user._id,
      metadata: { role },
    });
    return {
      id: user._id.toString(),
      name: user.name,
      email: dto.email,
      role: user.role,
      inviteSent,
    };
  }

  /** A fresh set-password code for any staff or desk-registered patient account. */
  async resendInvite(userId: string): Promise<{ inviteSent: boolean }> {
    return { inviteSent: await this.sendInvite(userId) };
  }

  /** Every doctor, including blocked ones, with the state of their account. */
  async listDoctors(
    query: ListDoctorsQueryDto,
  ): Promise<Paginated<AdminDoctorResponse>> {
    const page = await this.doctors.list(query, true);
    const accounts = new Map(
      (
        await this.users.findByIds(
          page.data.map((d) => new Types.ObjectId(d.userId)),
        )
      ).map((u) => [u._id.toString(), u]),
    );
    return {
      ...page,
      data: page.data.map((doctor) => {
        const account = accounts.get(doctor.userId);
        return {
          ...doctor,
          email: account?.email ?? '',
          phone: account?.phone ?? null,
          isBlocked: account?.isBlocked ?? false,
          lastLoginAt: account?.lastLoginAt ?? null,
          twoFactorEnabled: account?.twoFactorEnabled ?? false,
        };
      }),
    };
  }

  listUsers(query: ListUsersQueryDto): Promise<Paginated<UserResponse>> {
    return this.users.search(query);
  }

  /** One account, with links to its patient or doctor profile; audited. */
  async getUser(actor: Actor, id: string): Promise<AdminUserResponse> {
    const user = await this.users.getById(id);
    const [patientId, doctorId] = await Promise.all([
      user.role === Role.Patient
        ? this.patients.findIdByUserId(user._id)
        : null,
      user.role === Role.Doctor ? this.doctors.findIdByUserId(user._id) : null,
    ]);
    await this.audit.record(actor, {
      action: 'read',
      entity: 'user',
      entityId: user._id,
      ...(patientId ? { patientId } : {}),
    });
    return { ...toUserResponse(user), patientId, doctorId };
  }

  /**
   * Corrects an account's details. A new email for an account in use is announced to
   * the old address and signs the user out everywhere (the sign-in identity changed);
   * an account not activated yet gets its invitation again at the new address.
   */
  async updateUser(
    actor: Actor,
    id: string,
    dto: UpdateUserByAdminDto,
  ): Promise<AdminUserResponse> {
    const { before, after } = await this.users.updateProfile(id, dto);
    const emailChanged = (before.email ?? null) !== (after.email ?? null);
    let inviteSent = false;
    if (emailChanged) {
      const activated = before.isConfirmed && before.lastLoginAt !== null;
      if (activated) {
        if (before.email) this.auth.notifyEmailChanged(after, before.email);
        await this.sessions.revokeAllForUser(id, 'email_changed');
      } else {
        inviteSent = await this.auth.sendAccountInvite(after, {
          allowAdmin: true,
        });
      }
    }
    await this.audit.record(actor, {
      action: 'update',
      entity: 'user',
      entityId: id,
      metadata: {
        fields: changedFields(dto),
        ...(emailChanged ? { emailChanged: true, inviteSent } : {}),
      },
    });
    return this.getUser(actor, id);
  }

  /** Signs a user out on every device (a lost phone, a leaving employee). */
  async revokeSessions(actor: Actor, id: string): Promise<{ revoked: number }> {
    if (id === actor.id)
      throw new BadRequestException(
        'Use "sign out everywhere" for your own account',
      );
    await this.users.getById(id);
    const revoked = await this.sessions.revokeAllForUser(
      id,
      'revoked_by_admin',
    );
    await this.audit.record(actor, {
      action: 'update',
      entity: 'user',
      entityId: id,
      metadata: { sessionsRevoked: revoked },
    });
    return { revoked };
  }

  /**
   * Another administrator. Confirmed with the acting admin's password; the new admin
   * chooses a password with the emailed code (and should turn on two-factor sign-in).
   */
  async createAdmin(
    actor: Actor,
    dto: CreateAdminAccountDto,
  ): Promise<CreatedAccountResponse> {
    if (!(await this.users.verifyPassword(actor.id, dto.password)))
      throw new ForbiddenException('Your password is incorrect');
    const user = await this.users.create({
      name: dto.name,
      email: dto.email,
      phone: dto.phone ?? null,
      passwordHash: await this.passwords.hash(randomToken()),
      role: Role.Admin,
      isConfirmed: true,
      language: dto.language,
    });
    const inviteSent = await this.auth.sendAccountInvite(user, {
      allowAdmin: true,
    });
    await this.audit.record(actor, {
      action: 'create',
      entity: 'user',
      entityId: user._id,
      metadata: { role: Role.Admin },
    });
    return {
      id: user._id.toString(),
      name: user.name,
      email: dto.email,
      role: user.role,
      inviteSent,
    };
  }

  /** Assigns a receptionist to a branch, or to all branches with null. */
  async setBranch(
    actor: Actor,
    userId: string,
    branchId: string | null,
  ): Promise<UserResponse> {
    const branch = branchId
      ? (await this.branches.assertActive([branchId])).get(branchId)!
      : null;
    const user = await this.users.setBranch(userId, branch);
    await this.audit.record(actor, {
      action: 'update',
      entity: 'user',
      entityId: userId,
      metadata: { branchId },
    });
    return user;
  }

  /**
   * Blocking signs the user out everywhere and hides a doctor from the directory. A
   * doctor with upcoming appointments is blocked only once they are dealt with: 409
   * lists them, and `cancelAppointments` cancels them (patients are told).
   */
  async setBlocked(
    actor: Actor,
    userId: string,
    dto: SetBlockedDto,
  ): Promise<UserResponse> {
    const { blocked } = dto;
    if (userId === actor.id)
      throw new BadRequestException('You cannot block your own account');
    const account = await this.users.getById(userId);
    if (blocked && account.role === Role.Doctor) {
      const doctorId = await this.doctors.findIdByUserId(account._id);
      const upcoming = doctorId
        ? await this.appointments.upcomingForDoctor(
            new Types.ObjectId(doctorId),
          )
        : [];
      if (upcoming.length && !dto.cancelAppointments)
        throw new ConflictException({
          message: `This doctor has ${upcoming.length} upcoming appointment(s). Move them, or repeat with cancelAppointments: true to cancel them and tell the patients.`,
          details: {
            conflicts: await this.appointments.toResponses(upcoming),
          },
        });
      if (upcoming.length)
        await this.appointments.cancelForTimeOff(
          actor,
          upcoming,
          dto.reason ?? 'The doctor is no longer available',
          'doctor_unavailable',
        );
    }
    const user = await this.users.setBlocked(userId, blocked);
    if (user.role === Role.Doctor)
      await this.doctors.setActiveForUser(userId, !blocked);
    await this.audit.record(actor, {
      action: blocked ? 'block' : 'unblock',
      entity: 'user',
      entityId: userId,
    });
    return user;
  }

  // ── Trash ──────────────────────────────────────────────────────────────────

  /** Deleted records, newest deletion first, with who deleted them. */
  async listTrash(
    actor: Actor,
    entity: TrashEntity,
    page: number,
    limit: number,
  ): Promise<Paginated<unknown>> {
    await this.audit.record(actor, {
      action: 'list',
      entity: TRASH_AUDIT_ENTITY[entity],
      metadata: { trash: true, page },
    });
    const result: Paginated<DeletionInfo> = await this.trash(
      entity,
    ).listDeleted(page, limit);
    const ids = [
      ...new Set(
        result.data.map((r) => r.deletedBy).filter((id) => id !== null),
      ),
    ];
    const names = new Map(
      (await this.users.findByIds(ids.map((id) => new Types.ObjectId(id)))).map(
        (u) => [u._id.toString(), u.name],
      ),
    );
    return {
      ...result,
      data: result.data.map((row) => ({
        ...row,
        deletedBy: row.deletedBy
          ? { id: row.deletedBy, name: names.get(row.deletedBy) ?? 'Unknown' }
          : null,
      })),
    };
  }

  /** Ids of records in the trash since before `cutoff` (for the retention job). */
  trashedBefore(
    entity: TrashEntity,
    cutoff: Date,
    limit: number,
  ): Promise<Types.ObjectId[]> {
    return this.trash(entity).idsDeletedBefore(cutoff, limit);
  }

  restore(actor: Actor, entity: TrashEntity, id: string): Promise<unknown> {
    return this.trash(entity).restore(actor, id);
  }

  /** Purging a visit also purges its prescriptions and files (stored objects included). */
  async purge(actor: Actor, entity: TrashEntity, id: string): Promise<void> {
    if (entity === 'medical-visits') {
      const visit = await this.visits.getDeleted(id);
      await this.orders.purgeByVisit(actor, visit);
      await this.files.purgeByVisit(actor, visit);
      await this.prescriptions.purgeByVisit(actor, visit);
    }
    return this.trash(entity).purge(actor, id);
  }

  private trash(entity: TrashEntity) {
    switch (entity) {
      case 'appointments':
        return this.appointments;
      case 'medical-visits':
        return this.visits;
      case 'prescriptions':
        return this.prescriptions;
      case 'medical-files':
        return this.files;
      default:
        throw new NotFoundException('Unknown trash entity');
    }
  }

  private async sendInvite(userId: string): Promise<boolean> {
    const user = await this.users.getById(userId);
    return this.auth.sendAccountInvite(user);
  }
}
