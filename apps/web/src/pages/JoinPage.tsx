import { registerRequest } from '@nightweaver/shared';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { Alert, Button, Field } from '../components/ui.tsx';
import { useRegister } from '../lib/auth.ts';
import { formData, useFormState } from '../lib/forms.ts';

export function JoinPage() {
  const register = useRegister();
  const form = useFormState();
  const navigate = useNavigate();
  const { code } = useSearch({ from: '/join' });

  return (
    <AuthLayout
      title="You're invited."
      subtitle="Create your account. Your conversations are private to you."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="text-mist-200 underline decoration-ink-600 underline-offset-4 hover:decoration-moon">
            Sign in
          </Link>
        </>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const body = form.validate(registerRequest, formData(e.currentTarget));
          if (body) register.mutate(body, { onSuccess: () => navigate({ to: '/' }), onError: form.fail });
        }}
      >
        {form.message && <Alert>{form.message}</Alert>}
        <Field name="inviteCode" label="Invite code" defaultValue={code ?? ''} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" errors={form.fields.inviteCode} />
        <Field name="displayName" label="Display name" autoComplete="nickname" errors={form.fields.displayName} />
        <Field name="username" label="Username" autoComplete="username" autoCapitalize="off" spellCheck={false} errors={form.fields.username} />
        <Field name="password" type="password" label="Password" autoComplete="new-password" hint="At least 10 characters." errors={form.fields.password} />
        <Button type="submit" loading={register.isPending} className="mt-2">
          Create account <ArrowRight className="size-4" />
        </Button>
      </form>
    </AuthLayout>
  );
}
