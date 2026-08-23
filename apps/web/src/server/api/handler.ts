import 'server-only';
import { z } from 'zod';
import { RATE_LIMITS } from '@gameroom/config';
import { log } from '../logger';
import { getClientIp } from '../request';
import { enforceRateLimit } from '../rate-limit';
import { assertCsrf, isStateChangingMethod } from '../auth/csrf';
import { getCurrentUser, type SessionUser } from '../auth/current-user';
import { ApiError, isApiError } from './errors';
import { jsonError, jsonOk } from './responses';

/**
 * The one wrapper every API route goes through.
 *
 * It exists so that no individual route can forget a cross-cutting concern. In order:
 *   1. blanket rate limit (per user when signed in, per IP otherwise)
 *   2. CSRF validation on state-changing methods
 *   3. authentication, when the route declares `auth: 'required'`
 *   4. the handler
 *   5. error translation — ApiError and ZodError become clean JSON; anything else becomes
 *      a generic 500 with the real cause logged but never sent to the client
 *
 * Route params arrive as a Promise in the App Router; they are awaited here so handlers
 * receive plain values.
 */

const logger = log('api');

export interface ApiContext<TParams> {
  request: Request;
  params: TParams;
  /** Present iff `auth: 'required'`. */
  user: SessionUser;
  clientIp: string;
}

export interface PublicApiContext<TParams> {
  request: Request;
  params: TParams;
  /** May be null on public routes. */
  user: SessionUser | null;
  clientIp: string;
}

interface RouteOptions {
  /** Skip the blanket backstop limiter (used by the LiveKit webhook, which is signed). */
  skipRateLimit?: boolean;
  /** Skip CSRF (used by the LiveKit webhook, which authenticates by signature). */
  skipCsrf?: boolean;
}

type NextRouteArgs<TParams> = { params: Promise<TParams> };

function translateError(error: unknown, requestId: string, method: string, path: string): Response {
  if (isApiError(error)) {
    // Expected, modelled failure. Log at warn with context, return the user-facing message.
    logger.warn(
      { requestId, method, path, code: error.code, status: error.status, ...error.logContext },
      error.message,
    );
    return jsonError(error);
  }

  if (error instanceof z.ZodError) {
    const fields: Record<string, string[]> = {};
    for (const issue of error.issues) {
      const key = issue.path.join('.') || '_';
      (fields[key] ??= []).push(issue.message);
    }
    return jsonError(
      new ApiError('validation_failed', 'Some of those details are not valid.', { fields }),
    );
  }

  // Unexpected. The real message and stack go to the log; the client gets nothing useful
  // to an attacker and nothing frightening to a user.
  logger.error(
    {
      requestId,
      method,
      path,
      err: error instanceof Error ? { message: error.message, stack: error.stack } : String(error),
    },
    'unhandled error in API route',
  );
  return jsonError(ApiError.internal());
}

async function applyBackstopRateLimit(request: Request, user: SessionUser | null): Promise<void> {
  const ip = getClientIp(request);
  if (user) {
    await enforceRateLimit(RATE_LIMITS.apiGeneral, user.id);
  } else {
    await enforceRateLimit(RATE_LIMITS.apiAnonymous, ip);
  }
}

/** Route requiring an authenticated user. */
export function authedRoute<TParams = Record<string, never>>(
  handler: (context: ApiContext<TParams>) => Promise<Response>,
  options: RouteOptions = {},
) {
  return async (request: Request, args?: NextRouteArgs<TParams>): Promise<Response> => {
    const requestId = crypto.randomUUID();
    const url = new URL(request.url);
    try {
      const user = await getCurrentUser();

      if (!options.skipRateLimit) await applyBackstopRateLimit(request, user);
      if (!options.skipCsrf && isStateChangingMethod(request.method)) await assertCsrf(request);

      if (!user) throw ApiError.unauthorized();

      const params = ((await args?.params) ?? {}) as TParams;
      return await handler({ request, params, user, clientIp: getClientIp(request) });
    } catch (error) {
      return translateError(error, requestId, request.method, url.pathname);
    }
  };
}

/** Route that works signed-in or signed-out. */
export function publicRoute<TParams = Record<string, never>>(
  handler: (context: PublicApiContext<TParams>) => Promise<Response>,
  options: RouteOptions = {},
) {
  return async (request: Request, args?: NextRouteArgs<TParams>): Promise<Response> => {
    const requestId = crypto.randomUUID();
    const url = new URL(request.url);
    try {
      const user = await getCurrentUser();

      if (!options.skipRateLimit) await applyBackstopRateLimit(request, user);
      if (!options.skipCsrf && isStateChangingMethod(request.method)) await assertCsrf(request);

      const params = ((await args?.params) ?? {}) as TParams;
      return await handler({ request, params, user, clientIp: getClientIp(request) });
    } catch (error) {
      return translateError(error, requestId, request.method, url.pathname);
    }
  };
}

/**
 * Parse and validate a JSON body.
 * A malformed body is a 400 with a helpful message rather than a Zod dump about
 * "expected object, received undefined".
 */
export async function parseBody<TSchema extends z.ZodType>(
  request: Request,
  schema: TSchema,
): Promise<z.infer<TSchema>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw ApiError.badRequest('Expected a JSON body.');
  }
  return schema.parse(raw);
}

/** Parse and validate query-string parameters. */
export function parseQuery<TSchema extends z.ZodType>(
  request: Request,
  schema: TSchema,
): z.infer<TSchema> {
  const url = new URL(request.url);
  const entries: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    entries[key] = value;
  });
  return schema.parse(entries);
}

export { jsonOk };
