'use client';

import { useState } from 'react';
import { BookOpen, ChevronDown, Link2, Loader2, Lock, ShieldCheck, Sparkles, Star } from 'lucide-react';
import { useLocale, useT, useUiLabel } from '@/lib/i18n/client';
import { localizeReviewText } from '@/lib/i18n/review-text';
import type { ReviewDetail } from '@/lib/review/review-queries';
import type { ExplanationOutput } from '@/lib/review/types';
import type { PublicActor, ReviewMeta } from '../shared';
import { Panel, useAction, ErrorLine, short, type Call } from './review-panel';

export function ExplanationPanel({
  detail,
  actor,
  meta,
  onCall,
  onCite,
}: {
  detail: ReviewDetail;
  actor: PublicActor | null;
  meta: ReviewMeta | null;
  onCall: Call;
  onCite: (id: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const label = useUiLabel();
  const { busy, error, run } = useAction();
  const [mode, setMode] = useState<'direct' | 'rag'>('rag');
  const [showRejected, setShowRejected] = useState(false);
  const canAct = actor?.role === 'requester' || actor?.role === 'approver';
  const hosted = meta?.provider.id === 'anthropic';
  const available = !hosted || meta.provider.configured;
  const selection = { provider: meta?.provider.id, model: meta?.provider.model,
    evidenceHash: detail.snapshot.evidenceHash, snapshotId: detail.snapshot.id };
  const consent = detail.consents.find((c) => !c.revokedAt && c.evidenceHash === selection.evidenceHash && c.provider === selection.provider
    && (!hosted || (c.actorId === actor?.id && c.model === selection.model && c.snapshotId === selection.snapshotId)));
  const latest = detail.explanations[0];
  const structured = latest?.output?.kind === 'structured-review' && typeof latest.output.text === 'string'
    ? latest.output.text as string : null;
  const output = structured ? null : latest?.output as ExplanationOutput | null;
  const checks = new Map(latest?.validation.claimChecks.map((c) => [c.claimId, c]) ?? []);
  const supportedClaims = output?.claims.filter((c) => checks.get(c.id)?.support === 'supported') ?? [];
  const hiddenClaims = output?.claims.filter((c) => checks.get(c.id)?.support !== 'supported') ?? [];
  const engineChoice = detail.snapshot.plan.alternatives.find((a) => a.recommended)?.id;

  return (
    <Panel
      id="explanation"
      title={t("Grounded explanation")}
      icon={<Sparkles className="w-4 h-4 text-accent-purple" />}
      aside={
        meta && (
          <span className="text-[11px] font-mono text-text-muted">
            {meta.provider.id} · {meta.provider.model} · {label(meta.provider.local ? 'local' : 'remote')}
          </span>
        )
      }
    >
      <div className="rounded-lg border border-border-color p-3 text-xs space-y-2">
        <p className="flex items-center gap-2 text-text-primary font-medium">
          <Lock className="w-3.5 h-3.5" /> {" "}{t("Consent")}
          <span className={`badge ${consent ? 'badge-green' : 'badge-yellow'} !text-[10px]`}>{consent ? (locale === "ko" ? consent.actorId + " 동의" : `granted by ${consent.actorId}`) : t("not granted")}</span>
        </p>
        <p className="text-text-secondary">
          {hosted ? t('Generating sends authorized, redacted facts to Anthropic and may incur a charge. Recovery approval remains separate.')
            : t('Send the authorized facts only after consent. The approval and execution steps remain separate.')}
          {' '}{meta?.provider.model && <b>{meta.provider.model}{' · '}</b>}
          {t('Evidence fingerprint')}{' '}<code className="text-xs">{short(detail.snapshot.evidenceHash)}</code>
        </p>
        <div className="flex gap-2">
          {consent ? (
            <button type="button" className="btn !py-1 !text-xs" disabled={!canAct || busy !== null} onClick={() => run('revoke', () => onCall('consent', { action: 'revoke' }))}>
              {t("Revoke consent")}
            </button>
          ) : (
            <button type="button" className="btn btn-primary !py-1 !text-xs" disabled={!canAct || !available || !meta || busy !== null} onClick={() => run('grant', () => onCall('consent', { action: 'grant', ...selection }))}>
              {t("Grant consent for this evidence")}
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex max-w-full flex-wrap rounded-lg border border-border-color p-0.5 text-xs" role="radiogroup" aria-label={t("Context mode")}>
          {(['rag', 'direct'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => setMode(m)}
              className={`min-h-11 px-3 py-1 rounded-md ${mode === m ? 'bg-bg-tertiary text-text-primary' : 'text-text-secondary'}`}
            >
              {m === 'rag' ? t("RAG (pinned + BM25)") : t("Direct injection")}
            </button>
          ))}
        </div>
        <button type="button" className="btn" disabled={!canAct || !available || !consent || busy !== null} onClick={() => run('explain', () => onCall('explain', { mode, ...selection }))}>
          {busy === 'explain' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          {busy === 'explain' ? t(hosted ? 'Claude is generating…' : 'Model running locally…') : t("Generate explanation")}
        </button>
        {!available ? <span className="text-[11px] text-text-muted">{t('Claude is unavailable. Review the evidence locally.')}</span>
          : !consent && <span className="text-[11px] text-text-muted">{t("Grant consent first.")}</span>}
      </div>
      <ErrorLine error={error} />

      {structured ? (
        <pre className="text-xs text-text-primary whitespace-pre-wrap [overflow-wrap:anywhere] rounded-lg border border-border-color p-3">{localizeReviewText(locale, structured)}</pre>
      ) : (
        <details open={!latest || latest.status !== 'accepted'} className="rounded-lg border border-border-color p-3">
          <summary className="cursor-pointer text-sm text-text-primary">{t("Verified evidence and inspection")}</summary>
          <pre className="mt-2 text-xs text-text-primary whitespace-pre-wrap [overflow-wrap:anywhere]">{localizeReviewText(locale, detail.evidenceInspection)}</pre>
        </details>
      )}
      {!latest ? (
        <p className="text-xs text-text-muted">{t("No explanation yet. The review can proceed on deterministic evidence alone.")}</p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
            <span className={`badge ${latest.status === 'accepted' ? 'badge-green' : latest.status === 'inspection' ? 'badge-yellow' : 'badge-red'}`}>{label(latest.status)}</span>
            <span className="text-text-muted">
              {label(latest.mode)} · {latest.model} · {latest.promptTokens ?? '?'} {" "}{t("prompt tok ·")}{" "} {latest.outputTokens ?? '?'} {" "}{t("out tok ·")}{' '}
              {latest.latencyMs != null ? `${(latest.latencyMs / 1000).toFixed(1)}s` : '?'} · {latest.contextIds.length} {" "}{t("context items")}
            </span>
          </div>

          {latest.status === 'inspection' && <p className="text-xs text-text-secondary">{t("Model skipped. The available evidence requires local inspection.")}</p>}
          {latest.status !== 'accepted' && latest.status !== 'inspection' && (
            <div className="rounded-lg border border-accent-red/40 p-3 text-xs space-y-1">
              <p className="text-accent-red font-medium flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" /> {" "}{t("Explanation withheld (fail-closed)")}
              </p>
              {[...new Set([...latest.validation.rejectionReasons, ...latest.validation.forbidden, ...latest.validation.schemaErrors])].filter((r) => r !== latest.errorMessage).map((r) => (
                <p key={r} className="text-text-secondary font-mono">· {label(r)}</p>
              ))}
              {latest.errorMessage && <p className="text-text-secondary font-mono">· {label(latest.errorMessage)}</p>}
              {latest.rawOutput && (
                <details className="pt-1">
                  <summary className="cursor-pointer text-text-muted">{t("Raw model output (audit only, redacted, not an explanation)")}</summary>
                  <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded bg-bg-tertiary p-2 text-[11px] text-text-muted">
                    {latest.rawOutput}
                  </pre>
                </details>
              )}
            </div>
          )}
          {(latest.validation.normalizations?.length ?? 0) > 0 && (
            <p className="text-[11px] text-text-muted font-mono">
              {t("normalized scalars:")}{" "} {latest.validation.normalizations!.join('; ')}
            </p>
          )}

          {latest.status === 'accepted' && output && (
            <div className="space-y-3">
              <p className="text-sm text-text-primary leading-relaxed">{output.summary}</p>
              <ul className="space-y-2">
                {supportedClaims.map((claim) => (
                  <li key={claim.id} className="rounded-lg border border-border-color p-3">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      {claim.key && <Star className="w-3.5 h-3.5 text-accent-yellow" aria-label={t("key claim")} />}
                      <span className="badge badge-blue !text-[10px]">{claim.type}</span>
                      <span className="text-text-muted">{t("confidence")}{" "} {claim.confidence}</span>
                      <span className="badge badge-green !text-[10px]">{t("supported")}</span>
                    </div>
                    <p className="text-sm text-text-primary mt-1.5">{claim.text}</p>
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {claim.citations.map((cite) => (
                        <button
                          key={cite}
                          type="button"
                          onClick={() => onCite(cite)}
                          className="flex items-center gap-1 rounded border border-border-strong px-1.5 py-0.5 font-mono text-[10px] text-accent-green hover:bg-bg-tertiary"
                          title={cite.startsWith('K') ? t("runbook chunk") : t("show evidence")}
                        >
                          {cite.startsWith('K') ? <BookOpen className="w-3 h-3" /> : <Link2 className="w-3 h-3" />}
                          {cite}
                        </button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
              {hiddenClaims.length > 0 && (
                <div className="text-xs">
                  <button type="button" onClick={() => setShowRejected((v) => !v)} className="flex items-center gap-1 text-text-secondary hover:text-text-primary">
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showRejected ? 'rotate-180' : ''}`} />
                    {hiddenClaims.length} {" "}{t("unsupported non-key claim(s) hidden")}
                  </button>
                  {showRejected && (
                    <ul className="mt-2 space-y-1">
                      {hiddenClaims.map((claim) => (
                        <li key={claim.id} className="text-text-muted line-through decoration-accent-red/60">
                          {claim.text} <span className="no-underline font-mono">({checks.get(claim.id)?.reasons.join('; ')})</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              <div className="rounded-lg border border-accent-yellow/30 p-3 text-xs">
                <p className="text-accent-yellow font-medium mb-1">{t("Uncertainty")}</p>
                <ul className="list-disc pl-4 text-text-secondary space-y-0.5">
                  {output.uncertainties.map((u) => (
                    <li key={u}>{u}</li>
                  ))}
                </ul>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 text-xs">
                <div className="rounded-lg border border-border-color p-3">
                  <p className="text-text-muted">{t("Model leans to")}</p>
                  <p className="font-mono text-text-primary">{output.recommendedAlternativeId ?? t("no recommendation")}</p>
                  {output.recommendedAlternativeId && engineChoice && output.recommendedAlternativeId !== engineChoice && (
                    <p className="text-accent-yellow mt-1">{t("Differs from engine recommendation (")}{engineChoice}).</p>
                  )}
                </div>
                <div className="rounded-lg border border-border-color p-3">
                  <p className="text-text-muted">{t("Human decision needed")}</p>
                  <p className="text-text-primary">{output.humanDecisionNeeded}</p>
                </div>
              </div>
            </div>
          )}

          {detail.explanations.length > 1 && (
            <details className="text-xs">
              <summary className="cursor-pointer text-text-secondary">{t("History (")}{detail.explanations.length})</summary>
              <ul className="mt-2 font-mono text-[11px] text-text-muted space-y-0.5">
                {detail.explanations.map((e) => (
                  <li key={e.id}>
                    {new Date(e.createdAt).toLocaleTimeString(locale)} · {label(e.mode)} · {label(e.status)} {" "}{t("· key unsupported")}{" "} {e.validation.unsupportedKeyClaims}/{e.validation.keyClaims} ·{' '}
                    {e.promptTokens ?? '?'} {" "}{t("tok ·")}{" "} {e.latencyMs ?? '?'} ms
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </Panel>
  );
}
