import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { WhatsAppService } from './whatsapp.service';

function service(overrides: Partial<Env>) {
  const values: Partial<Env> = {
    NODE_ENV: 'test',
    WHATSAPP_PROVIDER: 'none',
    WHATSAPP_ACCESS_TOKEN: 'meta-token',
    WHATSAPP_PHONE_NUMBER_ID: '1234567890',
    WHATSAPP_API_VERSION: 'v21.0',
    WHATSAPP_TEMPLATE_PREFIX: 'clinic_',
    SMS_DEFAULT_COUNTRY_CODE: '20',
    ...overrides,
  };
  return new WhatsAppService({
    get: (key: keyof Env) => values[key],
  } as unknown as ConfigService<Env, true>);
}

describe('WhatsAppService', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('does nothing when WhatsApp is off, and only logs with the log provider', async () => {
    const off = service({ WHATSAPP_PROVIDER: 'none' });
    expect(off.isEnabled()).toBe(false);
    await expect(
      off.send('01001234567', { event: 'results_ready', params: ['X'] }, 'en'),
    ).resolves.toBe(false);
    const log = service({ WHATSAPP_PROVIDER: 'log' });
    await expect(
      log.send('01001234567', { event: 'results_ready', params: ['X'] }, 'ar'),
    ).resolves.toBe(true);
    await expect(
      log.send('abc', { event: 'results_ready', params: ['X'] }, 'ar'),
    ).resolves.toBe(false);
  });

  it('sends the approved template in the recipient language', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue({ ok: true, json: () => Promise.resolve({}) });
    global.fetch = fetchMock;
    const wa = service({ WHATSAPP_PROVIDER: 'meta' });
    await expect(
      wa.send(
        '0100 123 4567',
        {
          event: 'appointment_booked',
          params: ['Test Clinic', 'Karim Nabil', 'Tue 14 Oct,\n10:30', ''],
        },
        'ar',
      ),
    ).resolves.toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as [
      string,
      { headers: Record<string, string>; body: string },
    ];
    expect(url).toBe('https://graph.facebook.com/v21.0/1234567890/messages');
    expect(init.headers.Authorization).toBe('Bearer meta-token');
    expect(JSON.parse(init.body)).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '201001234567',
      type: 'template',
      template: {
        name: 'clinic_appointment_booked',
        language: { code: 'ar' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'Test Clinic' },
              { type: 'text', text: 'Karim Nabil' },
              { type: 'text', text: 'Tue 14 Oct, 10:30' },
              { type: 'text', text: '-' },
            ],
          },
        ],
      },
    });
  });

  it('reports a refused message without throwing', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: () => Promise.resolve({ error: { code: 132001 } }),
    });
    const wa = service({ WHATSAPP_PROVIDER: 'meta' });
    await expect(
      wa.send('01001234567', { event: 'results_ready', params: ['X'] }, 'en'),
    ).resolves.toBe(false);
    global.fetch = jest.fn().mockRejectedValue(new Error('network down'));
    await expect(
      wa.send('01001234567', { event: 'results_ready', params: ['X'] }, 'en'),
    ).resolves.toBe(false);
  });
});
