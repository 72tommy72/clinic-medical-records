import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createSign } from 'crypto';
import type { Env } from '../../config/env';

export interface PushMessage {
  title: string;
  body: string;
  /** Opens the right screen in the app: { type: 'appointment', id: '…' }. Strings only. */
  data: Record<string, string>;
}

/** sent; invalid = the device token is dead and should be forgotten; failed = try later. */
export type PushResult = 'sent' | 'invalid' | 'failed';

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

/**
 * Sends mobile push notifications through Firebase Cloud Messaging HTTP v1
 * (PUSH_PROVIDER=fcm), writes them to the log (log) or does nothing (none).
 * Authenticates as a service account: a JWT signed with its private key is exchanged
 * for an OAuth access token, cached until shortly before it expires. No SDK needed.
 * Never throws.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private readonly provider: Env['PUSH_PROVIDER'];
  private readonly projectId: string;
  private readonly clientEmail: string;
  private readonly privateKey: string;
  private accessToken: { value: string; expiresAt: number } | null = null;
  private signingIn: Promise<string> | null = null;

  constructor(config: ConfigService<Env, true>) {
    this.provider = config.get('PUSH_PROVIDER', { infer: true });
    this.projectId = config.get('FCM_PROJECT_ID', { infer: true });
    this.clientEmail = config.get('FCM_CLIENT_EMAIL', { infer: true });
    // Keys pasted into .env usually carry literal "\n".
    this.privateKey = config
      .get('FCM_PRIVATE_KEY', { infer: true })
      .replace(/\\n/g, '\n');
  }

  isEnabled(): boolean {
    return this.provider !== 'none';
  }

  async send(token: string, message: PushMessage): Promise<PushResult> {
    if (!this.isEnabled()) return 'failed';
    if (this.provider === 'log') {
      this.logger.log(
        `[push, not delivered] ${message.data.type ?? 'message'} to device …${token.slice(-6)}`,
      );
      return 'sent';
    }
    try {
      const access = await this.token();
      const response = await fetch(
        `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/messages:send`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${access}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            message: {
              token,
              notification: { title: message.title, body: message.body },
              data: message.data,
              android: { priority: 'high' },
              apns: { payload: { aps: { sound: 'default' } } },
            },
          }),
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (response.ok) return 'sent';
      const detail = (await response.json().catch(() => ({}))) as {
        error?: {
          status?: string;
          message?: string;
          details?: Array<{ errorCode?: string }>;
        };
      };
      const code =
        detail.error?.details?.find((d) => d.errorCode)?.errorCode ??
        detail.error?.status;
      if (response.status === 401) this.accessToken = null;
      if (
        code === 'UNREGISTERED' ||
        code === 'SENDER_ID_MISMATCH' ||
        (code === 'INVALID_ARGUMENT' &&
          /registration token/i.test(detail.error?.message ?? ''))
      )
        return 'invalid';
      this.logger.error(
        `Push notification failed: HTTP ${response.status}${code ? `, ${code}` : ''}`,
      );
      return 'failed';
    } catch (error) {
      this.logger.error('Push notification failed', error as Error);
      return 'failed';
    }
  }

  /** The signed service-account assertion (exported for tests). */
  assertion(nowSeconds = Math.floor(Date.now() / 1000)): string {
    const encode = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
      iss: this.clientEmail,
      scope: SCOPE,
      aud: TOKEN_URL,
      iat: nowSeconds,
      exp: nowSeconds + 3600,
    })}`;
    const signature = createSign('RSA-SHA256')
      .update(unsigned)
      .sign(this.privateKey, 'base64url');
    return `${unsigned}.${signature}`;
  }

  /** A cached access token; concurrent sends share one sign-in. */
  private token(): Promise<string> {
    if (this.accessToken && this.accessToken.expiresAt > Date.now() + 60_000)
      return Promise.resolve(this.accessToken.value);
    this.signingIn ??= this.signIn().finally(() => {
      this.signingIn = null;
    });
    return this.signingIn;
  }

  private async signIn(): Promise<string> {
    const response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: this.assertion(),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok)
      throw new Error(`FCM sign-in failed: HTTP ${response.status}`);
    const body = (await response.json()) as {
      access_token: string;
      expires_in: number;
    };
    this.accessToken = {
      value: body.access_token,
      expiresAt: Date.now() + body.expires_in * 1000,
    };
    return body.access_token;
  }
}
