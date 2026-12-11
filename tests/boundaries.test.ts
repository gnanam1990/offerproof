import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (name === 'node_modules' || name === 'dist') return [];
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|mts|mjs)$/.test(name) ? [full] : [];
  });
}

test('no source outside apps/broker imports child_process', () => {
  const offenders = ['apps', 'packages']
    .flatMap((top) => readdirSync(path.join(root, top)).map((name) => path.join(root, top, name)))
    .filter((dir) => dir !== path.join(root, 'apps', 'broker'))
    .flatMap((dir) => sourceFiles(path.join(dir, 'src')))
    .filter((file) => /from\s+['"](node:)?child_process['"]/.test(readFileSync(file, 'utf8')))
    .map((file) => path.relative(root, file));
  expect(offenders).toEqual([]);
});
