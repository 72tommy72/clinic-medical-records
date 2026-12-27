import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BranchesModule } from '../branches/branches.module';
import { AuditModule } from '../audit/audit.module';
import {
  Appointment,
  AppointmentSchema,
} from '../appointments/schemas/appointment.schema';
import { UsersModule } from '../users/users.module';
import { DoctorsController } from './doctors.controller';
import { DoctorsService } from './doctors.service';
import { ScheduleEventsService } from './schedule-events.service';
import { Doctor, DoctorSchema } from './schemas/doctor.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Doctor.name, schema: DoctorSchema },
      // Read only (see DoctorsService.outsideHours).
      { name: Appointment.name, schema: AppointmentSchema },
    ]),
    UsersModule,
    BranchesModule,
    AuditModule,
  ],
  controllers: [DoctorsController],
  providers: [DoctorsService, ScheduleEventsService],
  exports: [DoctorsService, ScheduleEventsService],
})
export class DoctorsModule {}
