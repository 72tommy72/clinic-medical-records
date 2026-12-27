import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import type { Env } from '../../config/env';
import { MailModule } from '../../infrastructure/mail/mail.module';
import { AuditModule } from '../audit/audit.module';
import { DoctorsModule } from '../doctors/doctors.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PatientsModule } from '../patients/patients.module';
import { SecurityModule } from '../security/security.module';
import { SessionsModule } from '../sessions/sessions.module';
import { UsersModule } from '../users/users.module';
import { AccountController } from './account.controller';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { StreamTicketService } from './stream-ticket.service';
import { TwoFactorController } from './two-factor.controller';
import { TwoFactorPolicy } from './two-factor-policy';
import { TwoFactorService } from './two-factor.service';

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        secret: config.get('JWT_ACCESS_SECRET', { infer: true }),
        signOptions: {
          algorithm: 'HS256',
          expiresIn: config.get('JWT_ACCESS_TTL', { infer: true }),
        },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
    UsersModule,
    PatientsModule,
    DoctorsModule,
    SessionsModule,
    SecurityModule,
    MailModule,
    NotificationsModule,
    AuditModule,
  ],
  controllers: [AuthController, AccountController, TwoFactorController],
  providers: [
    AuthService,
    JwtAuthGuard,
    TwoFactorService,
    TwoFactorPolicy,
    StreamTicketService,
  ],
  exports: [
    AuthService,
    JwtAuthGuard,
    TwoFactorService,
    TwoFactorPolicy,
    StreamTicketService,
  ],
})
export class AuthModule {}
