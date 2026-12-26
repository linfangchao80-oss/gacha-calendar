import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEV_EVENTS_FILE = path.resolve(
  __dirname,
  '../../packages/data-engine/output/events.json',
);

/**
 * Dev-only middleware exposing ONLY packages/data-engine/output/events.json
 * at /__dev/events.json so production builds contain zero dev paths or mocks.
 */
function devDataEngineBridge(): Plugin {
  return {
    name: 'gacha-calendar-dev-events-bridge',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__dev/events.json', (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next();
          return;
        }
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');

        if (!fs.existsSync(DEV_EVENTS_FILE)) {
          res.statusCode = 404;
          res.end(
            JSON.stringify({
              error: 'EVENTS_FILE_NOT_FOUND',
              path: 'packages/data-engine/output/events.json',
            }),
          );
          return;
        }

        try {
          const content = fs.readFileSync(DEV_EVENTS_FILE, 'utf-8');
          res.statusCode = 200;
          res.end(req.method === 'HEAD' ? undefined : content);
        } catch (err) {
          res.statusCode = 500;
          res.end(
            JSON.stringify({
              error: 'EVENTS_FILE_READ_FAILED',
              message: err instanceof Error ? err.message : String(err),
            }),
          );
        }
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), devDataEngineBridge()],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
  },
  preview: {
    port: 5173,
    strictPort: true,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
});
