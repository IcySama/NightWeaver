import type { ApiErrorBody, ApiErrorCode } from '@nightweaver/shared';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

/** Throw from any handler; turned into a consistent JSON error by the app's error handler. */
export class ApiError extends HTTPException {
  readonly code: ApiErrorCode;
  readonly fields: Record<string, string[]> | undefined;
  readonly headers: Record<string, string> | undefined;

  constructor(
    status: ContentfulStatusCode,
    code: ApiErrorCode,
    message: string,
    fields?: Record<string, string[]>,
    headers?: Record<string, string>,
  ) {
    super(status, { message });
    this.code = code;
    this.fields = fields;
    this.headers = headers;
  }

  toBody(): ApiErrorBody {
    return { error: { code: this.code, message: this.message, ...(this.fields ? { fields: this.fields } : {}) } };
  }
}

export const unauthenticated = () => new ApiError(401, 'UNAUTHENTICATED', 'Please sign in.');
export const forbidden = () => new ApiError(403, 'FORBIDDEN', 'You do not have access to this.');
export const rateLimited = (retryAfter: number) =>
  new ApiError(429, 'RATE_LIMITED', `Too many attempts. Try again in ${Math.ceil(retryAfter / 60)} min.`, undefined, {
    'Retry-After': String(retryAfter),
  });
