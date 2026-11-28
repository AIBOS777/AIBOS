import { defineConfig } from 'vitest/config';

// Tests run against a REAL MySQL/MariaDB database (see docs/PHASE2_SETUP.md).
// Each test file creates its own throw-away database named aibos_test_..., runs all
// migrations into it, and drops it at the end.
// The "source" condition makes tests use the TypeScript sources of the workspace packages,
// so `pnpm test` works without building first.
export default defineConfig({
  resolve: { conditions: ['source'] },
  ssr: { resolve: { conditions: ['source'], externalConditions: ['source'] } },
  test: {
    include: ['tests/**/*.test.ts'],
    // Blocks all HTTP(S)/fetch in every test file: no test can reach an AI provider (Phase 4).
    setupFiles: ['tests/setup/no-network.ts'],
    environment: 'node',
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
