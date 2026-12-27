import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import type { Connection } from 'mongoose';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { MailService } from '../../src/infrastructure/mail/mail.service';
import { PushService } from '../../src/infrastructure/push/push.service';
import { SmsService } from '../../src/infrastructure/sms/sms.service';
import { WhatsAppService } from '../../src/infrastructure/whatsapp/whatsapp.service';
import { FileStorage } from '../../src/infrastructure/storage/file-storage';
import {
  FakeMailService,
  FakePushService,
  FakeSmsService,
  FakeWhatsAppService,
  InMemoryFileStorage,
} from './fakes';

export interface TestContext {
  app: INestApplication;
  connection: Connection;
  mail: FakeMailService;
  sms: FakeSmsService;
  whatsapp: FakeWhatsAppService;
  push: FakePushService;
  storage: InMemoryFileStorage;
  http: () => TestAgent;
  close: () => Promise<void>;
}

export const API = '/api/v1';

/**
 * Boots the full AppModule, configured exactly like production (configureApp),
 * against this test file's database, with email, SMS, WhatsApp, push and file storage
 * faked.
 */
export async function createTestApp(): Promise<TestContext> {
  const mail = new FakeMailService();
  const sms = new FakeSmsService();
  const whatsapp = new FakeWhatsAppService();
  const push = new FakePushService();
  const storage = new InMemoryFileStorage();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailService)
    .useValue(mail)
    .overrideProvider(SmsService)
    .useValue(sms)
    .overrideProvider(WhatsAppService)
    .useValue(whatsapp)
    .overrideProvider(PushService)
    .useValue(push)
    .overrideProvider(FileStorage)
    .useValue(storage)
    .compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  const connection = app.get<Connection>(getConnectionToken());
  // Unique indexes must exist before tests rely on them (double booking, emails).
  await Promise.all(
    Object.values(connection.models).map((m) =>
      m.init().catch(() => undefined),
    ),
  );
  return {
    app,
    connection,
    mail,
    sms,
    whatsapp,
    push,
    storage,
    http: () => request(app.getHttpServer()),
    close: async () => {
      await connection.dropDatabase();
      await app.close();
    },
  };
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/**
 * Retries an assertion until it passes (or times out). Push notifications are sent
 * after the response, so a test checks for them with this instead of right away.
 */
export async function eventually(
  assertion: () => void | Promise<void>,
  timeoutMs = 2000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      await assertion();
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
}
