import { getModelToken } from '@nestjs/mongoose';
import { randomBytes } from 'crypto';
import { DateTime } from 'luxon';
import { Model, Types } from 'mongoose';
import { Role } from '../../src/common/constants/role.enum';
import {
  Appointment,
  AppointmentStatus,
  slotKeyFor,
} from '../../src/modules/appointments/schemas/appointment.schema';
import { DoctorsService } from '../../src/modules/doctors/doctors.service';
import type { WorkingHoursDto } from '../../src/modules/doctors/dto/update-doctor.dto';
import { PatientsService } from '../../src/modules/patients/patients.service';
import { PasswordService } from '../../src/modules/security/password.service';
import { Language } from '../../src/modules/users/schemas/user.schema';
import { UsersService } from '../../src/modules/users/users.service';
import { API, bearer, TestContext } from './test-app';

export const PASSWORD = 'Passw0rd-123';
export const ZONE = 'Africa/Cairo';

/** Every day, 08:00–20:00 clinic time: any whole or half hour in that window is a slot. */
export const OPEN_EVERY_DAY: WorkingHoursDto[] = [0, 1, 2, 3, 4, 5, 6].map(
  (dayOfWeek) => ({
    dayOfWeek,
    start: '08:00',
    end: '20:00',
  }),
);

export interface SignedIn {
  token: string;
  refreshToken: string;
  userId: string;
  email: string;
  name: string;
  patientId?: string;
  doctorId?: string;
}

/** A slot start at a clinic-local wall time, `days` from today. */
export function slotAt(days: number, hour: number, minute = 0): Date {
  return DateTime.now()
    .setZone(ZONE)
    .plus({ days })
    .set({ hour, minute, second: 0, millisecond: 0 })
    .toJSDate();
}

export class Factory {
  private seq = 0;
  /** Hours back for factory-made past appointments; far from the small values tests pass explicitly. */
  private pastHours = 100;

  constructor(private readonly ctx: TestContext) {}

  email(prefix: string): string {
    return `${prefix}${++this.seq}-${randomBytes(3).toString('hex')}@test.local`;
  }

  async login(email: string, password = PASSWORD): Promise<SignedIn> {
    const res = await this.ctx
      .http()
      .post(`${API}/auth/login`)
      .send({ email, password })
      .expect(200);
    return {
      token: res.body.accessToken,
      refreshToken: res.body.refreshToken,
      userId: res.body.user.id,
      email,
      name: res.body.user.name,
      patientId: res.body.user.patientId,
      doctorId: res.body.user.doctorId,
    };
  }

  async admin(name = 'Admin User'): Promise<SignedIn> {
    const email = this.email('admin');
    await this.ctx.app.get(UsersService).create({
      name,
      email,
      passwordHash: await this.hash(),
      role: Role.Admin,
      isConfirmed: true,
    });
    return this.login(email);
  }

  async receptionist(name = 'Front Desk'): Promise<SignedIn> {
    const email = this.email('reception');
    await this.ctx.app.get(UsersService).create({
      name,
      email,
      passwordHash: await this.hash(),
      role: Role.Receptionist,
      isConfirmed: true,
    });
    return this.login(email);
  }

  async lab(name = 'Lab Staff'): Promise<SignedIn> {
    const email = this.email('lab');
    await this.ctx.app.get(UsersService).create({
      name,
      email,
      passwordHash: await this.hash(),
      role: Role.Lab,
      isConfirmed: true,
    });
    return this.login(email);
  }

  async patient(
    name = 'Patient User',
    options: { phone?: string; language?: Language } = {},
  ): Promise<SignedIn> {
    const email = this.email('patient');
    const user = await this.ctx.app.get(UsersService).create({
      name,
      email,
      passwordHash: await this.hash(),
      role: Role.Patient,
      isConfirmed: true,
      dateOfBirth: new Date('1990-05-01T00:00:00Z'),
      phone: options.phone ?? null,
      language: options.language,
    });
    await this.ctx.app.get(PatientsService).createForUser(user._id);
    return this.login(email);
  }

  async doctor(
    name = 'Doctor User',
    options: {
      specialization?: string;
      schedule?: WorkingHoursDto[];
      slotMinutes?: number;
    } = {},
  ): Promise<SignedIn> {
    const email = this.email('doctor');
    const user = await this.ctx.app.get(UsersService).create({
      name,
      email,
      passwordHash: await this.hash(),
      role: Role.Doctor,
      isConfirmed: true,
    });
    const doctors = this.ctx.app.get(DoctorsService);
    const doctor = await doctors.createForUser(user._id, {
      specialization: options.specialization ?? 'General Practice',
    });
    await doctors.update(
      {
        id: user._id.toString(),
        role: Role.Doctor,
        sessionId: '',
        doctorId: doctor._id.toString(),
      },
      doctor._id.toString(),
      {
        schedule: options.schedule ?? OPEN_EVERY_DAY,
        slotMinutes: options.slotMinutes ?? 30,
      },
    );
    return this.login(email);
  }

