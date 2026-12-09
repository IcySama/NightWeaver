import { validator } from 'hono/validator';
import { z } from 'zod';
import { ApiError } from './errors.ts';

/** JSON body validation with the shared zod schemas; output is typed for the handler. */
export const jsonBody = <T extends z.ZodType>(schema: T) =>
  validator('json', (value): z.output<T> => {
    const result = schema.safeParse(value);
    if (!result.success) {
      const fields = z.flattenError(result.error).fieldErrors as Record<string, string[]>;
      throw new ApiError(400, 'VALIDATION', 'Please check the highlighted fields.', fields);
    }
    return result.data;
  });
