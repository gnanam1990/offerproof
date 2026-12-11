/** Document parsing, redaction and per-case encryption. */
export const PACKAGE_NAME = '@offerproof/intake';
export { IntakeError, type IntakeErrorCode } from './errors.js';
export { normalizeText } from './normalize.js';
export {
  MAX_FILE_BYTES,
  MAX_TEXT_CHARS,
  parseDocument,
  parseText,
  type DocumentFormat,
  type ParsedDocument,
} from './parse.js';
export { redact, type RedactionKind, type RedactionResult } from './redact.js';
export { newCaseKey, open, openRaw, readMasterKey, seal, sealRaw, unwrapCaseKey, wrapCaseKey } from './vault.js';
