import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { MailModule } from '../../infrastructure/mail/mail.module';
import { PushModule } from '../../infrastructure/push/push.module';
import { SmsModule } from '../../infrastructure/sms/sms.module';
import { WhatsAppModule } from '../../infrastructure/whatsapp/whatsapp.module';
import { BranchesModule } from '../branches/branches.module';
import { DoctorsModule } from '../doctors/doctors.module';
import { PatientsModule } from '../patients/patients.module';
import { SessionsModule } from '../sessions/sessions.module';
import { UsersModule } from '../users/users.module';
import { DevicesController } from './devices.controller';
import { DevicesService } from './devices.service';
import { NotificationsService } from './notifications.service';
import { Device, DeviceSchema } from './schemas/device.schema';

/**
 * Notices to patients by email, SMS or WhatsApp, and push notification, in their
 * language; plus the registration of the devices that receive pushes.
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Device.name, schema: DeviceSchema }]),
    MailModule,
    SmsModule,
    WhatsAppModule,
    PushModule,
    UsersModule,
    PatientsModule,
    DoctorsModule,
    BranchesModule,
    SessionsModule,
  ],
  controllers: [DevicesController],
  providers: [NotificationsService, DevicesService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
