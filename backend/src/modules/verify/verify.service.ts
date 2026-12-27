import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { Doctor } from '../doctors/schemas/doctor.schema';
import { MedicalVisit } from '../medical-visits/schemas/medical-visit.schema';
import { Patient } from '../patients/schemas/patient.schema';
import { prescriptionHash } from '../prescriptions/prescription-hash';
import { Prescription } from '../prescriptions/schemas/prescription.schema';
import { User } from '../users/schemas/user.schema';
import { ClinicSettingsService } from '../settings/clinic-settings.service';
import { PrescriptionVerificationResponse } from './dto/prescription-verification.response';

type PrescriptionRow = Prescription & { _id: Types.ObjectId };

const initials = (name: string): string =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

/**
 * Answers the QR on a printed prescription. Public by design: a pharmacist holding the
 * paper has no account here. It returns only what the paper already shows, plus whether
 * the stored record still matches the stamp printed with it.
 */
@Injectable()
export class VerifyService {
  constructor(
    @InjectModel(Prescription.name)
    private readonly prescriptions: Model<Prescription>,
    @InjectModel(MedicalVisit.name)
    private readonly visits: Model<MedicalVisit>,
    @InjectModel(Doctor.name) private readonly doctors: Model<Doctor>,
    @InjectModel(Patient.name) private readonly patients: Model<Patient>,
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly settings: ClinicSettingsService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async prescription(code: string): Promise<PrescriptionVerificationResponse> {
    const empty: PrescriptionVerificationResponse = {
      found: false,
      identifier: null,
      issuedAt: null,
      clinic: null,
      doctor: null,
      patient: null,
      drugs: [],
      hash: null,
      hashMatches: false,
    };

    const normalised = (code ?? '').trim().toUpperCase();
    if (!/^[0-9A-F]{8}$/.test(normalised)) return empty;

    const row = await this.prescriptions
      .findOne({ verificationCode: normalised, deletedAt: null })
      .lean<PrescriptionRow>();
    if (!row) return empty;

    const [doctor, patient, identity, visit] = await Promise.all([
      this.doctors.findById(row.doctor).lean<Doctor>(),
      this.patients.findById(row.patient).lean<Patient>(),
      this.settings.identity(),
      this.visits.findById(row.visit).lean<{ createdAt?: Date }>(),
    ]);
    const doctorUser = doctor
      ? await this.users.findById(doctor.user).lean<User>()
      : null;
    const patientUser = patient
      ? await this.users.findById(patient.user).lean<User>()
      : null;

    const expected = prescriptionHash(row);

    return {
      found: true,
      identifier: row.verificationCode,
      // The visit's date, like the paper: a prescription row's own write time can be
      // later than the consultation it belongs to.
      issuedAt: visit?.createdAt
        ? new Date(visit.createdAt).toISOString()
        : row.createdAt
          ? new Date(row.createdAt).toISOString()
          : null,
      clinic: {
        name: this.config.get('CLINIC_NAME', { infer: true }),
        licenseNumber: identity.licenseNumber,
        taxRegistrationNumber: identity.taxRegistrationNumber,
      },
      doctor: doctor
        ? {
            name: doctorUser?.name ?? '—',
            specialization: doctor.specialization,
            licenseNumber: doctor.licenseNumber ?? null,
            syndicateNumber: doctor.syndicateNumber ?? null,
          }
        : null,
      patient: patientUser ? { initials: initials(patientUser.name) } : null,
      drugs: [
        {
          name: row.medicationName,
          dosage: row.dosage,
          duration: row.duration,
          dosageForm: row.dosageForm ?? null,
          packSize: row.packSize ?? null,
          refills: row.refills ?? 0,
        },
      ],
      hash: row.contentHash ?? null,
      hashMatches: row.contentHash ? expected === row.contentHash : false,
    };
  }
}
