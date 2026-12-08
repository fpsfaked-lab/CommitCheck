import { useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  ChevronDown,
  ChevronUp,
  ClipboardPlus,
  Database,
  Download,
  FlaskConical,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  CsvImportExecutionResult,
  LastImportErrorState,
  WorkspaceMode,
  WorkspaceState,
} from '../../types/domain';
import { CSV_FIELD_DEFINITIONS } from '../../engine/csvPipeline';
import {
  computeCommitmentDateRange,
  detectOlistProvenance,
  formatWorkspaceSourceLabel,
} from '../../engine/dataSourceState';
import { CsvImportWizard } from '../pipeline/CsvImportWizard';
import { ImportHistorySection } from '../pipeline/ImportHistorySection';
import { OlistProvenanceNotice } from '../pipeline/OlistProvenanceNotice';

interface DataPipelinePageProps {
  mode: WorkspaceMode;
  workspace: WorkspaceState;
  savedRealWorkspace: WorkspaceState | null;
  realBaseWorkspace: WorkspaceState;
  onImportComplete: (result: CsvImportExecutionResult) => void;
  onImportError: (errorState: LastImportErrorState) => void;
  onClearImportError: () => void;
  onLoadDemo: () => void;
  onReturnToReal: () => void;
  onStartEmptyReal: () => void;
  onOpenNewSupplier: () => void;
  onOpenNewCommitment: () => void;
  onExportBackup: () => void;
  onImportBackup: (fileText: string, fileName?: string) => void;
  onViewDashboard: () => void;
}

