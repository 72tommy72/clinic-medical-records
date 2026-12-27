import { SessionsService } from '../modules/sessions/sessions.service';
import { UsersService } from '../modules/users/users.service';
import { argValue, createCliContext } from './bootstrap-cli';

/**
 * npm run 2fa:reset -- --email someone@clinic.com
 *
 * Turns off two-factor authentication for any account (including admins, which the
 * API refuses) and signs it out everywhere. For someone who lost both their phone and
 * their recovery codes; run it only after verifying who is asking.
 */
async function main(): Promise<void> {
  const email = (argValue('email') ?? '').trim().toLowerCase();
  if (!email) throw new Error('--email is required');
  const app = await createCliContext();
  try {
    const users = app.get(UsersService);
    const user = await users.findByEmail(email);
    if (!user) throw new Error(`No account for ${email}`);
    if (!user.twoFactorEnabled) {
      console.log(`${email} doesn't use two-factor authentication.`);
      return;
    }
    await users.disableTwoFactor(user._id);
    await app
      .get(SessionsService)
      .revokeAllForUser(user._id.toString(), 'two_factor_reset');
    console.log(
      `Two-factor authentication turned off for ${email}; all sessions signed out.`,
    );
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
