import { randomUUID } from 'node:crypto';
import multipart from '@fastify/multipart';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CASE_KINDS, type CaseKind } from '@offerproof/core';
import { createRepositories, inTransaction, type Database } from '@offerproof/db';
import {
  IntakeError,
  MAX_FILE_BYTES,
  newCaseKey,
  parseDocument,
  parseText,
  redact,
  seal,
  sealRaw,
  wrapCaseKey,
  type IntakeErrorCode,
  type ParsedDocument,
} from '@offerproof/intake';

export interface AppOptions {
  db: Database;
  /** Wraps the per-case keys. Read it with `readMasterKey`; it never goes into the database. */
  masterKey: Uint8Array;
  /** Who is calling, or null. There is no sign-in yet, so the caller of `buildApp` decides. */
  authenticate: (request: FastifyRequest) => string | null;
  defaultCapCents?: number;
  maxCapCents?: number;
  now?: () => string;
  newId?: () => string;
}

/** An answer the client caused. The message is safe to show and never quotes the document. */
class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const INTAKE_STATUS: Record<IntakeErrorCode, number> = {
  FILE_TOO_LARGE: 413,
  UNSUPPORTED_TYPE: 415,
  TYPE_MISMATCH: 415,
  UNREADABLE: 422,
  EMPTY: 422,
  TEXT_TOO_LONG: 422,
};

const kind = z.enum(CASE_KINDS);
/** JSON carries real numbers; nothing is coerced, so null or "" is an error and not a cap of zero. */
const jsonBody = z.object({ kind, cap_cents: z.number().int().min(0).optional(), text: z.string() }).strict();
/** Form fields are strings. */
const formFields = z
  .object({
    kind,
    cap_cents: z
      .string()
      .regex(/^\d{1,9}$/)
      .transform(Number)
      .optional(),
    keep_raw: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
  })
  .strict();

interface Upload {
  kind: CaseKind;
  capCents: number | undefined;
  keepRaw: boolean;
  parsed: ParsedDocument;
  raw: Uint8Array | null;
}

function checked<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const where = result.error.issues[0]?.path.join('.') || 'body';
  throw new ApiError(400, 'BAD_REQUEST', `The field "${where}" is missing or not valid.`);
}

async function readUpload(request: FastifyRequest): Promise<Upload> {
  if (request.isMultipart()) {
    const values: Record<string, string> = Object.create(null) as Record<string, string>;
    let file: { filename: string; bytes: Uint8Array } | undefined;
    try {
      for await (const part of request.parts()) {
        if (part.type === 'file') {
          if (part.fieldname !== 'file' || file)
            throw new ApiError(400, 'BAD_REQUEST', 'Send one file, in the field "file".');
          // Some clients send a file part without a name; it is then refused as an unsupported type.
          file = { filename: part.filename ?? '', bytes: new Uint8Array(await part.toBuffer()) };
        } else if (typeof part.value === 'string') {
          if (Object.hasOwn(values, part.fieldname)) throw new ApiError(400, 'BAD_REQUEST', 'A field was sent twice.');
          values[part.fieldname] = part.value;
        } else {
          // A field sent as JSON or with a body that is not text. It is not read as if it were absent.
          throw new ApiError(400, 'BAD_REQUEST', 'A form field was not plain text.');
        }
      }
    } catch (error) {
      if (error instanceof ApiError) throw error;
      const code = (error as { code?: string }).code ?? '';
      if (code === 'FST_REQ_FILE_TOO_LARGE')
        throw new ApiError(413, 'FILE_TOO_LARGE', `The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
      throw new ApiError(400, 'BAD_REQUEST', 'The upload could not be read.');
    }
    const input = checked(formFields, { ...values });
    if (!file) throw new ApiError(400, 'BAD_REQUEST', 'Send one file, in the field "file".');
    const parsed = await parseDocument(file);
    return { kind: input.kind, capCents: input.cap_cents, keepRaw: input.keep_raw ?? false, parsed, raw: file.bytes };
  }
  const input = checked(jsonBody, request.body);
  // Pasted text has no original file to keep.
  return { kind: input.kind, capCents: input.cap_cents, keepRaw: false, parsed: parseText(input.text), raw: null };
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const { db, masterKey } = options;
  const repo = createRepositories(db);
  const now = options.now ?? (() => new Date().toISOString());
  const newId = options.newId ?? randomUUID;
  const defaultCap = options.defaultCapCents ?? 50;
  const maxCap = options.maxCapCents ?? 300;

  // No request logging: bodies are documents about people.
  const app = Fastify({ logger: false, bodyLimit: 1024 * 1024 });
  // Only JSON and multipart forms are read; Fastify would otherwise accept text/plain as a string.
  app.removeContentTypeParser('text/plain');
  await app.register(multipart, { limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 5, parts: 6 } });

  app.setErrorHandler((error: unknown, _request, reply: FastifyReply) => {
    if (error instanceof ApiError)
      return reply.status(error.status).send({ error: { code: error.code, message: error.message } });
    if (error instanceof IntakeError)
      return reply.status(INTAKE_STATUS[error.code]).send({ error: { code: error.code, message: error.message } });
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 413)
      return reply.status(413).send({ error: { code: 'FILE_TOO_LARGE', message: 'The request is too large.' } });
    if (status === 415)
      return reply.status(415).send({ error: { code: 'UNSUPPORTED_TYPE', message: 'Send JSON or a multipart form.' } });
    if (status !== undefined && status >= 400 && status < 500)
      return reply.status(status).send({ error: { code: 'BAD_REQUEST', message: 'The request could not be read.' } });
    // Anything else is ours. Its message may quote input, so it is not sent.
    return reply.status(500).send({ error: { code: 'INTERNAL', message: 'Something went wrong on our side.' } });
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'There is nothing at this address.' } }),
  );

  /** Creates a DRAFT case from pasted text (JSON) or one uploaded file (multipart form). */
  app.post('/v1/cases', async (request, reply) => {
    const ownerId = options.authenticate(request);
    if (!ownerId) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to check a document.');

    const upload = await readUpload(request);
    const capCents = upload.capCents ?? defaultCap;
    if (capCents > maxCap) throw new ApiError(422, 'CAP_TOO_HIGH', `The most one check may spend is ${maxCap} cents.`);

    // Redaction happens here, before the text is stored and before any later step can send it anywhere.
    const { text, redactions } = redact(upload.parsed.text);
    const id = newId();
    const createdAt = now();
    const caseKey = newCaseKey();
    inTransaction(db, () => {
      repo.cases.insert({ id, kind: upload.kind, ownerId, capCents, createdAt });
      repo.documents.insert({
        caseId: id,
        wrappedKey: wrapCaseKey(masterKey, id, caseKey),
        format: upload.parsed.format,
        textSealed: seal(caseKey, id, 'text', text),
        textChars: text.length,
        redactions,
        rawSealed: upload.keepRaw && upload.raw ? sealRaw(caseKey, id, 'raw', upload.raw) : null,
        createdAt,
      });
    });

    return reply.status(201).send({
      id,
      kind: upload.kind,
      state: 'DRAFT',
      cap_cents: capCents,
      created_at: createdAt,
      document: {
        format: upload.parsed.format,
        chars: text.length,
        redactions,
        original_kept: upload.keepRaw && upload.raw !== null,
      },
    });
  });

  return app;
}
