/**
 * Rate-limit policy.
 *
 * Every limit is expressed as "N events per window, keyed by X". Two keying strategies
 * are used and the distinction matters:
 *
 *   'ip'   — for unauthenticated endpoints (login, register). Stops credential stuffing
 *            and signup floods. Can be shared by users behind one NAT, so limits are
 *            generous enough not to punish a household.
 *   'user' — for authenticated endpoints. Precise, and cannot be evaded by rotating IPs.
 *
 * Login uses BOTH: a per-IP budget and a stricter per-account budget, because those
 * defend against different attacks (spraying many accounts vs. brute-forcing one).
 */

export type RateLimitKeyKind = 'ip' | 'user' | 'account';

export interface RateLimitPolicy {
  readonly id: string;
  readonly keyKind: RateLimitKeyKind;
  readonly limit: number;
  readonly windowSeconds: number;
  /** Human-readable message surfaced to the client on 429. */
  readonly message: string;
}

export const RATE_LIMITS = {
  login: {
    id: 'login',
    keyKind: 'ip',
    limit: 20,
    windowSeconds: 15 * 60,
    message: 'Too many sign-in attempts. Wait a few minutes and try again.',
  },
  loginAccount: {
    id: 'login:account',
    keyKind: 'account',
    limit: 8,
    windowSeconds: 15 * 60,
    message: 'Too many sign-in attempts for this account. Wait a few minutes and try again.',
  },
  register: {
    id: 'register',
    keyKind: 'ip',
    limit: 5,
    windowSeconds: 60 * 60,
    message: 'Too many accounts created from this network. Try again later.',
  },
  roomCreate: {
    id: 'room:create',
    keyKind: 'user',
    limit: 15,
    windowSeconds: 60 * 60,
    message: 'You are creating rooms too quickly. Try again in a little while.',
  },
  inviteCreate: {
    id: 'invite:create',
    keyKind: 'user',
    limit: 30,
    windowSeconds: 60 * 60,
    message: 'You have generated a lot of invites recently. Try again in a little while.',
  },
  inviteRedeem: {
    id: 'invite:redeem',
    keyKind: 'ip',
    limit: 40,
    windowSeconds: 60 * 60,
    message: 'Too many invite attempts from this network. Try again later.',
  },
  livekitToken: {
    id: 'livekit:token',
    keyKind: 'user',
    limit: 60,
    windowSeconds: 5 * 60,
    message: 'Too many connection attempts. Wait a moment before rejoining.',
  },
  /** Blanket backstop for every other authenticated API call. */
  apiGeneral: {
    id: 'api:general',
    keyKind: 'user',
    limit: 600,
    windowSeconds: 60,
    message: 'Slow down — too many requests.',
  },
  /**
   * Blanket backstop for unauthenticated API calls.
   *
   * Deliberately generous, because of an important limitation: Next.js route handlers do
   * not expose the client's socket address, so without TRUST_PROXY every anonymous caller
   * lands in ONE shared bucket and a limit tight enough to stop an attacker would also
   * lock out a busy evening of legitimate signups. Set TRUST_PROXY=true behind a reverse
   * proxy you control (see infra/caddy/Caddyfile) to get genuine per-IP limits — that is
   * the supported production configuration, and docs/DEPLOYMENT.md says so.
   */
  apiAnonymous: {
    id: 'api:anonymous',
    keyKind: 'ip',
    limit: 600,
    windowSeconds: 60,
    message: 'Slow down — too many requests.',
  },
} as const satisfies Record<string, RateLimitPolicy>;

export type RateLimitName = keyof typeof RATE_LIMITS;
