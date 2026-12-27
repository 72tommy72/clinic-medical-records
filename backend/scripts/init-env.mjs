#!/usr/bin/env node
/**
 * Creates .env from .env.example (if missing) and fills every empty secret with a
 * random value. Values already set are never changed. Works the same on Windows,
 * macOS and Linux:  npm run env:init
 */
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const SECRETS = [
  'JWT_ACCESS_SECRET',
  'TOKEN_HASH_SECRET',
  'DATA_ENCRYPTION_KEY',
];

if (!existsSync('.env')) {
  copyFileSync('.env.example', '.env');
  console.log('Created .env from .env.example');
}
const lines = readFileSync('.env', 'utf8').split(/\r?\n/);
const filled = [];
const out = lines.map((line) => {
  const match = /^([A-Z0-9_]+)=(\s*)(#.*)?$/.exec(line);
  if (!match || !SECRETS.includes(match[1])) return line;
  filled.push(match[1]);
  const comment = match[3] ? `  ${match[3]}` : '';
  return `${match[1]}=${randomBytes(48).toString('base64url')}${comment}`;
});
for (const name of SECRETS)
  if (!lines.some((l) => l.startsWith(`${name}=`))) {
    out.push(`${name}=${randomBytes(48).toString('base64url')}`);
    filled.push(name);
  }
writeFileSync('.env', out.join('\n'));
console.log(
  filled.length
    ? `Filled ${filled.join(', ')} in .env`
    : 'All secrets in .env were already set; nothing changed',
);
