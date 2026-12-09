import type { ApiErrorBody, ApiErrorCode } from '@nightweaver/shared';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

/** Throw from any handler; turned into a consistent JSON error by the app's error handler. */
export class ApiError extends HTTPException {
  constructor(
    status: ContentfulStatusCode,
    readonly code: ApiErrorCode,
    message: string,
    readonly fields?: Record<string, string[]>,
    readonly headers?: Record<string, string>,
  ) {
    super(status, { message });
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
