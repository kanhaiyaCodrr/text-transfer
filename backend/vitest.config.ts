import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const shared = fileURLToPath(new URL('../shared/index.ts', import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@text-transfer/shared': shared,
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 10_000,
    hookTimeout: 20_000,
  },
});
