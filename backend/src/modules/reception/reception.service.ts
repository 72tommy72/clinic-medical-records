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
import { buildPage, Paginated } from '../../common/dto/paginated';
import type { Actor } from '../../common/types/authenticated-user';
import { randomToken } from '../../common/utils/crypto.util';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { ListPatientsQueryDto } from '../patient-records/dto/patient-records.dto';
import { SetPatientInsuranceDto } from '../insurance/dto/insurance.dto';
import { InsurersService } from '../insurance/insurers.service';
import type { PatientLean } from '../patients/patients.service';
import {
  PatientsService,
  toInsuranceResponse,
} from '../patients/patients.service';
import { PasswordService } from '../security/password.service';
import { toDateOnly, UserLean } from '../users/users.mapper';
import { UsersService } from '../users/users.service';
import {
  PatientContactResponse,
  RegisteredPatientResponse,
  RegisterPatientDto,
  UpdatePatientContactDto,
} from './dto/reception.dto';

/**
 * Front-desk work: finding patients by name, email or phone and registering new
 * ones, with contact details only. Booking itself goes through /appointments.
 */
@Injectable()
export class ReceptionService {
  constructor(
    private readonly users: UsersService,
    private readonly patients: PatientsService,
    private readonly auth: AuthService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly insurers: InsurersService,
  ) {}

  async search(
    actor: Actor,
    query: ListPatientsQueryDto,
  ): Promise<Paginated<PatientContactResponse>> {
    const restrict = query.search?.trim()
      ? {
          userIds: await this.users.findIdsMatching(query.search, Role.Patient),
        }
      : {};
    const { rows, total } = await this.patients.listPage(
      restrict,
      query.page,
      query.limit,
    );
    await this.audit.record(actor, {
      action: 'list',
      entity: 'patient',
      metadata: query.search
        ? { search: query.search, contactOnly: true }
        : { contactOnly: true },
    });
    return buildPage(
      await this.toContacts(rows),
      total,
      query.page,
      query.limit,
    );
  }

