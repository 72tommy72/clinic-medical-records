import { MongoMemoryServer } from 'mongodb-memory-server';

/**
 * Starts one in-memory MongoDB for the whole e2e run.
 * Set MONGO_TEST_URI to use an existing server instead (for example a local
 * MongoDB, or a CI service container); each test file still gets its own database.
 */
export default async function globalSetup(): Promise<void> {
  if (process.env.MONGO_TEST_URI) return;
  const server = await MongoMemoryServer.create();
  (globalThis as Record<string, unknown>).__MONGO_SERVER__ = server;
  process.env.MONGO_TEST_URI = server.getUri();
}
