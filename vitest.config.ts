import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import swc from 'unplugin-swc';

const sharedAlias = {
  // Tests consume shared sources directly — no prebuild required.
  '@fitness/shared': fileURLToPath(new URL('./packages/shared/src/index.ts', import.meta.url)),
};

export default defineConfig({
  test: {
    globals: true,
    projects: [
      {
        plugins: [
          // Nest decorators need SWC with metadata; esbuild (vitest default) can't emit it.
          swc.vite({ jsc: { transform: { decoratorMetadata: true }, target: 'es2022' } }),
        ],
        resolve: { alias: sharedAlias },
        test: {
          name: 'api',
          globals: true,
          root: '.',
          include: ['apps/api/test/integration/**/*.int.spec.ts'],
          exclude: ['**/node_modules/**', '**/dist/**'],
          globalSetup: ['apps/api/test/integration/global-setup.ts'],
          // Specs share one Postgres database and truncate between tests — keep them serial.
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
      {
        resolve: {
          alias: {
            ...sharedAlias,
            '@': fileURLToPath(new URL('./apps/web/src', import.meta.url)),
          },
        },
        test: {
          name: 'web',
          globals: true,
          root: '.',
          include: ['apps/web/src/**/*.spec.ts'],
          exclude: ['**/node_modules/**', '**/dist/**'],
        },
      },
    ],
  },
});
