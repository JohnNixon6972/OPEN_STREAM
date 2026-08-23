import { RATE_LIMITS } from '@gameroom/config';
import { registerSchema } from '@/lib/schemas';
import { parseBody, publicRoute } from '@/server/api/handler';
import { jsonCreated } from '@/server/api/responses';
import { ApiError } from '@/server/api/errors';
import { enforceRateLimit } from '@/server/rate-limit';
import { hashIp, getUserAgent } from '@/server/request';
import { createSession } from '@/server/auth/session';
import { setSessionCookie, ensureCsrfCookie } from '@/server/auth/cookies';
import { registerUser, toAccountDto } from '@/server/services/user-service';
import { recordAudit } from '@/server/audit';

export const POST = publicRoute(async ({ request, clientIp, user }) => {
  if (user) throw ApiError.conflict('You are already signed in.');

  await enforceRateLimit(RATE_LIMITS.register, clientIp);

  const input = await parseBody(request, registerSchema);
  const created = await registerUser(input);

  // Sign the new account straight in — a separate "now log in" step after registration
  // is pure friction and the credentials were just proven.
  const session = await createSession(created.id, {
    userAgent: getUserAgent(request),
    ipHash: hashIp(clientIp),
  });
  await setSessionCookie(session.token, session.expiresAt);
  await ensureCsrfCookie();

  await recordAudit({
    action: 'user.register',
    actorId: created.id,
    ipHash: hashIp(clientIp),
  });

  return jsonCreated(toAccountDto(created));
});
