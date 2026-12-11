// Per-case encryption: one random key per case, wrapped by the master key, bound to the case it belongs to.
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { newCaseKey, open, readMasterKey, seal, unwrapCaseKey, wrapCaseKey } from '../src/index.js';

const master = randomBytes(32);
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'offerproof-key-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test('text sealed for a case opens with that case key and reads back the same', () => {
  const key = newCaseKey();
  const sealed = seal(key, 'case-1', 'text', 'Dear Priya é');
  expect(Buffer.from(sealed).includes(Buffer.from('Priya'))).toBe(false);
  expect(open(key, 'case-1', 'text', sealed)).toBe('Dear Priya é');
});

test('sealing the same text twice gives different bytes', () => {
  const key = newCaseKey();
  expect(Buffer.from(seal(key, 'c', 'text', 'same')).equals(Buffer.from(seal(key, 'c', 'text', 'same')))).toBe(false);
});

test('a sealed text does not open for another case, another purpose, another key or after tampering', () => {
  const key = newCaseKey();
  const sealed = seal(key, 'case-1', 'text', 'secret');
  expect(() => open(key, 'case-2', 'text', sealed)).toThrow();
  expect(() => open(key, 'case-1', 'raw', sealed)).toThrow();
  expect(() => open(newCaseKey(), 'case-1', 'text', sealed)).toThrow();
  const tampered = Uint8Array.from(sealed);
  tampered[tampered.length - 1] = (tampered[tampered.length - 1] as number) ^ 1;
  expect(() => open(key, 'case-1', 'text', tampered)).toThrow();
  expect(() => open(key, 'case-1', 'text', sealed.slice(0, 10))).toThrow();
});

test('a case key is stored wrapped, and a wrapped key cannot be moved to another case', () => {
  const key = newCaseKey();
  const wrapped = wrapCaseKey(master, 'case-1', key);
  expect(Buffer.from(wrapped).includes(Buffer.from(key))).toBe(false);
  expect(Buffer.from(unwrapCaseKey(master, 'case-1', wrapped)).equals(Buffer.from(key))).toBe(true);
  expect(() => unwrapCaseKey(master, 'case-2', wrapped)).toThrow();
  expect(() => unwrapCaseKey(randomBytes(32), 'case-1', wrapped)).toThrow();
});

test('the master key is read from a private file of exactly 32 bytes', () => {
  const file = path.join(dir, 'master.key');
  writeFileSync(file, master.toString('base64') + '\n', { mode: 0o600 });
  expect(Buffer.from(readMasterKey(file)).equals(master)).toBe(true);
  chmodSync(file, 0o644);
  expect(() => readMasterKey(file)).toThrow(/0600/);
  chmodSync(file, 0o600);
  writeFileSync(file, 'short');
  expect(() => readMasterKey(file)).toThrow(/32 bytes/);
  expect(() => readMasterKey(path.join(dir, 'missing.key'))).toThrow(/cannot be read/);
});

test('an error about the key file never contains the key', () => {
  const file = path.join(dir, 'master.key');
  const almost = randomBytes(31).toString('base64');
  writeFileSync(file, almost, { mode: 0o600 });
  expect(() => readMasterKey(file)).toThrow();
  try {
    readMasterKey(file);
  } catch (error) {
    expect(String(error)).not.toContain(almost);
  }
});

test('a purpose and a case id cannot be read as another pair', () => {
  const key = newCaseKey();
  const sealed = seal(key, 'c', 'a:b', 'x');
  expect(() => open(key, 'b:c', 'a', sealed)).toThrow();
});

test('the key file must be exactly base64 or hex: nothing lenient', () => {
  const file = path.join(dir, 'master.key');
  for (const content of [
    master.toString('base64url'),
    master.toString('base64') + '!!',
    ' ' + master.toString('hex').slice(2),
  ]) {
    writeFileSync(file, content, { mode: 0o600 });
    if (content === master.toString('base64url') && !/[-_]/.test(content)) continue;
    expect(() => readMasterKey(file), content.length.toString()).toThrow(/32 bytes/);
  }
  writeFileSync(file, master.toString('hex'), { mode: 0o600 });
  expect(Buffer.from(readMasterKey(file)).equals(master)).toBe(true);
});
