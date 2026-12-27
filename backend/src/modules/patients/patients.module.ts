import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UsersModule } from '../users/users.module';
import { Patient, PatientSchema } from './schemas/patient.schema';
import { MedicalRecordNumbers } from './mrn.service';
import { PatientsService } from './patients.service';

/** Data layer for patient profiles. The HTTP API is in PatientRecordsModule. */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Patient.name, schema: PatientSchema }]),
    UsersModule,
  ],
  providers: [PatientsService, MedicalRecordNumbers],
  exports: [PatientsService, MedicalRecordNumbers],
})
export class PatientsModule {}
