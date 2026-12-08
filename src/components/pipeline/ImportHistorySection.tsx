import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  XCircle,
} from 'lucide-react';
import type { ImportAuditEntry, WorkspaceMode, WorkspaceState } from '../../types/domain';
import {
  computeCommitmentDateRange,
  formatDatasetDateRange,
  formatWorkspaceSourceLabel,
  resolveAuditImportedRecordCount,
  resolveAuditSupplierCount,
} from '../../engine/dataSourceState';
import { formatTimestamp } from '../../utils/date';
import { UnavailableSignal } from '../ui/StatusText';

interface ImportHistorySectionProps {
  mode: WorkspaceMode;
  workspace: WorkspaceState;
  savedRealWorkspace: WorkspaceState | null;
}

function StatusCell({ status }: { status: ImportAuditEntry['status'] }) {
  if (status === 'success') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Imported
      </span>
    );
  }
  if (status === 'partial') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Partial
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-800 whitespace-nowrap">
      <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      Failed
    </span>
  );
}

export function ImportHistorySection({
  mode,
  workspace,
  savedRealWorkspace,
}: ImportHistorySectionProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const historySource =
    mode === 'real' ? workspace.importHistory ?? [] : savedRealWorkspace?.importHistory ?? [];
  const latest = historySource[0] ?? null;

  const activeSourceLabel = formatWorkspaceSourceLabel(mode, workspace.dataSource);
  const activeCommitments =
    mode === 'real' ? workspace.commitments : savedRealWorkspace?.commitments ?? [];
  const computedRange = computeCommitmentDateRange(activeCommitments);
  const activeDateRangeLabel = latest?.dateRangeStart || latest?.dateRangeEnd
    ? formatDatasetDateRange(latest.dateRangeStart, latest.dateRangeEnd)
    : computedRange
      ? formatDatasetDateRange(computedRange.start, computedRange.end)
      : 'Unavailable';

  const totalImportedRecords = historySource.reduce(
    (sum, e) => sum + resolveAuditImportedRecordCount(e),
    0
  );
  const totalNewSuppliers = historySource.reduce(
    (sum, e) => sum + e.importedSuppliersCount,
    0
  );

  return (
    <section
      aria-labelledby="import-history-heading"
      className="bg-white border border-slate-200 rounded-md overflow-hidden"
    >
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <History className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <h2 id="import-history-heading" className="text-sm font-bold text-slate-900">
              Data sources &amp; import history
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compact audit log stored locally showing source filename, imported records,
              suppliers, dataset date range, and import timestamp (no personal contact data stored).
            </p>
          </div>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
          {historySource.length} {historySource.length === 1 ? 'run' : 'runs'} logged
        </span>
      </div>

      {/* Transparency summary strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-slate-200 border-b border-slate-200 bg-slate-50/60 text-xs">
        <div className="px-5 py-3 border-r border-slate-200">
          <p className="text-slate-500">Active workspace source</p>
          <p className="font-semibold text-slate-900 mt-1 truncate" title={activeSourceLabel}>
            {activeSourceLabel}
          </p>
        </div>
        <div className="px-5 py-3 lg:border-r border-slate-200">
          <p className="text-slate-500">Latest import timestamp</p>
          <p className="font-mono font-semibold text-slate-900 tabular-nums mt-1">
            {latest ? (
              formatTimestamp(latest.importedAt)
            ) : (
              <UnavailableSignal label="None yet" reason="No imports recorded yet" />
            )}
          </p>
        </div>
        <div className="px-5 py-3 border-r border-slate-200">
          <p className="text-slate-500">Dataset date range</p>
          <p className="font-mono font-semibold text-slate-900 tabular-nums mt-1">
            {activeDateRangeLabel === 'Unavailable' ? (
              <UnavailableSignal
                label="Unavailable"
                reason="No valid dates recorded in imported commitments yet"
                showIcon
              />
            ) : (
              activeDateRangeLabel
            )}
          </p>
        </div>
        <div className="px-5 py-3">
          <p className="text-slate-500">Cumulative imported</p>
          <p className="font-mono font-semibold text-slate-900 tabular-nums mt-1">
            {totalImportedRecords.toLocaleString()} records · {totalNewSuppliers.toLocaleString()}{' '}
            new suppliers
          </p>
        </div>
      </div>

      {historySource.length === 0 ? (
        <div className="px-6 py-8 text-center text-xs text-slate-500">
          <p className="font-medium text-slate-700">No CSV or JSON backup imports recorded yet</p>
          <p className="mt-1">
            Once you confirm a CSV import or restore a JSON backup into My Workspace, its source
            filename, imported record count, supplier count, date range, and timestamp appear here.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-600">
                <th className="py-2.5 pl-6 pr-3">Source filename</th>
                <th className="py-2.5 px-3 text-right">Imported records</th>
                <th className="py-2.5 px-3 text-right">Suppliers</th>
                <th className="py-2.5 px-3">Dataset date range</th>
                <th className="py-2.5 px-3">Import timestamp</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Dup / Rejected</th>
                <th className="py-2.5 pl-3 pr-6 text-right">Warnings</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {historySource.map((entry) => {
                const isExpanded = expandedId === entry.id;
                const importedCount = resolveAuditImportedRecordCount(entry);
                const supplierTotal = resolveAuditSupplierCount(entry);
                const dateRangeText = formatDatasetDateRange(
                  entry.dateRangeStart,
                  entry.dateRangeEnd
                );
                const rejectedTotal = entry.needsCorrectionCount + entry.rejectedCount;
                const hasDetails = entry.warnings.length > 0 || Boolean(entry.summaryMessage);
                return (
                  <tr
                    key={entry.id}
                    className="hover:bg-slate-50/80 transition-colors align-top"
                  >
                    <td className="py-2.5 pl-6 pr-3 min-w-[200px]">
                      <p
                        className="font-mono text-[11px] font-semibold text-slate-900 truncate max-w-[260px]"
                        title={entry.fileName}
                      >
                        {entry.fileName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {entry.sourceType === 'csv' ? 'CSV upload' : 'JSON backup'} ·{' '}
                        {entry.mode === 'replace_my_workspace'
                          ? 'Replaced workspace'
                          : entry.mode === 'json_restore'
                            ? 'Backup restore'
                            : 'Merged'}
                      </p>
                      {isExpanded && hasDetails && (
                        <div
                          id={`audit-details-${entry.id}`}
                          className="mt-2 p-2.5 bg-slate-50 border border-slate-200 rounded text-[11px] text-slate-700 space-y-1.5"
                        >
                          {entry.summaryMessage && (
                            <p className="font-medium text-slate-800">{entry.summaryMessage}</p>
                          )}
                          {entry.warnings.length > 0 ? (
                            <ul className="list-disc pl-4 space-y-0.5 text-slate-600">
                              {entry.warnings.map((w, idx) => (
                                <li key={`${entry.id}-w-${idx}`}>{w}</li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-slate-500">No validation warnings recorded.</p>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <span className="font-semibold text-slate-900">
                        {importedCount.toLocaleString()}
                      </span>
                      {entry.updatedCommitmentsCount > 0 && (
                        <p className="text-[10px] text-slate-500">
                          {entry.importedCommitmentsCount} new · {entry.updatedCommitmentsCount} upd
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      <span className="font-semibold">{supplierTotal.toLocaleString()}</span>
                      {(entry.importedSuppliersCount > 0 || entry.matchedSuppliersCount > 0) && (
                        <p className="text-[10px] text-slate-500">
                          {entry.importedSuppliersCount > 0
                            ? `${entry.importedSuppliersCount} new`
                            : ''}
                          {entry.importedSuppliersCount > 0 && entry.matchedSuppliersCount > 0
                            ? ' · '
                            : ''}
                          {entry.matchedSuppliersCount > 0
                            ? `${entry.matchedSuppliersCount} matched`
                            : ''}
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] tabular-nums text-slate-700 whitespace-nowrap">
                      {dateRangeText === 'Unavailable' ? (
                        <UnavailableSignal
                          label="Unavailable"
                          reason="Date range was not recorded or no valid ISO dates were present"
                          showIcon
                        />
                      ) : (
                        dateRangeText
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] tabular-nums text-slate-600 whitespace-nowrap">
                      {formatTimestamp(entry.importedAt)}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusCell status={entry.status} />
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <span className="text-slate-600">{entry.duplicateCount}</span>
                      <span className="text-slate-300 mx-1">/</span>
                      <span
                        className={
                          rejectedTotal > 0 ? 'text-red-700 font-semibold' : 'text-slate-500'
                        }
                      >
                        {rejectedTotal}
                      </span>
                    </td>
                    <td className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                        aria-expanded={isExpanded}
                        aria-controls={`audit-details-${entry.id}`}
                        className="inline-flex items-center gap-1 font-mono tabular-nums text-[#2563EB] hover:text-[#1D4ED8] transition-colors"
                      >
                        {entry.warningCount}
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
