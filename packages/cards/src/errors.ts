export type CardImportErrorCode =
  /** Not a PNG or JSON file we understand. */
  | 'NOT_A_CARD'
  /** A valid image, but it carries no character data (e.g. the portrait was saved instead of the card). */
  | 'NO_CARD_DATA'
  /** Embedded or uploaded JSON could not be parsed. */
  | 'INVALID_JSON'
  /** JSON parsed, but it does not look like any supported card format. */
  | 'UNSUPPORTED_FORMAT'
  | 'CORRUPT_FILE'
  | 'TOO_LARGE';

/** Error with a stable code and a message that is safe to show to the user. */
export class CardImportError extends Error {
  readonly code: CardImportErrorCode;
  constructor(code: CardImportErrorCode, message: string) {
    super(message);
    this.name = 'CardImportError';
    this.code = code;
  }
}
