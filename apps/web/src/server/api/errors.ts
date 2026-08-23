import 'server-only';

/**
 * Application error taxonomy.
 *
 * Every error that reaches a client goes through ApiError. The rule this enforces:
 * `message` is written FOR THE USER and is safe to display verbatim; anything technical
 * belongs in `cause`, which is logged and never serialised. That is what keeps stack
 * traces and database errors off the screen (brief §28) without each route handler
 * having to remember to sanitise.
 */

export type ApiErrorCode =
  | 'bad_request'
  | 'validation_failed'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'rate_limited'
  | 'upstream_unavailable'
  | 'internal';

const STATUS_BY_CODE: Record<ApiErrorCode, number> = {
  bad_request: 400,
  validation_failed: 422,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  upstream_unavailable: 503,
  internal: 500,
};

export interface ApiErrorOptions {
  /** Machine-readable field errors, for form display. */
  fields?: Record<string, string[]>;
  /** Seconds until the client may retry. Sets the Retry-After header. */
  retryAfterSeconds?: number;
  /** Original error. Logged, never sent to the client. */
  cause?: unknown;
  /** Extra structured context for the log line only. */
  logContext?: Record<string, unknown>;
}

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly fields: Record<string, string[]> | undefined;
  readonly retryAfterSeconds: number | undefined;
  readonly logContext: Record<string, unknown> | undefined;

  constructor(code: ApiErrorCode, message: string, options: ApiErrorOptions = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'ApiError';
    this.code = code;
    this.status = STATUS_BY_CODE[code];
    this.fields = options.fields;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.logContext = options.logContext;
  }

  static badRequest(message: string, options?: ApiErrorOptions): ApiError {
    return new ApiError('bad_request', message, options);
  }
  static unauthorized(
    message = 'You need to sign in to do that.',
    options?: ApiErrorOptions,
  ): ApiError {
    return new ApiError('unauthorized', message, options);
  }
  static forbidden(
    message = 'You do not have access to this.',
    options?: ApiErrorOptions,
  ): ApiError {
    return new ApiError('forbidden', message, options);
  }
  static notFound(message = 'Not found.', options?: ApiErrorOptions): ApiError {
    return new ApiError('not_found', message, options);
  }
  static conflict(message: string, options?: ApiErrorOptions): ApiError {
    return new ApiError('conflict', message, options);
  }
  static rateLimited(message: string, retryAfterSeconds: number): ApiError {
    return new ApiError('rate_limited', message, { retryAfterSeconds });
  }
  static upstream(message: string, options?: ApiErrorOptions): ApiError {
    return new ApiError('upstream_unavailable', message, options);
  }
  static internal(
    message = 'Something went wrong on our side.',
    options?: ApiErrorOptions,
  ): ApiError {
    return new ApiError('internal', message, options);
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}
