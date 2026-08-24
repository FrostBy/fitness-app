import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { genericOAuth } from 'better-auth/plugins';
import type { Database } from '../database/database.module';
import * as schema from '../database/schema';
import { USER_ROLES } from '../database/schema';
import type { Env } from '../config/env';
import { buildGenericOAuthConfigs } from './providers';

export function createAuth(db: Database, env: Env) {
  const oauthConfigs = buildGenericOAuthConfigs(env);

  return betterAuth({
    baseURL: env.BETTER_AUTH_URL,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.WEB_URL],
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    emailAndPassword: {
      enabled: true,
    },
    socialProviders:
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? {
            google: {
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
            },
          }
        : {},
    user: {
      additionalFields: {
        role: {
          type: [...USER_ROLES],
          required: false,
          defaultValue: 'client',
          // Accepted at signup only; the update hook below strips it so a signed-in
          // user can't escalate to trainer via POST /update-user.
          input: true,
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          // Queue the guided tour the moment a capability appears. Doing it here
          // rather than on the client means accounts that predate the feature
          // never get a row, and no "has zero clients?" guessing is needed.
          after: async (created) => {
            const role = (created as { role?: string }).role ?? 'client';
            const flows = role === 'trainer' ? (['trainer'] as const) : (['client'] as const);
            await db
              .insert(schema.onboardingRun)
              .values(flows.map((flow) => ({ userId: created.id, flow })))
              .onConflictDoNothing();
          },
        },
        update: {
          // Role changes are upgrade-only: any role may become 'both' (a client
          // turning trainer, or a trainer accepting a client invite). Everything
          // else is rejected — returning modified data can't remove a key (the
          // hook result is spread OVER the original), so reject outright.
          before: (data) => {
            if (data.role !== undefined && data.role !== 'both') {
              throw new APIError('BAD_REQUEST', { message: 'ROLE_IMMUTABLE' });
            }
            return Promise.resolve();
          },
        },
      },
    },
    plugins: oauthConfigs.length > 0 ? [genericOAuth({ config: oauthConfigs })] : [],
  });
}

export type Auth = ReturnType<typeof createAuth>;
