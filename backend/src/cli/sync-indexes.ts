import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { createCliContext } from './bootstrap-cli';

/**
 * npm run db:indexes — creates every index declared in the Mongoose schemas.
 * Production runs with autoIndex off (MONGO_AUTO_INDEX=false), so deploys run this.
 * Additive only: existing indexes that are no longer declared are reported, not dropped.
 */
async function main(): Promise<void> {
  const app = await createCliContext();
  try {
    const connection = app.get<Connection>(getConnectionToken());
    for (const model of Object.values(connection.models)) {
      await model.createIndexes();
      const extra = await model.diffIndexes();
      console.log(
        `${model.collection.collectionName}: indexes ensured${
          extra.toDrop.length
            ? `; not declared any more: ${extra.toDrop.join(', ')}`
            : ''
        }`,
      );
    }
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
