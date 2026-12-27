import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PaymentsInfraModule } from '../../infrastructure/payments/payments.module';
import { AuditModule } from '../audit/audit.module';
import { BillingModule } from '../billing/billing.module';
import { PatientsModule } from '../patients/patients.module';
import { UsersModule } from '../users/users.module';
import { OnlinePaymentsController } from './online-payments.controller';
import { OnlinePaymentsService } from './online-payments.service';
import {
  OnlinePayment,
  OnlinePaymentSchema,
} from './schemas/online-payment.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: OnlinePayment.name, schema: OnlinePaymentSchema },
    ]),
    PaymentsInfraModule,
    BillingModule,
    PatientsModule,
    UsersModule,
    AuditModule,
  ],
  controllers: [OnlinePaymentsController],
  providers: [OnlinePaymentsService],
})
export class OnlinePaymentsModule {}
