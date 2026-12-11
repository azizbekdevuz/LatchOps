'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { ClipboardCheck, History, Home, LogOut, Menu, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { BrandLogo } from '@/components/BrandLogo';
import { useReviewEnabled } from '@/components/Providers';
import { signOutHere } from '@/lib/auth-signout';
import { LanguageSwitch, useT } from '@/lib/i18n/client';

export function Header() {
  const t = useT();
  const { data: session, status } = useSession();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const signedIn = status === 'authenticated';
  const reviewEnabled = useReviewEnabled();
  const links = [
    ...(reviewEnabled ? [{ href: '/review', label: t('Review'), icon: ClipboardCheck }] : []),
    ...(signedIn ? [
      { href: '/dashboard', label: t('Dashboard'), icon: Home },
      { href: '/history', label: t('History'), icon: History },
    ] : [
      { href: '/#capabilities', label: t('Capabilities') },
      { href: '/#how-it-works', label: t('How it works') },
    ]),
  ];

  async function handleSignOut() {
    setSigningOut(true);
    setSignOutError(false);
    try {
      await signOutHere();
    } catch {
      setSignOutError(true);
      setSigningOut(false);
    }
  }

  function renderLinks() {
    return links.map(({ href, label, ...entry }) => {
      const Icon = 'icon' in entry ? entry.icon : null;
      const active = pathname === href || (href === '/review' && pathname?.startsWith('/review/'));
      return (
        <Link
          key={href}
          href={href}
          onClick={() => setOpen(false)}
          aria-current={active ? 'page' : undefined}
          className={`flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm no-underline hover:no-underline ${active
            ? 'bg-bg-tertiary text-text-primary' : 'text-text-secondary hover:bg-bg-tertiary hover:text-text-primary'}`}
        >
          {Icon && <Icon className="size-4 shrink-0" aria-hidden="true" />}
          {label}
        </Link>
      );
    });
  }

  function accountControls() {
    if (status === 'loading') return null;
    if (signedIn) return (
      <>
        <span className="min-w-0 max-w-40 truncate px-3 text-sm text-text-muted" title={session?.user?.email ?? undefined}>
          {session?.user?.name || session?.user?.email}
        </span>
        <button
          type="button"
          disabled={signingOut}
          className="flex min-h-11 items-center gap-2 rounded-lg border border-border-color px-3 text-sm text-text-secondary hover:text-accent-red"
          onClick={handleSignOut}
        >
          <LogOut className="size-4" aria-hidden="true" /> {signingOut ? t('Signing out…') : t('Sign Out')}
        </button>
      </>
    );
    return (
      <>
        <Link href="/auth/signin" className="flex min-h-11 items-center rounded-lg px-3 text-sm no-underline" onClick={() => setOpen(false)}>
          {t('Sign In')}
        </Link>
        <Link href="/auth/signup" className="btn btn-primary min-h-11 no-underline" onClick={() => setOpen(false)}>
          {t('Get Started')}
        </Link>
      </>
    );
  }

  return (
    <header
      className="sticky top-0 z-50 border-b border-border-color bg-bg-primary/95 backdrop-blur-xl"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex min-h-16 items-center justify-between gap-2 py-2 sm:gap-4">
          <Link href={signedIn ? '/dashboard' : '/'} className="min-w-0 shrink-0" onClick={() => setOpen(false)}>
            <BrandLogo priority className="h-7 w-auto sm:h-9" />
          </Link>
          <nav aria-label={t('Main navigation')} className="hidden items-center gap-1 lg:flex">{renderLinks()}</nav>
          <div className="flex items-center gap-2">
            <LanguageSwitch />
            <div className="hidden items-center gap-2 lg:flex">{accountControls()}</div>
            <button
              ref={trigger}
              type="button"
              aria-controls="mobile-menu"
              aria-expanded={open}
              aria-label={t('Toggle navigation')}
              className="grid size-11 place-items-center rounded-lg border border-border-color text-text-primary lg:hidden"
              onClick={() => setOpen((value) => !value)}
            >
              {open ? <X className="size-5" aria-hidden="true" /> : <Menu className="size-5" aria-hidden="true" />}
            </button>
          </div>
        </div>
        <div id="mobile-menu" hidden={!open} className="max-h-[65dvh] overflow-y-auto border-t border-border-color py-2 lg:hidden">
          <nav aria-label={t('Main navigation')} className="grid gap-1">{renderLinks()}</nav>
          <div className="mt-2 grid gap-2 border-t border-border-color pt-2">{accountControls()}</div>
        </div>
        {signOutError && <p role="alert" className="pb-2 text-sm text-accent-red">{t('Could not sign out. Try again.')}</p>}
      </div>
    </header>
  );
}
