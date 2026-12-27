// Shared helpers for setup / dev / reset. No dependencies: plain Node.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = dirname(dirname(fileURLToPath(import.meta.url)));
export const backend = join(root, 'backend');
export const frontend = join(root, 'frontend');

export const PORTS = { web: 5205, api: 3105, db: 27022 };
export const DEMO = { email: 'admin@demo.local', password: 'Demo12345' };

export const log = (text) => console.log(`\n> ${text}`);
export const die = (text) => { console.error(`\n! ${text}`); process.exit(1); };

export function run(command, args, cwd, extraEnv = {}) {
    const result = spawnSync(command, args, {
        cwd,
        stdio: 'inherit',
        shell: process.platform === 'win32',
        env: { ...process.env, ...extraEnv },
    });
    if (result.status !== 0) die(`${command} ${args.join(' ')} failed in ${cwd}`);
}

export function install(folder) {
    const hasLock = existsSync(join(folder, 'package-lock.json'));
    log(`Installing ${folder === backend ? 'API' : 'patient app'} (${hasLock ? 'npm ci' : 'npm install'})`);
    run('npm', hasLock ? ['ci', '--no-audit', '--no-fund'] : ['install', '--no-audit', '--no-fund'], folder);
}

export function envValue(file, key) {
    if (!existsSync(file)) return undefined;
    const line = readFileSync(file, 'utf8').split(/\r?\n/).find((row) => row.startsWith(`${key}=`));
    return line ? line.slice(key.length + 1).trim() : undefined;
}

export function ensureEnv() {
    if (existsSync(join(backend, '.env'))) {
        log('Keeping existing backend/.env');
    } else {
        log('Creating backend/.env (npm run env:init)');
        run('npm', ['run', 'env:init'], backend);
    }

    const webEnv = join(frontend, '.env.local');
    if (existsSync(webEnv)) {
        log('Keeping existing frontend/.env.local');
    } else {
        const example = join(frontend, '.env.example');
        if (!existsSync(example)) die(`Missing ${example}`);
        const text = readFileSync(example, 'utf8')
            .replace(/^VITE_API_URL=.*$/m, `VITE_API_URL=http://localhost:${PORTS.api}/api/v1`);
        writeFileSync(webEnv, text);
        log('Created frontend/.env.local from .env.example');
    }
}

export function hasDocker() {
    const result = spawnSync('docker', ['--version'], { stdio: 'ignore', shell: process.platform === 'win32' });
    return result.status === 0;
}

const canConnect = (port) => new Promise((resolve) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.setTimeout(1500);
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('timeout', () => { socket.destroy(); resolve(false); });
    socket.once('error', () => resolve(false));
});

export async function startDatabase() {
    if (await canConnect(PORTS.db)) {
        log(`Database already running on port ${PORTS.db}`);
        return;
    }
    if (!hasDocker()) {
        die(`No database on port ${PORTS.db} and Docker is not available.\n  Start Docker Desktop, or point MONGO_URI in backend/.env at a MongoDB you run yourself.`);
    }
    log(`Starting the database (docker compose up -d --wait db), port ${PORTS.db}`);
    run('docker', ['compose', 'up', '-d', '--wait', 'db'], root);
    for (let attempt = 0; attempt < 40; attempt += 1) {
        if (await canConnect(PORTS.db)) return;
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    die(`The database container started but port ${PORTS.db} never answered.`);
}

/** seed:demo only fills an empty database, so setup must ask first. */
async function databaseHasUsers() {
    const uri = envValue(join(backend, '.env'), 'MONGO_URI');
    if (!uri) return false;
    const { MongoClient } = createRequire(join(backend, 'package.json'))('mongodb');
    const client = new MongoClient(uri);
    await client.connect();
    const count = await client.db().collection('users').estimatedDocumentCount();
    await client.close();
    return count > 0;
}

export async function migrateAndSeed({ skipIfPopulated = false } = {}) {
    log('Building the API (the CLI scripts run from dist)');
    run('npm', ['run', 'build'], backend);
    log('Applying the data migrations (npm run db:migrate)');
    run('npm', ['run', 'db:migrate'], backend);
    if (skipIfPopulated && (await databaseHasUsers())) {
        log('The database already holds data: keeping it (npm run reset rebuilds it)');
        return;
    }
    log('Loading the demo data (npm run seed:demo)');
    run('npm', ['run', 'seed:demo'], backend);
}