export function DataPipelinePage({
  mode,
  workspace,
  savedRealWorkspace,
  realBaseWorkspace,
  onImportComplete,
  onImportError,
  onClearImportError,
  onLoadDemo,
  onReturnToReal,
  onStartEmptyReal,
  onOpenNewSupplier,
  onOpenNewCommitment,
  onExportBackup,
  onImportBackup,
  onViewDashboard,
}: DataPipelinePageProps) {
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [showSchemaRef, setShowSchemaRef] = useState(false);

  const realSuppliersCount = realBaseWorkspace.suppliers.length;
  const realCommitmentsCount = realBaseWorkspace.commitments.length;
  const latestRealImport = realBaseWorkspace.importHistory?.[0] ?? null;
  const realDateRange = computeCommitmentDateRange(realBaseWorkspace.commitments);
  const olistMatched = detectOlistProvenance({
    importHistory: realBaseWorkspace.importHistory,
    commitments: realBaseWorkspace.commitments,
  });

  const handleBackupSelect = async (file: File) => {
    try {
      const text = await file.text();
      onImportBackup(text, file.name);
    } catch (err) {
      onImportError({
        occurredAt: new Date().toISOString(),
        sourceType: 'json_backup',
        fileName: file.name || 'backup.json',
        headline: `Unable to read backup file "${file.name}".`,
        correctiveAction: 'Select a readable CommitCheck .json backup file and retry.',
        technicalDetails: err instanceof Error ? err.message : 'File.text() failed.',
      });
    } finally {
      if (backupInputRef.current) backupInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + narrative strip */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-mono font-semibold tracking-[0.12em] text-slate-500 uppercase">
            Promise → Evidence → Risk → Decision
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-1">
            Data Pipeline &amp; Sources
          </h1>
          <p className="text-sm text-slate-500 mt-1 max-w-2xl">
            Ingest real supplier commitments via CSV upload, manual entry, or JSON backup. Imported
            records flow directly through Reliability, Commitment Risk Radar, Promise Integrity, and
            Procurement Decision Intelligence.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenNewSupplier}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
          >
            <Building2 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            Add supplier
          </button>
          <button
            type="button"
            onClick={onOpenNewCommitment}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
          >
            <ClipboardPlus className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            New commitment
          </button>
        </div>
      </div>

      {/* Visible Olist Dataset Provenance & Methodology Disclosure */}
      <OlistProvenanceNotice
        matchedActiveDataset={mode === 'real' && olistMatched}
        sourceLabel={
          mode === 'real' && realCommitmentsCount > 0
            ? formatWorkspaceSourceLabel(mode, workspace.dataSource)
            : undefined
        }
        fileName={latestRealImport?.fileName ?? null}
        dateRangeStart={latestRealImport?.dateRangeStart ?? realDateRange?.start ?? null}
        dateRangeEnd={latestRealImport?.dateRangeEnd ?? realDateRange?.end ?? null}
      />

      {/* Explicit Workspace Isolation Switcher: Real vs Demo */}
      <section
        aria-label="Workspace isolation controls"
        className="grid grid-cols-1 lg:grid-cols-2 gap-4"
      >
        <div
          className={`bg-white border rounded-md p-5 flex flex-col justify-between gap-4 ${
            mode === 'real'
              ? 'border-slate-300 border-l-[3px] border-l-emerald-700'
              : 'border-slate-200'
          }`}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-900">
                <Database
                  className={`w-4 h-4 ${mode === 'real' ? 'text-emerald-700' : 'text-slate-500'}`}
                  aria-hidden="true"
                />
                My Workspace (Real Procurement Data)
              </span>
              <span
                className={`text-[11px] font-mono font-semibold uppercase tracking-wide ${
                  mode === 'real' ? 'text-emerald-800' : 'text-slate-500'
                }`}
              >
                {mode === 'real' ? 'Active' : 'Preserved'}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              Stores your CSV imports, manually entered suppliers, and JSON backup restores in an
              isolated browser storage slot. Switching to Demo Mode never overwrites these records.
            </p>
            <p className="text-xs font-mono tabular-nums text-slate-800 font-semibold mt-2.5">
              {realSuppliersCount} {realSuppliersCount === 1 ? 'supplier' : 'suppliers'} ·{' '}
              {realCommitmentsCount} {realCommitmentsCount === 1 ? 'commitment' : 'commitments'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
            {mode === 'demo' ? (
              <button
                type="button"
                onClick={onReturnToReal}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0B1728] hover:bg-[#172C49] rounded transition-colors"
              >
                Return to My Workspace
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Currently viewing My Workspace
              </span>
            )}
            <button
              type="button"
              onClick={onExportBackup}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              Export JSON
            </button>
            <input
              ref={backupInputRef}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              aria-label="Import CommitCheck JSON backup"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleBackupSelect(file);
              }}
            />
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
            >
              <Upload className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              Restore JSON
            </button>
            {(realSuppliersCount > 0 || realCommitmentsCount > 0) && (
              <button
                type="button"
                onClick={onStartEmptyReal}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:text-red-900 hover:bg-red-50 rounded transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                Clear real data
              </button>
            )}
          </div>
        </div>

        <div
          className={`bg-white border rounded-md p-5 flex flex-col justify-between gap-4 ${
            mode === 'demo'
              ? 'border-amber-300 border-l-[3px] border-l-amber-600'
              : 'border-slate-200'
          }`}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-900">
                <FlaskConical
                  className={`w-4 h-4 ${mode === 'demo' ? 'text-amber-700' : 'text-slate-500'}`}
                  aria-hidden="true"
                />
                Illustrative Demo Workspace (Fallback)
              </span>
              <span
                className={`text-[11px] font-mono font-semibold uppercase tracking-wide ${
                  mode === 'demo' ? 'text-amber-800' : 'text-slate-500'
                }`}
              >
                {mode === 'demo' ? 'Active' : 'Available'}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              Built-in 7-supplier industrial dataset covering reliable partners, worsening trends,
              repeated date extensions, partial deliveries, and low-sample trial suppliers. Always
              labelled as illustrative and kept isolated from real data.
            </p>
            <p className="text-xs text-slate-500 mt-2.5">
              Note: CommitCheck does not simulate live external ERP or vendor APIs without real
              credentials.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onLoadDemo}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
            >
              <FlaskConical className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
              {mode === 'demo' ? 'Reload fresh Demo Workspace' : 'Load Demo Workspace'}
            </button>
          </div>
        </div>
      </section>

      {/* Main CSV Import Wizard */}
      <CsvImportWizard
        realBaseWorkspace={realBaseWorkspace}
        activeMode={mode}
        onImportComplete={onImportComplete}
        onImportError={onImportError}
        onClearImportError={onClearImportError}
        onViewDashboard={onViewDashboard}
      />

      {/* Pipeline Transparency / Import History */}
      <ImportHistorySection
        mode={mode}
        workspace={workspace}
        savedRealWorkspace={savedRealWorkspace}
      />

      {/* Collapsible CSV Schema Reference */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <button
          type="button"
          onClick={() => setShowSchemaRef((v) => !v)}
          aria-expanded={showSchemaRef}
          aria-controls="csv-schema-reference-table"
          className="w-full px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50 transition-colors"
        >
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Supported CSV columns &amp; data-integrity rules
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {CSV_FIELD_DEFINITIONS.length} supported procurement fields with automatic alias
              detection and strict ISO date validation.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] shrink-0">
            {showSchemaRef ? 'Hide' : 'Show'} reference
            {showSchemaRef ? (
              <ChevronUp className="w-4 h-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
            )}
          </span>
        </button>

        {showSchemaRef && (
          <div id="csv-schema-reference-table" className="border-t border-slate-200 overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <th className="py-2.5 pl-6 pr-3">Field</th>
                  <th className="py-2.5 px-3">Requirement</th>
                  <th className="py-2.5 px-3">Example</th>
                  <th className="py-2.5 pl-3 pr-6">Behaviour &amp; integrity rule</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {CSV_FIELD_DEFINITIONS.map((field) => (
                  <tr key={field.key} className="hover:bg-slate-50/70">
                    <td className="py-2 pl-6 pr-3 font-semibold text-slate-900 whitespace-nowrap">
                      {field.label}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {field.requiredNote ?? 'Optional'}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                      {field.example}
                    </td>
                    <td className="py-2 pl-3 pr-6 text-slate-600">{field.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
