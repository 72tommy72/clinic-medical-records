import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module';
import { AuditModule } from '../audit/audit.module';
import { DiagnosticsModule } from '../diagnostics/diagnostics.module';
import { MedicalFilesModule } from '../medical-files/medical-files.module';
import { MedicalVisitsModule } from '../medical-visits/medical-visits.module';
import { PatientsModule } from '../patients/patients.module';
import { PrescriptionsModule } from '../prescriptions/prescriptions.module';
import { UsersModule } from '../users/users.module';
import { PatientRecordsController } from './patient-records.controller';
import { PatientRecordsService } from './patient-records.service';

@Module({
  imports: [
    PatientsModule,
    UsersModule,
    AppointmentsModule,
    MedicalVisitsModule,
    PrescriptionsModule,
    MedicalFilesModule,
    AuditModule,
    DiagnosticsModule,
  ],
  controllers: [PatientRecordsController],
  providers: [PatientRecordsService],
})
export class PatientRecordsModule {}
