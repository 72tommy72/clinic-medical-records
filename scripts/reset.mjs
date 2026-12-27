// npm run reset: drop the database and build it again (migrations + demo data).
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { backend, startDatabase, migrateAndSeed, envValue, log } from './_shared.mjs';

await startDatabase();

const uri = envValue(join(backend, '.env'), 'MONGO_URI');
if (!uri) {
    console.error('\n! MONGO_URI is missing from backend/.env');
    process.exit(1);
}

log('Dropping the database');
const require = createRequire(join(backend, 'package.json'));
const { MongoClient } = require('mongodb');
const client = new MongoClient(uri);
await client.connect();
await client.db().dropDatabase();
await client.close();

migrateAndSeed();

log('Database reset. npm run dev when you are ready.');
