import { expect, test } from 'vitest';
import type { Request, Response } from 'express';
import { errorHandler } from '../../src/http/errors.js';
import { createLogger } from '../../src/logger.js';

test('a missing asset stays a 404 instead of becoming a 400', () => {
  let status = 0;
  const res = { headersSent: false, status: (s: number) => ((status = s), res), json: () => res };
  errorHandler(createLogger({ LOG_LEVEL: 'silent' }))(Object.assign(new Error('gone'), { status: 404 }), {} as Request, res as unknown as Response, () => {});
  expect(status).toBe(404);
});
