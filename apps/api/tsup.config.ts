import { defineConfig } from 'tsup';

// Bundles the app and the workspace packages (which ship TypeScript source) into one file.
// Third-party dependencies from package.json stay external and are installed at runtime.
export default defineConfig({
  entry: ['src/server.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  noExternal: [/^@eee\//],
});
