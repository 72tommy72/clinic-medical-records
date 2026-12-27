import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { isValidObjectId } from '../../common/mongo/object-id';
import { toDateOnly, UserLean } from '../users/users.mapper';
import { UsersService } from '../users/users.service';
import {
  PatientInsuranceResponse,
  PatientResponse,
  PatientSummary,
} from './dto/patient.response';
import { UpdatePatientDto } from './dto/update-patient.dto';
import { MedicalRecordNumbers } from './mrn.service';
import { Patient, PatientInsurance } from './schemas/patient.schema';

export type PatientLean = Patient & { _id: Types.ObjectId };

/**
 * Patient profiles: persistence and lookups only. Who may read or change a profile
 * is decided in the patient-records module, which knows about care relationships.
 */
@Injectable()
export class PatientsService {
  constructor(
    @InjectModel(Patient.name) private readonly patients: Model<Patient>,
    private readonly users: UsersService,
    private readonly mrn: MedicalRecordNumbers,
  ) {}

  /** A profile for a new account, with the next medical record number issued to it. */
  async createForUser(userId: Types.ObjectId | string): Promise<PatientLean> {
    const created = await this.patients.create({
      user: userId,
      medicalRecordNumber: await this.mrn.next(),
    });
    return created.toObject<PatientLean>();
  }

  async findIdByUserId(
    userId: Types.ObjectId | string,
  ): Promise<string | null> {
    const row = await this.patients
      .findOne({ user: userId })
      .select('_id')
      .lean();
    return row ? row._id.toString() : null;
  }

  async findById(id: string): Promise<PatientLean | null> {
    if (!isValidObjectId(id)) return null;
    return this.patients.findById(id).lean<PatientLean>();
  }

  async getById(id: string): Promise<PatientLean> {
    const patient = await this.findById(id);
    if (!patient) throw new NotFoundException('Patient not found');
    return patient;
  }

  async exists(id: string): Promise<boolean> {
    return (
      isValidObjectId(id) && (await this.patients.exists({ _id: id })) !== null
    );
  }

  findByIds(ids: Types.ObjectId[]): Promise<PatientLean[]> {
    return this.patients.find({ _id: { $in: ids } }).lean<PatientLean[]>();
  }

  /** A page of profiles, optionally restricted to some profile ids and/or account ids. */
  async listPage(
    restrict: { ids?: Types.ObjectId[]; userIds?: Types.ObjectId[] },
    page: number,
    limit: number,
  ): Promise<{ rows: PatientLean[]; total: number }> {
    const filter: FilterQuery<Patient> = {};
    if (restrict.ids) filter._id = { $in: restrict.ids };
    if (restrict.userIds) filter.user = { $in: restrict.userIds };
    const [rows, total] = await Promise.all([
      this.patients
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean<PatientLean[]>(),
      this.patients.countDocuments(filter),
    ]);
    return { rows, total };
  }

  /** Sets (or removes, with null) the patient's insurance card. */
  async setInsurance(
    id: string,
    insurance: PatientInsurance | null,
  ): Promise<PatientLean> {
    const patient = isValidObjectId(id)
      ? await this.patients
          .findByIdAndUpdate(
            id,
            { $set: { insurance } },
            { new: true, runValidators: true },
          )
          .lean<PatientLean>()
      : null;
    if (!patient) throw new NotFoundException('Patient not found');
    return patient;
  }

