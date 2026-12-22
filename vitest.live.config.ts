import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['src/live-smoke.test.ts'], fileParallelism: false, retry: 0 },
});
