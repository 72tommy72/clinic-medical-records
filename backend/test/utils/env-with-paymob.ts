/**
 * Imported first by test files that pay online: the configuration is read when the
 * application module is loaded, so this must run before that import.
 */
process.env.PAYMENT_PROVIDER = 'paymob';
process.env.PAYMOB_API_URL = 'https://accept.paymob.test';
process.env.PAYMOB_SECRET_KEY = 'egy_sk_test_secret';
process.env.PAYMOB_PUBLIC_KEY = 'egy_pk_test_public';
process.env.PAYMOB_HMAC_SECRET = 'test-hmac-secret';
process.env.PAYMOB_INTEGRATION_IDS = '4411,4412';