  /** insurerId → patients with that insurer's card on file. */
  async insuredCounts(): Promise<Map<string, number>> {
    const rows = await this.patients
      .find({ 'insurance.insurer': { $ne: null } })
      .select('insurance.insurer')
      .lean<Array<{ insurance: { insurer: Types.ObjectId } | null }>>();
    const counts = new Map<string, number>();
    for (const r of rows) {
      const id = r.insurance?.insurer?.toString();
      if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  }

  renameInsurer(insurer: Types.ObjectId, name: string) {
    return this.patients.updateMany(
      { 'insurance.insurer': insurer },
      { $set: { 'insurance.insurerName': name } },
    );
  }

  countCreatedBetween(from: Date, to: Date): Promise<number> {
    return this.patients.countDocuments({ createdAt: { $gte: from, $lt: to } });
  }

  async update(id: string, dto: UpdatePatientDto): Promise<PatientLean> {
    const patient = await this.patients
      .findByIdAndUpdate(id, { $set: dto }, { new: true, runValidators: true })
      .lean<PatientLean>();
    if (!patient) throw new NotFoundException('Patient not found');
    return patient;
  }

  async toResponse(patient: PatientLean): Promise<PatientResponse> {
    const user = await this.users.getById(patient.user.toString());
    return toPatientResponse(patient, user);
  }

  async toResponses(patients: PatientLean[]): Promise<PatientResponse[]> {
    const users = await this.users.findByIds(patients.map((p) => p.user));
    const byId = new Map(users.map((u) => [u._id.toString(), u]));
    return patients
      .filter((p) => byId.has(p.user.toString()))
      .map((p) => toPatientResponse(p, byId.get(p.user.toString())!));
  }

  /**
   * id → name, phone, gender and date of birth, for the appointment book (the desk
   * calls and greets patients; doctors see their age).
   */
  async contactSummaries(ids: Types.ObjectId[]): Promise<
    Map<
      string,
      {
        id: string;
        name: string;
        medicalRecordNumber: string | null;
        phone: string | null;
        gender: 'male' | 'female' | null;
        dateOfBirth: string | null;
      }
    >
  > {
    const unique = [...new Map(ids.map((i) => [i.toString(), i])).values()];
    const patients = await this.findByIds(unique);
    const users = new Map(
      (await this.users.findByIds(patients.map((p) => p.user))).map((u) => [
        u._id.toString(),
        u,
      ]),
    );
    return new Map(
      patients.map((p) => {
        const user = users.get(p.user.toString());
        return [
          p._id.toString(),
          {
            id: p._id.toString(),
            name: user?.name ?? 'Unknown',
            medicalRecordNumber: p.medicalRecordNumber ?? null,
            phone: user?.phone ?? null,
            gender: (user?.gender as 'male' | 'female' | null) ?? null,
            dateOfBirth: toDateOnly(user?.dateOfBirth),
          },
        ];
      }),
    );
  }

  /** id → { id, name } for embedding in other resources. */
  async summaries(ids: Types.ObjectId[]): Promise<Map<string, PatientSummary>> {
    const unique = [...new Map(ids.map((i) => [i.toString(), i])).values()];
    const patients = await this.findByIds(unique);
    const users = await this.users.findByIds(patients.map((p) => p.user));
    const names = new Map(users.map((u) => [u._id.toString(), u.name]));
    return new Map(
      patients.map((p) => [
        p._id.toString(),
        {
          id: p._id.toString(),
          name: names.get(p.user.toString()) ?? 'Unknown',
          medicalRecordNumber: p.medicalRecordNumber ?? null,
        },
      ]),
    );
  }
}

export function toPatientResponse(
  patient: PatientLean,
  user: UserLean,
): PatientResponse {
  return {
    id: patient._id.toString(),
    userId: user._id.toString(),
    medicalRecordNumber: patient.medicalRecordNumber ?? null,
    name: user.name,
    email: user.email ?? null,
    phone: user.phone ?? null,
    gender: user.gender ?? null,
    dateOfBirth: toDateOnly(user.dateOfBirth),
    bloodType: patient.bloodType ?? null,
    chronicDiseases: patient.chronicDiseases ?? [],
    allergies: patient.allergies ?? [],
    emergencyContact: patient.emergencyContact
      ? {
          name: patient.emergencyContact.name,
          phone: patient.emergencyContact.phone,
          relation: patient.emergencyContact.relation ?? null,
        }
      : null,
    insurance: toInsuranceResponse(patient.insurance),
    createdAt: patient.createdAt,
    updatedAt: patient.updatedAt,
  };
}

export function toInsuranceResponse(
  insurance: PatientInsurance | null | undefined,
): PatientInsuranceResponse | null {
  return insurance
    ? {
        insurerId: insurance.insurer.toString(),
        insurerName: insurance.insurerName,
        memberNumber: insurance.memberNumber,
        coveragePercent: insurance.coveragePercent ?? null,
        validUntil: toDateOnly(insurance.validUntil),
      }
    : null;
}
