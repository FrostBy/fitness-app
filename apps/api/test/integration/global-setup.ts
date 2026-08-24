import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { Client } from 'pg';

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const apiDir = fileURLToPath(new URL('../../', import.meta.url));

config({ path: `${repoRoot}.env` });

/** Dev DATABASE_URL with the database name swapped to the dedicated test database. */
export function testDatabaseUrl(): string {
  if (process.env.DATABASE_URL_TEST) return process.env.DATABASE_URL_TEST;
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error('DATABASE_URL is not set — cannot derive the test database');
  const url = new URL(base);
  url.pathname = '/fitness_test';
  return url.toString();
}

/** Runs once before the suite: create fitness_test if missing, apply migrations. */
export default async function setup(): Promise<void> {
  const testUrl = testDatabaseUrl();

  const admin = new URL(testUrl);
  const dbName = admin.pathname.slice(1);
  admin.pathname = '/postgres';
  const client = new Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    await client.query(`CREATE DATABASE "${dbName}"`);
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code !== '42P04') throw error; // 42P04 = database already exists
  } finally {
    await client.end();
  }

  execSync('pnpm exec drizzle-kit migrate', {
    cwd: apiDir,
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: 'inherit',
  });
}
