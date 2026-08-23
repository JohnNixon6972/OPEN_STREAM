import { publicRoute } from '@/server/api/handler';
import { jsonOk } from '@/server/api/responses';
import { readSessionCookie, clearSessionCookie } from '@/server/auth/cookies';
import { revokeSession } from '@/server/auth/session';
import { hashIp } from '@/server/request';
import { recordAudit } from '@/server/audit';

export const POST = publicRoute(async ({ user, clientIp }) => {
  const token = await readSessionCookie();

  // Revoke server-side FIRST. Clearing the cookie alone would leave a working token in
  // the wild if it had already been copied.
  await revokeSession(token);
  await clearSessionCookie();

  if (user) {
    await recordAudit({ action: 'user.logout', actorId: user.id, ipHash: hashIp(clientIp) });
  }

  return jsonOk({ ok: true });
});
