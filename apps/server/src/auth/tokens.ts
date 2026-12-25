import { jwtVerify, SignJWT } from 'jose';

const ALGORITHM = 'HS256';

export interface Tokens {
  sign(userId: string): Promise<string>;
  /** Returns the user id, or null for anything invalid or expired. */
  verify(token: string): Promise<string | null>;
}

export function createTokens(secret: string): Tokens {
  const key = new TextEncoder().encode(secret);
  return {
    // The role is deliberately left out: it is always read from the database.
    sign: (userId) =>
      new SignJWT({})
        .setProtectedHeader({ alg: ALGORITHM })
        .setSubject(userId)
        .setIssuedAt()
        .setExpirationTime('24h')
        .sign(key),
    verify: async (token) => {
      try {
        // Pinning the algorithm blocks "alg: none" and algorithm-swap attacks.
        const { payload } = await jwtVerify(token, key, {
          algorithms: [ALGORITHM],
          requiredClaims: ['sub', 'exp'],
        });
        return payload.sub ?? null;
      } catch {
        return null;
      }
    },
  };
}
