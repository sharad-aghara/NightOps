import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.{ts,js}'],
    exclude: ['src/live-smoke.test.ts'],
  },
});