  /** Books through the API (all booking rules apply). */
  async book(
    patient: SignedIn,
    doctor: SignedIn,
    startsAt: Date,
    reason = 'Check-up',
  ) {
    const res = await this.ctx
      .http()
      .post(`${API}/appointments`)
      .set(bearer(patient.token))
      .send({
        doctorId: doctor.doctorId,
        startsAt: startsAt.toISOString(),
        reason,
      })
      .expect(201);
    return res.body as { id: string; status: string };
  }

  /** Inserts an appointment directly — the only way to create one in the past. */
  async pastAppointment(
    patient: SignedIn,
    doctor: SignedIn,
    hoursAgo = 2,
    status = AppointmentStatus.Scheduled,
  ): Promise<string> {
    const model = this.ctx.app.get<Model<Appointment>>(
      getModelToken(Appointment.name),
    );
    const startsAt = DateTime.now()
      .minus({ hours: hoursAgo })
      .startOf('hour')
      .toJSDate();
    const doc = await model.create({
      patient: new Types.ObjectId(patient.patientId),
      doctor: new Types.ObjectId(doctor.doctorId),
      startsAt,
      endsAt: new Date(startsAt.getTime() + 30 * 60_000),
      status,
      slotKey:
        status === AppointmentStatus.Cancelled
          ? undefined
          : slotKeyFor(doctor.doctorId!, startsAt),
      createdBy: new Types.ObjectId(patient.userId),
    });
    return doc._id.toString();
  }

  /**
   * A scheduled appointment today, `minutes` from now (negative = already started),
   * kept inside today's date in the clinic timezone. Returns its id.
   */
  async todayAppointment(
    patient: SignedIn,
    doctor: SignedIn,
    minutes: number,
    branchId?: string,
  ): Promise<string> {
    const model = this.ctx.app.get<Model<Appointment>>(
      getModelToken(Appointment.name),
    );
    const now = DateTime.now().setZone(ZONE);
    let at = now.plus({ minutes }).startOf('minute');
    if (!at.hasSame(now, 'day'))
      at = now.minus({ minutes: Math.abs(minutes) }).startOf('minute');
    const startsAt = at.toJSDate();
    const doc = await model.create({
      patient: new Types.ObjectId(patient.patientId),
      doctor: new Types.ObjectId(doctor.doctorId),
      startsAt,
      endsAt: new Date(startsAt.getTime() + 15 * 60_000),
      status: AppointmentStatus.Scheduled,
      slotKey: slotKeyFor(doctor.doctorId!, startsAt),
      branch: branchId ? new Types.ObjectId(branchId) : null,
      createdBy: new Types.ObjectId(patient.userId),
    });
    return doc._id.toString();
  }

  /** A completed appointment documented by a visit; returns the visit id. */
  async visit(
    patient: SignedIn,
    doctor: SignedIn,
    diagnosis = 'Seasonal allergy',
  ): Promise<string> {
    const appointmentId = await this.pastAppointment(
      patient,
      doctor,
      this.pastHours++,
    );
    const res = await this.ctx
      .http()
      .post(`${API}/appointments/${appointmentId}/visit`)
      .set(bearer(doctor.token))
      .send({ complaint: 'Sneezing', diagnosis, notes: 'Rest' })
      .expect(201);
    return res.body.id as string;
  }

  async prescription(doctor: SignedIn, visitId: string): Promise<string> {
    const res = await this.ctx
      .http()
      .post(`${API}/prescriptions`)
      .set(bearer(doctor.token))
      .send({
        visitId,
        medicationName: 'Cetirizine',
        dosage: '10 mg daily',
        duration: '7 days',
      })
      .expect(201);
    return res.body.id as string;
  }

  async file(doctor: SignedIn, visitId: string): Promise<string> {
    const res = await this.ctx
      .http()
      .post(`${API}/medical-files`)
      .set(bearer(doctor.token))
      .field('visitId', visitId)
      .attach('file', PDF_BYTES, {
        filename: 'lab.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    return res.body.id as string;
  }

  private hash(): Promise<string> {
    return this.ctx.app.get(PasswordService).hash(PASSWORD);
  }
}

export const PDF_BYTES = Buffer.from(
  '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n',
);
export const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
]);
