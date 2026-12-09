import { useState } from 'react';
import type { z } from 'zod';
import { ApiError } from './api.ts';

/** Client-side validation with the shared schemas, plus server errors mapped onto the same fields. */
export function useFormState() {
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState<string | null>(null);

  function validate<T extends z.ZodType>(schema: T, data: unknown): z.output<T> | null {
    const r = schema.safeParse(data);
    if (r.success) {
      setFields({});
      setMessage(null);
      return r.data;
    }
    const next: Record<string, string[]> = {};
    for (const issue of r.error.issues) {
      const key = String(issue.path[0] ?? '');
      (next[key] ??= []).push(issue.message);
    }
    setFields(next);
    setMessage(null);
    return null;
  }

  function fail(e: unknown) {
    if (e instanceof ApiError) {
      setFields(e.fields);
      // Field-specific problems are shown inline; only show the banner when nothing is.
      setMessage(Object.keys(e.fields).length ? null : e.message);
    } else setMessage('Something went wrong. Please try again.');
  }

  return { fields, message, validate, fail };
}

export const formData = (form: HTMLFormElement) => Object.fromEntries(new FormData(form)) as Record<string, string>;
