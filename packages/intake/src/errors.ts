export type IntakeErrorCode =
  'FILE_TOO_LARGE' | 'UNSUPPORTED_TYPE' | 'TYPE_MISMATCH' | 'UNREADABLE' | 'EMPTY' | 'TEXT_TOO_LONG';

/** A document that cannot be accepted. The message is written for the person who uploaded it. */
export class IntakeError extends Error {
  constructor(
    readonly code: IntakeErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'IntakeError';
  }
}
