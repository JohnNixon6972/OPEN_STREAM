'use client';

import { useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { z } from 'zod';
import { api, ApiClientError } from '@/lib/api-client';
import { loginSchema, registerSchema } from '@/lib/schemas';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useHydrated } from '@/hooks/use-hydrated';
import type { AccountDto } from '@/types/api';

/**
 * Sign-in / sign-up form.
 *
 * Validates with the SAME zod schemas the API uses, so the rules shown to the user cannot
 * drift from the rules actually enforced. Client validation here is purely for speed of
 * feedback — the server re-validates everything and its field errors, when they come
 * back, are merged into the same display.
 */

type Mode = 'login' | 'register';

export function AuthForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const hydrated = useHydrated();

  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const isRegister = mode === 'register';
  // Only accept same-origin relative paths — an attacker-supplied absolute URL here would
  // be an open redirect straight off the login page.
  const rawNext = searchParams.get('next');
  const nextPath =
    rawNext && rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/dashboard';

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const formData = new FormData(event.currentTarget);
    const raw = Object.fromEntries(formData) as Record<string, string>;

    const schema = isRegister ? registerSchema : loginSchema;
    const parsed = schema.safeParse(raw);

    if (!parsed.success) {
      const errors: Record<string, string[]> = {};
      for (const issue of (parsed.error as z.ZodError).issues) {
        const key = issue.path.join('.') || '_';
        (errors[key] ??= []).push(issue.message);
      }
      setFieldErrors(errors);
      return;
    }

    startTransition(async () => {
      try {
        await api.post<AccountDto>(
          isRegister ? '/api/auth/register' : '/api/auth/login',
          parsed.data,
        );
        // A full navigation, not router.push: the session cookie was just set and every
        // server component needs to re-render with the new identity.
        router.replace(nextPath);
        router.refresh();
      } catch (error) {
        if (error instanceof ApiClientError) {
          if (error.fields) setFieldErrors(error.fields);
          if (!error.fields || Object.keys(error.fields).length === 0) setFormError(error.message);
          else setFormError(null);
        } else {
          setFormError('Something went wrong. Try again.');
        }
      }
    });
  }

  return (
    // method="post" matters even though onSubmit always calls preventDefault: if the
    // user submits before React has hydrated, the browser performs a native submission,
    // and a GET form would put their PASSWORD in the URL — and therefore in history,
    // access logs and Referer headers. The disabled button below closes the same hole
    // from the other side.
    <form onSubmit={onSubmit} method="post" className="space-y-5" noValidate>
      {formError && (
        <Alert variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}

      {isRegister && (
        <Field
          id="username"
          label="Username"
          autoComplete="username"
          placeholder="nightowl"
          errors={fieldErrors.username}
          hint="Visible to everyone in your rooms."
        />
      )}

      <Field
        id="email"
        label="Email"
        type="email"
        autoComplete="email"
        placeholder="you@example.com"
        errors={fieldErrors.email}
      />

      <Field
        id="password"
        label="Password"
        type="password"
        autoComplete={isRegister ? 'new-password' : 'current-password'}
        placeholder="••••••••••"
        errors={fieldErrors.password}
        {...(isRegister ? { hint: 'At least 10 characters. Length beats complexity.' } : {})}
      />

      <Button type="submit" className="w-full" size="lg" disabled={isPending || !hydrated}>
        {(isPending || !hydrated) && <Loader2 className="size-4 animate-spin" />}
        {isRegister ? 'Create account' : 'Log in'}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        {isRegister ? 'Already have an account? ' : 'No account yet? '}
        <Link
          href={isRegister ? '/login' : '/register'}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {isRegister ? 'Log in' : 'Create one'}
        </Link>
      </p>
    </form>
  );
}

interface FieldProps extends React.ComponentProps<'input'> {
  id: string;
  label: string;
  errors?: string[] | undefined;
  hint?: string;
}

function Field({ id, label, errors, hint, ...props }: FieldProps) {
  const hasError = Boolean(errors?.length);
  const describedBy = hasError ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={id}
        aria-invalid={hasError}
        {...(describedBy ? { 'aria-describedby': describedBy } : {})}
        {...props}
      />
      {hasError ? (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {errors?.[0]}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
