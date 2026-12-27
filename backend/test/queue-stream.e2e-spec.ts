import type { AddressInfo } from 'net';
import { Factory, SignedIn } from './utils/factories';
import { API, bearer, createTestApp, TestContext } from './utils/test-app';

interface SseEvent {
  event: string;
  data: unknown;
}

/** Reads Server-Sent Events from a live connection. */
class EventReader {
  private buffer = '';
  private readonly decoder = new TextDecoder();

  constructor(
    private readonly reader: ReadableStreamDefaultReader<Uint8Array>,
    private readonly controller: AbortController,
  ) {}

  /** The next event, or throws after `timeoutMs`. */
  async next(timeoutMs = 3000): Promise<SseEvent> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const end = this.buffer.indexOf('\n\n');
      if (end >= 0) {
        const raw = this.buffer.slice(0, end);
        this.buffer = this.buffer.slice(end + 2);
        const lines = raw.split('\n');
        const event =
          lines
            .find((l) => l.startsWith('event:'))
            ?.slice(6)
            .trim() ?? 'message';
        const data = lines
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim())
          .join('\n');
        if (!data) continue; // a comment or keep-alive
        return { event, data: JSON.parse(data) as unknown };
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error('No event in time');
      let timer: NodeJS.Timeout | undefined;
      const chunk = await Promise.race([
        this.reader.read(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('No event in time')),
            remaining,
          );
        }),
      ]).finally(() => clearTimeout(timer));
      if (chunk.done) throw new Error('Stream closed');
      this.buffer += this.decoder.decode(chunk.value, { stream: true });
    }
  }

  close(): void {
    this.controller.abort();
  }
}

describe('Live waiting room (Server-Sent Events) (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let base: string;
  let doctor: SignedIn;
  let desk: SignedIn;
  let patient: SignedIn;
  const open: EventReader[] = [];

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.listen(0, '127.0.0.1');
    const address = ctx.app.getHttpServer().address() as AddressInfo;
    base = `http://127.0.0.1:${address.port}${API}`;
    f = new Factory(ctx);
    [doctor, desk, patient] = await Promise.all([
      f.doctor('Dr Live'),
      f.receptionist(),
      f.patient('Live Patient'),
    ]);
  });

  afterAll(async () => {
    open.forEach((r) => r.close());
    await ctx.close();
  });

  async function stream(
    path: string,
    headers: Record<string, string> = {},
  ): Promise<{ status: number; reader?: EventReader }> {
    const controller = new AbortController();
    const res = await fetch(`${base}${path}`, {
      headers: { Accept: 'text/event-stream', ...headers },
      signal: controller.signal,
    });
    if (res.status !== 200 || !res.body) {
      controller.abort();
      return { status: res.status };
    }
    const reader = new EventReader(res.body.getReader(), controller);
    open.push(reader);
    return { status: 200, reader };
  }

  it('sends the queue at once, then again when a patient checks in', async () => {
    const appointmentId = await f.todayAppointment(patient, doctor, 20);
    const { status, reader } = await stream('/appointments/queue/stream', {
      Authorization: `Bearer ${doctor.token}`,
    });
    expect(status).toBe(200);
    const first = await reader!.next();
    expect(first.event).toBe('queue');
    expect(first.data).toMatchObject({
      doctorId: doctor.doctorId,
      waiting: [],
    });
    expect(
      (first.data as { expected: Array<{ id: string }> }).expected.map(
        (a) => a.id,
      ),
    ).toContain(appointmentId);

    await ctx
      .http()
      .post(`${API}/appointments/${appointmentId}/check-in`)
      .set(bearer(desk.token))
      .expect(200);
    const next = await reader!.next();
    expect(
      (next.data as { waiting: Array<{ id: string }> }).waiting.map(
        (a) => a.id,
      ),
    ).toEqual([appointmentId]);
    reader!.close();
  });

  it('EventSource clients use a one-minute ticket instead of the header', async () => {
    const ticket = await ctx
      .http()
      .post(`${API}/auth/stream-ticket`)
      .set(bearer(desk.token))
      .expect(200);
    expect(ticket.body).toMatchObject({
      ticket: expect.any(String),
      expiresIn: 60,
    });
    const withTicket = await stream(
      `/appointments/queue/stream?ticket=${encodeURIComponent(ticket.body.ticket)}`,
    );
    expect(withTicket.status).toBe(200);
    expect((await withTicket.reader!.next()).event).toBe('queue');
    withTicket.reader!.close();

    expect((await stream('/appointments/queue/stream')).status).toBe(401);
    // The ticket opens streams only, not other routes.
    await ctx
      .http()
      .get(`${API}/appointments`)
      .query({ ticket: ticket.body.ticket })
      .expect(401);
    // Patients have no waiting room.
    expect(
      (
        await stream('/appointments/queue/stream', {
          Authorization: `Bearer ${patient.token}`,
        })
      ).status,
    ).toBe(403);
  });

  it('ends an open stream once its session is signed out', async () => {
    const secondDesk = await f.login(desk.email);
    const { reader } = await stream('/appointments/queue/stream', {
      Authorization: `Bearer ${secondDesk.token}`,
    });
    expect((await reader!.next()).event).toBe('queue');
    await ctx
      .http()
      .post(`${API}/auth/logout`)
      .set(bearer(secondDesk.token))
      .expect(204);
    // The next change is not sent: the stream says why it ends, and closes.
    const arriving = await f.todayAppointment(patient, doctor, 40);
    await ctx
      .http()
      .post(`${API}/appointments/${arriving}/check-in`)
      .set(bearer(desk.token))
      .expect(200);
    expect(await reader!.next()).toEqual({
      event: 'end',
      data: { reason: 'signed_out' },
    });
    await expect(reader!.next()).rejects.toThrow('Stream closed');
  });
});
