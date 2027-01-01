import { fileURLToPath } from 'url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./', import.meta.url)) } },
  // Integration tests need Postgres and run from vitest.integration.config.ts.
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
