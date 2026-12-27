import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { runMigrations } from '../database/migration-runner';
import { createCliContext } from './bootstrap-cli';

/** npm run db:migrate — applies pending data migrations. */
async function main(): Promise<void> {
  const app = await createCliContext();
  try {
    const connection = app.get<Connection>(getConnectionToken());
    await runMigrations(connection.db!);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
