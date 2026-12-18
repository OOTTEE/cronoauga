import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    passWithNoTests: true,
    include: ['shared/src/**/*.test.ts', 'server/src/**/*.test.ts'],
  },
});
