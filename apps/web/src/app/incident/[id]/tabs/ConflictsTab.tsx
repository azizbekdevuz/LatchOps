'use client';
import { useLocale, useT } from '@/lib/i18n/client';

import { useState } from 'react';
import { CheckCircle, AlertTriangle } from 'lucide-react';
import type { IncidentData } from '../incident-data';

export default function ConflictsTab({ data }: { data: IncidentData }) {
  const t = useT();
  const locale = useLocale();
  const conflictFiles = data.conflicts;
  const [selectedFileId, setSelectedFileId] = useState<string | null>(conflictFiles[0]?.id || null);
  const selectedFile = conflictFiles.find((f) => f.id === selectedFileId);

  if (conflictFiles.length === 0) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <CheckCircle className="w-12 h-12 mx-auto mb-4 text-green-500" />
          <h2 className="text-xl font-semibold mb-2">{t("No Conflicts Found")}</h2>
          <p className="text-text-secondary">{t("There are no unmerged files captured in this snapshot.")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <div className="min-w-0 self-start bg-bg-secondary border border-border-color rounded-lg overflow-hidden">
        <div className="p-3 border-b border-border-color">
          <h3 className="text-sm font-medium text-text-muted">{t("Conflict Files (")}{conflictFiles.length})</h3>
        </div>
        <div className="max-h-64 overflow-y-auto lg:max-h-[60vh]">
          {conflictFiles.map((file) => (
            <button
              key={file.id}
              onClick={() => setSelectedFileId(file.id)}
              className={`w-full text-left p-3 border-b border-border-color hover:bg-bg-tertiary transition-colors ${
                selectedFileId === file.id ? 'bg-bg-tertiary' : ''
              }`}
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-yellow-500 flex-shrink-0" />
                <span className="font-mono text-sm truncate flex-1">{file.path}</span>
              </div>
              <div className="mt-1 text-xs text-text-muted">
                {file.hunks.length} {' '}{t('conflict')}{locale === 'en' && file.hunks.length !== 1 ? 's' : ''}
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="min-w-0 bg-bg-secondary border border-border-color rounded-lg overflow-hidden">
        {selectedFile ? (
          <>
            <div className="p-4 border-b border-border-color">
              <h2 className="break-all font-mono text-lg">{selectedFile.path}</h2>
              <p className="text-sm text-text-muted mt-1">
                {selectedFile.hunks.length} {' '}{t('hunk')}{locale === 'en' && selectedFile.hunks.length !== 1 ? 's' : ''} {' · '}{t('Snapshot conflict excerpts · read-only')}
              </p>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-6">
              {selectedFile.hunks.length === 0 && <p className="text-sm text-text-secondary">{t('No text excerpt was captured for this path. Check the unmerged index locally before choosing how to resolve it.')}</p>}
              {selectedFile.hunks.map((hunk) => (
                <div key={hunk.id} className="border border-border-color rounded-lg overflow-hidden">
                  <div className="p-3 bg-bg-tertiary border-b border-border-color">
                    <span className="text-sm font-medium">{t("Conflict #")}{hunk.index + 1}</span>
                  </div>
                  <div className="grid grid-cols-1 divide-y divide-border-color md:grid-cols-3 md:divide-x md:divide-y-0">
                    <ThreeWayPane title={t('Surrounding context')} tone="text-gray-400" bg="bg-gray-500/10" text={hunk.baseText} />
                    <ThreeWayPane title={t("OURS (current)")} tone="text-green-400" bg="bg-green-500/10" text={hunk.oursText} />
                    <ThreeWayPane title={t("THEIRS (incoming)")} tone="text-blue-400" bg="bg-blue-500/10" text={hunk.theirsText} />
                  </div>
                </div>
              ))}
            </div>

            <div className="p-3 border-t border-border-color bg-bg-tertiary text-xs text-text-muted">
              {t('Resolve conflicts in your editor, follow the recovery plan, and send a new snapshot to verify the result.')}
              {' '}<code className="rounded bg-bg-primary px-1.5 py-0.5">latchops send</code>
            </div>
          </>
        ) : (
          <div className="flex min-h-32 items-center justify-center p-4">
            <p className="text-text-muted">{t("Select a file to view conflicts")}</p>
          </div>
        )}
      </div>
    </div>
  );
}

function ThreeWayPane({ title, tone, bg, text }: { title: string; tone: string; bg: string; text: string }) {
  const t = useT();
  return (
    <div className="flex min-w-0 flex-col">
      <div className={`p-2 text-center text-xs font-medium ${tone} ${bg} border-b border-border-color`}>{title}</div>
      <div className="p-3 font-mono text-xs overflow-x-auto bg-bg-primary">
        <pre className="whitespace-pre-wrap [overflow-wrap:anywhere]">{text || t("(empty)")}</pre>
      </div>
    </div>
  );
}
