import { hash, verify } from '@node-rs/argon2';
import type { LoginInput, SignupInput, User } from '@krikbuzz/shared';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import type { Db } from '../db/client.js';
import { users } from '../db/schema.js';
import { rightOfWay } from '../right-of-way.js';
import { Semaphore } from '../semaphore.js';
import { ApiError } from '../http/errors.js';

// OWASP minimum for argon2id, which is also this library's default algorithm.
const ARGON = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

/**
 * One hash at a time. Hashing is slow on purpose, and on a small server many at
 * once (a class of students signing up) would take the CPU away from the live feed.
 */
const oneAtATime = new Semaphore(1);

export const hashPassword = (password: string) => oneAtATime.run(() => rightOfWay.run('hash', () => hash(password, ARGON)));
const verifyPassword = (stored: string, password: string) => 
  oneAtATime.run(() => rightOfWay.run('hash', () => verify(stored, password)));

// Checked when the email is unknown, so response time does not reveal which emails exist.
const dummyHash = hashPassword('no-such-user');

const publicUser = { id: users.id, email: users.email, name: users.name, role: users.role };

export async function signup(db: Db, input: z.output<typeof SignupInput>): Promise<User> {
  const passwordHash = await hashPassword(input.password);
  // The unique constraint decides, so two simultaneous signups cannot both win.
  const [user] = await db
    .insert(users)
    .values({ email: input.email, name: input.name, passwordHash, role: 'fan' })
    .onConflictDoNothing({ target: users.email })
    .returning(publicUser);
  if (!user) throw new ApiError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
  return user;
}

export async function login(db: Db, input: z.output<typeof LoginInput>): Promise<User> {
  const [row] = await db.select().from(users).where(eq(users.email, input.email));
  const ok = await verifyPassword(row?.passwordHash ?? (await dummyHash), input.password);
  if (!row || !ok) throw new ApiError(401, 'BAD_CREDENTIALS', 'Email or password is incorrect.');
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

export async function findUser(db: Db, id: string): Promise<User | null> {
  const [user] = await db.select(publicUser).from(users).where(eq(users.id, id));
  return user ?? null;
}

/** Creates the admin, or promotes the existing account and sets its password. */
export async function upsertAdmin(db: Db, email: string, password: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  const [existing] = await db.select().from(users).where(eq(users.email, normalized));
  // Skip the slow hash (and a pointless write) on every boot when nothing changed.
  if (existing?.role === 'admin' && (await verifyPassword(existing.passwordHash, password))) return;
  const passwordHash = await hashPassword(password);
  await db
    .insert(users)
    .values({ email: normalized, name: 'Admin', passwordHash, role: 'admin' })
    .onConflictDoUpdate({ target: users.email, set: { passwordHash, role: 'admin' } });
}
