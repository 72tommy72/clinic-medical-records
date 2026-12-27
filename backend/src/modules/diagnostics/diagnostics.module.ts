import {
  BillingService,
  BillingServiceSchema,
} from '../billing/schemas/billing-service.schema';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AppointmentsModule } from '../appointments/appointments.module';
import { AuditModule } from '../audit/audit.module';
import { DoctorsModule } from '../doctors/doctors.module';
import {
  MedicalFilesModule,
  UploadsMulterModule,
} from '../medical-files/medical-files.module';
import { MedicalVisitsModule } from '../medical-visits/medical-visits.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PatientsModule } from '../patients/patients.module';
import { UsersModule } from '../users/users.module';
import { DiagnosticOrdersService } from './diagnostic-orders.service';
import { DiagnosticTestsService } from './diagnostic-tests.service';
import {
  DiagnosticOrdersController,
  DiagnosticTestsController,
} from './diagnostics.controller';
import {
  DiagnosticOrder,
  DiagnosticOrderSchema,
} from './schemas/diagnostic-order.schema';
import {
  DiagnosticTest,
  DiagnosticTestSchema,
} from './schemas/diagnostic-test.schema';

/** Lab and imaging: the test list, orders on visits, structured results. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DiagnosticTest.name, schema: DiagnosticTestSchema },
      { name: DiagnosticOrder.name, schema: DiagnosticOrderSchema },
      // Read only: checks that a test's price-list item exists.
      { name: BillingService.name, schema: BillingServiceSchema },
    ]),
    AppointmentsModule,
    MedicalVisitsModule,
    MedicalFilesModule,
    UploadsMulterModule,
    PatientsModule,
    UsersModule,
    DoctorsModule,
    AuditModule,
    NotificationsModule,
  ],
  controllers: [DiagnosticTestsController, DiagnosticOrdersController],
  providers: [DiagnosticTestsService, DiagnosticOrdersService],
  exports: [DiagnosticOrdersService],
})
export class DiagnosticsModule {}
