import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { SessionsModule } from '../sessions/sessions.module';
import { ClinicSettingsModule } from '../settings/clinic-settings.module';
import { AuditModule } from '../audit/audit.module';
import { DoctorsModule } from '../doctors/doctors.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PatientsModule } from '../patients/patients.module';
import { AppointmentsController } from './appointments.controller';
import { AppointmentsService } from './appointments.service';
import { ClinicalAccessService } from './clinical-access.service';
import { Appointment, AppointmentSchema } from './schemas/appointment.schema';
import {
  DoctorTimeOff,
  DoctorTimeOffSchema,
} from './schemas/doctor-time-off.schema';
import { SlotsController } from './slots.controller';
import { ClosuresController, TimeOffController } from './time-off.controller';
import { TimeOffService } from './time-off.service';
import { BranchesModule } from '../branches/branches.module';
import { UsersModule } from '../users/users.module';
import { QueueEventsService } from './queue-events.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Appointment.name, schema: AppointmentSchema },
      { name: DoctorTimeOff.name, schema: DoctorTimeOffSchema },
    ]),
    DoctorsModule,
    PatientsModule,
    AuditModule,
    NotificationsModule,
    BranchesModule,
    UsersModule,
    SessionsModule,
    ClinicSettingsModule,
  ],
  controllers: [
    AppointmentsController,
    SlotsController,
    TimeOffController,
    ClosuresController,
  ],
  providers: [
    AppointmentsService,
    ClinicalAccessService,
    TimeOffService,
    QueueEventsService,
  ],
  exports: [AppointmentsService, ClinicalAccessService],
})
export class AppointmentsModule {}
