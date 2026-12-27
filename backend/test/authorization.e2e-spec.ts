import { Factory, SignedIn, slotAt } from './utils/factories';
import { API, bearer, createTestApp, TestContext } from './utils/test-app';

/**
 * The authorization matrix: eight actors against every read of one patient's data
 * (clinical record, lab results, appointment book, billing, exports). Lab staff get
 * 403 everywhere except where a row says otherwise (orders, the test list, their own
 * account and the public pages).
 * 401 = not signed in, 403 = role not allowed, 404 = outside the caller's scope
 * (existence is not revealed). Also documented in docs/authorization.md.
 */
type Actor =
  | 'anonymous'
  | 'owner'
  | 'otherPatient'
  | 'treatingDoctor'
  | 'otherDoctor'
  | 'admin'
  | 'receptionist'
  | 'lab';
const ACTORS: Actor[] = [
  'anonymous',
  'owner',
  'otherPatient',
  'treatingDoctor',
  'otherDoctor',
  'admin',
  'receptionist',
  'lab',
];

interface Row {
  name: string;
  method: 'get' | 'patch' | 'post';
  path: (ids: Ids) => string;
  body?: Record<string, unknown>;
  /** `lab` defaults to 403. */
  expect: Record<Exclude<Actor, 'lab'>, number> & { lab?: number };
}

interface Ids {
  patientId: string;
  appointmentId: string;
  visitId: string;
  prescriptionId: string;
  fileId: string;
  doctorId: string;
  invoiceId: string;
  orderId: string;
}

/** Clinical data: the front desk never gets past the role check. */
const clinical = (ok = 200) => ({
  anonymous: 401,
  owner: ok,
  otherPatient: 404,
  treatingDoctor: ok,
  otherDoctor: 404,
  admin: ok,
  receptionist: 403,
});
const adminOnly = {
  anonymous: 401,
  owner: 403,
  otherPatient: 403,
  treatingDoctor: 403,
  otherDoctor: 403,
  admin: 200,
  receptionist: 403,
};
const frontDesk = {
  anonymous: 401,
  owner: 403,
  otherPatient: 403,
  treatingDoctor: 403,
  otherDoctor: 403,
  admin: 200,
  receptionist: 200,
};
/** Billing: the patient's own invoices, the front desk and admins; never doctors. */
const billing = {
  anonymous: 401,
  owner: 200,
  otherPatient: 404,
  treatingDoctor: 403,
  otherDoctor: 403,
  admin: 200,
  receptionist: 200,
};
const anySignedIn = {
  anonymous: 401,
  owner: 200,
  otherPatient: 200,
  treatingDoctor: 200,
  otherDoctor: 200,
  admin: 200,
  receptionist: 200,
  lab: 200,
};