  async get(actor: Actor, patientId: string): Promise<PatientContactResponse> {
    const patient = await this.patients.findById(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    await this.audit.record(actor, {
      action: 'read',
      entity: 'patient',
      entityId: patient._id,
      patientId: patient._id,
      metadata: { contactOnly: true },
    });
    return (await this.toContacts([patient]))[0];
  }

  /**
   * Creates the account and an empty medical profile. The patient can't sign in until
   * they choose a password with the emailed code, but can be booked straight away.
   */
  async register(
    actor: Actor,
    dto: RegisterPatientDto,
  ): Promise<RegisteredPatientResponse> {
    if (dto.sendInvite === true && !dto.email)
      throw new BadRequestException('An invitation needs an email address');
    let dateOfBirth: Date | null = null;
    if (dto.dateOfBirth) {
      dateOfBirth = new Date(`${dto.dateOfBirth}T00:00:00.000Z`);
      if (Number.isNaN(dateOfBirth.getTime()) || dateOfBirth > new Date()) {
        throw new BadRequestException('dateOfBirth must be a past date');
      }
    }
    const user = await this.users.create({
      name: dto.name,
      email: dto.email ?? null,
      phone: dto.phone ?? null,
      gender: dto.gender ?? null,
      dateOfBirth,
      passwordHash: await this.passwords.hash(randomToken()),
      role: Role.Patient,
      isConfirmed: false,
      language: dto.language,
    });
    let patient: PatientLean;
    try {
      patient = await this.patients.createForUser(user._id);
    } catch (error) {
      await this.users.deleteById(user._id.toString());
      throw error;
    }
    const inviteSent =
      dto.sendInvite === false || !user.email
        ? false
        : await this.auth.sendAccountInvite(user);
    await this.audit.record(actor, {
      action: 'create',
      entity: 'patient',
      entityId: patient._id,
      patientId: patient._id,
      metadata: { registeredAtDesk: true },
    });
    return { ...this.toContact(patient, user), inviteSent };
  }

  /**
   * Corrects contact details. The email of an account already in use is the admin's
   * to change (PATCH /admin/users/:id): changing where its sign-in codes go must not
   * be possible from the desk. A new email gets a fresh invitation.
   */
  async updateContact(
    actor: Actor,
    patientId: string,
    dto: UpdatePatientContactDto,
  ): Promise<RegisteredPatientResponse> {
    const patient = await this.patients.findById(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const current = await this.users.getById(patient.user.toString());
    const emailChanges =
      dto.email !== undefined && dto.email !== (current.email ?? undefined);
    if (emailChanges && this.activated(current))
      throw new ForbiddenException(
        'This patient already uses their account; only an admin can change its email',
      );
    const { after } = await this.users.updateProfile(current._id.toString(), {
      name: dto.name,
      email: dto.email,
      phone: dto.phone,
      gender: dto.gender,
      dateOfBirth: dto.dateOfBirth,
      language: dto.language,
    });
    const inviteSent = emailChanges
      ? await this.auth.sendAccountInvite(after)
      : false;
    await this.audit.record(actor, {
      action: 'update',
      entity: 'patient',
      entityId: patient._id,
      patientId: patient._id,
      metadata: {
        contactOnly: true,
        fields: changedFields(dto),
        ...(emailChanges ? { inviteSent } : {}),
      },
    });
    return { ...this.toContact(patient, after), inviteSent };
  }

  /** A fresh set-password code for a patient who hasn't activated their account yet. */
  async resendInvite(
    actor: Actor,
    patientId: string,
  ): Promise<{ inviteSent: boolean }> {
    const patient = await this.patients.findById(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const user = await this.users.getById(patient.user.toString());
    if (this.activated(user))
      throw new ConflictException('This patient already uses their account');
    if (!user.email)
      throw new BadRequestException('The patient has no email: add one first');
    const inviteSent = await this.auth.sendAccountInvite(user);
    await this.audit.record(actor, {
      action: 'update',
      entity: 'patient',
      entityId: patient._id,
      patientId: patient._id,
      metadata: { invite: true, inviteSent },
    });
    return { inviteSent };
  }

  private activated(user: UserLean): boolean {
    return user.isConfirmed && user.lastLoginAt !== null;
  }

  /** Records the patient's insurance card after the desk has checked it. */
  async setInsurance(
    actor: Actor,
    patientId: string,
    dto: SetPatientInsuranceDto,
  ): Promise<PatientContactResponse> {
    const insurer = await this.insurers.getActive(dto.insurerId);
    const patient = await this.patients.setInsurance(patientId, {
      insurer: insurer._id,
      insurerName: insurer.name,
      memberNumber: dto.memberNumber,
      coveragePercent: dto.coveragePercent ?? null,
      validUntil: dto.validUntil
        ? new Date(`${dto.validUntil}T00:00:00.000Z`)
        : null,
    });
    await this.audit.record(actor, {
      action: 'update',
      entity: 'patient',
      entityId: patient._id,
      patientId: patient._id,
      metadata: { insurance: insurer.name },
    });
    return (await this.toContacts([patient]))[0];
  }

  async removeInsurance(
    actor: Actor,
    patientId: string,
  ): Promise<PatientContactResponse> {
    const patient = await this.patients.setInsurance(patientId, null);
    await this.audit.record(actor, {
      action: 'update',
      entity: 'patient',
      entityId: patient._id,
      patientId: patient._id,
      metadata: { insurance: null },
    });
    return (await this.toContacts([patient]))[0];
  }

  private async toContacts(
    rows: PatientLean[],
  ): Promise<PatientContactResponse[]> {
    const users = new Map(
      (
        await this.users.findByIds(rows.map((p) => new Types.ObjectId(p.user)))
      ).map((u) => [u._id.toString(), u]),
    );
    return rows
      .filter((p) => users.has(p.user.toString()))
      .map((p) => this.toContact(p, users.get(p.user.toString())!));
  }

  private toContact(
    patient: PatientLean,
    user: UserLean,
  ): PatientContactResponse {
    return {
      id: patient._id.toString(),
      userId: user._id.toString(),
      medicalRecordNumber: patient.medicalRecordNumber ?? null,
      name: user.name,
      email: user.email ?? null,
      phone: user.phone ?? null,
      gender: user.gender ?? null,
      dateOfBirth: toDateOnly(user.dateOfBirth),
      accountActivated: this.activated(user),
      insurance: toInsuranceResponse(patient.insurance),
      createdAt: patient.createdAt,
    };
  }
}
