import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const SOURCE_FILE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
// The bare module name as a string literal: catches import, import(), require() and getBuiltinModule() alike.
const SPAWN_MODULE = /['"`](node:)?child_process['"`]/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (name === 'node_modules' || name === 'dist') return [];
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return SOURCE_FILE.test(name) ? [full] : [];
  });
}

/** Every workspace package directory except the broker. Stray files such as .DS_Store are skipped. */
function guardedPackages(): string[] {
  return ['apps', 'packages']
    .map((top) => path.join(root, top))
    .filter((top) => existsSync(top))
    .flatMap((top) => readdirSync(top).map((name) => path.join(top, name)))
    .filter((dir) => statSync(dir).isDirectory() && dir !== path.join(root, 'apps', 'broker'));
}

test('nothing outside apps/broker names the child_process module', () => {
  const offenders = guardedPackages()
    .flatMap(sourceFiles)
    .filter((file) => SPAWN_MODULE.test(readFileSync(file, 'utf8')))
    .map((file) => path.relative(root, file));
  expect(offenders).toEqual([]);
});

test('the guard covers every package that exists', () => {
  expect(guardedPackages().length).toBeGreaterThanOrEqual(9);
});