const MATRIX: Row[] = [
  {
    name: 'read patient profile',
    method: 'get',
    path: (i) => `/patients/${i.patientId}`,
    expect: clinical(),
  },
  {
    name: 'read patient history',
    method: 'get',
    path: (i) => `/patients/${i.patientId}/history`,
    expect: clinical(),
  },
  {
    name: 'update patient medical info',
    method: 'patch',
    path: (i) => `/patients/${i.patientId}`,
    body: { allergies: ['Dust'] },
    expect: {
      anonymous: 401,
      owner: 403,
      otherPatient: 403,
      treatingDoctor: 200,
      otherDoctor: 404,
      admin: 200,
      receptionist: 403,
    },
  },
  {
    name: 'read appointment',
    method: 'get',
    path: (i) => `/appointments/${i.appointmentId}`,
    expect: { ...clinical(), receptionist: 200 }, // the appointment book, not medical data
  },
  {
    name: 'list appointments (scoped to the caller)',
    method: 'get',
    path: () => '/appointments?limit=1',
    expect: { ...anySignedIn, lab: 403 },
  },
  {
    name: 'read visit',
    method: 'get',
    path: (i) => `/medical-visits/${i.visitId}`,
    expect: clinical(),
  },
  {
    name: 'read prescription',
    method: 'get',
    path: (i) => `/prescriptions/${i.prescriptionId}`,
    expect: clinical(),
  },
  {
    name: 'print prescription',
    method: 'get',
    path: (i) => `/prescriptions/${i.prescriptionId}/print`,
    expect: clinical(),
  },
  {
    name: 'read file metadata',
    method: 'get',
    path: (i) => `/medical-files/${i.fileId}`,
    expect: clinical(),
  },
  {
    name: 'get file download URL',
    method: 'get',
    path: (i) => `/medical-files/${i.fileId}/download`,
    expect: clinical(),
  },
  {
    name: 'list visits of the patient',
    method: 'get',
    path: (i) => `/medical-visits?patientId=${i.patientId}`,
    expect: clinical(),
  },
  {
    name: 'search patients',
    method: 'get',
    path: () => '/patients',
    expect: {
      anonymous: 401,
      owner: 403,
      otherPatient: 403,
      treatingDoctor: 200,
      otherDoctor: 200,
      admin: 200,
      receptionist: 403,
    },
  },
  {
    name: 'front-desk patient search (contact details only)',
    method: 'get',
    path: () => '/reception/patients',
    expect: frontDesk,
  },
  {
    name: "manage a doctor's time off",
    method: 'get',
    path: (i) => `/doctors/${i.doctorId}/time-off`,
    expect: frontDesk,
  },
  {
    name: "a patient's vitals",
    method: 'get',
    path: (i) => `/patients/${i.patientId}/vitals`,
    expect: clinical(),
  },
  {
    name: 'export a patient record (admin; patients use /patients/me/export)',
    method: 'get',
    path: (i) => `/patients/${i.patientId}/export?format=json`,
    expect: adminOnly,
  },
  {
    name: 'waiting queue (doctors see their own)',
    method: 'get',
    path: () => '/appointments/queue',
    expect: {
      anonymous: 401,
      owner: 403,
      otherPatient: 403,
      treatingDoctor: 200,
      otherDoctor: 200,
      admin: 200,
      receptionist: 200,
    },
  },
  {
    name: 'read invoice',
    method: 'get',
    path: (i) => `/billing/invoices/${i.invoiceId}`,
    expect: billing,
  },
  {
    name: 'print invoice',
    method: 'get',
    path: (i) => `/billing/invoices/${i.invoiceId}/print`,
    expect: billing,
  },
  {
    name: 'list invoices (scoped to the caller)',
    method: 'get',
    path: () => '/billing/invoices?limit=1',
    expect: { ...billing, otherPatient: 200 },
  },
  {
    name: 'price list (front desk)',
    method: 'get',
    path: () => '/billing/services',
    expect: frontDesk,
  },
  {
    name: 'revenue report (admin)',
    method: 'get',
    path: () => '/billing/reports/revenue',
    expect: adminOnly,
  },
  {
    name: 'read a lab/imaging order',
    method: 'get',
    path: (i) => `/diagnostics/orders/${i.orderId}`,
    expect: { ...clinical(), lab: 200 }, // the lab works the orders
  },
  {
    name: "a patient's lab results over time",
    method: 'get',
    path: (i) => `/patients/${i.patientId}/results`,
    expect: clinical(),
  },
  {
    name: 'the test list (doctors, lab, admins)',
    method: 'get',
    path: () => '/diagnostics/tests',
    expect: {
      anonymous: 401,
      owner: 403,
      otherPatient: 403,
      treatingDoctor: 200,
      otherDoctor: 200,
      admin: 200,
      receptionist: 403,
      lab: 200,
    },
  },
  {
    name: 'insurers (front desk)',
    method: 'get',
    path: () => '/billing/insurers',
    expect: frontDesk,
  },
  {
    name: 'lab orders to bill (front desk)',
    method: 'get',
    path: (i) => `/billing/billable-orders?patientId=${i.patientId}`,
    expect: frontDesk,
  },
  {
    name: 'insurance claims (admin)',
    method: 'get',
    path: () => '/billing/claims',
    expect: adminOnly,
  },
  {
    name: 'invoices as CSV (front desk)',
    method: 'get',
    path: () => '/billing/invoices/export.csv',
    expect: frontDesk,
  },
  {
    name: 'appointment book as CSV (front desk)',
    method: 'get',
    path: () => '/appointments/export.csv',
    expect: frontDesk,
  },
  {
    name: 'audit log as CSV (admin)',
    method: 'get',
    path: () => '/admin/audit-logs/export.csv',
    expect: adminOnly,
  },
  {
    name: 'my push devices',
    method: 'get',
    path: () => '/users/me/devices',
    expect: anySignedIn,
  },
  {
    name: 'stream ticket',
    method: 'post',
    path: () => '/auth/stream-ticket',
    body: {},
    expect: anySignedIn,
  },
  {
    name: 'list doctors with account state (admin)',
    method: 'get',
    path: () => '/admin/doctors',
    expect: adminOnly,
  },
  {
    name: 'list users (admin)',
    method: 'get',
    path: () => '/admin/users',
    expect: adminOnly,
  },
  {
    name: 'read audit log (admin)',
    method: 'get',
    path: () => '/admin/audit-logs',
    expect: adminOnly,
  },
  {
    name: 'read statistics (admin)',
    method: 'get',
    path: () => '/admin/stats',
    expect: adminOnly,
  },
  {
    name: 'create doctor account (admin)',
    method: 'post',
    path: () => '/admin/doctors',
    body: {},
    expect: { ...adminOnly, admin: 400 }, // admin passes authorization, then fails validation
  },
  {
    name: 'read own account',
    method: 'get',
    path: () => '/users/me',
    expect: anySignedIn,
  },
  {
    name: 'branches (public)',
    method: 'get',
    path: () => '/branches',
    expect: {
      anonymous: 200,
      owner: 200,
      otherPatient: 200,
      treatingDoctor: 200,
      otherDoctor: 200,
      admin: 200,
      receptionist: 200,
      lab: 200,
    },
  },
  {
    name: 'clinic settings (public)',
    method: 'get',
    path: () => '/clinic',
    expect: {
      anonymous: 200,
      owner: 200,
      otherPatient: 200,
      treatingDoctor: 200,
      otherDoctor: 200,
      admin: 200,
      receptionist: 200,
      lab: 200,
    },
  },
  {
    name: 'browse doctors (public)',
    method: 'get',
    path: () => '/doctors',
    expect: {
      anonymous: 200,
      owner: 200,
      otherPatient: 200,
      treatingDoctor: 200,
      otherDoctor: 200,
      admin: 200,
      receptionist: 200,
      lab: 200,
    },
  },
];

