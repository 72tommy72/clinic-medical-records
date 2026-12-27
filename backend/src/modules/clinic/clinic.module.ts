import { AppointmentsModule } from '../appointments/appointments.module';
import { Module } from '@nestjs/common';
import { BranchesModule } from '../branches/branches.module';
import { DoctorsModule } from '../doctors/doctors.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { BranchesController } from './branches.controller';
import { ClinicController } from './clinic.controller';
import { ClinicSettingsModule } from '../settings/clinic-settings.module';

/** Public clinic settings and the clinic's branches. */
@Module({
  imports: [
    NotificationsModule,
    BranchesModule,
    DoctorsModule,
    AppointmentsModule,
    ClinicSettingsModule,
  ],
  controllers: [ClinicController, BranchesController],
})
export class ClinicModule {}
