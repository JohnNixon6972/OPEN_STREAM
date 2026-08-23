import 'server-only';
import { SESSION } from '@gameroom/config';
import { getAppUrl } from '../env';
import { ApiError } from '../api/errors';
import { safeEqual } from './password';
import { readCsrfCookie } from './cookies';

/**
 * CSRF protection — two independent checks, both of which must pass on any state-changing
 * request. Defence in depth is warranted because each check has a known blind spot:
 *
 *  1. ORIGIN CHECK. Compares the Origin (or Referer) header against our own origin.
 *     Browsers set Origin on every cross-origin request and scripts cannot forge it.
 *     Blind spot: some legitimate clients omit it entirely (older browsers, direct
 *     non-browser calls), so a missing Origin cannot be treated as fatal on its own.
 *
 *  2. DOUBLE-SUBMIT TOKEN. A random value is stored in a readable cookie and must be
 *     echoed in the x-csrf-token header. An attacker on evil.com can cause the cookie to
 *     be *sent* but cannot *read* it, so they cannot populate the header.
 *     Blind spot: a subdomain takeover could set the cookie — hence check 1.
 *
 * Together with SameSite=Lax on the session cookie this is three overlapping mitigations.
 */

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function isStateChangingMethod(method: string): boolean {
  return !SAFE_METHODS.has(method.toUpperCase());
}

function originMatches(request: Request): boolean | null {
  const expected = new URL(getAppUrl()).origin;

  const origin = request.headers.get('origin');
  if (origin) {
    try {
      return new URL(origin).origin === expected;
    } catch {
      return false;
    }
  }

  const referer = request.headers.get('referer');
  if (referer) {
    try {
      return new URL(referer).origin === expected;
    } catch {
      return false;
    }
  }

  // Neither header present — inconclusive, defer to the token check.
  return null;
}

/**
 * Throws ApiError('forbidden') when the request fails CSRF validation.
 * Safe methods pass unconditionally.
 */
export async function assertCsrf(request: Request): Promise<void> {
  if (!isStateChangingMethod(request.method)) return;

  const origin = originMatches(request);
  if (origin === false) {
    throw ApiError.forbidden('Request blocked: it did not come from this site.', {
      logContext: { reason: 'origin_mismatch', origin: request.headers.get('origin') },
    });
  }

  const cookieToken = await readCsrfCookie();
  const headerToken = request.headers.get(SESSION.csrfHeaderName);

  if (!cookieToken || !headerToken || !safeEqual(cookieToken, headerToken)) {
    throw ApiError.forbidden('Your session expired. Refresh the page and try again.', {
      logContext: {
        reason: 'csrf_token_mismatch',
        hasCookie: Boolean(cookieToken),
        hasHeader: Boolean(headerToken),
      },
    });
  }
}
