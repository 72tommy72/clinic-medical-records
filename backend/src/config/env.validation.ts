import Joi from 'joi';

/** Required in production; optional (empty) elsewhere, where uploads answer 503. */
const requiredInProduction = () =>
  Joi.string().when('NODE_ENV', {
    is: 'production',
    then: Joi.required(),
    otherwise: Joi.optional().allow('').default(''),
  });

/**
 * Every environment variable the application reads is declared and validated here.
 * The app refuses to start when a required value is missing or malformed, instead of
 * failing at the first request that needs it. Documented in `.env.example`.
 */
export const envValidationSchema = Joi.object({
  // ── Runtime ────────────────────────────────────────────────────────────────
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().port().default(3000),
  APP_URL: Joi.string().uri().default('http://localhost:3000'),
  FRONTEND_URL: Joi.string().uri().allow('').default(''),
  APP_TIMEZONE: Joi.string().default('Africa/Cairo'),
  // Required: this name is printed on prescriptions and the patient's exported
  // record, so a placeholder default would end up on a document a patient keeps.
  CLINIC_NAME: Joi.string().trim().min(1).required().messages({
    'any.required': 'CLINIC_NAME is required - set it to the clinic name shown on printed records.',
    'string.empty': 'CLINIC_NAME is required - set it to the clinic name shown on printed records.',
  }),
  /** Language of emails and texts for users who haven't chosen one. */
  DEFAULT_LANGUAGE: Joi.string().valid('en', 'ar').default('en'),
  /** ISO 4217 code for fees and invoices; amounts are stored in its minor unit. */
  CURRENCY: Joi.string()
    .pattern(/^[A-Z]{3}$/)
    .default('EGP'),
  TRUST_PROXY: Joi.boolean().default(false),
  CORS_ORIGINS: Joi.string().allow('').default(''),
  SWAGGER_ENABLED: Joi.boolean().when('NODE_ENV', {
    is: 'production',
    then: Joi.boolean().default(false),
    otherwise: Joi.boolean().default(true),
  }),
  SENTRY_DSN: Joi.string().uri().allow('').default(''),
  LOG_LEVEL: Joi.string()
    .valid('fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent')
    .default('info'),

  // ── Database ───────────────────────────────────────────────────────────────
  MONGO_URI: Joi.string()
    .uri({ scheme: ['mongodb', 'mongodb+srv'] })
    .required(),
  MONGO_AUTO_INDEX: Joi.boolean().when('NODE_ENV', {
    is: 'production',
    then: Joi.boolean().default(false),
    otherwise: Joi.boolean().default(true),
  }),

  // ── Authentication ─────────────────────────────────────────────────────────
  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_TTL: Joi.string()
    .pattern(/^\d+[smhd]$/)
    .default('15m'),
  REFRESH_TOKEN_TTL_DAYS: Joi.number().integer().min(1).max(90).default(7),
  TOKEN_HASH_SECRET: Joi.string().min(32).required(),
  BCRYPT_SALT_ROUNDS: Joi.number().integer().min(10).max(15).default(12),
  EMAIL_CONFIRMATION_TTL_HOURS: Joi.number()
    .integer()
    .min(1)
    .max(168)
    .default(24),
  PASSWORD_RESET_TTL_MINUTES: Joi.number().integer().min(5).max(60).default(15),
  PASSWORD_RESET_MAX_ATTEMPTS: Joi.number().integer().min(1).max(10).default(5),
  DOCTOR_INVITE_TTL_HOURS: Joi.number().integer().min(1).max(336).default(72),
  /** Encrypts two-factor secrets at rest (they must be readable to verify codes). */
  DATA_ENCRYPTION_KEY: Joi.string().min(32).required(),
  /** Roles that must turn on two-factor authentication before using the API. */
  REQUIRE_2FA_ROLES: Joi.string()
    .allow('')
    .pattern(
      /^\s*(admin|doctor|receptionist|lab|patient)(\s*,\s*(admin|doctor|receptionist|lab|patient))*\s*$/,
    )
    .default('')
    .messages({
      'string.pattern.base':
        '"REQUIRE_2FA_ROLES" must list roles separated by commas (admin, doctor, receptionist, lab, patient)',
    }),

  // ── Rate limiting ──────────────────────────────────────────────────────────
  THROTTLE_ENABLED: Joi.boolean().default(true),
  THROTTLE_TTL_SECONDS: Joi.number().integer().min(1).default(60),
  THROTTLE_LIMIT: Joi.number().integer().min(1).default(100),
  AUTH_THROTTLE_LIMIT: Joi.number().integer().min(1).default(10),

  // ── Email ──────────────────────────────────────────────────────────────────
  MAIL_TRANSPORT: Joi.string()
    .valid('smtp', 'json')
    .when('NODE_ENV', {
      is: 'production',
      then: Joi.string().default('smtp'),
      otherwise: Joi.string().default('json'),
    }),
  MAIL_HOST: Joi.string().when('MAIL_TRANSPORT', {
    is: 'smtp',
    then: Joi.required(),
    otherwise: Joi.optional().allow(''),
  }),
  MAIL_PORT: Joi.number().port().default(587),
  MAIL_SECURE: Joi.boolean().default(false),
  MAIL_USER: Joi.string().allow('').default(''),
  MAIL_PASSWORD: Joi.string().allow('').default(''),
  MAIL_FROM: Joi.string().default('Clinic <no-reply@clinic.local>'),

  // ── Text messages (SMS) ────────────────────────────────────────────────────
  SMS_PROVIDER: Joi.string().valid('none', 'log', 'twilio').default('none'),
  TWILIO_ACCOUNT_SID: Joi.string().when('SMS_PROVIDER', {
    is: 'twilio',
    then: Joi.required(),
    otherwise: Joi.optional().allow('').default(''),
  }),
  TWILIO_AUTH_TOKEN: Joi.string().when('SMS_PROVIDER', {
    is: 'twilio',
    then: Joi.required(),
    otherwise: Joi.optional().allow('').default(''),
  }),
  /** A Twilio phone number (+E.164) or a Messaging Service SID (MG…). */
  TWILIO_FROM: Joi.string().when('SMS_PROVIDER', {
    is: 'twilio',
    then: Joi.required(),
    otherwise: Joi.optional().allow('').default(''),
  }),
  /** Country calling code used to turn local numbers (0100…) into +20100…. */
  SMS_DEFAULT_COUNTRY_CODE: Joi.string()
    .pattern(/^[1-9]\d{0,2}$/)
    .default('20'),

  // ── WhatsApp (Meta Cloud API) ──────────────────────────────────────────────
  WHATSAPP_PROVIDER: Joi.string().valid('none', 'log', 'meta').default('none'),
  WHATSAPP_ACCESS_TOKEN: Joi.string().when('WHATSAPP_PROVIDER', {
    is: 'meta',
    then: Joi.required(),
    otherwise: Joi.optional().allow('').default(''),
  }),
  WHATSAPP_PHONE_NUMBER_ID: Joi.string().when('WHATSAPP_PROVIDER', {
    is: 'meta',
    then: Joi.required(),
    otherwise: Joi.optional().allow('').default(''),
  }),
  WHATSAPP_API_VERSION: Joi.string()
    .pattern(/^v\d+\.\d+$/)
    .default('v21.0'),
  /** Approved message templates are named <prefix><event>, e.g. clinic_appointment_booked. */
  WHATSAPP_TEMPLATE_PREFIX: Joi.string()
    .pattern(/^[a-z0-9_]*$/)
    .default('clinic_'),
  /** Phone channel for accounts that haven't chosen one. */
  DEFAULT_PHONE_CHANNEL: Joi.string().valid('sms', 'whatsapp').default('sms'),

  // ── Mobile push (Firebase Cloud Messaging) ─────────────────────────────────
  PUSH_PROVIDER: Joi.string().valid('none', 'log', 'fcm').default('none'),
  FCM_PROJECT_ID: Joi.string().when('PUSH_PROVIDER', {
    is: 'fcm',
    then: Joi.required(),
    otherwise: Joi.optional().allow('').default(''),
  }),
  FCM_CLIENT_EMAIL: Joi.string().when('PUSH_PROVIDER', {
    is: 'fcm',
    then: Joi.required(),
    otherwise: Joi.optional().allow('').default(''),
  }),
  /** The service account's private key (PEM; "\n" escapes are accepted). */
  FCM_PRIVATE_KEY: Joi.string().when('PUSH_PROVIDER', {
    is: 'fcm',
    then: Joi.required(),
    otherwise: Joi.optional().allow('').default(''),
  }),

  // ── Online payments (Paymob) ───────────────────────────────────────────────
  PAYMENT_PROVIDER: Joi.string().valid('none', 'paymob').default('none'),
  PAYMOB_API_URL: Joi.string().uri().default('https://accept.paymob.com'),
  PAYMOB_SECRET_KEY: Joi.string().when('PAYMENT_PROVIDER', {
    is: 'paymob',
    then: Joi.required(),
    otherwise: Joi.optional().allow('').default(''),
  }),
  PAYMOB_PUBLIC_KEY: Joi.string().when('PAYMENT_PROVIDER', {
    is: 'paymob',
    then: Joi.required(),
    otherwise: Joi.optional().allow('').default(''),
  }),
  PAYMOB_HMAC_SECRET: Joi.string().when('PAYMENT_PROVIDER', {
    is: 'paymob',
    then: Joi.required(),
    otherwise: Joi.optional().allow('').default(''),
  }),
  /** Comma-separated integration ids (card, wallet…) offered at checkout. */
  PAYMOB_INTEGRATION_IDS: Joi.string().when('PAYMENT_PROVIDER', {
    is: 'paymob',
    then: Joi.string()
      .pattern(/^\d+(,\d+)*$/)
      .required(),
    otherwise: Joi.optional().allow('').default(''),
  }),
  /** Minutes a checkout link stays valid. */
  PAYMENT_CHECKOUT_TTL_MINUTES: Joi.number()
    .integer()
    .min(5)
    .max(1440)
    .default(60),

  // ── Tax ────────────────────────────────────────────────────────────────────
  /** VAT on taxable price-list items, in percent (0 = no tax, the default). */
  TAX_RATE_PERCENT: Joi.number().min(0).max(100).precision(2).default(0),
  /** Tax registration number printed on invoices. */
  CLINIC_TAX_ID: Joi.string().allow('').max(50).default(''),

  // ── File storage (Cloudinary) ──────────────────────────────────────────────
  CLOUDINARY_CLOUD_NAME: requiredInProduction(),
  CLOUDINARY_API_KEY: requiredInProduction(),
  CLOUDINARY_API_SECRET: requiredInProduction(),
  CLOUDINARY_FOLDER: Joi.string().default('clinic/medical-files'),
  MAX_UPLOAD_MB: Joi.number().min(1).max(50).default(5),
  FILE_URL_TTL_SECONDS: Joi.number().integer().min(30).max(3600).default(300),

  // ── Scheduling ─────────────────────────────────────────────────────────────
  REMINDERS_ENABLED: Joi.boolean().default(true),
  REMINDER_CRON: Joi.string().default('0 18 * * *'),
  CANCELLATION_CUTOFF_HOURS: Joi.number().min(0).max(72).default(2),
  /** What moving an appointment does; an admin can change it at runtime. */
  RESCHEDULE_MODE: Joi.string()
    .valid('same_booking', 'rebook', 'priority_new_booking')
    .default('same_booking'),
  /** How far ahead appointments can be booked. */
  BOOKING_HORIZON_DAYS: Joi.number().integer().min(1).max(730).default(90),

  // ── Retention ──────────────────────────────────────────────────────────────
  /** Delete audit entries older than this (0: keep forever). At least a year when set. */
  AUDIT_RETENTION_DAYS: Joi.alternatives()
    .try(Joi.number().valid(0), Joi.number().integer().min(365).max(36500))
    .default(0)
    .messages({
      'alternatives.match':
        '"AUDIT_RETENTION_DAYS" must be 0 (keep forever) or at least 365',
    }),
  /** Purge records left in the trash this long (0: only when an admin purges them). */
  TRASH_RETENTION_DAYS: Joi.alternatives()
    .try(Joi.number().valid(0), Joi.number().integer().min(7).max(36500))
    .default(0)
    .messages({
      'alternatives.match':
        '"TRASH_RETENTION_DAYS" must be 0 (keep until purged) or at least 7',
    }),
  /** When the retention job runs (clinic timezone). */
  RETENTION_CRON: Joi.string().default('30 3 * * *'),
});
