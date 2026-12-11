'use client';
import { useLocale, useT, useUiLabel } from '@/lib/i18n/client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ArrowRight, Cpu, FileJson, FlaskConical, Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { ActorSwitcher, api, statusClass, useActorToken, useReviewMeta } from './shared';

const FLOW = [
  { n: '01', title: 'Evidence', text: 'Deterministic snapshot, numbered items, secrets redacted, hashed.' },
  { n: '02', title: 'Grounded explanation', text: 'Local model, only with consent. Every claim cites evidence or is rejected.' },
  { n: '03', title: 'Explicit approval', text: 'A second person approves one engine alternative with a written reason.' },
  { n: '04', title: 'Isolated run', text: 'Plan commands only, in a throwaway repository. Never pushes.' },
];

export function ReviewHome() {
  const t = useT();
  const locale = useLocale();
  const label = useUiLabel();
  const router = useRouter();
  const { meta, error, reload } = useReviewMeta();
  const { token, setToken, actor } = useActorToken(meta?.actors, meta?.actor);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [snapshotText, setSnapshotText] = useState('');
  const [snapshotName, setSnapshotName] = useState('');

  async function create(body: Record<string, unknown>, key: string) {
    setBusy(key);
    setActionError(null);
    try {
      const { id } = await api<{ id: string }>('/api/review/incidents', token, { method: 'POST', body: JSON.stringify(body) });
      router.push(`/review/${id}`);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Failed');
      setBusy(null);
    }
  }

  async function importSnapshot() {
    try {
      await create({ snapshot: JSON.parse(snapshotText), title: 'CLI snapshot import' }, 'import');
    } catch (e) {
      if (e instanceof SyntaxError) setActionError('That is not valid JSON. Paste a file exported with the CLI snapshot command.');
    }
  }

  const canCreate = actor?.role === 'requester' || actor?.role === 'approver';
  const repoScenarios = meta?.scenarios.filter((s) => s.category === 'repository') ?? [];
  const controlScenarios = meta?.scenarios.filter((s) => s.category === 'control') ?? [];

  return (
    <div className="relative overflow-hidden">
      <div className="aurora" aria-hidden="true" />
      <div className="absolute inset-0 bg-grid pointer-events-none" aria-hidden="true" />
      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 pt-10 pb-20 space-y-10">
        <section className="space-y-5">
          <p className="font-mono text-xs uppercase tracking-[0.25em] text-accent-green flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-accent-green pulse-dot" />
            {t("Recovery Review · merge_conflict · local only")}
          </p>
          <h1 className="text-3xl sm:text-5xl font-semibold text-text-primary max-w-3xl leading-tight">
            {t("Review the evidence before anyone touches the merge.")}
          </h1>
          <p className="text-text-secondary max-w-2xl">
            {t("LatchOps captures a deterministic snapshot. A model can explain cited evidence after consent. A second person approves an engine-generated alternative, which runs only in an isolated repository.")}
          </p>
          <div className="flex flex-wrap items-center gap-4 pt-2">
            {meta && <ActorSwitcher actors={meta.actors} token={token} onChange={(value) => { setToken(value); if (!meta.demoActors) void reload(); }} demo={meta.demoActors} />}
          </div>
          {meta && (
            <div className="flex flex-wrap gap-2 text-xs">
              <span className={`badge ${meta.provider.local && meta.provider.reachable && meta.provider.modelPresent ? 'badge-green' : 'badge-yellow'} flex items-center gap-1.5`}>
                <Cpu className="w-3 h-3" />
                {!meta.provider.local ? t(meta.provider.configured ? 'Claude configured · consent required' : 'Claude is unavailable. Review the evidence locally.')
                  : meta.provider.reachable
                  ? meta.provider.modelPresent
                    ? t('Ollama model ready') + ' · ' + meta.provider.model
                    : t('Ollama model not installed') + ' · ' + meta.provider.model
                  : t("Local model offline — explanations unavailable, review still works")}
              </span>
              <span className="badge badge-blue">{meta.provider.local ? t("model endpoint on this machine") : t("remote model endpoint")}</span>
            </div>
          )}
        </section>

        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {FLOW.map((step) => (
            <div key={step.n} className="card !p-4 lift">
              <p className="font-mono text-[11px] text-accent-green">{step.n}</p>
              <h2 className="text-sm font-semibold text-text-primary mt-1">{label(step.title)}</h2>
              <p className="text-xs text-text-secondary mt-1 leading-relaxed">{label(step.text)}</p>
            </div>
          ))}
        </section>

        {(error || actionError) && (
          <div className="card !p-4 border-accent-red/40 text-sm text-accent-red flex items-center gap-2" role="alert">
            <ShieldAlert className="w-4 h-4" /> {label(error ?? actionError ?? '')}
          </div>
        )}
        {!meta && !error && <p role="status" className="text-sm text-text-secondary">{t('Loading Review data…')}</p>}

        <section className="card !p-5 border-accent-green/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-accent-green">{t("Start here")}</p>
            <h2 className="text-lg font-semibold text-text-primary">{t("Checkout deploy.env conflict")}</h2>
            <p className="text-sm text-text-secondary">
              {t("Opens as Minji, the requester. Switch to Jun before approving. The merge runs only after Jun approves one plan alternative, and only inside a throwaway repository.")}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary shrink-0"
            disabled={!canCreate || busy !== null}
            onClick={() => create({ scenarioId: 'S01' }, 'S01')}
          >
            {busy === 'S01' ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
            {t("Open this conflict")}
          </button>
        </section>
        {busy && (
          <p className="text-sm text-text-secondary flex items-center gap-2" role="status">
            <Loader2 className="w-4 h-4 animate-spin text-accent-green" /> {" "}{t("Building a temporary conflicted repository…")}
          </p>
        )}

        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold text-text-primary flex items-center gap-2">
                <FlaskConical className="w-5 h-5 text-accent-blue" /> {" "}{t("Other scenarios")}
              </h2>
              <p className="text-xs text-text-secondary mt-1">
                {t("Each one rebuilds a real conflicted Git repository. The fixture target is the outcome the automated check expects, not a result you have already earned.")}
              </p>
            </div>
            {!canCreate && meta && <span className="text-xs text-accent-yellow">{t("Switch to a requester or approver to open a review.")}</span>}
          </div>
          <ScenarioGrid scenarios={repoScenarios} busy={busy} disabled={!canCreate} onOpen={(id) => create({ scenarioId: id }, id)} />
          <h3 className="text-sm font-semibold text-text-secondary pt-2">{t("Safety controls (approval, consent, tampering)")}</h3>
          <ScenarioGrid scenarios={controlScenarios} busy={busy} disabled={!canCreate} onOpen={(id) => create({ scenarioId: id }, id)} />
        </section>

        <section className="grid gap-6 lg:grid-cols-2">
          <div className="card space-y-3">
            <h2 className="text-lg font-semibold text-text-primary flex items-center gap-2">
              <FileJson className="w-5 h-5 text-accent-purple" /> {" "}{t("Import a CLI snapshot")}
            </h2>
            <p className="text-sm text-text-secondary">{t('In the repository with the conflict, run')}{' '}<code className="break-all text-accent-green">latchops snapshot --output snap.json</code></p>
            <p className="text-sm text-text-secondary">{t('Imported snapshots can be reviewed and explained. The original repository stays read-only.')}</p>
            <label htmlFor="snapshot-json" className="block text-sm font-medium">{t('Snapshot JSON')}</label>
            <textarea
              id="snapshot-json"
              name="snapshot"
              value={snapshotText}
              onChange={(e) => { setSnapshotText(e.target.value); setSnapshotName(''); }}
              rows={6}
              placeholder='{"version":1, ...}'
              aria-describedby={snapshotName ? 'snapshot-file-status' : undefined}
              spellCheck={false}
              autoComplete="off"
              className="w-full bg-bg-tertiary border border-border-color rounded-lg p-3 font-mono text-xs text-text-primary"
            />
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="btn" disabled={!canCreate || !snapshotText.trim() || busy !== null} onClick={importSnapshot}>
                {busy === 'import' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileJson className="w-4 h-4" />}
                {t("Import snapshot")}
              </button>
              <label className="btn min-h-11 cursor-pointer focus-within:ring-2 focus-within:ring-accent-green">
                {t('Choose JSON file')}
                <input
                  type="file"
                  accept="application/json,.json"
                  className="sr-only"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    try {
                      setSnapshotText(await file.text());
                      setSnapshotName(file.name);
                      setActionError(null);
                    } catch {
                      setActionError('Could not read the selected file. Check the file and try again.');
                    }
                  }}
                />
              </label>
            </div>
            <p id="snapshot-file-status" role="status" className="break-all text-xs text-text-secondary">
              {snapshotName && <>{t('Selected file')}{' · '}{snapshotName}</>}
            </p>
          </div>

          <div className="card space-y-3">
            <h2 className="text-lg font-semibold text-text-primary flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-accent-green" /> {" "}{t("Recent reviews")}
            </h2>
            {!meta && !error ? (
              <p className="text-sm text-text-muted">{t('Loading Review data…')}</p>
            ) : meta?.reviews.length ? (
              <ul className="divide-y divide-border-color">
                {meta.reviews.map((review) => (
                  <li key={review.id}>
                    <Link
                      href={`/review/${review.id}`}
                      className="flex items-center justify-between gap-3 py-2.5 no-underline hover:no-underline group"
                    >
                      <span className="min-w-0">
                        <span className="block text-sm text-text-primary truncate group-hover:text-accent-green">{label(review.title)}</span>
                        <span className="block text-[11px] text-text-muted font-mono">
                          {new Date(review.createdAt).toLocaleString(locale)} {" "}{t("· by")}{" "} {review.requestedBy} · {label(review.source)}
                        </span>
                      </span>
                      <span className={`badge ${statusClass(review.status)} shrink-0`}>{label(review.status)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : meta ? (
              <p className="text-xs text-text-muted">{t("No reviews yet. Open a scenario above.")}</p>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}

function ScenarioGrid({
  scenarios,
  busy,
  disabled,
  onOpen,
}: {
  scenarios: Array<{ id: string; title: string; description: string; expectedVerdict: string; selectedAlternativeId: string }>;
  busy: string | null;
  disabled: boolean;
  onOpen: (id: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const label = useUiLabel();
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {scenarios.map((s) => (
        <button
          key={s.id}
          type="button"
          disabled={disabled || busy !== null}
          onClick={() => onOpen(s.id)}
          className="card min-w-0 !p-4 text-left lift disabled:opacity-60 disabled:cursor-not-allowed group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs text-accent-green">{s.id}</span>
          </div>
          <h4 className="text-sm font-semibold text-text-primary mt-2">{label(s.title)}</h4>
          <p className="text-xs text-text-secondary mt-1">{label(s.description)}</p>
          <div className="flex flex-wrap gap-2 items-center justify-between mt-3 text-[11px] text-text-muted font-mono">
            <span>
              {t("picks")}{" "} {label(s.selectedAlternativeId)}
              <span className="text-text-muted"> {" "}{t("· fixture target")}{" "} {label(s.expectedVerdict)}</span>
            </span>
            {busy === s.id ? (
              <Loader2 className="w-4 h-4 animate-spin text-accent-green" />
            ) : (
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
            )}
          </div>
        </button>
      ))}
    </div>
  );
}
