import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AppointmentsModule } from '../appointments/appointments.module';
import { AuditModule } from '../audit/audit.module';
import { DoctorsModule } from '../doctors/doctors.module';
import { MedicalVisitsModule } from '../medical-visits/medical-visits.module';
import { PatientsModule } from '../patients/patients.module';
import { UsersModule } from '../users/users.module';
import { ClinicSettingsModule } from '../settings/clinic-settings.module';
import {
  PrescriptionsController,
  VisitPrescriptionsController,
} from './prescriptions.controller';
import { PrescriptionsService } from './prescriptions.service';
import { Counter, CounterSchema } from '../billing/schemas/counter.schema';
import {
  Prescription,
  PrescriptionSchema,
} from './schemas/prescription.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Prescription.name, schema: PrescriptionSchema },
      // The sequences the printed numbers come from (shared with billing).
      { name: Counter.name, schema: CounterSchema },
    ]),
    MedicalVisitsModule,
    AppointmentsModule,
    DoctorsModule,
    PatientsModule,
    UsersModule,
    AuditModule,
    ClinicSettingsModule,
  ],
  controllers: [PrescriptionsController, VisitPrescriptionsController],
  providers: [PrescriptionsService],
  exports: [PrescriptionsService],
})
export class PrescriptionsModule {}
