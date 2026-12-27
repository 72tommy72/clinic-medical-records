import { Factory, SignedIn } from './utils/factories';
import { API, bearer, createTestApp, TestContext } from './utils/test-app';

describe('CSV exports (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let admin: SignedIn;
  let desk: SignedIn;
  let doctor: SignedIn;
  let patient: SignedIn;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    [admin, desk, doctor, patient] = await Promise.all([
      f.admin(),
      f.receptionist(),
      f.doctor('Dr Export'),
      f.patient('=HYPERLINK("http://evil")'),
    ]);
    await f.visit(patient, doctor);
    for (const unitPrice of [35000, 12050])
      await ctx
        .http()
        .post(`${API}/billing/invoices`)
        .set(bearer(desk.token))
        .send({
          patientId: patient.patientId,
          lines: [{ description: 'Consultation, follow-up', unitPrice }],
        })
        .expect(201);
  });

  afterAll(() => ctx.close());

  const download = (path: string, token: string) =>
    ctx
      .http()
      .get(`${API}${path}`)
      .set(bearer(token))
      .buffer(true)
      .parse((res, callback) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => (text += chunk));
        res.on('end', () => callback(null, text));
      });
  const lines = (body: unknown) => (body as string).split('\r\n');

  it('invoices: a spreadsheet-safe UTF-8 file for the front desk', async () => {
    const res = await download(
      '/billing/invoices/export.csv',
      desk.token,
    ).expect(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="invoices.csv"',
    );
    const rows = lines(res.body);
    expect(rows[0].startsWith('﻿Number,Issued,Branch,Patient')).toBe(true);
    expect(rows).toHaveLength(4); // header, two invoices, final line break
    expect(rows[1]).toContain('350.00');
    expect(rows[2]).toContain('120.50');
    // The patient's name can't run as a formula in Excel.
    expect(rows[1]).toContain('"\'=HYPERLINK(""http://evil"")"');
    await download('/billing/invoices/export.csv', patient.token).expect(403);
    await download('/billing/invoices/export.csv', doctor.token).expect(403);
  });

  it('appointments: the appointment book with its filters', async () => {
    const res = await download(
      `/appointments/export.csv?doctorId=${doctor.doctorId}`,
      desk.token,
    ).expect(200);
    const rows = lines(res.body);
    expect(rows[0]).toContain('Starts,Ends,Doctor,Specialization,Patient');
    expect(rows[1]).toContain('Dr Export');
    expect(rows[1]).toContain('completed');
    await download('/appointments/export.csv', doctor.token).expect(403);
  });

  it('revenue, claims and the audit log: admins only', async () => {
    const byDoctor = await download(
      '/billing/reports/revenue/export.csv?by=doctor',
      admin.token,
    ).expect(200);
    expect(lines(byDoctor.body)[0]).toBe(
      '﻿Doctor,Specialization,Invoices,Billed,Collected',
    );
    expect(byDoctor.body).toContain('470.50');
    await download('/billing/reports/revenue/export.csv', desk.token).expect(
      403,
    );
    await download(
      '/billing/reports/revenue/export.csv?by=nonsense',
      admin.token,
    ).expect(400);

    const claims = await download(
      '/billing/claims/export.csv',
      admin.token,
    ).expect(200);
    expect(lines(claims.body)[0]).toContain('Invoice,Issued,Patient,Insurer');

    const audit = await download(
      '/admin/audit-logs/export.csv?action=export',
      admin.token,
    ).expect(200);
    expect(audit.body).toContain(',export,invoice,');
    await download('/admin/audit-logs/export.csv', desk.token).expect(403);
  });
});
