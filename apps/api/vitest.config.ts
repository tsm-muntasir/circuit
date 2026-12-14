import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/server.ts', 'src/purge.ts'],
      reporter: ['text-summary', 'text'],
      // NFR-12: at least 70% outside the engine.
      thresholds: { lines: 70, statements: 70, functions: 70, branches: 70 },
    },
  },
});
