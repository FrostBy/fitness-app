// Integration harness: the real Nest app (all modules), the real Better Auth
// stack (signup/login over HTTP, session cookies), a real Postgres test database
// (fitness_test, migrated in global-setup). Nothing is mocked — specs drive the
// public HTTP API exactly like the web client does.
import './env-setup'; // FIRST import — must win the hoisting race against app.module
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { toNodeHandler } from 'better-auth/node';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import { Pool } from 'pg';
import { AppModule } from '../../src/app.module';
import { AUTH } from '../../src/auth/auth.module';
import type { Auth } from '../../src/auth/auth';

const WEB_ORIGIN = process.env.WEB_URL ?? 'http://localhost:5173';

export interface Actor {
  /** supertest agent holding this user's session cookie. */
  agent: InstanceType<typeof TestAgent>;
  id: string;
  email: string;
  name: string;
}

export interface Harness {
  app: NestExpressApplication;
  pool: Pool;
  /** Anonymous requests (no session). */
  anon: () => request.Agent;
  signupTrainer(name?: string): Promise<Actor>;
  signupClient(name?: string): Promise<Actor>;
  /** invite → accept → (optionally) approve; returns the invite token used. */
  linkViaInvite(
    trainer: Actor,
    client: Actor,
    opts?: {
      approve?: boolean;
      planPerWeek?: number;
      sessionDurationMin?: number;
      packSize?: number;
      intake?: { goals?: string; healthRestrictions?: string; experienceLevel?: string };
    },
  ): Promise<{ token: string }>;
  reset(): Promise<void>;
  close(): Promise<void>;
}

let seq = 0;

export async function buildHarness(): Promise<Harness> {
  // Hard guard: never let the suite run (and truncate!) against a non-test database.
  const dbName = new URL(process.env.DATABASE_URL ?? '').pathname.slice(1);
  if (!dbName.endsWith('_test')) {
    throw new Error(`Refusing to run integration tests against database "${dbName}"`);
  }

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();

  // Mirror main.ts wiring: Better Auth consumes the raw body on its routes, JSON
  // parsing is re-enabled for everything else, and the API lives under /api.
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
  app.setGlobalPrefix('api');
  const auth = app.get<Auth>(AUTH);
  const express = app.getHttpAdapter().getInstance();
  express.all('/api/auth/{*splat}', toNodeHandler(auth));
  app.useBodyParser('json');
  app.useBodyParser('urlencoded', { extended: true });
  await app.init();

  const server = app.getHttpServer();
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });

  async function signup(role: 'trainer' | 'client', name: string): Promise<Actor> {
    const agent = request.agent(server);
    const email = `${role}-${Date.now()}-${seq++}@test.local`;
    const response = await agent
      .post('/api/auth/sign-up/email')
      .set('Origin', WEB_ORIGIN)
      .send({ email, password: 'password1234', name, role });
    if (response.status !== 200) {
      throw new Error(`signup failed: ${response.status} ${JSON.stringify(response.body)}`);
    }
    return { agent, id: response.body.user.id as string, email, name };
  }

  return {
    app,
    pool,
    anon: () => request.agent(server),
    signupTrainer: (name = 'Coach Test') => signup('trainer', name),
    signupClient: (name = 'Client Test') => signup('client', name),

    async linkViaInvite(trainer, client, opts = {}) {
      const invite = await trainer.agent.post('/api/workspace/invites').send({});
      if (invite.status !== 201) {
        throw new Error(`invite failed: ${invite.status} ${JSON.stringify(invite.body)}`);
      }
      const token = invite.body.token as string;
      const accept = await client.agent
        .post(`/api/invites/${token}/accept`)
        .send({ intake: opts.intake ?? { goals: 'Get stronger' } });
      if (accept.status !== 204) {
        throw new Error(`accept failed: ${accept.status} ${JSON.stringify(accept.body)}`);
      }
      if (opts.approve !== false) {
        const approve = await trainer.agent
          .post(`/api/workspace/clients/${client.id}/approve`)
          .send({
            planPerWeek: opts.planPerWeek ?? 2,
            sessionDurationMin: opts.sessionDurationMin ?? 60,
            packSize: opts.packSize ?? 8,
          });
        if (approve.status !== 204) {
          throw new Error(`approve failed: ${approve.status} ${JSON.stringify(approve.body)}`);
        }
      }
      return { token };
    },

    async reset() {
      const { rows } = await pool.query<{ tablename: string }>(
        `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
      );
      if (rows.length === 0) return;
      const list = rows.map((row) => `"${row.tablename}"`).join(', ');
      await pool.query(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
    },

    async close() {
      await pool.end();
      await app.close();
    },
  };
}

/** ISO string `hours` hours from now (bookings in the future/past). */
export function hoursFromNow(hours: number): string {
  return new Date(Date.now() + hours * 3_600_000).toISOString();
}

/** Monday (local) of the week containing now + `weekOffset` weeks, as YYYY-MM-DD. */
export function weekStartIso(weekOffset = 0): string {
  const now = new Date();
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7) + weekOffset * 7);
  monday.setHours(0, 0, 0, 0);
  const y = monday.getFullYear();
  const m = String(monday.getMonth() + 1).padStart(2, '0');
  const d = String(monday.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
