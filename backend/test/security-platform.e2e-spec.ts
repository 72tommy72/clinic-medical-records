// Admins must use two-factor authentication in this file.
import './utils/env-with-2fa';
import { getModelToken } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Types, type Model } from 'mongoose';
import type { Env } from '../src/config/env';
import { AdminService } from '../src/modules/admin/admin.service';
import { RetentionService } from '../src/modules/admin/retention.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { AuditLog } from '../src/modules/audit/schemas/audit-log.schema';
import { MedicalVisit } from '../src/modules/medical-visits/schemas/medical-visit.schema';
import { Device } from '../src/modules/notifications/schemas/device.schema';
import { Prescription } from '../src/modules/prescriptions/schemas/prescription.schema';
import { base32Decode, timeStep, totpCode } from '../src/modules/security/totp';
import { Language } from '../src/modules/users/schemas/user.schema';
import { Factory, PASSWORD, SignedIn } from './utils/factories';
import {
  API,
  bearer,
  createTestApp,
  eventually,
  TestContext,
} from './utils/test-app';

const codeFor = (secret: string, offset = 0) =>
  totpCode(base32Decode(secret), timeStep() + offset);

describe('Required two-factor, devices, retention, audit and prints (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let doctor: SignedIn;
  let patient: SignedIn;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    [doctor, patient] = await Promise.all([
      f.doctor('Dr Platform'),
      f.patient('Platform Patient', { language: Language.Arabic }),
    ]);
  });

  afterAll(() => ctx.close());

  const http = () => ctx.http();

  /** An admin with two-factor on, signed in with it (the only way past the policy). */
  async function verifiedAdmin(): Promise<SignedIn> {
    const admin = await f.admin('Strict Admin');
    const setup = await http()
      .post(`${API}/users/me/2fa/setup`)
      .set(bearer(admin.token))
      .send({ password: PASSWORD })
      .expect(200);
    await http()
      .post(`${API}/users/me/2fa/enable`)
      .set(bearer(admin.token))
      .send({ code: codeFor(setup.body.secret as string) })
      .expect(200);
    return admin;
  }

  describe('REQUIRE_2FA_ROLES=admin', () => {
    it('keeps an admin without two-factor on the setup routes, then lets them in', async () => {
      const admin = await f.admin('New Admin');
      const login = await http()
        .post(`${API}/auth/login`)
        .send({ email: admin.email, password: PASSWORD })
        .expect(200);
      expect(login.body.twoFactorSetupRequired).toBe(true);
      const blocked = await http()
        .get(`${API}/admin/users`)
        .set(bearer(admin.token))
        .expect(403);
      expect(blocked.body.details).toEqual({ reason: 'two_factor_required' });
      await http()
        .get(`${API}/users/me`)
        .set(bearer(admin.token))
        .expect(200)
        .expect((r) => expect(r.body.twoFactorSetupRequired).toBe(true));
      await http()
        .patch(`${API}/users/me`)
        .set(bearer(admin.token))
        .send({ name: 'Renamed' })
        .expect(403);

      const setup = await http()
        .post(`${API}/users/me/2fa/setup`)
        .set(bearer(admin.token))
        .send({ password: PASSWORD })
        .expect(200);
      const secret = setup.body.secret as string;
      await http()
        .post(`${API}/users/me/2fa/enable`)
        .set(bearer(admin.token))
        .send({ code: codeFor(secret) })
        .expect(200);
      // The session that turned it on is verified now.
      await http()
        .get(`${API}/admin/users`)
        .set(bearer(admin.token))
        .expect(200);
      await http()
        .get(`${API}/users/me`)
        .set(bearer(admin.token))
        .expect(200)
        .expect((r) => expect(r.body.twoFactorSetupRequired).toBe(false));
      // Their role can't turn it off.
      await http()
        .post(`${API}/users/me/2fa/disable`)
        .set(bearer(admin.token))
        .send({ password: PASSWORD, code: codeFor(secret, 1) })
        .expect(403);

      // A new sign-in goes through the second factor and is verified.
      const first = await http()
        .post(`${API}/auth/login`)
        .send({ email: admin.email, password: PASSWORD })
        .expect(200);
      const second = await http()
        .post(`${API}/auth/login/2fa`)
        .send({
          challengeToken: first.body.challengeToken,
          code: codeFor(secret, 1),
        })
        .expect(200);
      expect(second.body.twoFactorSetupRequired).toBe(false);
      await http()
        .get(`${API}/admin/users`)
        .set(bearer(second.body.accessToken as string))
        .expect(200);
      await http()
        .post(`${API}/auth/logout`)
        .set(bearer(second.body.accessToken as string))
        .expect(204);
    });

    it('leaves other roles alone', async () => {
      const login = await http()
        .post(`${API}/auth/login`)
        .send({ email: doctor.email, password: PASSWORD })
        .expect(200);
      expect(login.body.twoFactorSetupRequired).toBe(false);
      await http()
        .get(`${API}/doctors/me`)
        .set(bearer(doctor.token))
        .expect(200);
    });
  });

  it('forgets push devices as soon as their session ends', async () => {
    const devices = ctx.app.get<Model<Device>>(getModelToken(Device.name));
    const register = (account: SignedIn, token: string) =>
      http()
        .post(`${API}/users/me/devices`)
        .set(bearer(account.token))
        .send({ token, platform: 'android' })
        .expect(201);
    const owner = await f.patient('Device Owner');
    const phone = await f.login(owner.email);
    const tablet = await f.login(owner.email);
    const laptop = await f.login(owner.email);
    await register(phone, 'phone-token-0123456789-abcdef');
    await register(tablet, 'tablet-token-0123456789-abcdef');
    await register(laptop, 'laptop-token-0123456789-abcdef');

    await http()
      .post(`${API}/auth/logout`)
      .set(bearer(phone.token))
      .expect(204);
    await eventually(async () =>
      expect(
        await devices.exists({ token: 'phone-token-0123456789-abcdef' }),
      ).toBeNull(),
    );
    // The others stay until their own session ends.
    expect(
      await devices.exists({ token: 'tablet-token-0123456789-abcdef' }),
    ).not.toBeNull();
    await http()
      .post(`${API}/auth/logout-all`)
      .set(bearer(laptop.token))
      .expect(204);
    await eventually(async () =>
      expect(
        await devices.countDocuments({
          token: {
            $in: [
              'tablet-token-0123456789-abcdef',
              'laptop-token-0123456789-abcdef',
            ],
          },
        }),
      ).toBe(0),
    );
  });

  it('purges old trash and old audit entries when retention is configured', async () => {
    const admin = await verifiedAdmin();
    const visitId = await f.visit(patient, doctor, 'Old visit');
    await f.prescription(doctor, visitId);
    const freshVisit = await f.visit(patient, doctor, 'Recent visit');
    for (const id of [visitId, freshVisit])
      await http()
        .delete(`${API}/medical-visits/${id}`)
        .set(bearer(admin.token))
        .expect(204);
    const visits = ctx.app.get<Model<MedicalVisit>>(
      getModelToken(MedicalVisit.name),
    );
    const longAgo = new Date(Date.now() - 40 * 86400_000);
    await visits.updateOne({ _id: visitId }, { $set: { deletedAt: longAgo } });
    const logs = ctx.app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    const ancient = await logs.create({
      actor: new Types.ObjectId(),
      actorRole: 'admin',
      action: 'read',
      entity: 'patient',
      at: new Date(Date.now() - 800 * 86400_000),
    });

    const settings: Partial<Env> = {
      AUDIT_RETENTION_DAYS: 365,
      TRASH_RETENTION_DAYS: 30,
      RETENTION_CRON: '30 3 * * *',
      APP_TIMEZONE: 'Africa/Cairo',
    };
    const retention = new RetentionService(
      ctx.app.get(AdminService),
      ctx.app.get(AuditService),
      ctx.app.get(SchedulerRegistry),
      {
        get: (key: keyof Env) => settings[key],
      } as unknown as ConfigService<Env, true>,
    );
    const run = await retention.run();
    expect(run.purged['medical-visits']).toBe(1);
    expect(run.auditLogsDeleted).toBeGreaterThanOrEqual(1);
    expect(await visits.exists({ _id: visitId })).toBeNull();
    expect(await visits.exists({ _id: freshVisit })).not.toBeNull();
    const prescriptions = ctx.app.get<Model<Prescription>>(
      getModelToken(Prescription.name),
    );
    expect(await prescriptions.exists({ visit: visitId })).toBeNull();
    expect(await logs.exists({ _id: ancient._id })).toBeNull();
    expect(
      await logs.exists({ entity: 'audit_log', action: 'purge' }),
    ).not.toBeNull();
    // Off by default: the app's own job never ran.
    expect(() =>
      ctx.app.get(SchedulerRegistry).getCronJob('retention'),
    ).toThrow();
  });

  it('audits trash listings, visit listings and profile edits', async () => {
    const admin = await verifiedAdmin();
    await http()
      .get(`${API}/admin/trash`)
      .query({ entity: 'medical-visits' })
      .set(bearer(admin.token))
      .expect(200);
    await http()
      .get(`${API}/medical-visits`)
      .set(bearer(doctor.token))
      .expect(200);
    await http()
      .patch(`${API}/users/me`)
      .set(bearer(patient.token))
      .send({ appointmentReminders: false })
      .expect(200);
    const logs = ctx.app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    expect(
      await logs.exists({
        actor: new Types.ObjectId(admin.userId),
        action: 'list',
        entity: 'medical_visit',
        'metadata.trash': true,
      }),
    ).not.toBeNull();
    expect(
      await logs.exists({
        actor: new Types.ObjectId(doctor.userId),
        action: 'list',
        entity: 'medical_visit',
      }),
    ).not.toBeNull();
    const edit = await logs
      .findOne({
        actor: new Types.ObjectId(patient.userId),
        action: 'update',
        entity: 'user',
      })
      .lean();
    expect(edit?.metadata).toEqual({
      fields: ['appointmentReminders'],
      self: true,
    });
  });

  it("prints every prescription of a visit on one page, in the patient's language", async () => {
    const visitId = await f.visit(patient, doctor, 'Bronchitis');
    await f.prescription(doctor, visitId);
    await http()
      .post(`${API}/prescriptions`)
      .set(bearer(doctor.token))
      .send({
        visitId,
        medicationName: 'Amoxicillin',
        dosage: '500 mg three times a day',
        duration: '5 days',
        instructions: 'After meals',
      })
      .expect(201);
    const arabic = await http()
      .get(`${API}/medical-visits/${visitId}/prescriptions/print`)
      .set(bearer(patient.token))
      .expect(200)
      .expect('Content-Type', /text\/html/);
    expect(arabic.text).toContain('dir="rtl"');
    expect(arabic.text).toContain('روشتة');
    expect(arabic.text).toContain('Cetirizine');
    expect(arabic.text).toContain('Amoxicillin');
    const english = await http()
      .get(`${API}/medical-visits/${visitId}/prescriptions/print`)
      .query({ lang: 'en' })
      .set(bearer(doctor.token))
      .expect(200);
    expect(english.text).toContain('Prescription');
    expect(english.text).toContain('1. Cetirizine');
    const empty = await f.visit(patient, doctor, 'Nothing prescribed');
    await http()
      .get(`${API}/medical-visits/${empty}/prescriptions/print`)
      .set(bearer(doctor.token))
      .expect(404);
    const stranger = await f.patient('Stranger');
    await http()
      .get(`${API}/medical-visits/${visitId}/prescriptions/print`)
      .set(bearer(stranger.token))
      .expect(404);
  });

  it('documents pages and settings for frontends', async () => {
    const docs = await http().get('/api/docs-json').expect(200);
    expect(docs.body.components.schemas.PageMeta).toBeDefined();
    const list = docs.body.paths['/api/v1/appointments'].get.responses['200'];
    expect(JSON.stringify(list)).toContain('#/components/schemas/PageMeta');
    expect(docs.body.components.schemas.TrashItemResponse).toBeDefined();
    const clinic = await http().get(`${API}/clinic`).expect(200);
    expect(clinic.body).toMatchObject({
      paymentProvider: 'none',
      bookingHorizonDays: 90,
    });
  });

  it('counts a branch’s visits from its appointments; new patients stay clinic-wide', async () => {
    const admin = await verifiedAdmin();
    const all = await http()
      .get(`${API}/admin/stats`)
      .set(bearer(admin.token))
      .expect(200);
    expect(all.body.totals.visits).toBeGreaterThan(0);
    const branch = await http()
      .get(`${API}/admin/stats`)
      .query({ branchId: new Types.ObjectId().toString() })
      .set(bearer(admin.token))
      .expect(200);
    expect(branch.body.totals.visits).toBe(0);
    expect(branch.body.totals.newPatients).toBe(all.body.totals.newPatients);
  });
});
