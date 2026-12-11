import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Only apps/broker may spawn processes: it is the one place that runs the Kite Passport CLI.
const MESSAGE = 'Only apps/broker may spawn processes.';
const NO_PROCESS = [
  { name: 'child_process', message: MESSAGE },
  { name: 'node:child_process', message: MESSAGE },
];
const SPECIFIER = '/^(node:)?child_process$/';
// Static imports are covered by no-restricted-imports; these cover import(), require() and process.getBuiltinModule().
const NO_PROCESS_SYNTAX = [
  { selector: `ImportExpression[source.value=${SPECIFIER}]`, message: MESSAGE },
  { selector: `CallExpression[arguments.0.value=${SPECIFIER}]`, message: MESSAGE },
];

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', 'coverage/**', 'docs/build-pack/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['apps/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}', 'packages/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
    ignores: ['apps/broker/**'],
    rules: {
      'no-restricted-imports': ['error', { paths: NO_PROCESS }],
      'no-restricted-syntax': ['error', ...NO_PROCESS_SYNTAX],
    },
  },
);
