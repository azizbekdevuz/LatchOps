'use client';

import { useState, type ReactNode } from 'react';
import { XCircle } from 'lucide-react';
import { useUiLabel } from '@/lib/i18n/client';

export type Call = (path: string, body: unknown) => Promise<void>;

export function Panel({ id, title, icon, aside, children }: { id?: string; title: string; icon: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} tabIndex={id ? -1 : undefined} className="card min-w-0 space-y-4 scroll-mt-24 !p-4 [overflow-wrap:anywhere] sm:!p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-text-primary flex items-center gap-2">
          {icon}
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(null);
    }
  };
  return { busy, error, run };
}

export function ErrorLine({ error }: { error: string | null }) {
  const label = useUiLabel();
  if (!error) return null;
  return (
    <p className="text-xs text-accent-red flex items-center gap-1.5" role="alert">
      <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> {label(error)}
    </p>
  );
}

export const short = (hash: string) => `${hash.slice(0, 12)}…`;