describe('Authorization matrix (e2e)', () => {
  let ctx: TestContext;
  const tokens = new Map<Actor, string | undefined>();
  const ids = {} as Ids;

  beforeAll(async () => {
    ctx = await createTestApp();
    const f = new Factory(ctx);
    const [
      owner,
      otherPatient,
      treatingDoctor,
      otherDoctor,
      admin,
      receptionist,
      lab,
    ] = await Promise.all([
      f.patient('Owner Patient'),
      f.patient('Other Patient'),
      f.doctor('Treating Doctor'),
      f.doctor('Other Doctor'),
      f.admin(),
      f.receptionist(),
      f.lab(),
    ]);
    const signed: Record<Exclude<Actor, 'anonymous'>, SignedIn> = {
      owner,
      otherPatient,
      treatingDoctor,
      otherDoctor,
      admin,
      receptionist,
      lab,
    };
    tokens.set('anonymous', undefined);
    for (const [actor, s] of Object.entries(signed))
      tokens.set(actor as Actor, s.token);

    ids.patientId = owner.patientId!;
    ids.doctorId = treatingDoctor.doctorId!;
    ids.appointmentId = (await f.book(owner, treatingDoctor, slotAt(2, 10))).id;
    ids.visitId = await f.visit(owner, treatingDoctor);
    ids.prescriptionId = await f.prescription(treatingDoctor, ids.visitId);
    ids.fileId = await f.file(treatingDoctor, ids.visitId);
    ids.invoiceId = (
      await ctx
        .http()
        .post(`${API}/billing/invoices`)
        .set(bearer(receptionist.token))
        .send({
          patientId: owner.patientId,
          lines: [{ description: 'Consultation', unitPrice: 20000 }],
        })
        .expect(201)
    ).body.id as string;
    const test = await ctx
      .http()
      .post(`${API}/diagnostics/tests`)
      .set(bearer(admin.token))
      .send({ name: 'CBC', type: 'lab' })
      .expect(201);
    ids.orderId = (
      await ctx
        .http()
        .post(`${API}/diagnostics/orders`)
        .set(bearer(treatingDoctor.token))
        .send({ visitId: ids.visitId, testIds: [test.body.id] })
        .expect(201)
    ).body.id as string;
  });

  afterAll(() => ctx.close());

  const cases = MATRIX.flatMap((row) =>
    ACTORS.map((actor) => [row.name, actor, row] as const),
  );

  it.each(cases)('%s — %s', async (_name, actor, row) => {
    const token = tokens.get(actor);
    let req = ctx.http()[row.method](`${API}${row.path(ids)}`);
    if (token) req = req.set(bearer(token));
    if (row.body) req = req.send(row.body);
    const res = await req;
    expect({ actor, status: res.status }).toEqual({
      actor,
      status: actor === 'lab' ? (row.expect.lab ?? 403) : row.expect[actor],
    });
  });
});
