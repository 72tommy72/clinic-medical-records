import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditModule } from '../audit/audit.module';
import { PatientsModule } from '../patients/patients.module';
import { InsurersService } from './insurers.service';
import { Insurer, InsurerSchema } from './schemas/insurer.schema';

/** Insurance companies (no HTTP; routes live in billing and reception). */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Insurer.name, schema: InsurerSchema }]),
    PatientsModule,
    AuditModule,
  ],
  providers: [InsurersService],
  exports: [InsurersService],
})
export class InsuranceModule {}
