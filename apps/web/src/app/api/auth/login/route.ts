import { RATE_LIMITS } from '@gameroom/config';
import { loginSchema } from '@/lib/schemas';
import { parseBody, publicRoute } from '@/server/api/handler';
import { jsonOk } from '@/server/api/responses';
import { ApiError } from '@/server/api/errors';
import { enforceRateLimit, resetRateLimit } from '@/server/rate-limit';
import { hashIp, getUserAgent } from '@/server/request';
import { createSession } from '@/server/auth/session';
import { setSessionCookie, ensureCsrfCookie } from '@/server/auth/cookies';
import { authenticate, toAccountDto } from '@/server/services/user-service';
import { recordAudit } from '@/server/audit';

export const POST = publicRoute(async ({ request, clientIp }) => {
  const input = await parseBody(request, loginSchema);

  // Two independent budgets. The per-IP one stops a single host spraying many accounts;
  // the per-account one stops a distributed attack grinding one account. Neither alone
  // covers both cases.
  await enforceRateLimit(RATE_LIMITS.login, clientIp);
  await enforceRateLimit(RATE_LIMITS.loginAccount, input.email);

  const user = await authenticate(input.email, input.password);

  if (!user) {
    await recordAudit({
      action: 'user.login_failed',
      ipHash: hashIp(clientIp),
      // The email is recorded so repeated failures against one account are visible in the
      // audit trail. The password, obviously, is not.
      metadata: { email: input.email },
    });
    // One message for both "no such user" and "wrong password" — see user-service.
    throw ApiError.unauthorized('Email or password is incorrect.');
  }

  // A user who mistyped their password a few times should not stay throttled once they
  // get it right.
  await resetRateLimit(RATE_LIMITS.loginAccount, input.email);

  const session = await createSession(user.id, {
    userAgent: getUserAgent(request),
    ipHash: hashIp(clientIp),
  });
  await setSessionCookie(session.token, session.expiresAt);
  await ensureCsrfCookie();

  await recordAudit({ action: 'user.login', actorId: user.id, ipHash: hashIp(clientIp) });

  return jsonOk(toAccountDto(user));
});
