/**
 * Imported first by test files where admins must use two-factor authentication: the
 * configuration is read when the application module is loaded.
 */
process.env.REQUIRE_2FA_ROLES = 'admin';
