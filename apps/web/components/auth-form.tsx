'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  loginSchema,
  registerSchema,
  type CurrentUser,
  type RegisterInput,
} from '@relayops/shared';
import { api } from '../lib/api';

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const registerMode = mode === 'register';
  const router = useRouter();
  const client = useQueryClient();
  const schema = registerMode
    ? registerSchema
    : loginSchema.extend({ name: registerSchema.shape.name.optional() });
  const form = useForm<Omit<RegisterInput, 'name'> & { name?: string }>({
    resolver: zodResolver(schema),
  });
  const mutation = useMutation({
    mutationFn: (values: Omit<RegisterInput, 'name'> & { name?: string }) =>
      api<CurrentUser>(`/auth/${mode}`, {
        method: 'POST',
        body: JSON.stringify(
          registerMode ? values : { email: values.email, password: values.password },
        ),
      }),
    onSuccess: (user) => {
      client.clear();
      client.setQueryData(['me'], user);
      router.replace(registerMode ? '/onboarding' : '/dashboard');
      router.refresh();
    },
  });
  return (
    <div className="auth-page">
      <aside className="auth-story">
        <Link className="brand" href="/">
          ↗ RelayOps
        </Link>
        <div>
          <span className="eyebrow">BUILT FOR THE IN-BETWEEN</span>
          <h1>
            Your integrations.
            <br />A clearer picture.
          </h1>
          <p>
            A dedicated home for your team’s webhook infrastructure. Start with a workspace. Build
            from there.
          </p>
        </div>
        <span className="muted text-sm">Reliable webhooks. Complete visibility.</span>
      </aside>
      <main className="auth-main">
        <div className="auth-card">
          <span className="eyebrow">YOUR RELAYOPS ACCOUNT</span>
          <h2>{registerMode ? 'Make room for better operations.' : 'Welcome back.'}</h2>
          <p className="muted">
            {registerMode
              ? 'Create your account, then set up your first workspace.'
              : 'Sign in to pick up where you left off.'}
          </p>
          <form
            onSubmit={form.handleSubmit((data) => mutation.mutate(data))}
            noValidate
            className="form-stack"
          >
            {registerMode && (
              <label>
                Full name
                <input
                  autoComplete="name"
                  {...form.register('name')}
                  aria-invalid={!!form.formState.errors.name}
                  aria-describedby="name-error"
                />
                <span id="name-error" className="field-error">
                  {form.formState.errors.name?.message}
                </span>
              </label>
            )}
            <label>
              Email address
              <input
                type="email"
                autoComplete="email"
                {...form.register('email')}
                aria-invalid={!!form.formState.errors.email}
                aria-describedby="email-error"
              />
              <span id="email-error" className="field-error">
                {form.formState.errors.email?.message}
              </span>
            </label>
            <label>
              Password
              <input
                type="password"
                autoComplete={registerMode ? 'new-password' : 'current-password'}
                {...form.register('password')}
                aria-invalid={!!form.formState.errors.password}
                aria-describedby="password-error"
              />
              <span id="password-error" className="field-error">
                {form.formState.errors.password?.message}
              </span>
            </label>
            {registerMode && (
              <p className="muted text-xs">
                Use 12–128 characters. A longer passphrase works well.
              </p>
            )}
            {mutation.isError && (
              <p role="alert" className="error-box">
                {mutation.error.message}
              </p>
            )}
            <button className="button primary" disabled={mutation.isPending}>
              {mutation.isPending ? 'Please wait…' : registerMode ? 'Create account' : 'Sign in'}
              <span aria-hidden="true">↗</span>
            </button>
          </form>
          <p className="mt-7 text-sm muted">
            {registerMode ? 'Already have an account?' : 'New to RelayOps?'}{' '}
            <Link className="text-indigo-300" href={registerMode ? '/login' : '/register'}>
              {registerMode ? 'Sign in' : 'Create an account'}
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
