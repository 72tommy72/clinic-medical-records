import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { SmsService } from './sms.service';

function service(overrides: Partial<Env>) {
  const values: Partial<Env> = {
    NODE_ENV: 'test',
    SMS_PROVIDER: 'none',
    SMS_DEFAULT_COUNTRY_CODE: '20',
    TWILIO_ACCOUNT_SID: 'AC123',
    TWILIO_AUTH_TOKEN: 'token',
    TWILIO_FROM: '+15550001111',
    ...overrides,
  };
  return new SmsService({
    get: (key: keyof Env) => values[key],
  } as unknown as ConfigService<Env, true>);
}

describe('SmsService', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('does nothing when texts are off', async () => {
    const sms = service({ SMS_PROVIDER: 'none' });
    expect(sms.isEnabled()).toBe(false);
    await expect(sms.send('01001234567', 'hi')).resolves.toBe(false);
  });

  it('only logs with the log provider, and skips numbers it cannot text', async () => {
    const sms = service({ SMS_PROVIDER: 'log' });
    await expect(sms.send('0100 123 4567', 'hi')).resolves.toBe(true);
    await expect(sms.send('not a number', 'hi')).resolves.toBe(false);
  });

  it('posts to Twilio with the normalized number', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue({ ok: true, json: () => Promise.resolve({}) });
    global.fetch = fetchMock;
    const sms = service({ SMS_PROVIDER: 'twilio' });
    await expect(sms.send('01001234567', 'Reminder')).resolves.toBe(true);

    const [url, init] = fetchMock.mock.calls[0] as [
      string,
      { headers: Record<string, string>; body: URLSearchParams },
    ];
    expect(url).toBe(
      'https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json',
    );
    expect(init.headers.Authorization).toBe(
      `Basic ${Buffer.from('AC123:token').toString('base64')}`,
    );
    expect(init.body.get('To')).toBe('+201001234567');
    expect(init.body.get('From')).toBe('+15550001111');
    expect(init.body.get('Body')).toBe('Reminder');
  });

  it('uses a Messaging Service SID when configured, and never throws on failure', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: () => Promise.resolve({ code: 21211 }),
    });
    global.fetch = fetchMock;
    const sms = service({ SMS_PROVIDER: 'twilio', TWILIO_FROM: 'MG999' });
    await expect(sms.send('+201001234567', 'x')).resolves.toBe(false);
    const init = fetchMock.mock.calls[0][1] as { body: URLSearchParams };
    expect(init.body.get('MessagingServiceSid')).toBe('MG999');

    global.fetch = jest.fn().mockRejectedValue(new Error('network down'));
    await expect(sms.send('+201001234567', 'x')).resolves.toBe(false);
  });
});
