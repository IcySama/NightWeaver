import { passwordSchema } from '@nightweaver/shared';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { Alert, Button, buttonClass, Field } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useResetPassword } from '../lib/auth.ts';

/** Opened from a password reset link the admin created. */
export function ResetPage() {
  const { token = '' } = useSearch({ strict: false }) as { token?: string };
  const navigate = useNavigate();
  const reset = useResetPassword();
  const check = useQuery({
    queryKey: ['reset', token],
    queryFn: () => api<{ valid: boolean; username: string | null }>(`/auth/reset/${encodeURIComponent(token)}`),
    enabled: token.length > 0,
    retry: false,
  });
  const [errors, setErrors] = useState<string[] | undefined>();

  if (!token || check.data?.valid === false) {
    return (
      <AuthLayout title="This link has expired" subtitle="Reset links work once and only for 24 hours. Ask the admin for a new one.">
        <Link to="/login" className={buttonClass('ghost')}>
          Back to sign in
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Choose a new password" subtitle={check.data?.username ? `For @${check.data.username}. You'll be signed out everywhere else.` : 'Checking your link…'}>
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const password = String(new FormData(e.currentTarget).get('password') ?? '');
          const r = passwordSchema.safeParse(password);
          if (!r.success) return setErrors(r.error.issues.map((i) => i.message));
          setErrors(undefined);
          reset.mutate({ token, password }, { onSuccess: () => navigate({ to: '/' }) });
        }}
      >
        {reset.error && <Alert>{reset.error.message}</Alert>}
        <Field name="password" type="password" label="New password" autoComplete="new-password" hint="At least 10 characters." errors={errors} />
        <Button type="submit" loading={reset.isPending} disabled={!check.data?.valid} className="mt-2">
          Save and sign in
        </Button>
      </form>
    </AuthLayout>
  );
}
