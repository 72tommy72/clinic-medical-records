import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClinicSettings, ClinicSettingsSchema } from './clinic-settings.schema';
import { ClinicSettingsService } from './clinic-settings.service';

/** Runtime clinic settings shared by the clinic, admin and appointments modules. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ClinicSettings.name, schema: ClinicSettingsSchema },
    ]),
  ],
  providers: [ClinicSettingsService],
  exports: [ClinicSettingsService],
})
export class ClinicSettingsModule {}
