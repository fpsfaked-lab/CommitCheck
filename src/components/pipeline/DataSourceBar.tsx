import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CircleDashed,
  Database,
  Download,
  FlaskConical,
  RotateCcw,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type {
  DashboardMetrics,
  LastImportErrorState,
  WorkspaceMode,
  WorkspaceState,
} from '../../types/domain';
import { deriveWorkspaceDataState } from '../../engine/dataSourceState';
import { downloadRawCsvContent } from '../../utils/csv';
import { formatTimestamp } from '../../utils/date';

interface DataSourceBarProps {
  mode: WorkspaceMode;
  workspace: WorkspaceState;
  savedRealWorkspace: WorkspaceState | null;
  dashboard: DashboardMetrics;
  lastImportError: LastImportErrorState | null;
  isOnPipelinePage: boolean;
  onOpenPipeline: () => void;
  onLoadDemo: () => void;
  onReturnToReal: () => void;
  onDismissError: () => void;
}

export function DataSourceBar({
  mode,
  workspace,
  savedRealWorkspace,
  dashboard,
  lastImportError,
  isOnPipelinePage,
  onOpenPipeline,
  onLoadDemo,
  onReturnToReal,
  onDismissError,
}: DataSourceBarProps) {
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  const status = deriveWorkspaceDataState({
    mode,
    workspace,
    dashboard,
    lastImportError,
  });

  const savedRealCounts = savedRealWorkspace
    ? {
        suppliers: savedRealWorkspace.suppliers.length,
        commitments: savedRealWorkspace.commitments.length,
      }
    : null;
  const hasSavedRealRecords = Boolean(
    savedRealCounts && (savedRealCounts.suppliers > 0 || savedRealCounts.commitments > 0)
  );

  const latestAudit =
    mode === 'real' && workspace.importHistory && workspace.importHistory.length > 0
      ? workspace.importHistory[0]
      : null;

  const containerStyle =
    status.tone === 'error'
      ? 'bg-red-50/90 border-slate-200 border-l-[3px] border-l-red-700 text-slate-900'
      : status.tone === 'demo'
        ? 'bg-amber-50/80 border-slate-200 border-l-[3px] border-l-amber-600 text-slate-900'
        : status.tone === 'insufficient'
          ? 'bg-slate-50 border-slate-200 border-l-[3px] border-l-slate-500 text-slate-900'
          : 'bg-white border-slate-200 border-l-[3px] border-l-emerald-700 text-slate-900';

  const labelToneClass =
    status.tone === 'error'
      ? 'text-red-800'
      : status.tone === 'demo'
        ? 'text-amber-900'
        : status.tone === 'insufficient'
          ? 'text-slate-700'
          : 'text-emerald-800';

  const Icon =
    status.tone === 'error'
      ? XCircle
      : status.tone === 'demo'
        ? FlaskConical
        : status.tone === 'insufficient'
          ? CircleDashed
          : ShieldCheck;

  const isAlert = status.state === 'IMPORT_ERROR';

  return (
    <section
      aria-label="Workspace data source status"
      role={isAlert ? 'alert' : 'status'}
      aria-live={isAlert ? 'assertive' : 'polite'}
      className={`mb-5 border rounded-sm px-4 py-2.5 no-print ${containerStyle}`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <Icon
            className={`w-4 h-4 shrink-0 mt-0.5 ${labelToneClass}`}
            aria-hidden="true"
          />
          <div className="min-w-0 text-xs leading-relaxed">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span
                className={`font-mono text-[11px] font-bold tracking-[0.06em] uppercase shrink-0 ${labelToneClass}`}
              >
                {status.codeLabel}
              </span>
              <span className="text-slate-300 select-none" aria-hidden="true">
                ·
              </span>
              <span className="font-semibold text-slate-900">{status.headline}</span>
              {status.state === 'REAL_DATA' && latestAudit && (
                <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                  (Last import: {formatTimestamp(latestAudit.importedAt)})
                </span>
              )}
              {status.state === 'DEMO_DATA' && hasSavedRealRecords && savedRealCounts && (
                <span className="text-[11px] text-amber-900/90 font-mono tabular-nums">
                  (My Workspace preserved: {savedRealCounts.suppliers} suppliers,{' '}
                  {savedRealCounts.commitments} POs)
                </span>
              )}
            </div>
            <p className="text-slate-600 mt-0.5">{status.description}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 pl-6 lg:pl-0">
          {status.state === 'IMPORT_ERROR' && lastImportError && (
            <>
              {lastImportError.rejectedCsvContent && (
                <button
                  type="button"
                  onClick={() =>
                    downloadRawCsvContent(
                      `rejected-rows-${lastImportError.fileName.replace(/\.[^.]+$/, '')}.csv`,
                      lastImportError.rejectedCsvContent!
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-900 bg-white border border-red-300 rounded hover:bg-red-50 transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Download rejected rows
                  {lastImportError.rejectedCount ? ` (${lastImportError.rejectedCount})` : ''}
                </button>
              )}
              {!isOnPipelinePage && (
                <button
                  type="button"
                  onClick={onOpenPipeline}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Retry import
                </button>
              )}
              {lastImportError.technicalDetails && (
                <button
                  type="button"
                  onClick={() => setShowDiagnostics((v) => !v)}
                  aria-expanded={showDiagnostics}
                  aria-controls="import-error-diagnostics"
                  className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 transition-colors whitespace-nowrap"
                >
                  Diagnostics
                  {showDiagnostics ? (
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onDismissError}
                aria-label="Dismiss import error notice"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-red-100/70 transition-colors"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </>
          )}

          {status.state === 'DEMO_DATA' && (
            <>
              <button
                type="button"
                onClick={onReturnToReal}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <Database className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                Return to My Workspace
              </button>
              {!isOnPipelinePage && (
                <button
                  type="button"
                  onClick={onOpenPipeline}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded transition-colors whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  Import CSV
                </button>
              )}
            </>
          )}

          {(status.state === 'REAL_DATA' || status.state === 'INSUFFICIENT_DATA') && (
            <>
              {!isOnPipelinePage && (
                <button
                  type="button"
                  onClick={onOpenPipeline}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  Import CSV
                </button>
              )}
              <button
                type="button"
                onClick={onLoadDemo}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors whitespace-nowrap"
              >
                <FlaskConical className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                Load Demo Workspace
              </button>
            </>
          )}
        </div>
      </div>

      {status.state === 'IMPORT_ERROR' &&
        lastImportError?.technicalDetails &&
        showDiagnostics && (
          <div
            id="import-error-diagnostics"
            className="mt-2.5 ml-6 p-2.5 bg-white border border-red-200 rounded text-[11px] font-mono text-slate-700 overflow-x-auto"
          >
            <p className="text-slate-500 mb-1">
              File: {lastImportError.fileName} · Source:{' '}
              {lastImportError.sourceType === 'csv' ? 'CSV upload' : 'JSON backup'} · Time:{' '}
              {formatTimestamp(lastImportError.occurredAt)}
            </p>
            <p className="whitespace-pre-wrap break-words">{lastImportError.technicalDetails}</p>
          </div>
        )}
    </section>
  );
}
