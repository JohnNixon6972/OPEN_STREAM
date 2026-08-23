import 'server-only';
import { z } from 'zod';

/**
 * Server environment.
 *
 * Validated lazily on first access rather than at module load, because `next build`
 * evaluates server modules in an environment that may legitimately not have runtime
 * secrets (e.g. building the Docker image before the stack is configured). Failing at
 * first *use* gives a precise, actionable error at the right moment instead of an opaque
 * build crash.
 *
 * Nothing exported from this file may be imported by a Client Component — the
 * `server-only` import above turns that mistake into a build error.
 */

/**
 * An optional variable that is present-but-blank.
 *
 * .env.example ships several optional keys as `KEY=` with no value, which is the
 * conventional way to document "this exists and you may want it". Without this
 * preprocessing an empty string is a PRESENT value that fails `min(1)`, so simply copying
 * .env.example — the very first thing the README tells you to do — would refuse to boot.
 * Blank means unset.
 */
const optionalString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().min(1).optional(),
);

/** `"true"` (case-insensitive) is true; everything else, including unset, is false. */
const booleanish = z
  .string()
  .optional()
  .transform((value) => value?.toLowerCase() === 'true');

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  /** Optional: the app degrades to an in-process store when Redis is absent. */
  REDIS_URL: optionalString,

  AUTH_SECRET: z
    .string()
    .min(
      32,
      'AUTH_SECRET must be at least 32 characters — generate with `openssl rand -base64 48`',
    ),

  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),

  /** Browser-facing LiveKit signalling URL, handed to clients by the token endpoint. */
  LIVEKIT_URL: z.string().min(1, 'LIVEKIT_URL is required'),
  /** Optional management-API URL when the server reaches LiveKit on a different network. */
  LIVEKIT_INTERNAL_URL: optionalString,
  LIVEKIT_API_KEY: z.string().min(1, 'LIVEKIT_API_KEY is required'),
  LIVEKIT_API_SECRET: z.string().min(16, 'LIVEKIT_API_SECRET must be at least 16 characters'),

  TURN_SERVER_URL: optionalString,
  TURN_USERNAME: optionalString,
  TURN_PASSWORD: optionalString,

  NEXT_PUBLIC_APP_URL: z.string().min(1).default('http://localhost:3000'),

  // 'silent' disables logging entirely — useful for tests and benchmarks.
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),
  LOG_PRETTY: booleanish,

  RATE_LIMIT_DISABLED: booleanish,
  TRUST_PROXY: booleanish,
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cached: ServerEnv | null = null;

export function getEnv(): ServerEnv {
  if (cached) return cached;

  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    // Deliberately verbose: a misconfigured environment is the single most common way
    // a self-hosted deployment fails, and the error must say exactly which key is wrong.
    throw new Error(
      `Invalid server environment. Copy .env.example to .env and fill in the values.\n${issues}`,
    );
  }

  const env = parsed.data;

  // A production deployment must never be able to switch abuse protection off, even by
  // accident, so the escape hatch is ignored rather than merely discouraged.
  if (env.NODE_ENV === 'production' && env.RATE_LIMIT_DISABLED) {
    console.warn('[env] RATE_LIMIT_DISABLED is ignored in production.');
    env.RATE_LIMIT_DISABLED = false;
  }

  cached = env;
  return env;
}

/** Reset the memoised environment. Test-only. */
export function resetEnvCache(): void {
  cached = null;
}

export function isProduction(): boolean {
  return getEnv().NODE_ENV === 'production';
}

/**
 * URL the *server* uses to reach LiveKit's management API.
 *
 * LiveKit's REST API speaks HTTP even though clients connect over WebSocket, so the
 * ws(s):// scheme has to be rewritten. Inside docker compose the app and the browser
 * reach LiveKit at different addresses, hence the optional override.
 */
export function getLiveKitApiUrl(): string {
  const env = getEnv();
  const raw = env.LIVEKIT_INTERNAL_URL ?? env.LIVEKIT_URL;
  return raw.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:');
}

/** URL handed to the browser so it can open the signalling WebSocket. */
export function getLiveKitClientUrl(): string {
  return getEnv().LIVEKIT_URL;
}

export function getAppUrl(): string {
  return getEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, '');
}
