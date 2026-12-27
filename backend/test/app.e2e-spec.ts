import { API, createTestApp, TestContext } from './utils/test-app';

describe('App (e2e): platform behaviour', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(() => ctx.close());

  it('reports liveness and readiness (MongoDB ping) without authentication', async () => {
    await ctx.http().get('/api/health/live').expect(200);
    const ready = await ctx.http().get('/api/health/ready').expect(200);
    expect(ready.body.info.mongodb.status).toBe('up');
  });

  it('serves the OpenAPI document', async () => {
    const res = await ctx.http().get('/api/docs-json').expect(200);
    expect(res.body.openapi).toMatch(/^3\./);
    expect(Object.keys(res.body.paths)).toContain(`${API}/auth/login`);
  });

  it('requires a token by default and answers with the standard error shape', async () => {
    const res = await ctx.http().get(`${API}/users/me`).expect(401);
    expect(res.body).toMatchObject({
      statusCode: 401,
      error: 'Unauthorized',
      message: 'Missing access token',
      path: `${API}/users/me`,
    });
    expect(res.body.requestId).toBeDefined();
    expect(res.body.timestamp).toBeDefined();
  });

  it('echoes a sane X-Request-Id and generates one otherwise', async () => {
    const echoed = await ctx
      .http()
      .get('/api/health/live')
      .set('X-Request-Id', 'abc12345-test');
    expect(echoed.headers['x-request-id']).toBe('abc12345-test');
    const generated = await ctx
      .http()
      .get('/api/health/live')
      .set('X-Request-Id', '<script>');
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('sets security headers and hides the framework', async () => {
    const res = await ctx.http().get('/api/health/live');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('allows CORS only for configured origins', async () => {
    const allowed = await ctx
      .http()
      .options(`${API}/doctors`)
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'GET');
    expect(allowed.headers['access-control-allow-origin']).toBe(
      'http://localhost:5173',
    );
    const denied = await ctx
      .http()
      .options(`${API}/doctors`)
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'GET');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    // Every method the API uses passes the preflight (PUT: results, insurance cards).
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      const preflight = await ctx
        .http()
        .options(`${API}/diagnostics/orders/x/items/y/result`)
        .set('Origin', 'http://localhost:5173')
        .set('Access-Control-Request-Method', method);
      expect(preflight.headers['access-control-allow-methods']).toContain(
        method,
      );
    }
    expect(allowed.headers['access-control-expose-headers']).toContain(
      'Content-Disposition',
    );
  });

  it('returns 404 JSON for unknown routes', async () => {
    const res = await ctx
      .http()
      .get(`${API}/does-not-exist`)
      .set('Authorization', 'Bearer x');
    expect([401, 404]).toContain(res.status);
    expect(res.body.statusCode).toBe(res.status);
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await ctx
      .http()
      .post(`${API}/auth/login`)
      .set('Content-Type', 'application/json')
      .send('{"email": ')
      .expect(400);
    expect(res.body.statusCode).toBe(400);
  });

  it('rejects unknown body fields and invalid values (whitelist validation)', async () => {
    const res = await ctx
      .http()
      .post(`${API}/auth/login`)
      .send({ email: 'not-an-email', password: 'x', role: 'admin' })
      .expect(400);
    expect(res.body.message).toEqual(
      expect.arrayContaining([
        'property role should not exist',
        'email must be an email',
      ]),
    );
  });

  it('rejects malformed ids with 400 instead of a database error', async () => {
    const res = await ctx.http().get(`${API}/doctors/not-an-id`).expect(400);
    expect(res.body.message).toBe('Invalid id');
  });
});
