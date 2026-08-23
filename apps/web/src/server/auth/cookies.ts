import 'server-only';
import { cookies } from 'next/headers';
import { SESSION } from '@gameroom/config';
import { randomToken } from '@gameroom/database';
import { getEnv } from '../env';

/**
 * Cookie handling.
 *
 * Session cookie: httpOnly (JavaScript, and therefore any XSS, cannot read it), SameSite
 * =Lax (never sent on a cross-site POST, which alone defeats classic CSRF), Secure
 * whenever the app is served over HTTPS.
 *
 * CSRF cookie: deliberately NOT httpOnly — the client has to read it to echo it back in
 * a header. That is safe because it is not a credential: possessing it proves nothing
 * without the session cookie, and an attacker on another origin can neither read it nor
 * cause it to be sent.
 */

function secureCookies(): boolean {
  const env = getEnv();
  // Secure cookies over plain http are silently dropped by the browser, which would make
  // local development impossible. Key off the actual scheme rather than NODE_ENV.
  return env.NEXT_PUBLIC_APP_URL.startsWith('https://');
}

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const store = await cookies();
  store.set(SESSION.cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: secureCookies(),
    path: '/',
    expires: expiresAt,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(SESSION.cookieName, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: secureCookies(),
    path: '/',
    maxAge: 0,
  });
}

export async function readSessionCookie(): Promise<string | undefined> {
  const store = await cookies();
  return store.get(SESSION.cookieName)?.value;
}

/** Issue a fresh CSRF token, or return the existing one. */
export async function ensureCsrfCookie(): Promise<string> {
  const store = await cookies();
  const existing = store.get(SESSION.csrfCookieName)?.value;
  if (existing && existing.length >= 32) return existing;

  const token = randomToken(40);
  store.set(SESSION.csrfCookieName, token, {
    httpOnly: false,
    sameSite: 'lax',
    secure: secureCookies(),
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
  return token;
}

export async function readCsrfCookie(): Promise<string | undefined> {
  const store = await cookies();
  return store.get(SESSION.csrfCookieName)?.value;
}

export async function clearCsrfCookie(): Promise<void> {
  const store = await cookies();
  store.set(SESSION.csrfCookieName, '', {
    httpOnly: false,
    sameSite: 'lax',
    secure: secureCookies(),
    path: '/',
    maxAge: 0,
  });
}
