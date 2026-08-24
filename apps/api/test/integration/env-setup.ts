// MUST be the very first import of the harness: ConfigModule.forRoot() runs at
// app.module import time (decorator evaluation), so DATABASE_URL has to point at
// the test database before any application module is loaded.
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
config({ path: `${repoRoot}.env` });

if (!process.env.DATABASE_URL_TEST) {
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error('DATABASE_URL is not set — cannot derive the test database');
  const url = new URL(base);
  url.pathname = '/fitness_test';
  process.env.DATABASE_URL_TEST = url.toString();
}
process.env.DATABASE_URL = process.env.DATABASE_URL_TEST;
