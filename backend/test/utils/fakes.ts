import { randomBytes } from 'crypto';
import { toE164 } from '../../src/common/utils/phone.util';
import type { MailMessage } from '../../src/infrastructure/mail/mail.service';
import {
  DownloadUrl,
  FileStorage,
  StoredFileRef,
  UploadInput,
} from '../../src/infrastructure/storage/file-storage';

/** Captures emails instead of sending them. */
export class FakeMailService {
  readonly sent: MailMessage[] = [];
  failNext = false;

  send(message: MailMessage): Promise<boolean> {
    if (this.failNext) {
      this.failNext = false;
      return Promise.resolve(false);
    }
    this.sent.push(message);
    return Promise.resolve(true);
  }

  lastTo(email: string): MailMessage | undefined {
    return [...this.sent].reverse().find((m) => m.to === email);
  }

  /** The 6-digit code in the last reset/invite email to this address. */
  codeFor(email: string): string {
    // Email addresses are removed first: a random test address can hold six digits.
    const text = (this.lastTo(email)?.text ?? '').replace(/\S+@\S+/g, ' ');
    const match = /\b(\d{6})\b/.exec(text);
    if (!match) throw new Error(`No code emailed to ${email}`);
    return match[1];
  }

  /** The token in the last confirmation link emailed to this address. */
  confirmationTokenFor(email: string): string {
    const match = /token=([\w-]+)/.exec(this.lastTo(email)?.text ?? '');
    if (!match) throw new Error(`No confirmation link emailed to ${email}`);
    return decodeURIComponent(match[1]);
  }
}

/** Captures text messages instead of sending them (texts count as enabled). */
export class FakeSmsService {
  readonly sent: Array<{ to: string; body: string }> = [];

  isEnabled(): boolean {
    return true;
  }

  normalize(phone: string | null | undefined): string | null {
    return phone ? toE164(phone, '20') : null;
  }

  send(phone: string, body: string): Promise<boolean> {
    const to = this.normalize(phone);
    if (!to) return Promise.resolve(false);
    this.sent.push({ to, body });
    return Promise.resolve(true);
  }

  to(phone: string): Array<{ to: string; body: string }> {
    const e164 = this.normalize(phone);
    return this.sent.filter((m) => m.to === e164);
  }
}

/** Captures WhatsApp template messages. Off unless a test turns it on. */
export class FakeWhatsAppService {
  enabled = false;
  readonly sent: Array<{
    to: string;
    event: string;
    params: string[];
    lang: string;
  }> = [];

  isEnabled(): boolean {
    return this.enabled;
  }

  send(
    phone: string,
    message: { event: string; params: string[] },
    lang: string,
  ): Promise<boolean> {
    if (!this.enabled) return Promise.resolve(false);
    const to = toE164(phone, '20');
    if (!to) return Promise.resolve(false);
    this.sent.push({ to, event: message.event, params: message.params, lang });
    return Promise.resolve(true);
  }
}

/** Captures push notifications; tokens listed in `dead` answer as unregistered. */
export class FakePushService {
  readonly sent: Array<{
    token: string;
    title: string;
    body: string;
    data: Record<string, string>;
  }> = [];
  readonly dead = new Set<string>();

  isEnabled(): boolean {
    return true;
  }

  send(
    token: string,
    message: { title: string; body: string; data: Record<string, string> },
  ): Promise<'sent' | 'invalid'> {
    if (this.dead.has(token)) return Promise.resolve('invalid');
    this.sent.push({ token, ...message });
    return Promise.resolve('sent');
  }
}

/** Keeps "uploaded" files in memory. */
export class InMemoryFileStorage extends FileStorage {
  readonly objects = new Map<string, Buffer>();
  failUploads = false;

  isConfigured(): boolean {
    return true;
  }

  upload(input: UploadInput): Promise<StoredFileRef> {
    if (this.failUploads) return Promise.reject(new Error('storage down'));
    const publicId = `test/${randomBytes(8).toString('hex')}`;
    this.objects.set(publicId, input.buffer);
    return Promise.resolve({
      provider: 'cloudinary',
      publicId,
      resourceType: input.extension === 'pdf' ? 'image' : 'image',
      format: input.extension,
      deliveryType: 'authenticated',
      bytes: input.buffer.length,
    });
  }

  getDownloadUrl(
    file: StoredFileRef,
    ttlSeconds: number,
  ): Promise<DownloadUrl> {
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    return Promise.resolve({
      url: `https://files.test/${file.publicId}.${file.format}?expires=${expiresAt.getTime()}`,
      expiresAt,
    });
  }

  delete(file: StoredFileRef): Promise<void> {
    this.objects.delete(file.publicId);
    return Promise.resolve();
  }
}
