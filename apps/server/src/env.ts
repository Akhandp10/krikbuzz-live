import { z } from 'zod';

const flag = z.enum(['true', 'false']).transform((v) => v === 'true');
// `KEY=` in a .env file arrives as an empty string; treat that as "not set".
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    LOG_LEVEL: z.enum(['silent', 'fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    DATABASE_POOL_MAX: z.coerce.number().int().min(2).max(100).default(10),
    MIGRATE_ON_START: flag.default(true),
    REDIS_URL: optional(z.url({ protocol: /^rediss?$/ })),
    JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
    ADMIN_EMAIL: optional(z.email()),
    ADMIN_PASSWORD: optional(z.string().min(8)),
    LLM_PRIMARY: z.enum(['gemini', 'groq', 'none']).default('gemini'),
    LLM_FALLBACK: z.enum(['gemini', 'groq', 'none']).default('groq'),
    GEMINI_API_KEY: optional(z.string().min(10)),
    GEMINI_MODEL: z.string().min(1).default('gemini-3.1-flash-lite'),
    GEMINI_FALLBACK_MODEL: optional(z.string().min(1)),
    GEMINI_RPM: z.coerce.number().int().min(1).default(10),
    GEMINI_RPD: z.coerce.number().int().min(1).default(400),
    GROQ_API_KEY: optional(z.string().min(10)),
    GROQ_MODEL: z.string().min(1).default('openai/gpt-oss-20b'),
    GROQ_RPM: z.coerce.number().int().min(1).default(8),
    GROQ_RPD: z.coerce.number().int().min(1).default(90),
    ASK_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(30),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(300),
    AUTH_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(1).default(300),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    BALL_INTERVAL_MS: z.coerce.number().int().min(10).default(2500),
    LEASE_TTL_MS: z.coerce.number().int().min(500).default(1800),
    LEASE_RENEW_MS: z.coerce.number().int().min(50).default(500),
  })
  .refine((e) => Boolean(e.ADMIN_EMAIL) === Boolean(e.ADMIN_PASSWORD), {
    message: 'ADMIN_EMAIL and ADMIN_PASSWORD must be set together',
    path: ['ADMIN_EMAIL'],
  })
  .refine((e) => e.LEASE_TTL_MS >= 3 * e.LEASE_RENEW_MS, {
    // One slow or failed renewal must not cost a healthy simulator its lease.
    message: 'must be at least three times LEASE_RENEW_MS',
    path: ['LEASE_TTL_MS'],
  });

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    // Names and reasons only. Never echo values: they may be secrets.
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment:\n${lines.join('\n')}`);
  }
  return parsed.data;
}
