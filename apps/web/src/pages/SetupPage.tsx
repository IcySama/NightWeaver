import { setupRequest } from '@nightweaver/shared';
import { useNavigate } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { Alert, Button, Field } from '../components/ui.tsx';
import { useSetup } from '../lib/auth.ts';
import { formData, useFormState } from '../lib/forms.ts';

export function SetupPage() {
  const setup = useSetup();
  const form = useFormState();
  const navigate = useNavigate();

  return (
    <AuthLayout
      title="Welcome to your night."
      subtitle={<>Create the admin account for this NightWeaver. The setup code is shown in the terminal where the server is running.</>}
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const body = form.validate(setupRequest, formData(e.currentTarget));
          if (body) setup.mutate(body, { onSuccess: () => navigate({ to: '/' }), onError: form.fail });
        }}
      >
        {form.message && <Alert>{form.message}</Alert>}
        <Field name="setupToken" label="Setup code" autoComplete="one-time-code" autoCapitalize="off" spellCheck={false} errors={form.fields.setupToken} />
        <Field name="displayName" label="Display name" autoComplete="nickname" errors={form.fields.displayName} />
        <Field name="username" label="Username" autoComplete="username" autoCapitalize="off" spellCheck={false} hint="Used to sign in." errors={form.fields.username} />
        <Field name="password" type="password" label="Password" autoComplete="new-password" hint="At least 10 characters." errors={form.fields.password} />
        <Button type="submit" loading={setup.isPending} className="mt-2">
          Create account <ArrowRight className="size-4" />
        </Button>
      </form>
    </AuthLayout>
  );
}
