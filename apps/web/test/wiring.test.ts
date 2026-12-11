import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { PACKAGE_NAME } from '../src/index.js';

test('the package resolves and its manifest name matches its export', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { name: string };
  expect(manifest.name).toBe(PACKAGE_NAME);
});
