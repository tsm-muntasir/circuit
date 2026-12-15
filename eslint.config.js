import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/*.min.js',
      'apps/web/public/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: globals.browser },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    files: ['apps/api/**/*.ts', 'packages/**/*.ts', '*.config.{js,ts}'],
    languageOptions: { globals: globals.node },
  },
  // Dependency rules from docs/02-architecture.md section 5.
  {
    files: ['packages/circuit-engine/src/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'node:*',
                'fs',
                'path',
                'os',
                'crypto',
                'express',
                'react',
                'react-*',
                '@eee/*',
              ],
              message:
                'circuit-engine must stay pure: no Node, DOM, framework or other workspace imports.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['packages/calculators/src/**/*.ts'],
    ignores: ['**/*.test.ts', '**/testHelpers.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['node:*', 'fs', 'path', 'os', 'crypto', 'express', 'react', 'react-*'],
              message: 'The calculators must stay pure: no Node, DOM or framework imports.',
            },
            {
              group: ['@eee/*', '!@eee/circuit-engine'],
              message: 'The calculators may import only the circuit engine from the workspace.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['packages/lab-core/src/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['node:*', 'fs', 'path', 'os', 'crypto', 'express', 'react', 'react-*'],
              message: 'lab-core must stay pure: no Node, DOM or framework imports.',
            },
            {
              group: ['@eee/*'],
              message:
                'lab-core imports no other workspace package yet. It will import the circuit engine when the bench is compiled to a netlist (Phase 5).',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['packages/content/src/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['node:*', 'fs', 'path', 'os', 'crypto', 'express', 'react', 'react-*'],
              message: 'The content package must stay pure: no Node, DOM or framework imports.',
            },
            {
              group: ['@eee/*', '!@eee/circuit-engine', '!@eee/calculators'],
              message:
                'The content package may import only the circuit engine and the calculators.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['@eee/api', '@eee/api/*'], message: 'The web app must not import the API.' },
          ],
        },
      ],
    },
  },
);
