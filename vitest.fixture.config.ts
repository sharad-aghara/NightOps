import { defineConfig } from 'vitest/config';

// The demo uses the existing, unmodified regression test in the disposable worktree.
export default defineConfig({
  test: { include: ['src/fixtures/defective.test.js'], retry: 0 },
});
