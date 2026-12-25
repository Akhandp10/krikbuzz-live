import type { User } from '@krikbuzz/shared';
import type { Request, RequestHandler } from 'express';
import type { Db } from '../db/client.js';
import { ApiError } from '../http/errors.js';
import { findUser } from './service.js';
import type { Tokens } from './tokens.js';

const signedIn = new WeakMap<Request, User>();

/** The user a guard attached to this request. Throws if the route forgot the guard. */
export function currentUser(req: Request): User {
  const user = signedIn.get(req);
  if (!user) throw new Error('currentUser() used on a route without an auth guard');
  return user;
}

export interface Guards {
  requireUser: RequestHandler;
  requireAdmin: RequestHandler;
}

export function createGuards(db: Db, tokens: Tokens): Guards {
  const authenticate = async (req: Request): Promise<User> => {
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    const userId = token ? await tokens.verify(token) : null;
    // Loading the user on every request means role changes apply at once.
    const user = userId ? await findUser(db, userId) : null;
    if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Please log in first.');
    signedIn.set(req, user);
    return user;
  };
  return {
    requireUser: async (req, _res, next) => {
      await authenticate(req);
      next();
    },
    requireAdmin: async (req, _res, next) => {
      const user = await authenticate(req);
      if (user.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'Only an admin can do this.');
      next();
    },
  };
}
