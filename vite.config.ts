import path from 'node:path';
import { defineConfig, type PluginOption } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(async ({ mode }) => {
  const plugins: PluginOption[] = [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['brand-mark-dark.png', 'fonts/*.woff2'],
      manifest: {
        name: 'Crafted Notion - Studio CRM',
        short_name: 'Crafted Notion',
        description: 'Interior design studio CRM and project manager',
        theme_color: '#111111',
        background_color: '#FAFAFA',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: '/brand-mark-dark.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/brand-mark-dark.png',
            sizes: '512x512',
            type: 'image/png',
          },
        ],
      },
      workbox: {
        globIgnores: ['**/stats.html'],
        runtimeCaching: [
          {
            urlPattern: /\/fonts\/.*\.woff2$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'studio-fonts',
              expiration: {
                maxEntries: 12,
                maxAgeSeconds: 365 * 24 * 60 * 60,
              },
            },
          },
          {
            urlPattern: ({ url, request }) =>
              request.method === 'GET' &&
              url.hostname.endsWith('.supabase.co') &&
              url.pathname.startsWith('/rest/v1/'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'studio-api-reads',
              networkTimeoutSeconds: 4,
              expiration: {
                maxEntries: 80,
                maxAgeSeconds: 24 * 60 * 60,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: ({ url, request }) =>
              request.method === 'GET' &&
              url.hostname.endsWith('.supabase.co') &&
              url.pathname.startsWith('/storage/v1/object/sign/'),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'studio-storage-images',
              expiration: {
                maxEntries: 120,
                maxAgeSeconds: 60 * 60,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ];

  if (mode === 'analyze' || process.env.ANALYZE === 'true') {
    const { visualizer } = await import('rollup-plugin-visualizer');
    plugins.push(
      visualizer({
        filename: '.vite/stats.html',
        gzipSize: true,
        brotliSize: true,
        open: false,
      }) as PluginOption
    );
  }

  return {
    plugins,
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-react': ['react', 'react-dom', 'react-router-dom'],
            'vendor-supabase': ['@supabase/supabase-js'],
            'vendor-query': ['@tanstack/react-query'],
            'vendor-forms': ['react-hook-form', '@hookform/resolvers', 'zod'],
          },
        },
      },
    },
  };
});
