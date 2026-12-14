import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// In development the browser calls /api on the Vite origin and Vite forwards it to the
// API, so no CORS is needed locally. Production serves both behind one origin (nginx).
export default defineConfig({
  plugins: [react()],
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
  },
});
