/** Every API error has this shape. `message` is safe to show to the user. */
export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
    /** Per-field validation messages. */
    fields?: Record<string, string[]>;
  };
}

export type ApiErrorCode =
  | 'VALIDATION'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'SETUP_REQUIRED'
  | 'SETUP_DONE'
  | 'INVALID_CREDENTIALS'
  | 'INVALID_INVITE'
  | 'ACCOUNT_DISABLED'
  | 'INVALID_RESET'
  | 'PAYLOAD_TOO_LARGE'
  | 'IMPORT_FAILED'
  | 'LLM_UNAVAILABLE'
  | 'BUSY'
  | 'INTERNAL';
