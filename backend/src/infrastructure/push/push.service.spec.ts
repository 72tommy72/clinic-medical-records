import type { ConfigService } from '@nestjs/config';
import { createVerify, generateKeyPairSync } from 'crypto';
import type { Env } from '../../config/env';
import { PushService } from './push.service';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

function service(overrides: Partial<Env>) {
  const values: Partial<Env> = {
    PUSH_PROVIDER: 'fcm',
    FCM_PROJECT_ID: 'clinic-app',
    FCM_CLIENT_EMAIL: 'push@clinic-app.iam.gserviceaccount.com',
    // As pasted into .env: one line with literal \n.
    FCM_PRIVATE_KEY: pem.replace(/\n/g, '\\n'),
    ...overrides,
  };
  return new PushService({
    get: (key: keyof Env) => values[key],
  } as unknown as ConfigService<Env, true>);
}

const json = (status: number, body: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: () => Promise.resolve(body),
});

describe('PushService', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('signs a service-account assertion Google accepts', () => {
    const assertion = service({}).assertion(1_800_000_000);
    const [header, claims, signature] = assertion.split('.');
    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({
      alg: 'RS256',
      typ: 'JWT',
    });
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toEqual({
      iss: 'push@clinic-app.iam.gserviceaccount.com',
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1_800_000_000,
      exp: 1_800_003_600,
    });
    const valid = createVerify('RSA-SHA256')
      .update(`${header}.${claims}`)
      .verify(publicKey, signature, 'base64url');
    expect(valid).toBe(true);
  });

  it('gets an access token once and sends to the device', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        json(200, { access_token: 'ya29.token', expires_in: 3600 }),
      )
      .mockResolvedValue(json(200, { name: 'projects/x/messages/1' }));
    global.fetch = fetchMock;
    const push = service({});
    const message = {
      title: 'Appointment confirmed',
      body: 'Tue 14 Oct, 10:30',
      data: { type: 'appointment', id: 'a1' },
    };
    await expect(push.send('device-token-1', message)).resolves.toBe('sent');
    await expect(push.send('device-token-2', message)).resolves.toBe('sent');
    expect(fetchMock).toHaveBeenCalledTimes(3); // one token request, two sends
    const [url, init] = fetchMock.mock.calls[1] as [
      string,
      { headers: Record<string, string>; body: string },
    ];
    expect(url).toBe(
      'https://fcm.googleapis.com/v1/projects/clinic-app/messages:send',
    );
    expect(init.headers.Authorization).toBe('Bearer ya29.token');
    expect(JSON.parse(init.body)).toMatchObject({
      message: {
        token: 'device-token-1',
        notification: { title: 'Appointment confirmed' },
        data: { type: 'appointment', id: 'a1' },
      },
    });
  });

  it('signs in once for sends that start together', async () => {
    const fetchMock = jest.fn((url: string) =>
      Promise.resolve(
        url.includes('oauth2')
          ? json(200, { access_token: 'shared', expires_in: 3600 })
          : json(200, { name: 'projects/x/messages/1' }),
      ),
    );
    global.fetch = fetchMock as unknown as typeof fetch;
    const push = service({});
    const message = { title: 't', body: 'b', data: {} };
    await Promise.all(
      ['a', 'b', 'c', 'd'].map((token) => push.send(token, message)),
    );
    const signIns = fetchMock.mock.calls.filter(([url]) =>
      url.includes('oauth2'),
    );
    expect(signIns).toHaveLength(1);
  });

  it('tells dead tokens apart from other failures', async () => {
    const message = { title: 't', body: 'b', data: {} };
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(json(200, { access_token: 't', expires_in: 3600 }))
      .mockResolvedValueOnce(
        json(404, {
          error: {
            status: 'NOT_FOUND',
            details: [{ errorCode: 'UNREGISTERED' }],
          },
        }),
      )
      .mockResolvedValueOnce(
        json(400, {
          error: {
            status: 'INVALID_ARGUMENT',
            message:
              'The registration token is not a valid FCM registration token',
          },
        }),
      )
      .mockResolvedValueOnce(json(503, { error: { status: 'UNAVAILABLE' } }));
    const push = service({});
    await expect(push.send('a', message)).resolves.toBe('invalid');
    await expect(push.send('b', message)).resolves.toBe('invalid');
    await expect(push.send('c', message)).resolves.toBe('failed');
  });

  it('does nothing when off and only logs with the log provider', async () => {
    const message = { title: 't', body: 'b', data: { type: 'x' } };
    await expect(
      service({ PUSH_PROVIDER: 'none' }).send('a', message),
    ).resolves.toBe('failed');
    await expect(
      service({ PUSH_PROVIDER: 'log' }).send('abcdefgh', message),
    ).resolves.toBe('sent');
  });
});
