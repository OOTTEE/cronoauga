import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const PORT = 3210;
const DB = fileURLToPath(new URL('./data/e2e.sqlite', import.meta.url));
const PHOTOS = fileURLToPath(new URL('./data/e2e-photos', import.meta.url));

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 60_000,
  use: { baseURL: `http://localhost:${PORT}`, locale: 'gl-ES' },
  webServer: {
    command: `rm -rf "${DB}"* "${PHOTOS}" && npm run build && DB_PATH="${DB}" PHOTOS_DIR="${PHOTOS}" PORT=${PORT} AUTH_USER=e2e AUTH_PASSWORD=e2e-pass CRONO_PIN=1234 TIME_READER=fake FAKE_TIME_READER_VALUE=00:34.56 npm run start -w server`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
