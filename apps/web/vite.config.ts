import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// In development the browser calls /api on the Vite origin and Vite forwards it to the
// API, so no CORS is needed locally. Production serves both behind one origin (nginx).
export default defineConfig({
  plugins: [react()],
  build: {
    // Source maps are for finding where time goes (the CPU profile in the browser tests), not for production.
    sourcemap: process.env['SOURCEMAP'] === 'true',
    rollupOptions: {
      output: {
        // Large libraries used by only some pages get chunks of their own, so they are fetched only by pages
        // that need them and stay cached when the app's own code changes.
        manualChunks(id) {
          if (id.includes('/node_modules/katex/')) return 'katex';
          if (/\/node_modules\/(recharts|d3-[a-z-]+|victory-vendor)\//.test(id)) return 'charts';
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
    // Coverage instrumentation makes the slowest page tests (which render every calculator, lesson or solver
    // case) take several seconds, past the 5 s default.
    testTimeout: 20_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/main.tsx', 'src/vite-env.d.ts'],
      reporter: ['text-summary', 'text'],
      // NFR-12: at least 70% outside the engine.
      thresholds: { lines: 70, statements: 70, functions: 70, branches: 70 },
    },
  },
});
