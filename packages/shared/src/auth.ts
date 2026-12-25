import { z } from 'zod';

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());

// Unknown keys (such as "role") are stripped, so a client can never choose its own role.
export const SignupInput = z.object({
  email,
  password: z.string().min(8, 'must be at least 8 characters').max(200),
  name: z.string().trim().min(1).max(50),
});

// No length rule here: a short password is simply a wrong password.
export const LoginInput = z.object({ email, password: z.string().min(1).max(200) });

export const User = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  role: z.enum(['fan', 'admin']),
});
export type User = z.infer<typeof User>;

export const AuthResponse = z.object({ token: z.string(), user: User });
export type AuthResponse = z.infer<typeof AuthResponse>;
