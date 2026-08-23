import 'server-only';
import { ApiError } from './errors';

/**
 * Wire format.
 *
 * Success: { "data": ... }         Failure: { "error": { code, message, fields? } }
 *
 * The envelope exists so the client can distinguish "the server answered and said no"
 * from "the request never arrived" without inspecting status codes at every call site,
 * and so adding pagination metadata later does not break every consumer.
 */

export interface ApiSuccess<T> {
  data: T;
}

export interface ApiFailure {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string[]>;
  };
}

export type ApiResponseBody<T> = ApiSuccess<T> | ApiFailure;

export function jsonOk<T>(data: T, init?: ResponseInit): Response {
  return Response.json({ data } satisfies ApiSuccess<T>, { status: 200, ...init });
}

export function jsonCreated<T>(data: T): Response {
  return Response.json({ data } satisfies ApiSuccess<T>, { status: 201 });
}

export function jsonNoContent(): Response {
  return new Response(null, { status: 204 });
}

export function jsonError(error: ApiError): Response {
  const body: ApiFailure = {
    error: {
      code: error.code,
      message: error.message,
      ...(error.fields ? { fields: error.fields } : {}),
    },
  };

  const headers = new Headers({ 'content-type': 'application/json' });
  if (error.retryAfterSeconds !== undefined) {
    headers.set('retry-after', String(error.retryAfterSeconds));
  }
  // Never let an error response be cached; a 429 or 403 cached by an intermediary would
  // lock a user out long after the condition cleared.
  headers.set('cache-control', 'no-store');

  return new Response(JSON.stringify(body), { status: error.status, headers });
}
