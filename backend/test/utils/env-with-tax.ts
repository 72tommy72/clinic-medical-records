/**
 * Imported first by test files whose clinic charges VAT: the configuration is read
 * when the application module is loaded, so this must run before that import.
 */
process.env.TAX_RATE_PERCENT = '14';
process.env.CLINIC_TAX_ID = '123-456-789';
