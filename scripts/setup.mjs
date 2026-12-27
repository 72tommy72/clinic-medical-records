// npm run setup: install both sides, create the env files, start the database,
// build the API, apply the data migrations and load the demo data.
import { backend, frontend, install, ensureEnv, startDatabase, migrateAndSeed, log, DEMO, PORTS } from './_shared.mjs';

const major = Number(process.versions.node.split('.')[0]);
if (major < 22) {
    console.error(`\n! Node 22 or newer is required, this is ${process.versions.node}`);
    process.exit(1);
}

install(backend);
install(frontend);
ensureEnv();
await startDatabase();
await migrateAndSeed({ skipIfPopulated: true });

log('Ready');
console.log(`
  API          http://localhost:${PORTS.api}
  Patient app  http://localhost:${PORTS.web}
  Database     mongodb://localhost:${PORTS.db}/medical-records

  Demo accounts, password ${DEMO.password}: ${DEMO.email}, reception@demo.local,
  doctor1@demo.local, patient1@demo.local

  Next: npm run dev
`);
