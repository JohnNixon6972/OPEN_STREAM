import { publicRoute } from '@/server/api/handler';
import { jsonOk } from '@/server/api/responses';
import { ensureCsrfCookie } from '@/server/auth/cookies';

/** Who am I? Returns null rather than 401 so the client can branch without an error. */
export const GET = publicRoute(async ({ user }) => {
  // Also a convenient place to guarantee the CSRF cookie exists for clients that skipped
  // a document request (e.g. a hard refresh straight into a client-side route).
  await ensureCsrfCookie();
  return jsonOk({ user });
});
