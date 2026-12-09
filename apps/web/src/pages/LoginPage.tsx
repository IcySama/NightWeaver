import { loginRequest } from '@nightweaver/shared';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { Alert, Button, Field } from '../components/ui.tsx';
import { useLogin } from '../lib/auth.ts';
import { formData, useFormState } from '../lib/forms.ts';

export function LoginPage() {
  const login = useLogin();
  const form = useFormState();
  const navigate = useNavigate();
  const { redirect } = useSearch({ from: '/login' });

  return (
    <AuthLayout
      title="The story continues."
      subtitle="Sign in to pick up where you left off."
      footer={
        <>
          Have an invite?{' '}
          <Link to="/join" className="text-mist-200 underline decoration-ink-600 underline-offset-4 hover:decoration-moon">
            Join with a code
          </Link>
        </>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const body = form.validate(loginRequest, formData(e.currentTarget));
          if (body)
            login.mutate(body, {
              // Only same-app paths, never absolute URLs (open-redirect protection).
              onSuccess: () => navigate({ to: redirect?.startsWith('/') && !redirect.startsWith('//') ? redirect : '/' }),
              onError: form.fail,
            });
        }}
      >
        {form.message && <Alert>{form.message}</Alert>}
        <Field name="username" label="Username" autoComplete="username" autoCapitalize="off" spellCheck={false} errors={form.fields.username} />
        <Field name="password" type="password" label="Password" autoComplete="current-password" errors={form.fields.password} />
        <Button type="submit" loading={login.isPending} className="mt-2">
          Sign in
        </Button>
      </form>
    </AuthLayout>
  );
}
