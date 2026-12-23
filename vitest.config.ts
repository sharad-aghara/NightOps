import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.{ts,js}'],
    exclude: ['src/live-smoke.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,js}', 'scripts/**/*.ts'],
      exclude: ['src/**/*.test.{ts,js}'],
      reporter: ['text', 'text-summary', 'html', 'lcov', 'json-summary', 'json'],
      reportsDirectory: 'coverage',
    },
  },
});
