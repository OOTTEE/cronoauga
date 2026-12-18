import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const PORT = 3210;
const DB = fileURLToPath(new URL('./data/e2e.sqlite', import.meta.url));

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  use: { baseURL: `http://localhost:${PORT}`, locale: 'gl-ES' },
  webServer: {
    command: `rm -f "${DB}"* && npm run build && DB_PATH="${DB}" PORT=${PORT} npm run start -w server`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
