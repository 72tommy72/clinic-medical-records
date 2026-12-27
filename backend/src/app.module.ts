import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import type { Env } from './config/env';
import { envValidationSchema } from './config/env.validation';
import { buildLoggerOptions } from './config/logger.config';
import { STRICT_THROTTLE_KEY } from './common/decorators/strict-throttle.decorator';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { RolesGuard } from './common/guards/roles.guard';
import { AdminModule } from './modules/admin/admin.module';
import { AppointmentsModule } from './modules/appointments/appointments.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { BillingModule } from './modules/billing/billing.module';
import { DiagnosticsModule } from './modules/diagnostics/diagnostics.module';
import { OnlinePaymentsModule } from './modules/online-payments/online-payments.module';
import { ClinicModule } from './modules/clinic/clinic.module';
import { JwtAuthGuard } from './modules/auth/jwt-auth.guard';
import { DoctorsModule } from './modules/doctors/doctors.module';
import { HealthModule } from './modules/health/health.module';
import { MedicalFilesModule } from './modules/medical-files/medical-files.module';
import { MedicalVisitsModule } from './modules/medical-visits/medical-visits.module';
import { PatientRecordsModule } from './modules/patient-records/patient-records.module';
import { PrescriptionsModule } from './modules/prescriptions/prescriptions.module';
import { VerifyModule } from './modules/verify/verify.module';
import { ReceptionModule } from './modules/reception/reception.module';
import { RemindersModule } from './modules/reminders/reminders.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      // Tests configure everything through process.env (test/setup/env.ts), never a local .env.
      ignoreEnvFile: process.env.NODE_ENV === 'test',
      validationSchema: envValidationSchema,
      validationOptions: { abortEarly: false },
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        buildLoggerOptions(config),
    }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        uri: config.get('MONGO_URI', { infer: true }),
        autoIndex: config.get('MONGO_AUTO_INDEX', { infer: true }),
        serverSelectionTimeoutMS: 10_000,
      }),
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const enabled = config.get('THROTTLE_ENABLED', { infer: true });
        return {
          throttlers: [
            {
              name: 'default',
              ttl: config.get('THROTTLE_TTL_SECONDS', { infer: true }) * 1000,
              limit: config.get('THROTTLE_LIMIT', { infer: true }),
            },
            {
              // Stricter limit for credential and email-sending routes (@StrictThrottle()).
              name: 'auth',
              ttl: 60_000,
              limit: config.get('AUTH_THROTTLE_LIMIT', { infer: true }),
              skipIf: (context) =>
                !enabled ||
                !Reflect.getMetadata(STRICT_THROTTLE_KEY, context.getHandler()),
            },
          ],
          skipIf: () => !enabled,
        };
      },
    }),
    ScheduleModule.forRoot(),
    HealthModule,
    ClinicModule,
    AuthModule,
    UsersModule,
    DoctorsModule,
    AppointmentsModule,
    MedicalVisitsModule,
    PrescriptionsModule,
    VerifyModule,
    MedicalFilesModule,
    PatientRecordsModule,
    AuditModule,
    AdminModule,
    RemindersModule,
    ReceptionModule,
    BillingModule,
    DiagnosticsModule,
    OnlinePaymentsModule,
  ],
  providers: [
    // Order matters: rate limit → authenticate (401) → authorize by role (403).
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
