'use client';
import { LanguageSwitch, useT, useUiLabel } from '@/lib/i18n/client';

import { useState } from 'react';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { SocialSignIn } from '../SocialSignIn';
import { BrandLogo } from '@/components/BrandLogo';

export default function SignUpPage() {
  const t = useT();
  const label = useUiLabel();
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMessage('');

    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match');
      setIsLoading(false);
      return;
    }

    if (password.length < 8) {
      setErrorMessage('Password must be at least 8 characters');
      setIsLoading(false);
      return;
    }

    try {
      const response = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password }),
      });

      const data = await response.json();

      if (!response.ok) {
        setErrorMessage(data.error || 'Failed to create account');
      } else {
        // Auto sign-in after registration
        const result = await signIn('credentials', {
          email,
          password,
          redirect: false,
        });

        if (result?.ok) {
          router.push('/dashboard');
        } else {
          router.push('/auth/signin?registered=true');
        }
      }
    } catch {
      setErrorMessage('An error occurred. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const inputClass =
    'w-full px-3.5 py-2.5 rounded-lg bg-bg-primary border border-border-color text-text-primary placeholder-text-muted focus:border-accent-green focus:outline-none transition-colors text-sm';

  return (
    <main id="main-content" tabIndex={-1} className="relative min-h-screen flex items-center justify-center p-4 bg-bg-primary overflow-hidden">
      <div className="aurora" aria-hidden="true" />
      <div className="absolute inset-0 bg-grid pointer-events-none" aria-hidden="true" />
      <div className="relative w-full max-w-md">
        <div className="mb-3 flex justify-end"><LanguageSwitch /></div>
        <div className="rounded-xl border border-border-color bg-bg-secondary/90 backdrop-blur p-5 sm:p-8 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.9)]">
          <Link href="/" className="flex justify-center mb-2 no-underline hover:no-underline">
            <BrandLogo className="h-10 w-auto" />
          </Link>
          <p className="font-mono text-[10px] uppercase tracking-[0.25em] text-text-muted text-center mb-8">
            {t("incident room access")}
          </p>
          <h1 className="font-display text-lg font-semibold mb-6 text-center text-text-primary">
            {t("Create your account")}
          </h1>

          {errorMessage && (
            <div className="mb-4 p-3 rounded-lg bg-accent-red/10 border border-accent-red/40 text-accent-red text-sm" role="alert">
              {label(errorMessage)}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="name" className="block text-sm font-medium mb-1.5 text-text-secondary">
                {t("Name")}
              </label>
              <input
                id="name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
                required
              />
            </div>

            <div>
              <label htmlFor="email" className="block text-sm font-medium mb-1.5 text-text-secondary">
                {t("Email")}
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass}
                required
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium mb-1.5 text-text-secondary">
                {t("Password")}
              </label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClass}
                minLength={8}
                required
              />
            </div>

            <div>
              <label htmlFor="confirmPassword" className="block text-sm font-medium mb-1.5 text-text-secondary">
                {t("Confirm Password")}
              </label>
              <input
                id="confirmPassword"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={inputClass}
                required
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="btn btn-primary w-full !py-2.5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isLoading ? t("Creating account…") : t("Create Account")}
            </button>
          </form>

          <SocialSignIn callbackUrl="/dashboard" />

          <p className="text-center text-sm text-text-muted mt-6">
            {t("Already have an account?")}{' '}
            <Link href="/auth/signin" className="text-accent-green hover:underline">
              {t("Sign in")}
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
