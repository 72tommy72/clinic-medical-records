import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import type { Lang } from '../../common/i18n/i18n';
import { maskPhone, toE164 } from '../../common/utils/phone.util';

/** The events the clinic sends on WhatsApp; each needs an approved template. */
export const WHATSAPP_EVENTS = [
  'appointment_booked',
  'appointment_cancelled',
  'appointment_rescheduled',
  'appointment_place_changed',
  'appointment_reminder',
  'payment_received',
  'payment_refunded',
  'invoice_voided',
  'results_ready',
  'balance_due',
] as const;
export type WhatsAppEvent = (typeof WHATSAPP_EVENTS)[number];

/** A template message: the event picks the template, params fill {{1}}, {{2}}… */
export interface WhatsAppMessage {
  event: WhatsAppEvent;
  params: string[];
}

/**
 * Sends WhatsApp template messages through Meta's WhatsApp Cloud API
 * (WHATSAPP_PROVIDER=meta), writes them to the log (log) or does nothing (none).
 * Business-initiated messages must use templates approved in WhatsApp Manager, named
 * `<WHATSAPP_TEMPLATE_PREFIX><event>` in English (en) and Arabic (ar); their bodies
 * are listed in docs/runbook.md. Like email and SMS, sending never throws.
 */
@Injectable()
export class WhatsAppService {
  private readonly logger = new Logger(WhatsAppService.name);
  private readonly provider: Env['WHATSAPP_PROVIDER'];
  private readonly token: string;
  private readonly phoneNumberId: string;
  private readonly version: string;
  private readonly prefix: string;
  private readonly countryCode: string;
  private readonly logBodies: boolean;

  constructor(config: ConfigService<Env, true>) {
    this.provider = config.get('WHATSAPP_PROVIDER', { infer: true });
    this.token = config.get('WHATSAPP_ACCESS_TOKEN', { infer: true });
    this.phoneNumberId = config.get('WHATSAPP_PHONE_NUMBER_ID', {
      infer: true,
    });
    this.version = config.get('WHATSAPP_API_VERSION', { infer: true });
    this.prefix = config.get('WHATSAPP_TEMPLATE_PREFIX', { infer: true });
    this.countryCode = config.get('SMS_DEFAULT_COUNTRY_CODE', { infer: true });
    this.logBodies = config.get('NODE_ENV', { infer: true }) !== 'production';
  }

  isEnabled(): boolean {
    return this.provider !== 'none';
  }

  templateName(event: WhatsAppEvent): string {
    return `${this.prefix}${event}`;
  }

  /** The request body for the Cloud API (exported for tests and docs). */
  buildRequest(to: string, message: WhatsAppMessage, lang: Lang) {
    return {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: to.replace(/^\+/, ''),
      type: 'template',
      template: {
        name: this.templateName(message.event),
        language: { code: lang },
        components: [
          {
            type: 'body',
            // WhatsApp refuses empty parameters and newlines in them.
            parameters: message.params.map((text) => ({
              type: 'text',
              text: text.replace(/\s+/g, ' ').trim() || '-',
            })),
          },
        ],
      },
    };
  }

  async send(
    phone: string,
    message: WhatsAppMessage,
    lang: Lang,
  ): Promise<boolean> {
    if (!this.isEnabled()) return false;
    const to = toE164(phone, this.countryCode);
    if (!to) {
      this.logger.warn('WhatsApp message skipped: phone number is not valid');
      return false;
    }
    if (this.provider === 'log') {
      this.logger.log(
        this.logBodies
          ? `[whatsapp, not delivered] to ${to}: ${this.templateName(message.event)} (${lang}) ${JSON.stringify(message.params)}`
          : `[whatsapp, not delivered] to ${maskPhone(to)}: ${this.templateName(message.event)}`,
      );
      return true;
    }
    try {
      const response = await fetch(
        `https://graph.facebook.com/${this.version}/${encodeURIComponent(this.phoneNumberId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(this.buildRequest(to, message, lang)),
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (!response.ok) {
        const detail = (await response.json().catch(() => ({}))) as {
          error?: { code?: number; message?: string };
        };
        this.logger.error(
          `WhatsApp message to ${maskPhone(to)} failed: HTTP ${response.status}${detail.error?.code ? `, error ${detail.error.code}` : ''}`,
        );
        return false;
      }
      return true;
    } catch (error) {
      this.logger.error(
        `WhatsApp message to ${maskPhone(to)} failed`,
        error as Error,
      );
      return false;
    }
  }
}
