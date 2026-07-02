import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Unit tests live in tests/ only. The flow-level integration suite lives in
    // tests-integration/ and is run via vitest.integration.config.ts against a
    // real Postgres — it must NOT be picked up by `npm test`.
    include: ['tests/**/*.test.ts'],
  },
});
