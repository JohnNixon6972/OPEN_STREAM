import { SESSION } from '@gameroom/config';
import type { ApiEnvelope } from '@/types/api';

/**
 * Browser API client.
 *
 * Two responsibilities beyond `fetch`:
 *  1. Attach the CSRF header on every state-changing request, read from the cookie that
 *     middleware seeded. Doing it here means no call site can forget.
 *  2. Unwrap the { data } / { error } envelope into a value or a thrown ApiClientError,
 *     so components use try/catch and never inspect status codes.
 */

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;
  readonly fields: Record<string, string[]> | undefined;

  constructor(code: string, message: string, status: number, fields?: Record<string, string[]>) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
    this.fields = fields;
  }

  /** True when retrying later might work (rate limit, upstream blip). */
  get isRetryable(): boolean {
    return this.status === 429 || this.status === 503;
  }
}

function readCsrfToken(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie
    .split('; ')
    .find((entry) => entry.startsWith(`${SESSION.csrfCookieName}=`));
  return match ? decodeURIComponent(match.slice(SESSION.csrfCookieName.length + 1)) : null;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers = new Headers({ accept: 'application/json' });

  if (options.body !== undefined) headers.set('content-type', 'application/json');

  if (method !== 'GET') {
    const csrf = readCsrfToken();
    if (csrf) headers.set(SESSION.csrfHeaderName, csrf);
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (error) {
    // fetch only rejects on network failure, never on a 4xx/5xx.
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiClientError('network', 'Could not reach the server. Check your connection.', 0);
  }

  if (response.status === 204) return undefined as T;

  let payload: ApiEnvelope<T>;
  try {
    payload = (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiClientError(
      'invalid_response',
      'The server returned something unexpected.',
      response.status,
    );
  }

  if ('error' in payload) {
    throw new ApiClientError(
      payload.error.code,
      payload.error.message,
      response.status,
      payload.error.fields,
    );
  }

  return payload.data;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => apiRequest<T>(path, signal ? { signal } : {}),
  post: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'POST', body }),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'PATCH', body }),
  delete: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'DELETE', body }),
};
