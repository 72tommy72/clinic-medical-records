import { Role } from '../common/constants/role.enum';
import { PasswordService } from '../modules/security/password.service';
import { UsersService } from '../modules/users/users.service';
import { argValue, createCliContext } from './bootstrap-cli';

/**
 * npm run seed:admin -- --email admin@clinic.com --password '…' --name 'Clinic Admin'
 * (or SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD / SEED_ADMIN_NAME).
 * The only way to create an admin: public registration always creates patients.
 */
async function main(): Promise<void> {
  const email = (argValue('email') ?? process.env.SEED_ADMIN_EMAIL ?? '')
    .trim()
    .toLowerCase();
  const password =
    argValue('password') ?? process.env.SEED_ADMIN_PASSWORD ?? '';
  const name =
    argValue('name') ?? process.env.SEED_ADMIN_NAME ?? 'Clinic Admin';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    throw new Error('A valid --email is required');
  if (
    password.length < 8 ||
    !/[A-Za-z]/.test(password) ||
    !/\d/.test(password)
  ) {
    throw new Error(
      '--password needs 8+ characters with at least one letter and one digit',
    );
  }

  const app = await createCliContext();
  try {
    const users = app.get(UsersService);
    const existing = await users.findByEmail(email);
    if (existing) {
      if (existing.role !== Role.Admin)
        throw new Error(`${email} already exists with role ${existing.role}`);
      console.log(`Admin ${email} already exists — nothing to do.`);
      return;
    }
    await users.create({
      name,
      email,
      passwordHash: await app.get(PasswordService).hash(password),
      role: Role.Admin,
      isConfirmed: true,
    });
    console.log(`Created admin ${email}`);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
