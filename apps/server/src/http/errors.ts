import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { z } from 'zod';
import type { Logger } from '../logger.js';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

export const errorBody = (code: string, message: string) => ({ error: { code, message } });

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const issue = result.error.issues[0]!;
  const field = issue.path.join('.');
  throw new ApiError(400, 'INVALID_INPUT', field ? `${field}: ${issue.message}` : issue.message);
}

export const notFound: RequestHandler = () => {
  throw new ApiError(404, 'NOT_FOUND', 'No such endpoint.');
};

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err, _req, res, next) => {
    if (res.headersSent) {
      // Part of a streamed body is already out. Express closes the socket, so the
      // caller sees a broken response instead of a truncated one that looks complete.
      logger.error({ err }, 'response failed midway');
      return next(err);
    }
    if (err instanceof ApiError) {
      if (err.retryAfterSeconds) res.setHeader('Retry-After', err.retryAfterSeconds);
      return void res.status(err.status).json(errorBody(err.code, err.message));
    }
    // Body parser errors (bad JSON, too large) and malformed URLs carry a 4xx status.
    const status = (err as { status?: unknown } | null)?.status;
    if (status === 404) return void res.status(404).json(errorBody('NOT_FOUND', 'Not found.'));
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return void res.status(400).json(errorBody('INVALID_INPUT', 'The request could not be read.'));
    }
    logger.error({ err }, 'unhandled request error');
    res.status(500).json(errorBody('INTERNAL', 'Something went wrong.'));
  };
}
