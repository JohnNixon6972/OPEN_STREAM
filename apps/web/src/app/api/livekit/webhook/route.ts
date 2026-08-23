import { handleLiveKitWebhook } from '@/server/livekit/webhook';
import { log } from '@/server/logger';

const logger = log('livekit-webhook');

/**
 * Receives server-to-server events from LiveKit.
 *
 * Deliberately NOT wrapped in publicRoute/authedRoute: this endpoint authenticates by
 * cryptographic signature over the raw body, not by cookie, so CSRF protection is
 * meaningless here and the cookie-based rate limiter would key everything to one bucket.
 *
 * The body must be read as TEXT and passed through unmodified — the signature covers the
 * exact bytes, so parsing it as JSON first and re-serialising would break verification.
 *
 * Always returns 200 for a validly-signed event, even if handling failed. LiveKit retries
 * on non-2xx, and an endless retry loop over an event we cannot process (e.g. a room that
 * has since been deleted) is worse than dropping it.
 */
export async function POST(request: Request): Promise<Response> {
  const rawBody = await request.text();
  const authHeader = request.headers.get('authorization');

  try {
    const outcome = await handleLiveKitWebhook(rawBody, authHeader);
    return Response.json({ received: true, ...outcome });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    // A signature failure is a real security signal: either misconfiguration (mismatched
    // LIVEKIT_API_SECRET) or someone forging events. Log loudly and reject.
    if (/signature|token|authorization|unauthorized/i.test(message)) {
      logger.warn({ err: message }, 'rejected webhook with invalid signature');
      return Response.json({ error: 'invalid signature' }, { status: 401 });
    }

    logger.error({ err: message }, 'webhook handling failed');
    return Response.json({ received: true, handled: false }, { status: 200 });
  }
}
