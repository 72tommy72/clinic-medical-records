import type { MongoMemoryServer } from 'mongodb-memory-server';

export default async function globalTeardown(): Promise<void> {
  const server = (globalThis as Record<string, unknown>).__MONGO_SERVER__ as
    | MongoMemoryServer
    | undefined;
  if (server) await server.stop();
}
