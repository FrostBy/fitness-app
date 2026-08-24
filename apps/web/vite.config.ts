import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const rootDir = path.resolve(__dirname, '../..');

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, rootDir, '');
  const apiPort = env.API_PORT ?? '3003';

  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        // 'prompt': the app shows an update bar instead of silently swapping the
        // worker — an old bundle on a new API contract crashes otherwise.
        registerType: 'prompt',
        includeAssets: ['favicon.svg', 'icon-192.png', 'icon-512.png'],
        workbox: {
          // Never cache API/static responses — always hit the network.
          navigateFallbackDenylist: [/^\/api/, /^\/static/],
        },
        manifest: {
          name: 'AquaFit',
          short_name: 'AquaFit',
          description: 'Clients, schedule and workouts in one place',
          lang: 'en',
          start_url: '/',
          display: 'standalone',
          background_color: '#0b1219',
          theme_color: '#0f85b8',
          icons: [
            { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
            {
              src: '/icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    envDir: rootDir,
    server: {
      // Local dev runs behind Caddy as http://fitness.localhost (global dev proxy).
      allowedHosts: ['fitness.localhost'],
      proxy: {
        '/api': `http://localhost:${apiPort}`,
        '/static': `http://localhost:${apiPort}`,
      },
    },
  };
});
