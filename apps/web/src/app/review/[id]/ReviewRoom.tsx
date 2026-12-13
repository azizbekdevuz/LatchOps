'use client';
import { useT, useUiLabel } from '@/lib/i18n/client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Loader2, ShieldAlert } from 'lucide-react';
import type { ReviewDetail } from '@/lib/review/review-queries';
import { ActorSwitcher, api, statusClass, useActorToken, useReviewMeta } from '../shared';
import { AuditPanel, DecisionPanel, EvidencePanel, ExecutionPanel, PlanPanel, RunbookPanel } from './panels';
import { ExplanationPanel } from './ExplanationPanel';

const STEPS = [
  { key: 'evidence', label: 'Evidence', target: 'evidence' },
  { key: 'explanation', label: 'Explanation', target: 'explanation' },
  { key: 'decision', label: 'Decision', target: 'decision' },
  { key: 'run', label: 'Isolated run', target: 'run' },
] as const;

function progress(detail: ReviewDetail): Record<(typeof STEPS)[number]['key'], 'done' | 'current' | 'todo' | 'blocked' | 'optional'> {
  const accepted = detail.explanations.some((e) => e.status === 'accepted');
  const decision = detail.decisions[0];
  const execution = detail.executions[0];
  return {
    evidence: 'done',
    explanation: accepted ? 'done' : 'optional',
    decision: decision ? (decision.decision === 'approve' ? 'done' : 'blocked') : 'current',
    run:
      detail.incident.status === 'uncertain'
        ? 'blocked'
        : detail.incident.status === 'executing'
          ? 'current'
          : execution
            ? execution.verdict === 'VERIFIED'
              ? 'done'
              : 'blocked'
            : decision?.decision === 'approve'
              ? 'current'
              : 'todo',
  };
}

export function ReviewRoom({ id }: { id: string }) {
  const t = useT();
  const uiLabel = useUiLabel();
  const { meta, error: metaError, reload: reloadMeta } = useReviewMeta();
  const { token, setToken, actor } = useActorToken(meta?.actors, meta?.actor);
  const [detail, setDetail] = useState<ReviewDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!token) return;
    try {
      setDetail(await api<ReviewDetail>(`/api/review/incidents/${id}`, token));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load');
    }
  }, [id, token]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const focusCitation = useCallback((citationId: string) => {
    setHighlight(citationId);
    if (citationId.startsWith('K')) {
      const runbook = document.getElementById('review-runbook');
      if (runbook instanceof HTMLDetailsElement) runbook.open = true;
    }
    const elementId = citationId.startsWith('K') ? `kb-${citationId}` : `ev-${citationId}`;
    document.getElementById(elementId)?.scrollIntoView({ block: 'center' });
  }, []);

  const call = useCallback(
    async (path: string, body: unknown) => {
      await api(`/api/review/incidents/${id}/${path}`, token, { method: 'POST', body: JSON.stringify(body) });
      await reload();
    },
    [id, token, reload],
  );

  const steps = detail ? progress(detail) : null;

  return (
    <div className="relative">
      <div className="absolute inset-0 bg-grid pointer-events-none" aria-hidden="true" />
      <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 pt-6 pb-20 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link href="/review" className="text-xs text-text-secondary hover:text-text-primary flex items-center gap-1 no-underline">
            <ArrowLeft className="w-3.5 h-3.5" /> {" "}{t("All reviews")}
          </Link>
          {meta && <ActorSwitcher actors={meta.actors} token={token} onChange={(value) => { setToken(value); if (!meta.demoActors) void reloadMeta(); }} demo={meta.demoActors} />}
        </div>

        {(error || metaError) && (
          <div className="card !p-4 text-sm text-accent-red flex items-center gap-2" role="alert">
            <ShieldAlert className="w-4 h-4" /> {uiLabel(error ?? metaError ?? '')}
          </div>
        )}

        {!detail ? (error || metaError ? null : (
          <div className="flex items-center gap-2 text-text-secondary text-sm py-20 justify-center">
            <Loader2 className="w-4 h-4 animate-spin" /> {" "}{t("Loading review…")}
          </div>
        )) : (
          <>
            <header className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="badge badge-red">{uiLabel(detail.incident.incidentType)}</span>
                <span className={`badge ${statusClass(detail.incident.status)}`}>{uiLabel(detail.incident.status)}</span>
                <span className="badge badge-blue">{detail.incident.source === 'scenario' ? t("isolated fixture repository") : t("CLI import · read-only")}</span>
                <span className="text-text-muted font-mono">{t("requested by")}{" "} {detail.incident.requestedBy}</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-semibold text-text-primary">{uiLabel(detail.incident.title)}</h1>
              {detail.incident.status === 'uncertain' && (
                <p className="rounded-lg border border-accent-yellow/50 bg-bg-secondary px-3 py-2 text-sm text-text-primary" role="status">
                  {t("The isolated run passed the point where its commands may have started, but no result was saved. LatchOps will not run them again. Capture the incident again and approve a new review.")}
                </p>
              )}
              {steps && (
                <ol className="flex flex-wrap gap-2" aria-label={t("Review progress")}>
                  {STEPS.map((step, index) => {
                    const state = steps[step.key];
                    const style =
                      state === 'done'
                        ? 'border-accent-green/60 text-accent-green'
                        : state === 'current'
                          ? 'border-accent-blue text-text-primary'
                          : state === 'blocked'
                            ? 'border-accent-yellow/60 text-accent-yellow'
                            : state === 'optional'
                              ? 'border-dashed border-border-strong text-text-muted'
                              : 'border-border-color text-text-muted';
                    const label = step.key === 'explanation' && state === 'optional' ? 'Explanation (optional)' : step.label;
                    return (
                      <li key={step.key}>
                        <button
                          type="button"
                          aria-current={state === 'current' ? 'step' : undefined}
                          className={`flex min-h-11 items-center gap-2 rounded-full border px-3 py-1 text-xs ${style}`}
                          onClick={() => {
                            const panel = document.getElementById(step.target);
                            panel?.focus({ preventScroll: true });
                            panel?.scrollIntoView({ block: 'start' });
                          }}
                        >
                          <span>{String(index + 1).padStart(2, '0')}</span>
                          {uiLabel(label)}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
            </header>

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              <div className="min-w-0 space-y-6 xl:sticky xl:top-20 xl:self-start xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto pr-1">
                <EvidencePanel detail={detail} highlight={highlight} />
                <RunbookPanel highlight={highlight} />
              </div>
              <div className="min-w-0 space-y-6">
                <ExplanationPanel detail={detail} actor={actor} meta={meta} onCall={call} onCite={focusCitation} />
                <PlanPanel detail={detail} />
                <DecisionPanel detail={detail} actor={actor} onCall={call} />
                <ExecutionPanel detail={detail} actor={actor} onCall={call} />
                <AuditPanel detail={detail} />
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
