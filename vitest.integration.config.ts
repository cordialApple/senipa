import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'url';

// Integration ("flow-level") suite. Runs the REAL Next.js route handlers against
// a REAL local Postgres (docker-compose db, DB_DRIVER=pg). All specs share one
// database, so they run serially — never in parallel — and the shared setup
// file migrates + truncates before the suite.
export default defineConfig({
  resolve: {
    alias: {
      // Mirror the "@/*" path alias from tsconfig.json so route handlers resolve
      // their imports the same way they do under Next.js.
      '@': fileURLToPath(new URL('./', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['tests-integration/**/*.test.ts'],
    globalSetup: ['./tests-integration/global-setup.ts'],
    setupFiles: ['./tests-integration/setup-env.ts'],
    // Real Postgres + bcrypt(12) + full route code paths are slow relative to
    // unit tests.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // One DB, shared state: never run files in parallel.
    fileParallelism: false,
    pool: 'forks',
    poolOptions: {
      forks: { singleFork: true },
    },
  },
});
