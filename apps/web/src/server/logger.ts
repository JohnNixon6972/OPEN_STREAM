import 'server-only';
import { pino, type Logger } from 'pino';

/**
 * Structured logging.
 *
 * Output is newline-delimited JSON by default, which is what log shippers and `docker
 * compose logs` want. Set LOG_PRETTY=true for human-readable local output.
 *
 * This module reads process.env DIRECTLY rather than going through the validated env in
 * env.ts, and that is deliberate. Nearly every server module imports the logger at module
 * scope; routing it through getEnv() would make environment validation EAGER, so
 * `next build` — which evaluates server modules without runtime secrets — would fail
 * before it ever collected a page. Logging also has a safe default for every setting,
 * so there is nothing here worth failing a boot over.
 *
 * The redaction list is the security-critical part of this file. It is applied by pino
 * itself, so even a careless `logger.info({ user })` cannot leak a password hash or a
 * session token. Anything secret MUST be listed here — see the audit note in
 * docs/ARCHITECTURE.md.
 */

const REDACTED_PATHS = [
  'password',
  '*.password',
  'passwordHash',
  '*.passwordHash',
  'token',
  '*.token',
  'tokenHash',
  '*.tokenHash',
  'accessToken',
  '*.accessToken',
  'secret',
  '*.secret',
  'apiSecret',
  '*.apiSecret',
  'authorization',
  'req.headers.authorization',
  'req.headers.cookie',
  'headers.cookie',
  'cookie',
  '*.cookie',
  'inviteCode',
  '*.inviteCode',
];

const globalForLogger = globalThis as unknown as { __gameroomLogger?: Logger };

// 'silent' is pino's own level for disabling output entirely; tests rely on it.
const VALID_LEVELS = new Set(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']);

function resolveLevel(): string {
  const raw = process.env.LOG_LEVEL?.toLowerCase();
  return raw && VALID_LEVELS.has(raw) ? raw : 'info';
}

function createLogger(): Logger {
  const pretty = process.env.LOG_PRETTY?.toLowerCase() === 'true';

  return pino({
    level: resolveLevel(),
    redact: { paths: REDACTED_PATHS, censor: '[redacted]' },
    base: { service: 'gameroom' },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label) => ({ level: label }),
    },
    ...(pretty
      ? {
          transport: {
            target: 'pino-pretty',
            options: {
              colorize: true,
              translateTime: 'HH:MM:ss.l',
              ignore: 'pid,hostname,service',
            },
          },
        }
      : {}),
  });
}

export function getLogger(): Logger {
  if (!globalForLogger.__gameroomLogger) {
    globalForLogger.__gameroomLogger = createLogger();
  }
  return globalForLogger.__gameroomLogger;
}

/** Child logger tagged with a subsystem name, e.g. `log('livekit')`. */
export function log(subsystem: string): Logger {
  return getLogger().child({ subsystem });
}
