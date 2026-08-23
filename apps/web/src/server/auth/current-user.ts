import 'server-only';
import { cache } from 'react';
import { ApiError } from '../api/errors';
import { readSessionCookie } from './cookies';
import { validateSession, type SessionUser } from './session';

/**
 * Current-user resolution.
 *
 * Wrapped in React's `cache()` so a single server render that asks for the user in the
 * layout, the page and three components performs ONE database query rather than five.
 * The cache is per-request, so there is no cross-request leakage.
 *
 * This is the ONLY place the app decides who someone is. Middleware makes an optimistic
 * redirect based on cookie presence for UX, but never on authorisation — every protected
 * page and route re-derives identity here, server-side.
 */

export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const token = await readSessionCookie();
  return validateSession(token);
});

/** Same as getCurrentUser but throws a 401 instead of returning null. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw ApiError.unauthorized();
  return user;
}

export type { SessionUser };
