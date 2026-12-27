import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AppointmentsModule } from '../appointments/appointments.module';
import { AuditModule } from '../audit/audit.module';
import { DoctorsModule } from '../doctors/doctors.module';
import { PatientsModule } from '../patients/patients.module';
import { MedicalVisitsController } from './medical-visits.controller';
import { MedicalVisitsService } from './medical-visits.service';
import {
  MedicalVisit,
  MedicalVisitSchema,
} from './schemas/medical-visit.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MedicalVisit.name, schema: MedicalVisitSchema },
    ]),
    AppointmentsModule,
    DoctorsModule,
    PatientsModule,
    AuditModule,
  ],
  controllers: [MedicalVisitsController],
  providers: [MedicalVisitsService],
  exports: [MedicalVisitsService],
})
export class MedicalVisitsModule {}
