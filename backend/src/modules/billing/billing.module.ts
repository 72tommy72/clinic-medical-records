import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AppointmentsModule } from '../appointments/appointments.module';
import { AuditModule } from '../audit/audit.module';
import { DoctorsModule } from '../doctors/doctors.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PatientsModule } from '../patients/patients.module';
import { UsersModule } from '../users/users.module';
import {
  BillableOrdersController,
  BillingServicesController,
  ClaimsController,
  DeskReportController,
  InsurersController,
  InvoicesController,
  RevenueController,
} from './billing.controller';
import { BillingServicesService } from './billing-services.service';
import { InvoicesService } from './invoices.service';
import { RevenueService } from './revenue.service';
import {
  BillingService,
  BillingServiceSchema,
} from './schemas/billing-service.schema';
import { Counter, CounterSchema } from './schemas/counter.schema';
import { Invoice, InvoiceSchema } from './schemas/invoice.schema';
import { BranchesModule } from '../branches/branches.module';
import { InsuranceModule } from '../insurance/insurance.module';
import { DiagnosticsModule } from '../diagnostics/diagnostics.module';
import { PaymentsInfraModule } from '../../infrastructure/payments/payments.module';

/** Price list, invoices, payments, refunds, insurance claims and the revenue report. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Invoice.name, schema: InvoiceSchema },
      { name: BillingService.name, schema: BillingServiceSchema },
      { name: Counter.name, schema: CounterSchema },
    ]),
    AppointmentsModule,
    PatientsModule,
    DoctorsModule,
    UsersModule,
    AuditModule,
    NotificationsModule,
    BranchesModule,
    InsuranceModule,
    PaymentsInfraModule,
    DiagnosticsModule,
  ],
  controllers: [
    BillingServicesController,
    InvoicesController,
    BillableOrdersController,
    ClaimsController,
    InsurersController,
    DeskReportController,
    RevenueController,
  ],
  providers: [BillingServicesService, InvoicesService, RevenueService],
  exports: [InvoicesService, RevenueService],
})
export class BillingModule {}
