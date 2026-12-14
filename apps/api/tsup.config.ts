import { defineConfig } from 'tsup';

// Bundles the app and the workspace packages (which ship TypeScript source) into one file.
// Third-party dependencies from package.json stay external and are installed at runtime.
export default defineConfig({
  // The analysis worker is its own entry: worker threads load it from dist/analysis.worker.js (see analysis/pool.ts).
  entry: {
    server: 'src/server.ts',
    'analysis.worker': 'src/analysis/analysis.worker.ts',
    // The nightly clean-up, run as `node dist/purge.js`.
    purge: 'src/purge.ts',
  },
  format: ['esm'],
  platform: 'node',
  target: 'node24',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  noExternal: [/^@eee\//],
});
