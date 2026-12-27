import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Doctor, DoctorSchema } from '../doctors/schemas/doctor.schema';
import {
  MedicalVisit,
  MedicalVisitSchema,
} from '../medical-visits/schemas/medical-visit.schema';
import { Patient, PatientSchema } from '../patients/schemas/patient.schema';
import {
  Prescription,
  PrescriptionSchema,
} from '../prescriptions/schemas/prescription.schema';
import { ClinicSettingsModule } from '../settings/clinic-settings.module';
import { User, UserSchema } from '../users/schemas/user.schema';
import { VerifyController } from './verify.controller';
import { VerifyService } from './verify.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Prescription.name, schema: PrescriptionSchema },
      { name: MedicalVisit.name, schema: MedicalVisitSchema },
      { name: Doctor.name, schema: DoctorSchema },
      { name: Patient.name, schema: PatientSchema },
      { name: User.name, schema: UserSchema },
    ]),
    ClinicSettingsModule,
  ],
  controllers: [VerifyController],
  providers: [VerifyService],
})
export class VerifyModule {}
