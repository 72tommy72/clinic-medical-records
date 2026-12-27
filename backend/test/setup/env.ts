import { randomBytes } from 'crypto';

/**
 * Runs before each e2e test file. A fresh database per file keeps files isolated
 * even when they run in parallel against one MongoDB server.
 */
const base = (
  process.env.MONGO_TEST_URI ?? 'mongodb://127.0.0.1:27017'
).replace(/\/+$/, '');
const [hostPart, query] = base.split('?');
const withoutDb = hostPart.replace(/(mongodb(?:\+srv)?:\/\/[^/]+).*/, '$1');
const dbName = `mrs_test_${randomBytes(6).toString('hex')}`;

Object.assign(process.env, {
  NODE_ENV: 'test',
  MONGO_URI: `${withoutDb}/${dbName}${query ? `?${query}` : ''}`,
  MONGO_AUTO_INDEX: 'true',
  APP_URL: 'http://localhost:3000',
  FRONTEND_URL: '',
  APP_TIMEZONE: 'Africa/Cairo',
  CLINIC_NAME: 'Test Clinic',
  JWT_ACCESS_SECRET: 'test-access-secret-with-at-least-32-characters',
  JWT_ACCESS_TTL: '15m',
  TOKEN_HASH_SECRET: 'test-hash-secret-with-at-least-32-characters!!',
  DATA_ENCRYPTION_KEY: 'test-encryption-key-with-at-least-32-characters',
  DEFAULT_LANGUAGE: 'en',
  SMS_PROVIDER: 'log',
  SMS_DEFAULT_COUNTRY_CODE: '20',
  BCRYPT_SALT_ROUNDS: '10',
  THROTTLE_ENABLED: 'false',
  REMINDERS_ENABLED: 'false',
  MAIL_TRANSPORT: 'json',
  SWAGGER_ENABLED: 'true',
  LOG_LEVEL: process.env.TEST_LOG_LEVEL ?? 'silent',
  CORS_ORIGINS: 'http://localhost:5173',
  CANCELLATION_CUTOFF_HOURS: '2',
  CLOUDINARY_CLOUD_NAME: '',
  CLOUDINARY_API_KEY: '',
  CLOUDINARY_API_SECRET: '',
  // Reset for every file: a file may change them (see utils/env-with-tax.ts).
  TAX_RATE_PERCENT: '0',
  CLINIC_TAX_ID: '',
  WHATSAPP_PROVIDER: 'none',
  PUSH_PROVIDER: 'none',
  PAYMENT_PROVIDER: 'none',
});
