import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import type { Env } from '../../config/env';
import { Public } from '../../common/decorators/public.decorator';
import { currencyDecimals } from '../../common/i18n/money';
import { BranchesService } from '../branches/branches.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ClinicInfoResponse } from './dto/clinic-info.response';
import { ClinicSettingsService } from '../settings/clinic-settings.service';

/** Public settings a frontend needs before anyone signs in. */
@ApiTags('Clinic')
@Controller('clinic')
export class ClinicController {
  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly notifications: NotificationsService,
    private readonly branches: BranchesService,
    private readonly settings: ClinicSettingsService,
  ) {}

  @Public()
  @Get()
  async info(): Promise<ClinicInfoResponse> {
    const currency = this.config.get('CURRENCY', { infer: true });
    const messaging = this.notifications.channels();
    return {
      name: this.config.get('CLINIC_NAME', { infer: true }),
      timezone: this.config.get('APP_TIMEZONE', { infer: true }),
      currency,
      currencyDecimals: currencyDecimals(currency),
      defaultLanguage: this.config.get('DEFAULT_LANGUAGE', { infer: true }),
      languages: ['en', 'ar'],
      cancellationCutoffHours: this.config.get('CANCELLATION_CUTOFF_HOURS', {
        infer: true,
      }),
      bookingHorizonDays: this.config.get('BOOKING_HORIZON_DAYS', {
        infer: true,
      }),
      textMessagesEnabled: messaging.sms || messaging.whatsapp,
      messaging,
      onlinePayments:
        this.config.get('PAYMENT_PROVIDER', { infer: true }) !== 'none',
      paymentProvider: this.config.get('PAYMENT_PROVIDER', { infer: true }),
      taxRatePercent: this.config.get('TAX_RATE_PERCENT', { infer: true }),
      rescheduleMode: await this.settings.rescheduleMode(),
      ...(await this.settings.identity()),
      branches: await this.branches.list(),
    };
  }
}
