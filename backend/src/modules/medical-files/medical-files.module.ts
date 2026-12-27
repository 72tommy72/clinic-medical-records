import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { MulterModule } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Env } from '../../config/env';
import { StorageModule } from '../../infrastructure/storage/storage.module';
import { AppointmentsModule } from '../appointments/appointments.module';
import { AuditModule } from '../audit/audit.module';
import { MedicalVisitsModule } from '../medical-visits/medical-visits.module';
import { PatientsModule } from '../patients/patients.module';
import { UsersModule } from '../users/users.module';
import { MedicalFilesController } from './medical-files.controller';
import { MedicalFilesService } from './medical-files.service';
import { MedicalFile, MedicalFileSchema } from './schemas/medical-file.schema';

/**
 * Upload limits for every route that takes a file: files stay in memory (never on
 * local disk) and are streamed to storage.
 */
export const UploadsMulterModule = MulterModule.registerAsync({
  inject: [ConfigService],
  useFactory: (config: ConfigService<Env, true>) => ({
    storage: memoryStorage(),
    limits: {
      fileSize: config.get('MAX_UPLOAD_MB', { infer: true }) * 1024 * 1024,
      files: 1,
      fields: 5,
    },
  }),
});

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MedicalFile.name, schema: MedicalFileSchema },
    ]),
    UploadsMulterModule,
    StorageModule,
    MedicalVisitsModule,
    AppointmentsModule,
    PatientsModule,
    UsersModule,
    AuditModule,
  ],
  controllers: [MedicalFilesController],
  providers: [MedicalFilesService],
  exports: [MedicalFilesService],
})
export class MedicalFilesModule {}
