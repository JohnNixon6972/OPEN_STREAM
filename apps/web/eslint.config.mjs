import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypeScript from 'eslint-config-next/typescript';

/**
 * ESLint flat config.
 *
 * `eslint-config-next` v16 ships native flat-config arrays, so they are spread directly.
 * The FlatCompat bridge that older Next projects use is not just unnecessary here — it
 * crashes on this config's plugin graph.
 */
const config = [
  {
    ignores: ['.next/**', 'node_modules/**', 'next-env.d.ts', 'coverage/**'],
  },

  ...nextCoreWebVitals,
  ...nextTypeScript,

  {
    rules: {
      // The brief forbids `any`. An error, not a warning, so it fails independently of
      // --max-warnings.
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      // Structured logging goes through pino; stray console output in server code is a bug.
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },

  {
    files: ['tests/**/*.ts', 'tests/**/*.tsx', 'vitest.config.mts'],
    rules: { 'no-console': 'off' },
  },
];

export default config;
