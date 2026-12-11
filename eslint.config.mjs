import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Only apps/broker may spawn processes: it is the one place that runs the Kite Passport CLI.
const NO_PROCESS = [
  { name: 'child_process', message: 'Only apps/broker may spawn processes.' },
  { name: 'node:child_process', message: 'Only apps/broker may spawn processes.' },
];

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', 'coverage/**', 'docs/build-pack/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['apps/*/src/**/*.ts', 'packages/*/src/**/*.ts'],
    ignores: ['apps/broker/src/**'],
    rules: { 'no-restricted-imports': ['error', { paths: NO_PROCESS }] },
  },
);
