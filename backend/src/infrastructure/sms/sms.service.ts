import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { maskPhone, toE164 } from '../../common/utils/phone.util';

/**
 * Sends text messages through Twilio (SMS_PROVIDER=twilio), writes them to the log
 * (SMS_PROVIDER=log, for development) or does nothing (SMS_PROVIDER=none). Like email,
 * sending never throws: callers have already saved their changes.
 */
@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);
  private readonly provider: Env['SMS_PROVIDER'];
  private readonly countryCode: string;
  private readonly accountSid: string;
  private readonly authToken: string;
  private readonly from: string;
  /** Message bodies mention doctors and appointment times: logged outside production only. */
  private readonly logBodies: boolean;

  constructor(config: ConfigService<Env, true>) {
    this.provider = config.get('SMS_PROVIDER', { infer: true });
    this.countryCode = config.get('SMS_DEFAULT_COUNTRY_CODE', { infer: true });
    this.accountSid = config.get('TWILIO_ACCOUNT_SID', { infer: true });
    this.authToken = config.get('TWILIO_AUTH_TOKEN', { infer: true });
    this.from = config.get('TWILIO_FROM', { infer: true });
    this.logBodies = config.get('NODE_ENV', { infer: true }) !== 'production';
  }

  isEnabled(): boolean {
    return this.provider !== 'none';
  }

  /** The number in E.164, or null when it can't be texted. */
  normalize(phone: string | null | undefined): string | null {
    return phone ? toE164(phone, this.countryCode) : null;
  }

  async send(phone: string, body: string): Promise<boolean> {
    if (!this.isEnabled()) return false;
    const to = this.normalize(phone);
    if (!to) {
      this.logger.warn('Text message skipped: phone number is not valid');
      return false;
    }
    if (this.provider === 'log') {
      this.logger.log(
        this.logBodies
          ? `[sms, not delivered] to ${to}: ${body}`
          : `[sms, not delivered] to ${maskPhone(to)}`,
      );
      return true;
    }
    try {
      const params = new URLSearchParams({ To: to, Body: body });
      params.set(
        this.from.startsWith('MG') ? 'MessagingServiceSid' : 'From',
        this.from,
      );
      const response = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(this.accountSid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${Buffer.from(`${this.accountSid}:${this.authToken}`).toString('base64')}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: params,
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (!response.ok) {
        const detail = (await response.json().catch(() => ({}))) as {
          code?: number;
          message?: string;
        };
        this.logger.error(
          `Text message to ${maskPhone(to)} failed: HTTP ${response.status}${detail.code ? `, Twilio error ${detail.code}` : ''}`,
        );
        return false;
      }
      return true;
    } catch (error) {
      this.logger.error(
        `Text message to ${maskPhone(to)} failed`,
        error as Error,
      );
      return false;
    }
  }
}
