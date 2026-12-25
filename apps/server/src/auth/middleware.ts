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
  /** For routes open to everyone: who is asking, if they are logged in. */
  optionalUser: (req: Request) => Promise<User | null>;
}

export function createGuards(db: Db, tokens: Tokens): Guards {
  const optionalUser = async (req: Request): Promise<User | null> => {
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    const userId = token ? await tokens.verify(token) : null;
    // Loading the user on every request means role changes apply at once.
    return userId ? findUser(db, userId) : null;
  };
  const authenticate = async (req: Request): Promise<User> => {
    const user = await optionalUser(req);
    if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Please log in first.');
    signedIn.set(req, user);
    return user;
  };
  return {
    optionalUser,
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
