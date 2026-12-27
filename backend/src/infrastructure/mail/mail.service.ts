import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';
import type { Env } from '../../config/env';
import { maskEmail } from '../../common/utils/phone.util';

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/**
 * Sends email through SMTP, or through Nodemailer's JSON transport (logged, not
 * delivered) outside production. Sending never throws: callers have already
 * committed their database changes, so a mail failure is logged, not surfaced as 500.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;
  private readonly from: string;
  private readonly jsonTransport: boolean;
  /** Bodies and subjects carry codes, links and appointment details: logged outside production only. */
  private readonly logBodies: boolean;

  constructor(config: ConfigService<Env, true>) {
    this.from = config.get('MAIL_FROM', { infer: true });
    this.jsonTransport =
      config.get('MAIL_TRANSPORT', { infer: true }) === 'json';
    this.logBodies = config.get('NODE_ENV', { infer: true }) !== 'production';
    const user = config.get('MAIL_USER', { infer: true });
    this.transporter = this.jsonTransport
      ? createTransport({ jsonTransport: true })
      : createTransport({
          host: config.get('MAIL_HOST', { infer: true }),
          port: config.get('MAIL_PORT', { infer: true }),
          secure: config.get('MAIL_SECURE', { infer: true }),
          auth: user
            ? { user, pass: config.get('MAIL_PASSWORD', { infer: true }) }
            : undefined,
        });
  }

  async send(message: MailMessage): Promise<boolean> {
    try {
      await this.transporter.sendMail({ from: this.from, ...message });
      if (this.jsonTransport) {
        this.logger.log(
          this.logBodies
            ? `[json transport, not delivered] "${message.subject}" to ${message.to}\n${message.text}`
            : `[json transport, not delivered] email to ${maskEmail(message.to)}`,
        );
      }
      return true;
    } catch (error) {
      // Subjects carry appointment dates and names: only outside production.
      this.logger.error(
        this.logBodies
          ? `Failed to send "${message.subject}" to ${message.to}`
          : `Failed to send an email to ${maskEmail(message.to)}`,
        error as Error,
      );
      return false;
    }
  }
}
