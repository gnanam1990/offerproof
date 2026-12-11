import { readFileSync, statSync } from 'node:fs';
import { inspect } from 'node:util';

/**
 * The SERV key. It is held in a private field, so printing, inspecting or serializing the holder never shows it.
 * The only way to the value is `reveal()`, which the client calls when it writes the authorization header.
 */
export class ServKey {
  readonly #value: string;
  constructor(value: string) {
    this.#value = value;
  }
  reveal(): string {
    return this.#value;
  }
  toString(): string {
    return '[SERV key]';
  }
  toJSON(): string {
    return '[SERV key]';
  }
  [inspect.custom](): string {
    return '[SERV key]';
  }
}

/**
 * Reads the key from a file only its owner can read. The file holds one key and nothing else.
 * Errors name the file, never its contents.
 */
export function readServKey(file: string): ServKey {
  let mode: number;
  let content: string;
  try {
    mode = statSync(file).mode;
    content = readFileSync(file, 'utf8').trim();
  } catch (cause) {
    throw new Error(`The key file ${file} cannot be read`, { cause });
  }
  if ((mode & 0o077) !== 0) throw new Error(`The key file ${file} must be mode 0600: readable by its owner only`);
  if (!/^[\x21-\x7e]{16,512}$/.test(content))
    throw new Error(`The key file ${file} must hold one key and nothing else`);
  return new ServKey(content);
}
