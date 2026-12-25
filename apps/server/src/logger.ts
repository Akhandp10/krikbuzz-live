import { pino, stdSerializers, type Logger } from 'pino';
import type { Env } from './env.js';

export type { Logger };

/**
 * A failed query carries its parameters, in a field and inside its message: emails,
 * password hashes, chat texts. Log what failed and why, never with which values.
 */
export function safeError(err: unknown): unknown {
  if (!(err instanceof Error)) return err;
  if ('query' in err) {
    const { code, message } = (err.cause ?? {}) as { code?: string; message?: string };
    return { type: 'DatabaseError', message: message ?? 'query failed', code, query: String(err.query).slice(0, 300) };
  }
  return stdSerializers.err(err);
}

export function createLogger(env: Pick<Env, 'LOG_LEVEL'>): Logger {
  return pino({
    level: env.LOG_LEVEL,
    serializers: { err: safeError },
    redact: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.token'],
  });
}
