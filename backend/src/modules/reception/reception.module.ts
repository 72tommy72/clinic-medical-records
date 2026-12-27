import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { InsuranceModule } from '../insurance/insurance.module';
import { PatientsModule } from '../patients/patients.module';
import { SecurityModule } from '../security/security.module';
import { UsersModule } from '../users/users.module';
import { ReceptionController } from './reception.controller';
import { ReceptionService } from './reception.service';

@Module({
  imports: [
    UsersModule,
    PatientsModule,
    AuthModule,
    SecurityModule,
    AuditModule,
    InsuranceModule,
  ],
  controllers: [ReceptionController],
  providers: [ReceptionService],
})
export class ReceptionModule {}
