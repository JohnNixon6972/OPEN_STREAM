import { NextResponse, type NextRequest } from 'next/server';
import { SESSION } from '@gameroom/config';
import { randomTokenWeb } from '@/lib/random';

/**
 * Edge proxy (formerly the `middleware` file convention, renamed in Next.js 16).
 *
 * Two jobs, and it is important to be precise about what this is NOT.
 *
 *  1. SEED THE CSRF COOKIE. The double-submit scheme needs a readable cookie to exist
 *     before the first POST — including the very first visit to /login, where no request
 *     handler has run yet. Middleware is the only place that can set it on a document
 *     request.
 *
 *  2. OPTIMISTIC AUTH REDIRECT. If there is no session cookie at all, send the visitor to
 *     /login instead of rendering a page that will immediately fail. This is a UX
 *     shortcut, NOT an authorisation check: middleware only looks at whether a cookie is
 *     PRESENT, never at whether it is valid (validating means a database query, which the
 *     Edge runtime cannot do). Every protected page and API route independently re-derives
 *     identity server-side via getCurrentUser(). A forged cookie gets past middleware and
 *     is then rejected properly one layer down.
 */

const PROTECTED_PREFIXES = ['/dashboard', '/room', '/settings'];
const AUTH_PAGES = ['/login', '/register'];

export default function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const hasSession = Boolean(request.cookies.get(SESSION.cookieName)?.value);

  let response: NextResponse | null = null;

  if (!hasSession && PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    // Preserve where they were going so login can send them back.
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    response = NextResponse.redirect(url);
  } else if (hasSession && AUTH_PAGES.includes(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = '/dashboard';
    url.search = '';
    response = NextResponse.redirect(url);
  }

  response ??= NextResponse.next();

  if (!request.cookies.get(SESSION.csrfCookieName)?.value) {
    response.cookies.set(SESSION.csrfCookieName, randomTokenWeb(40), {
      httpOnly: false,
      sameSite: 'lax',
      secure: request.nextUrl.protocol === 'https:',
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
    });
  }

  return response;
}

export const config = {
  // Skip static assets and image optimisation — running this on them would add latency
  // to every byte the browser fetches.
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
