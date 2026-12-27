import { SessionsModule } from '../sessions/sessions.module';
import { ClinicSettingsModule } from '../settings/clinic-settings.module';
import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { DoctorsModule } from '../doctors/doctors.module';
import { MedicalFilesModule } from '../medical-files/medical-files.module';
import { MedicalVisitsModule } from '../medical-visits/medical-visits.module';
import { PatientsModule } from '../patients/patients.module';
import { PrescriptionsModule } from '../prescriptions/prescriptions.module';
import { SecurityModule } from '../security/security.module';
import { UsersModule } from '../users/users.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { RetentionService } from './retention.service';
import { StatsService } from './stats.service';
import { BranchesModule } from '../branches/branches.module';
import { DiagnosticsModule } from '../diagnostics/diagnostics.module';

@Module({
  imports: [
    UsersModule,
    DoctorsModule,
    PatientsModule,
    AuthModule,
    SecurityModule,
    AuditModule,
    AppointmentsModule,
    MedicalVisitsModule,
    PrescriptionsModule,
    MedicalFilesModule,
    BranchesModule,
    SessionsModule,
    ClinicSettingsModule,
    DiagnosticsModule,
  ],
  controllers: [AdminController],
  providers: [AdminService, StatsService, RetentionService],
  exports: [RetentionService],
})
export class AdminModule {}
