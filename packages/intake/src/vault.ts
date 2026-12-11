import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';

/**
 * Per-case encryption. Each case has its own random key; the key is stored wrapped by the master key; what is
 * sealed is bound to its case and its purpose, so a ciphertext or a wrapped key copied to another case does not
 * open. Deleting the wrapped key makes everything sealed for that case unreadable.
 *
 * Format: 12-byte nonce, ciphertext, 16-byte tag (AES-256-GCM).
 */
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

/** Bound into every seal. The purpose carries its length, so no purpose and case id can be read as another pair. */
const context = (caseId: string, purpose: string): Buffer =>
  Buffer.from(`offerproof:v1:${purpose.length}:${purpose}:${caseId}`, 'utf8');

function sealBytes(key: Uint8Array, caseId: string, purpose: string, plain: Uint8Array): Uint8Array {
  if (key.length !== KEY_BYTES) throw new Error('An encryption key is 32 bytes');
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(context(caseId, purpose));
  return Buffer.concat([nonce, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

function openBytes(key: Uint8Array, caseId: string, purpose: string, sealed: Uint8Array): Uint8Array {
  if (key.length !== KEY_BYTES) throw new Error('An encryption key is 32 bytes');
  if (sealed.length < NONCE_BYTES + TAG_BYTES) throw new Error('This is not sealed data');
  const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, NONCE_BYTES), { authTagLength: TAG_BYTES });
  decipher.setAAD(context(caseId, purpose));
  decipher.setAuthTag(sealed.subarray(sealed.length - TAG_BYTES));
  try {
    return Buffer.concat([decipher.update(sealed.subarray(NONCE_BYTES, sealed.length - TAG_BYTES)), decipher.final()]);
  } catch {
    throw new Error('Sealed data could not be opened: wrong key, wrong case, or it was changed');
  }
}

export const newCaseKey = (): Uint8Array => randomBytes(KEY_BYTES);

export const seal = (key: Uint8Array, caseId: string, purpose: string, text: string): Uint8Array =>
  sealBytes(key, caseId, purpose, Buffer.from(text, 'utf8'));
export const open = (key: Uint8Array, caseId: string, purpose: string, sealed: Uint8Array): string =>
  Buffer.from(openBytes(key, caseId, purpose, sealed)).toString('utf8');

export const sealRaw = (key: Uint8Array, caseId: string, purpose: string, bytes: Uint8Array): Uint8Array =>
  sealBytes(key, caseId, purpose, bytes);
export const openRaw = (key: Uint8Array, caseId: string, purpose: string, sealed: Uint8Array): Uint8Array =>
  openBytes(key, caseId, purpose, sealed);

export const wrapCaseKey = (master: Uint8Array, caseId: string, caseKey: Uint8Array): Uint8Array =>
  sealBytes(master, caseId, 'case-key', caseKey);
export const unwrapCaseKey = (master: Uint8Array, caseId: string, wrapped: Uint8Array): Uint8Array =>
  openBytes(master, caseId, 'case-key', wrapped);

/**
 * Reads the master key from a file only its owner can read: 32 bytes, written as base64 or hex.
 * Errors name the file, never its contents.
 */
export function readMasterKey(file: string): Uint8Array {
  let mode: number;
  let content: string;
  try {
    mode = statSync(file).mode;
    content = readFileSync(file, 'utf8').trim();
  } catch (cause) {
    throw new Error(`The key file ${file} cannot be read`, { cause });
  }
  if ((mode & 0o077) !== 0) throw new Error(`The key file ${file} must be mode 0600: readable by its owner only`);
  const key = /^[0-9a-fA-F]{64}$/.test(content)
    ? Buffer.from(content, 'hex')
    : /^[A-Za-z0-9+/]{43}=$/.test(content)
      ? Buffer.from(content, 'base64')
      : Buffer.alloc(0);
  if (key.length !== KEY_BYTES) throw new Error(`The key file ${file} must hold exactly 32 bytes, as base64 or hex`);
  return key;
}
