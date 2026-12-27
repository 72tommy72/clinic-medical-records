import { envValidationSchema } from './env.validation';

const base = {
  MONGO_URI: 'mongodb://localhost:27017/db',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  TOKEN_HASH_SECRET: 'b'.repeat(32),
  DATA_ENCRYPTION_KEY: 'c'.repeat(32),
};

describe('environment validation', () => {
  it('applies safe development defaults', () => {
    const { error, value } = envValidationSchema.validate(base);
    expect(error).toBeUndefined();
    expect(value).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      MAIL_TRANSPORT: 'json',
      SWAGGER_ENABLED: true,
      MONGO_AUTO_INDEX: true,
      BCRYPT_SALT_ROUNDS: 12,
      JWT_ACCESS_TTL: '15m',
      DEFAULT_LANGUAGE: 'en',
      SMS_PROVIDER: 'none',
      SMS_DEFAULT_COUNTRY_CODE: '20',
    });
  });

  it('requires Twilio credentials only when texts go through Twilio', () => {
    const missing = envValidationSchema.validate(
      { ...base, SMS_PROVIDER: 'twilio' },
      { abortEarly: false },
    );
    const messages = missing.error?.details.map((d) => d.message).join(' | ');
    expect(messages).toContain('"TWILIO_ACCOUNT_SID" is required');
    expect(messages).toContain('"TWILIO_AUTH_TOKEN" is required');
    expect(messages).toContain('"TWILIO_FROM" is required');
    expect(
      envValidationSchema.validate({ ...base, SMS_PROVIDER: 'log' }).error,
    ).toBeUndefined();
  });

  it('refuses to start without secrets, or with short ones', () => {
    const { error } = envValidationSchema.validate(
      { MONGO_URI: base.MONGO_URI, JWT_ACCESS_SECRET: 'short' },
      { abortEarly: false },
    );
    const messages = error?.details.map((d) => d.message).join(' | ');
    expect(messages).toContain(
      '"JWT_ACCESS_SECRET" length must be at least 32',
    );
    expect(messages).toContain('"TOKEN_HASH_SECRET" is required');
    expect(messages).toContain('"DATA_ENCRYPTION_KEY" is required');
  });

  it('requires real SMTP and Cloudinary settings in production, and disables Swagger by default', () => {
    const missing = envValidationSchema.validate(
      { ...base, NODE_ENV: 'production' },
      { abortEarly: false },
    );
    expect(missing.error?.details.map((d) => d.path[0])).toEqual(
      expect.arrayContaining([
        'MAIL_HOST',
        'CLOUDINARY_CLOUD_NAME',
        'CLOUDINARY_API_KEY',
        'CLOUDINARY_API_SECRET',
      ]),
    );
    const { error, value } = envValidationSchema.validate({
      ...base,
      NODE_ENV: 'production',
      MAIL_HOST: 'smtp.example.com',
      CLOUDINARY_CLOUD_NAME: 'c',
      CLOUDINARY_API_KEY: 'k',
      CLOUDINARY_API_SECRET: 's',
    });
    expect(error).toBeUndefined();
    expect(value).toMatchObject({
      MAIL_TRANSPORT: 'smtp',
      SWAGGER_ENABLED: false,
      MONGO_AUTO_INDEX: false,
    });
  });

  it('validates formats', () => {
    expect(
      envValidationSchema.validate({ ...base, MONGO_URI: 'http://x' }).error,
    ).toBeDefined();
    expect(
      envValidationSchema.validate({ ...base, JWT_ACCESS_TTL: '15 minutes' })
        .error,
    ).toBeDefined();
    expect(
      envValidationSchema.validate({ ...base, BCRYPT_SALT_ROUNDS: 4 }).error,
    ).toBeDefined();
  });
});
