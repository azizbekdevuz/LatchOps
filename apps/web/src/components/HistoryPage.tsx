'use client';
import { useLocale, useT, useUiLabel } from '@/lib/i18n/client';

import { useState, useEffect, useRef } from 'react';
import { Search, ChevronRight, CheckCircle, XCircle, GitBranch, Calendar, Clock, AlertCircle } from 'lucide-react';
import { Badge } from './ui/badge';
import { Header } from './Header';

interface SessionLog {
  id: string;
  createdAt: string;
  title: string | null;
  status: string;
  analysis: {
    incidentType: string;
    summary: string | null;
  } | null;
  traces: Array<{
    stage: string;
    createdAt: string;
    success: boolean;
  }>;
}

interface HistoryPageProps {
  onNavigateToSession: (id: string) => void;
}

export function HistoryPage({ onNavigateToSession }: HistoryPageProps) {
  const t = useT();
  const locale = useLocale();
  const label = useUiLabel();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLog, setSelectedLog] = useState<SessionLog | null>(null);
  const [sessions, setSessions] = useState<SessionLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const hasSelection = selectedLog !== null;

  useEffect(() => {
    if (hasSelection) dialog.current?.showModal();
  }, [hasSelection]);

  useEffect(() => {
    loadSessions();
  }, []);

  const loadSessions = async () => {
    try {
      const response = await fetch('/api/sessions');
      if (!response.ok) {
        throw new Error('Failed to load sessions');
      }
      const data = await response.json();
      setSessions(data.sessions || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sessions');
    } finally {
      setLoading(false);
    }
  };

  const filteredSessions = sessions.filter(session =>
    (session.title?.toLowerCase().includes(searchQuery.toLowerCase()) || false) ||
    (session.analysis?.incidentType?.toLowerCase().includes(searchQuery.toLowerCase()) || false) ||
    session.createdAt.includes(searchQuery)
  );

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString(locale, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const getIssueTypeLabel = (issueType: string | undefined) => {
    switch (issueType) {
      case 'merge_conflict': return 'Merge Conflict';
      case 'detached_head': return 'Detached HEAD';
      case 'rebase_in_progress': return 'Rebase';
      case 'dirty_worktree': return 'Uncommitted Changes';
      case 'clean': return 'Clean';
      default: return issueType || 'Unknown';
    }
  };

  const getIssueTypeVariant = (issueType: string | undefined): 'warning' | 'info' | 'purple' | 'success' | 'secondary' => {
    switch (issueType) {
      case 'merge_conflict': return 'warning';
      case 'detached_head': return 'info';
      case 'rebase_in_progress': return 'purple';
      case 'clean': return 'success';
      default: return 'secondary';
    }
  };

  const getStatusVariant = (status: string): 'success' | 'error' | 'warning' | 'info' => {
    switch (status) {
      case 'resolved': return 'success';
      case 'ready': return 'success';
      case 'error': return 'error';
      case 'analyzing': return 'warning';
      default: return 'info';
    }
  };

  const getTraceSteps = (traces: SessionLog['traces']) => {
    const stageOrder = [
      'snapshot_validated',
      'signals_computed',
      'incident_classified',
      'plan_generated',
      'verification_completed',
    ];
    const stageLabels: Record<string, string> = {
      snapshot_validated: 'Snapshot validated',
      signals_computed: 'Signals computed',
      incident_classified: 'Incident classified',
      plan_generated: 'Plan generated',
      verification_completed: 'Verification completed',
    };

    return stageOrder.map(stage => ({
      stage,
      label: stageLabels[stage] || stage,
      trace: traces.find(t => t.stage === stage),
    }));
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--bg-primary)]">
        <Header />
        <main id="main-content" tabIndex={-1} className="flex items-center justify-center py-20" role="status">
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-[var(--accent-blue)] border-t-transparent rounded-full animate-spin" />
            <p className="text-[var(--text-secondary)]">{t("Loading sessions...")}</p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-primary)]">
      <Header />

      <main id="main-content" tabIndex={-1} className="max-w-6xl mx-auto px-4 py-8 sm:px-6">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-2xl font-bold text-[var(--text-primary)] mb-2">{t("Recovery History")}</h1>
          <p className="text-[var(--text-secondary)]">
            {t("View past recovery sessions and agent decision traces")}
          </p>
        </div>

        {/* Search Bar */}
        <div className="mb-6 relative max-w-md">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)]" />
          <input
            type="text"
            aria-label={t('Search recovery history')}
            name="history-search"
            placeholder={t('Search by title, issue type...')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg pl-11 pr-4 py-2.5 text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-blue)] transition-colors text-sm"
          />
        </div>

        {error && (
          <div role="alert" className="mb-6 p-4 bg-[rgba(248,81,73,0.1)] border border-[var(--accent-red)] rounded-lg text-[var(--accent-red)] flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />
            {label(error)}
          </div>
        )}

        {/* Sessions List */}
        {error ? null : filteredSessions.length === 0 ? (
          <div className="bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg p-12 text-center">
            <GitBranch className="w-12 h-12 text-[var(--text-muted)] mx-auto mb-4" />
            <h3 className="text-lg font-medium text-[var(--text-primary)] mb-2">
              {sessions.length === 0 ? t("No recovery sessions yet") : t("No sessions match your search")}
            </h3>
            <p className="text-[var(--text-secondary)] text-sm">
              {sessions.length === 0
                ? t("Upload a snapshot from the dashboard to start your first recovery session.")
                : t("Try adjusting your search terms.")}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredSessions.map((session) => (
              <button
                key={session.id}
                type="button"
                aria-haspopup="dialog"
                className="block w-full rounded-lg border border-border-color bg-bg-secondary p-4 text-left transition-colors hover:border-accent-blue/50"
                onClick={() => setSelectedLog(session)}
              >
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-4">
                    <span className="flex items-center gap-2 text-[var(--text-muted)] text-sm">
                      <Calendar className="w-4 h-4" />
                      <span>{formatDate(session.createdAt)}</span>
                    </span>
                    <span className="flex min-w-0 items-center gap-2">
                      <GitBranch className="w-4 h-4 text-[var(--text-muted)]" />
                      <span className="break-all font-medium text-accent-blue">
                        {session.title || session.id.slice(0, 12)}
                      </span>
                    </span>
                    {session.analysis && (
                      <Badge variant={getIssueTypeVariant(session.analysis.incidentType)}>
                        {label(getIssueTypeLabel(session.analysis.incidentType))}
                      </Badge>
                    )}
                  </span>
                  <span className="flex items-center gap-3">
                    <Badge variant={getStatusVariant(session.status)}>
                      {session.status === 'resolved' || session.status === 'ready' ? (
                        <CheckCircle className="w-3 h-3" />
                      ) : session.status === 'error' ? (
                        <XCircle className="w-3 h-3" />
                      ) : (
                        <Clock className="w-3 h-3" />
                      )}
                      {locale === 'ko' ? label(session.status) : session.status.charAt(0).toUpperCase() + session.status.slice(1)}
                    </Badge>
                    <ChevronRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent-blue)] transition-colors" />
                  </span>
                </span>
                {session.analysis?.summary && (
                  <span className="mt-2 block text-sm text-[var(--text-secondary)] line-clamp-1">
                    {session.analysis.summary}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </main>

      {/* Detail Modal */}
      {selectedLog && (
        <dialog
          ref={dialog}
          aria-labelledby="session-dialog-title"
          className="m-auto w-[calc(100%-2rem)] max-w-2xl rounded-xl border border-border-color bg-bg-secondary text-text-primary backdrop:bg-black/70"
          onClose={() => setSelectedLog(null)}
        >
          <div
            className="flex max-h-[85dvh] flex-col overflow-hidden"
          >
            {/* Modal Header */}
            <div className="border-b border-[var(--border-color)] p-6">
              <div className="flex items-start justify-between mb-3">
                <div>
                  <h2 id="session-dialog-title" className="text-lg font-semibold text-[var(--text-primary)]">
                    {selectedLog.title || t("Recovery Session")}
                  </h2>
                  <p className="text-sm text-[var(--text-secondary)] mt-1">
                    {selectedLog.analysis?.summary || t("No summary available")}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={t('Close')}
                  onClick={() => dialog.current?.close()}
                  className="grid size-11 shrink-0 place-items-center text-text-muted hover:text-text-primary"
                >
                  <XCircle className="w-5 h-5" />
                </button>
              </div>

              <div className="flex items-center gap-3 flex-wrap">
                <div className="flex items-center gap-1.5 text-sm text-[var(--text-muted)]">
                  <Calendar className="w-3.5 h-3.5" />
                  {formatDate(selectedLog.createdAt)}
                </div>
                {selectedLog.analysis && (
                  <Badge variant={getIssueTypeVariant(selectedLog.analysis.incidentType)}>
                    {label(getIssueTypeLabel(selectedLog.analysis.incidentType))}
                  </Badge>
                )}
                <Badge variant={getStatusVariant(selectedLog.status)}>
                  {locale === 'ko' ? label(selectedLog.status) : selectedLog.status.charAt(0).toUpperCase() + selectedLog.status.slice(1)}
                </Badge>
              </div>
            </div>

            {/* Trace Pipeline */}
            <div className="flex-1 overflow-y-auto p-6">
              <h3 className="text-sm font-medium text-[var(--text-muted)] uppercase tracking-wide mb-4">
                {t("Deterministic Pipeline Trace")}
              </h3>
              <div className="space-y-4">
                {getTraceSteps(selectedLog.traces).map((step, index) => (
                  <div key={step.stage} className="flex gap-4">
                    <div className="flex flex-col items-center">
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${
                          step.trace
                            ? 'bg-[var(--accent-green)]/20 text-[var(--accent-green)]'
                            : 'bg-[var(--bg-tertiary)] text-[var(--text-muted)]'
                        }`}
                      >
                        {index + 1}
                      </div>
                      {index < 4 && (
                        <div className={`w-0.5 h-full mt-2 ${
                          step.trace ? 'bg-[var(--accent-green)]/30' : 'bg-[var(--border-color)]'
                        }`} />
                      )}
                    </div>
                    <div className="flex-1 pb-4">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="font-medium text-[var(--text-primary)]">{label(step.label)}</span>
                        {step.trace && (
                          <Badge variant={step.trace.success ? 'success' : 'error'} className="text-xs">{step.trace.success ? t('Done') : t('Failed')}</Badge>
                        )}
                      </div>
                      {step.trace ? (
                        <p className="text-sm text-[var(--text-secondary)]">
                          {step.trace.success ? t('Completed') : t('Failed')} ·{' '}
                          {new Date(step.trace.createdAt).toLocaleTimeString(locale)}
                        </p>
                      ) : (
                        <p className="text-sm text-text-muted">{t('Not executed')}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="border-t border-[var(--border-color)] p-4 flex justify-end gap-3">
              <button
                onClick={() => dialog.current?.close()}
                className="px-4 py-2 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
              >
                {t("Close")}
              </button>
              <button
                onClick={() => {
                  setSelectedLog(null);
                  onNavigateToSession(selectedLog.id);
                }}
                className="px-4 py-2 text-sm bg-[var(--accent-green)] text-white rounded-lg hover:bg-[var(--accent-green)]/90 transition-colors"
              >
                {t("Open Session")}
              </button>
            </div>
          </div>
        </dialog>
      )}
    </div>
  );
}
