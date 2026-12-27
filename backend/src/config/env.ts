/** Typed view of the validated environment (see env.validation.ts). */
export interface Env {
  NODE_ENV: 'development' | 'production' | 'test';
  PORT: number;
  APP_URL: string;
  FRONTEND_URL: string;
  APP_TIMEZONE: string;
  CLINIC_NAME: string;
  DEFAULT_LANGUAGE: 'en' | 'ar';
  CURRENCY: string;
  TRUST_PROXY: boolean;
  CORS_ORIGINS: string;
  SWAGGER_ENABLED: boolean;
  LOG_LEVEL: string;
  SENTRY_DSN: string;

  MONGO_URI: string;
  MONGO_AUTO_INDEX: boolean;

  JWT_ACCESS_SECRET: string;
  JWT_ACCESS_TTL: string;
  REFRESH_TOKEN_TTL_DAYS: number;
  TOKEN_HASH_SECRET: string;
  BCRYPT_SALT_ROUNDS: number;
  EMAIL_CONFIRMATION_TTL_HOURS: number;
  PASSWORD_RESET_TTL_MINUTES: number;
  PASSWORD_RESET_MAX_ATTEMPTS: number;
  DOCTOR_INVITE_TTL_HOURS: number;
  DATA_ENCRYPTION_KEY: string;
  /** Roles that must use two-factor authentication (comma-separated; empty: none). */
  REQUIRE_2FA_ROLES: string;

  THROTTLE_ENABLED: boolean;
  THROTTLE_TTL_SECONDS: number;
  THROTTLE_LIMIT: number;
  AUTH_THROTTLE_LIMIT: number;

  MAIL_TRANSPORT: 'smtp' | 'json';
  MAIL_HOST?: string;
  MAIL_PORT: number;
  MAIL_SECURE: boolean;
  MAIL_USER: string;
  MAIL_PASSWORD: string;
  MAIL_FROM: string;

  SMS_PROVIDER: 'none' | 'log' | 'twilio';
  TWILIO_ACCOUNT_SID: string;
  TWILIO_AUTH_TOKEN: string;
  TWILIO_FROM: string;
  SMS_DEFAULT_COUNTRY_CODE: string;

  WHATSAPP_PROVIDER: 'none' | 'log' | 'meta';
  WHATSAPP_ACCESS_TOKEN: string;
  WHATSAPP_PHONE_NUMBER_ID: string;
  WHATSAPP_API_VERSION: string;
  WHATSAPP_TEMPLATE_PREFIX: string;
  DEFAULT_PHONE_CHANNEL: 'sms' | 'whatsapp';

  PUSH_PROVIDER: 'none' | 'log' | 'fcm';
  FCM_PROJECT_ID: string;
  FCM_CLIENT_EMAIL: string;
  FCM_PRIVATE_KEY: string;

  PAYMENT_PROVIDER: 'none' | 'paymob';
  PAYMOB_API_URL: string;
  PAYMOB_SECRET_KEY: string;
  PAYMOB_PUBLIC_KEY: string;
  PAYMOB_HMAC_SECRET: string;
  PAYMOB_INTEGRATION_IDS: string;
  PAYMENT_CHECKOUT_TTL_MINUTES: number;

  TAX_RATE_PERCENT: number;
  CLINIC_TAX_ID: string;

  CLOUDINARY_CLOUD_NAME: string;
  CLOUDINARY_API_KEY: string;
  CLOUDINARY_API_SECRET: string;
  CLOUDINARY_FOLDER: string;
  MAX_UPLOAD_MB: number;
  FILE_URL_TTL_SECONDS: number;

  REMINDERS_ENABLED: boolean;
  REMINDER_CRON: string;
  CANCELLATION_CUTOFF_HOURS: number;
  RESCHEDULE_MODE: 'same_booking' | 'rebook' | 'priority_new_booking';
  BOOKING_HORIZON_DAYS: number;

  AUDIT_RETENTION_DAYS: number;
  TRASH_RETENTION_DAYS: number;
  RETENTION_CRON: string;
}
