import {
  Factory,
  PDF_BYTES,
  PNG_BYTES,
  SignedIn,
  slotAt,
} from './utils/factories';
import { API, bearer, createTestApp, TestContext } from './utils/test-app';

describe('Visits, prescriptions and files (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let admin: SignedIn;
  let doctor: SignedIn;
  let otherDoctor: SignedIn;
  let patient: SignedIn;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    [admin, doctor, otherDoctor, patient] = await Promise.all([
      f.admin(),
      f.doctor('Dr Author', { specialization: 'Dermatology' }),
      f.doctor('Dr Other'),
      f.patient('Pat Record'),
    ]);
  });

  afterAll(() => ctx.close());

  describe('visits', () => {
    it('documents an appointment and completes it; a second visit for it is refused', async () => {
      const appointmentId = await f.pastAppointment(patient, doctor, 5);
      const res = await ctx
        .http()
        .post(`${API}/appointments/${appointmentId}/visit`)
        .set(bearer(doctor.token))
        .send({
          complaint: 'Itchy rash',
          diagnosis: 'Contact dermatitis',
          notes: 'Avoid nickel',
        })
        .expect(201);
      expect(res.body).toMatchObject({
        appointmentId,
        patient: { id: patient.patientId },
        doctor: { id: doctor.doctorId },
        diagnosis: 'Contact dermatitis',
      });
      const appt = await ctx
        .http()
        .get(`${API}/appointments/${appointmentId}`)
        .set(bearer(patient.token))
        .expect(200);
      expect(appt.body.status).toBe('completed');
      await ctx
        .http()
        .post(`${API}/appointments/${appointmentId}/visit`)
        .set(bearer(doctor.token))
        .send({ complaint: 'Again', diagnosis: 'Again' })
        .expect(409);
    });

    it('refuses to document an appointment that has not started, or belongs to another doctor', async () => {
      const future = await f.book(patient, doctor, slotAt(3, 9));
      await ctx
        .http()
        .post(`${API}/appointments/${future.id}/visit`)
        .set(bearer(doctor.token))
        .send({ complaint: 'x1', diagnosis: 'y1' })
        .expect(400);
      const pastId = await f.pastAppointment(patient, doctor, 6);
      await ctx
        .http()
        .post(`${API}/appointments/${pastId}/visit`)
        .set(bearer(otherDoctor.token))
        .send({ complaint: 'x1', diagnosis: 'y1' })
        .expect(404);
    });

    it('lets only doctors create visits (regression: any logged-in user could) and only for their patients', async () => {
      await ctx
        .http()
        .post(`${API}/medical-visits`)
        .set(bearer(patient.token))
        .send({
          patientId: patient.patientId,
          complaint: 'x1',
          diagnosis: 'y1',
        })
        .expect(403);
      const stranger = await f.patient('Stranger');
      await ctx
        .http()
        .post(`${API}/medical-visits`)
        .set(bearer(doctor.token))
        .send({
          patientId: stranger.patientId,
          complaint: 'x1',
          diagnosis: 'y1',
        })
        .expect(404);
      await ctx
        .http()
        .post(`${API}/medical-visits`)
        .set(bearer(doctor.token))
        .send({
          patientId: patient.patientId,
          complaint: 'Follow-up call',
          diagnosis: 'Improving',
        })
        .expect(201);
    });

    it('only the author edits a visit (regression: id mismatch blocked everyone)', async () => {
      const visitId = await f.visit(patient, doctor);
      await ctx
        .http()
        .patch(`${API}/medical-visits/${visitId}`)
        .set(bearer(otherDoctor.token))
        .send({ notes: 'x' })
        .expect(404);
      await ctx
        .http()
        .patch(`${API}/medical-visits/${visitId}`)
        .set(bearer(admin.token))
        .send({ notes: 'x' })
        .expect(403);
      const res = await ctx
        .http()
        .patch(`${API}/medical-visits/${visitId}`)
        .set(bearer(doctor.token))
        .send({ notes: 'Updated notes' })
        .expect(200);
      expect(res.body.notes).toBe('Updated notes');
    });

    it('scopes the visit list: patients see their own, doctors their patients, strangers nothing', async () => {
      await f.visit(patient, doctor);
      const own = await ctx
        .http()
        .get(`${API}/medical-visits`)
        .set(bearer(patient.token))
        .expect(200);
      expect(
        own.body.data.every(
          (v: { patient: { id: string } }) =>
            v.patient.id === patient.patientId,
        ),
      ).toBe(true);

      const stranger = await f.patient('Nosy Patient');
      const none = await ctx
        .http()
        .get(`${API}/medical-visits`)
        .set(bearer(stranger.token))
        .expect(200);
      expect(none.body.meta.total).toBe(0);

      await ctx
        .http()
        .get(`${API}/medical-visits`)
        .query({ patientId: patient.patientId })
        .set(bearer(otherDoctor.token))
        .expect(404);
    });
  });

  describe('prescriptions', () => {
    it('prescribes on the author doctor’s visit; doctor and patient come from the visit (regression: create always failed)', async () => {
      const visitId = await f.visit(patient, doctor);
      const res = await ctx
        .http()
        .post(`${API}/prescriptions`)
        .set(bearer(doctor.token))
        .send({
          visitId,
          medicationName: 'Hydrocortisone 1%',
          dosage: 'Twice daily',
          duration: '10 days',
        })
        .expect(201);
      expect(res.body).toMatchObject({
        visitId,
        patient: { id: patient.patientId },
        doctor: { id: doctor.doctorId, name: 'Dr Author' },
      });
      await ctx
        .http()
        .post(`${API}/prescriptions`)
        .set(bearer(otherDoctor.token))
        .send({ visitId, medicationName: 'X drug', dosage: '1', duration: '1' })
        .expect(404);
    });

    it('checks permission before deleting (regression: deleted first, checked after)', async () => {
      const visitId = await f.visit(patient, doctor);
      const id = await f.prescription(doctor, visitId);
      await f.visit(patient, otherDoctor); // otherDoctor now treats the patient and can read
      await ctx
        .http()
        .delete(`${API}/prescriptions/${id}`)
        .set(bearer(otherDoctor.token))
        .expect(403);
      await ctx
        .http()
        .get(`${API}/prescriptions/${id}`)
        .set(bearer(patient.token))
        .expect(200);
      await ctx
        .http()
        .delete(`${API}/prescriptions/${id}`)
        .set(bearer(doctor.token))
        .expect(204);
      await ctx
        .http()
        .get(`${API}/prescriptions/${id}`)
        .set(bearer(patient.token))
        .expect(404);
    });

    it('renders an escaped, printable prescription', async () => {
      const visitId = await f.visit(patient, doctor);
      const res = await ctx
        .http()
        .post(`${API}/prescriptions`)
        .set(bearer(doctor.token))
        .send({
          visitId,
          medicationName: '<script>alert(1)</script>',
          dosage: 'أقراص مرتين يوميا',
          duration: '5 days',
        })
        .expect(201);
      const html = await ctx
        .http()
        .get(`${API}/prescriptions/${res.body.id}/print`)
        .set(bearer(patient.token))
        .expect(200);
      expect(html.headers['content-type']).toMatch(/text\/html/);
      expect(html.text).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
      expect(html.text).not.toContain('<script>alert(1)</script>');
      expect(html.text).toContain('أقراص مرتين يوميا');
      expect(html.text).toContain('Dr. Dr Author');
    });
  });

  describe('medical files', () => {
    it('requires authentication (regression: the whole controller was public)', async () => {
      await ctx.http().get(`${API}/medical-files`).expect(401);
      await ctx
        .http()
        .post(`${API}/medical-files`)
        .attach('file', PDF_BYTES, 'x.pdf')
        .expect(401);
    });

    it('uploads a PDF to private storage and records its real type (regression: every save failed)', async () => {
      const visitId = await f.visit(patient, doctor);
      const res = await ctx
        .http()
        .post(`${API}/medical-files`)
        .set(bearer(doctor.token))
        .field('visitId', visitId)
        .field('description', 'Lab results')
        .attach('file', PDF_BYTES, {
          filename: '../../etc/lab.pdf',
          contentType: 'application/pdf',
        })
        .expect(201);
      expect(res.body).toMatchObject({
        visitId,
        kind: 'pdf',
        mimeType: 'application/pdf',
        originalName: 'lab.pdf',
        description: 'Lab results',
        uploadedBy: { name: 'Dr Author' },
      });
      expect(res.body).not.toHaveProperty('storage');
      expect(ctx.storage.objects.size).toBeGreaterThan(0);
    });

    it('sniffs content instead of trusting the client MIME type', async () => {
      const visitId = await f.visit(patient, doctor);
      await ctx
        .http()
        .post(`${API}/medical-files`)
        .set(bearer(doctor.token))
        .field('visitId', visitId)
        .attach('file', Buffer.from('MZ fake executable'), {
          filename: 'x.pdf',
          contentType: 'application/pdf',
        })
        .expect(415);
      const png = await ctx
        .http()
        .post(`${API}/medical-files`)
        .set(bearer(doctor.token))
        .field('visitId', visitId)
        .attach('file', PNG_BYTES, {
          filename: 'scan.bin',
          contentType: 'application/octet-stream',
        })
        .expect(201);
      expect(png.body).toMatchObject({ kind: 'image', mimeType: 'image/png' });
    });

    it('requires a file and rejects oversized uploads', async () => {
      const visitId = await f.visit(patient, doctor);
      await ctx
        .http()
        .post(`${API}/medical-files`)
        .set(bearer(doctor.token))
        .field('visitId', visitId)
        .expect(400);
      const big = Buffer.concat([
        PDF_BYTES,
        Buffer.alloc(5 * 1024 * 1024 + 10),
      ]);
      await ctx
        .http()
        .post(`${API}/medical-files`)
        .set(bearer(doctor.token))
        .field('visitId', visitId)
        .attach('file', big, 'big.pdf')
        .expect(413);
    });

    it('does not upload anything for a visit the caller may not write to', async () => {
      const visitId = await f.visit(patient, doctor);
      const before = ctx.storage.objects.size;
      await ctx
        .http()
        .post(`${API}/medical-files`)
        .set(bearer(otherDoctor.token))
        .field('visitId', visitId)
        .attach('file', PDF_BYTES, 'x.pdf')
        .expect((res) => expect([403, 404]).toContain(res.status));
      expect(ctx.storage.objects.size).toBe(before);
    });

    it('hands out short-lived download URLs to people allowed to read the record', async () => {
      const visitId = await f.visit(patient, doctor);
      const id = await f.file(doctor, visitId);
      const res = await ctx
        .http()
        .get(`${API}/medical-files/${id}/download`)
        .set(bearer(patient.token))
        .expect(200);
      expect(res.body.url).toMatch(/^https:\/\/files\.test\//);
      expect(new Date(res.body.expiresAt).getTime()).toBeGreaterThan(
        Date.now(),
      );
      const stranger = await f.patient('File Stranger');
      await ctx
        .http()
        .get(`${API}/medical-files/${id}/download`)
        .set(bearer(stranger.token))
        .expect(404);
    });

    it('soft-deletes, restores and finally purges the stored object (regression: storage never cleaned)', async () => {
      const visitId = await f.visit(patient, doctor);
      const id = await f.file(doctor, visitId);
      const stored = [...ctx.storage.objects.keys()];
      await ctx
        .http()
        .delete(`${API}/medical-files/${id}`)
        .set(bearer(patient.token))
        .expect(403);
      await ctx
        .http()
        .delete(`${API}/medical-files/${id}`)
        .set(bearer(doctor.token))
        .expect(204);
      await ctx
        .http()
        .get(`${API}/medical-files/${id}`)
        .set(bearer(doctor.token))
        .expect(404);
      await ctx
        .http()
        .post(`${API}/admin/trash/medical-files/${id}/restore`)
        .set(bearer(admin.token))
        .expect(200);
      await ctx
        .http()
        .get(`${API}/medical-files/${id}`)
        .set(bearer(doctor.token))
        .expect(200);

      await ctx
        .http()
        .delete(`${API}/medical-files/${id}`)
        .set(bearer(admin.token))
        .expect(204);
      await ctx
        .http()
        .delete(`${API}/admin/trash/medical-files/${id}`)
        .set(bearer(admin.token))
        .expect(204);
      expect([...ctx.storage.objects.keys()].length).toBe(stored.length - 1);
    });

    it('hides the prescriptions and files of a trashed visit, brings them back on restore and purges them with it', async () => {
      const visitId = await f.visit(
        patient,
        doctor,
        'Entered on the wrong chart',
      );
      const prescriptionId = await f.prescription(doctor, visitId);
      const fileId = await f.file(doctor, visitId);
      const objects = ctx.storage.objects.size;
      const readable = (token: string, status: number) =>
        Promise.all([
          ctx
            .http()
            .get(`${API}/prescriptions/${prescriptionId}`)
            .set(bearer(token))
            .expect(status),
          ctx
            .http()
            .get(`${API}/prescriptions/${prescriptionId}/print`)
            .set(bearer(token))
            .expect(status),
          ctx
            .http()
            .get(`${API}/medical-files/${fileId}`)
            .set(bearer(token))
            .expect(status),
          ctx
            .http()
            .get(`${API}/medical-files/${fileId}/download`)
            .set(bearer(token))
            .expect(status),
        ]);
      const listed = async (token: string) => {
        const [p, fl] = await Promise.all([
          ctx
            .http()
            .get(`${API}/prescriptions?limit=100`)
            .set(bearer(token))
            .expect(200),
          ctx
            .http()
            .get(`${API}/medical-files?limit=100`)
            .set(bearer(token))
            .expect(200),
        ]);
        return {
          prescription: (p.body.data as { id: string }[]).some(
            (x) => x.id === prescriptionId,
          ),
          file: (fl.body.data as { id: string }[]).some((x) => x.id === fileId),
        };
      };

      await readable(patient.token, 200);
      await ctx
        .http()
        .delete(`${API}/medical-visits/${visitId}`)
        .set(bearer(doctor.token))
        .expect(204);
      await readable(patient.token, 404);
      await readable(doctor.token, 404);
      expect(await listed(patient.token)).toEqual({
        prescription: false,
        file: false,
      });
      expect(await listed(doctor.token)).toEqual({
        prescription: false,
        file: false,
      });

      await ctx
        .http()
        .post(`${API}/admin/trash/medical-visits/${visitId}/restore`)
        .set(bearer(admin.token))
        .expect(200);
      await readable(patient.token, 200);
      expect(await listed(patient.token)).toEqual({
        prescription: true,
        file: true,
      });

      await ctx
        .http()
        .delete(`${API}/medical-visits/${visitId}`)
        .set(bearer(admin.token))
        .expect(204);
      await ctx
        .http()
        .delete(`${API}/admin/trash/medical-visits/${visitId}`)
        .set(bearer(admin.token))
        .expect(204);
      expect(ctx.storage.objects.size).toBe(objects - 1);
      await readable(admin.token, 404);
      await ctx
        .http()
        .post(`${API}/admin/trash/prescriptions/${prescriptionId}/restore`)
        .set(bearer(admin.token))
        .expect(404);
    });

    it('removes the uploaded object again if saving the record fails', async () => {
      const visitId = await f.visit(patient, doctor);
      const before = ctx.storage.objects.size;
      ctx.storage.failUploads = true;
      await ctx
        .http()
        .post(`${API}/medical-files`)
        .set(bearer(doctor.token))
        .field('visitId', visitId)
        .attach('file', PDF_BYTES, 'x.pdf')
        .expect(500);
      ctx.storage.failUploads = false;
      expect(ctx.storage.objects.size).toBe(before);
    });
  });
});
