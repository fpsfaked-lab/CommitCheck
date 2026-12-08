import { useId, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileSpreadsheet,
  Loader2,
  RotateCcw,
  Upload,
  XCircle,
} from 'lucide-react';
import type {
  CsvColumnMapping,
  CsvImportExecutionResult,
  CsvImportTargetMode,
  CsvParsedTable,
  CsvRowValidationStatus,
  CsvTargetField,
  DuplicatePoPolicy,
  LastImportErrorState,
  UnknownSupplierPolicy,
  WorkspaceMode,
  WorkspaceState,
} from '../../types/domain';
import {
  CSV_FIELD_DEFINITIONS,
  MAX_CSV_ROWS,
  applyCsvImportToWorkspace,
  autoMapCsvColumns,
  buildRejectedRowsCsv,
  buildSampleCsvTemplate,
  parseCsvText,
  validateAndPreviewCsvImport,
  validateCsvFileMeta,
} from '../../engine/csvPipeline';
import { downloadRawCsvContent } from '../../utils/csv';

interface CsvImportWizardProps {
  /** Always the user's real workspace snapshot (never the illustrative demo dataset) */
  realBaseWorkspace: WorkspaceState;
  activeMode: WorkspaceMode;
  onImportComplete: (result: CsvImportExecutionResult) => void;
  onImportError: (errorState: LastImportErrorState) => void;
  onClearImportError: () => void;
  onViewDashboard: () => void;
}

type WizardStep = 1 | 2 | 3 | 4;
type PreviewFilter = 'all' | CsvRowValidationStatus;

interface ParseFailure {
  fileName: string;
  headline: string;
  correctiveAction: string;
  technicalDetails: string;
}

const STEP_LABELS: Array<{ step: WizardStep; title: string }> = [
  { step: 1, title: 'Select CSV' },
  { step: 2, title: 'Map columns' },
  { step: 3, title: 'Preview & validate' },
  { step: 4, title: 'Import summary' },
];

const GROUP_META: Array<{
  key: 'core' | 'promise' | 'delivery' | 'context';
  title: string;
  subtitle: string;
}> = [
  {
    key: 'core',
    title: 'Core identity & order',
    subtitle: 'Matches suppliers and detects duplicate purchase orders.',
  },
  {
    key: 'promise',
    title: 'Promise & revision history',
    subtitle: 'Original promised dates are locked and never silently overwritten.',
  },
  {
    key: 'delivery',
    title: 'Delivery & fulfillment',
    subtitle: 'Missing actual delivery dates remain open — never fabricated.',
  },
  {
    key: 'context',
    title: 'Item context & audit references',
    subtitle: 'Optional descriptive metadata displayed in tables and timelines.',
  },
];

function RowStatusIndicator({ status }: { status: CsvRowValidationStatus }) {
  switch (status) {
    case 'valid':
      return (
        <span className="inline-flex items-center gap-1 text-emerald-800 font-semibold whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Ready
        </span>
      );
    case 'duplicate':
      return (
        <span className="inline-flex items-center gap-1 text-slate-700 font-semibold whitespace-nowrap">
          <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Duplicate
        </span>
      );
    case 'needs_correction':
      return (
        <span className="inline-flex items-center gap-1 text-amber-800 font-semibold whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Needs correction
        </span>
      );
    case 'rejected':
      return (
        <span className="inline-flex items-center gap-1 text-red-800 font-semibold whitespace-nowrap">
          <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Rejected
        </span>
      );
  }
}

export function CsvImportWizard({
  realBaseWorkspace,
  activeMode,
  onImportComplete,
  onImportError,
  onClearImportError,
  onViewDashboard,
}: CsvImportWizardProps) {
  const fileInputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<WizardStep>(1);
  const [isDragging, setIsDragging] = useState(false);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [isApplying, setIsApplying] = useState(false);

  const [fileName, setFileName] = useState<string>('');
  const [parsedTable, setParsedTable] = useState<CsvParsedTable | null>(null);
  const [mapping, setMapping] = useState<CsvColumnMapping>({});

  const [duplicatePolicy, setDuplicatePolicy] = useState<DuplicatePoPolicy>('skip');
  const [unknownSupplierPolicy, setUnknownSupplierPolicy] =
    useState<UnknownSupplierPolicy>('create_automatically');
  const [targetMode, setTargetMode] = useState<CsvImportTargetMode>('merge_into_my_workspace');

  const [previewFilter, setPreviewFilter] = useState<PreviewFilter>('all');
  const [previewLimit, setPreviewLimit] = useState<number>(50);

  const [parseFailure, setParseFailure] = useState<ParseFailure | null>(null);
  const [showTechDetails, setShowTechDetails] = useState(false);
  const [lastResult, setLastResult] = useState<CsvImportExecutionResult | null>(null);
  const [announcement, setAnnouncement] = useState<string>('');

  const hasExistingRealData =
    realBaseWorkspace.suppliers.length > 0 || realBaseWorkspace.commitments.length > 0;

  const resetWizard = () => {
    setStep(1);
    setFileName('');
    setParsedTable(null);
    setMapping({});
    setParseFailure(null);
    setShowTechDetails(false);
    setLastResult(null);
    setPreviewFilter('all');
    setPreviewLimit(50);
    if (fileInputRef.current) fileInputRef.current.value = '';
    onClearImportError();
    setAnnouncement('CSV importer reset. Ready to select a file.');
  };

  const ingestText = (safeName: string, rawText: string) => {
    const parsed = parseCsvText(rawText);
    if (!parsed.ok) {
      const failure: ParseFailure = {
        fileName: safeName,
        headline: parsed.headline,
        correctiveAction: parsed.correctiveAction,
        technicalDetails: parsed.technicalDetails,
      };
      setParseFailure(failure);
      setParsedTable(null);
      setStep(1);
      onImportError({
        occurredAt: new Date().toISOString(),
        sourceType: 'csv',
        fileName: safeName,
        headline: parsed.headline,
        correctiveAction: parsed.correctiveAction,
        technicalDetails: parsed.technicalDetails,
      });
      setAnnouncement(`Import error: ${parsed.headline} ${parsed.correctiveAction}`);
      return;
    }

    const autoMapped = autoMapCsvColumns(parsed.table.headers);
    setParseFailure(null);
    setShowTechDetails(false);
    setLastResult(null);
    setFileName(safeName);
    setParsedTable(parsed.table);
    setMapping(autoMapped);
    setPreviewFilter('all');
    setPreviewLimit(50);
    setStep(2);
    onClearImportError();
    setAnnouncement(
      `Loaded ${safeName} with ${parsed.table.rows.length} data rows and ${parsed.table.headers.length} columns. Review column mapping.`
    );
  };

  const handleFile = async (file: File) => {
    setIsLoadingFile(true);
    setParseFailure(null);
    setShowTechDetails(false);

    const check = validateCsvFileMeta({
      name: file.name,
      size: file.size,
      type: file.type,
    });
    if (!check.ok) {
      const failure: ParseFailure = {
        fileName: file.name || 'upload.csv',
        headline: check.headline,
        correctiveAction: check.correctiveAction,
        technicalDetails: check.technicalDetails,
      };
      setParseFailure(failure);
      setIsLoadingFile(false);
      onImportError({
        occurredAt: new Date().toISOString(),
        sourceType: 'csv',
        fileName: failure.fileName,
        headline: check.headline,
        correctiveAction: check.correctiveAction,
        technicalDetails: check.technicalDetails,
      });
      setAnnouncement(`File validation failed: ${check.headline}`);
      return;
    }

    try {
      const rawText = await file.text();
      ingestText(check.safeFileName, rawText);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Browser File.text() read failure.';
      const headline = `Could not read "${check.safeFileName}".`;
      const correctiveAction =
        'Confirm the file is accessible and saved as plain UTF-8 CSV, then try again.';
      setParseFailure({
        fileName: check.safeFileName,
        headline,
        correctiveAction,
        technicalDetails: detail,
      });
      onImportError({
        occurredAt: new Date().toISOString(),
        sourceType: 'csv',
        fileName: check.safeFileName,
        headline,
        correctiveAction,
        technicalDetails: detail,
      });
      setAnnouncement(`File read error: ${headline}`);
    } finally {
      setIsLoadingFile(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  };

  const handleDownloadSample = () => {
    const csv = buildSampleCsvTemplate();
    downloadRawCsvContent('commitcheck-sample-procurement.csv', csv);
    setAnnouncement('Downloaded sample procurement CSV template.');
  };

  const handleLoadSampleIntoPreview = () => {
    const csv = buildSampleCsvTemplate();
    ingestText('commitcheck-sample-procurement.csv', csv);
  };

  // Live deterministic validation preview
  const validationReport = useMemo(() => {
    if (!parsedTable) return null;
    return validateAndPreviewCsvImport({
      fileName: fileName || 'import.csv',
      table: parsedTable,
      mapping,
      existingSuppliers: realBaseWorkspace.suppliers,
      existingCommitments: realBaseWorkspace.commitments,
      duplicatePolicy,
      unknownSupplierPolicy,
      targetMode,
    });
  }, [
    parsedTable,
    fileName,
    mapping,
    realBaseWorkspace.suppliers,
    realBaseWorkspace.commitments,
    duplicatePolicy,
    unknownSupplierPolicy,
    targetMode,
  ]);

  const rejectedCsvPreview = useMemo(() => {
    if (!parsedTable || !validationReport) return null;
    return buildRejectedRowsCsv(parsedTable, validationReport, true);
  }, [parsedTable, validationReport]);

  const filteredPreviewRows = useMemo(() => {
    if (!validationReport) return [];
    if (previewFilter === 'all') return validationReport.rows;
    return validationReport.rows.filter((r) => r.status === previewFilter);
  }, [validationReport, previewFilter]);

  const sampleValueByHeader = useMemo(() => {
    if (!parsedTable) return {} as Record<string, string>;
    const map: Record<string, string> = {};
    parsedTable.headers.forEach((header, idx) => {
      const firstNonEmpty = parsedTable.rows.find((row) => (row[idx] ?? '').trim().length > 0);
      map[header] = firstNonEmpty ? firstNonEmpty[idx].trim().slice(0, 48) : '';
    });
    return map;
  }, [parsedTable]);

  const updateMapping = (field: CsvTargetField, headerValue: string) => {
    setMapping((prev) => {
      const next = { ...prev };
      if (!headerValue) {
        delete next[field];
      } else {
        next[field] = headerValue;
      }
      return next;
    });
  };

  const handleConfirmImport = () => {
    if (!parsedTable || !validationReport) return;
    setIsApplying(true);
    try {
      const result = applyCsvImportToWorkspace({
        baseWorkspace: realBaseWorkspace,
        table: parsedTable,
        report: validationReport,
        targetMode,
      });

      setLastResult(result);
      setStep(4);

      if (!result.ok) {
        const flaggedCount =
          validationReport.needsCorrectionCount + validationReport.rejectedCount;
        onImportError({
          occurredAt: result.auditEntry.importedAt,
          sourceType: 'csv',
          fileName: result.auditEntry.fileName,
          headline: result.headline,
          correctiveAction:
            flaggedCount > 0
              ? 'Download the rejected rows CSV to fix validation errors, or adjust column mappings and retry.'
              : 'All rows matched existing purchase orders. Switch duplicate handling to safe update if you want to log new receipts or date revisions.',
          technicalDetails: `validCreate=${validationReport.validCreateCount}, validUpdate=${validationReport.validUpdateCount}, duplicate=${validationReport.duplicateCount}, needsCorrection=${validationReport.needsCorrectionCount}, rejected=${validationReport.rejectedCount}`,
          rejectedCsvContent: result.rejectedRowsCsv ?? undefined,
          rejectedCount: flaggedCount + validationReport.duplicateCount,
        });
        setAnnouncement(`Import did not modify workspace. ${result.headline}`);
      } else {
        onClearImportError();
        onImportComplete(result);
        setAnnouncement(result.headline);
      }
    } finally {
      setIsApplying(false);
    }
  };

  const mappedCount = Object.values(mapping).filter(Boolean).length;
  const readyTotal =
    (validationReport?.validCreateCount ?? 0) + (validationReport?.validUpdateCount ?? 0);
  const flaggedTotal =
    (validationReport?.needsCorrectionCount ?? 0) + (validationReport?.rejectedCount ?? 0);

  return (
    <section
      aria-labelledby="csv-wizard-heading"
      className="bg-white border border-slate-200 rounded-md overflow-hidden"
    >
      {/* Screen-reader live region */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {/* Header & Step Progress */}
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex items-start gap-2.5">
          <FileSpreadsheet className="w-4 h-4 text-[#2563EB] mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <h2 id="csv-wizard-heading" className="text-sm font-bold text-slate-900">
              CSV procurement importer
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload supplier &amp; purchase order records directly in your browser. Nothing is
              executed or uploaded to external servers.
            </p>
          </div>
        </div>

        <ol className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs" aria-label="Import steps">
          {STEP_LABELS.map((item) => {
            const isCurrent = step === item.step;
            const isDone = step > item.step;
            const canJump =
              (item.step === 1 && !isApplying) ||
              (item.step === 2 && Boolean(parsedTable) && step !== 4) ||
              (item.step === 3 && Boolean(parsedTable) && step !== 4);
            return (
              <li key={item.step} className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!canJump || isCurrent}
                  onClick={() => {
                    if (canJump) setStep(item.step);
                  }}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`inline-flex items-center gap-1.5 text-left transition-colors ${
                    isCurrent
                      ? 'font-bold text-[#0B1728] border-b-2 border-[#2563EB] pb-0.5'
                      : isDone
                        ? 'font-medium text-emerald-800 hover:text-emerald-950'
                        : 'text-slate-400 cursor-default'
                  }`}
                >
                  <span className="font-mono text-[11px] tabular-nums">{item.step}.</span>
                  <span>{item.title}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Explicit Demo Mode isolation notice */}
      {activeMode === 'demo' && step < 4 && (
        <div className="px-6 py-2.5 bg-amber-50/70 border-b border-amber-200/80 text-xs text-amber-950 flex items-start gap-2">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-700 mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            <strong>Demo Mode is currently active.</strong> Confirming a CSV import will automatically
            import into <strong>My Workspace</strong> (never mixed with the illustrative demo dataset)
            and switch your view to real data.
          </p>
        </div>
      )}

      {/* STEP 1: FILE SELECTION */}
      {step === 1 && (
        <div className="p-6 space-y-5">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-md px-6 py-10 text-center transition-colors ${
              isDragging
                ? 'border-[#2563EB] bg-blue-50/60'
                : 'border-slate-300 bg-slate-50/60 hover:border-slate-400'
            }`}
          >
            <input
              ref={fileInputRef}
              id={fileInputId}
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile(file);
              }}
            />

            {isLoadingFile ? (
              <div className="flex flex-col items-center gap-2 py-2" role="status" aria-live="polite">
                <Loader2 className="w-6 h-6 text-[#2563EB] animate-spin" aria-hidden="true" />
                <p className="text-sm font-semibold text-slate-800">Reading and parsing CSV file…</p>
                <p className="text-xs text-slate-500">Checking structure, quotes, and delimiters.</p>
              </div>
            ) : (
              <div className="flex flex-col items-center">
                <Upload className="w-7 h-7 text-slate-500" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold text-slate-900">
                  Drag and drop a procurement CSV file, or browse from your computer
                </p>
                <p className="mt-1 text-xs text-slate-500 max-w-lg">
                  Supports UTF-8 comma (<code className="font-mono">,</code>), semicolon (
                  <code className="font-mono">;</code>), or tab-delimited files (
                  <code className="font-mono">.csv</code>, <code className="font-mono">.tsv</code>,{' '}
                  <code className="font-mono">.txt</code>) up to 2 MB and{' '}
                  {MAX_CSV_ROWS.toLocaleString()} rows. Use ISO dates{' '}
                  <code className="font-mono">YYYY-MM-DD</code> to avoid day/month ambiguity.
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <label
                    htmlFor={fileInputId}
                    tabIndex={0}
                    role="button"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    Choose CSV file
                  </label>
                  <button
                    type="button"
                    onClick={handleDownloadSample}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    Download sample CSV (14 rows)
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadSampleIntoPreview}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] hover:bg-blue-50 rounded transition-colors"
                  >
                    Try sample CSV in preview
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {parseFailure && (
            <div
              role="alert"
              className="border border-red-200 border-l-[3px] border-l-red-700 bg-red-50/80 rounded-sm p-4 space-y-2"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <XCircle className="w-4 h-4 text-red-700 mt-0.5 shrink-0" aria-hidden="true" />
                  <div className="text-xs">
                    <p className="font-bold text-red-900">{parseFailure.headline}</p>
                    <p className="text-slate-700 mt-1">{parseFailure.correctiveAction}</p>
                    <p className="text-slate-600 mt-1">
                      Your existing workspace records were not modified.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setParseFailure(null);
                    onClearImportError();
                    fileInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-900 bg-white border border-red-300 rounded hover:bg-red-50 shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Choose another file
                </button>
              </div>
              <div className="pl-6">
                <button
                  type="button"
                  onClick={() => setShowTechDetails((v) => !v)}
                  aria-expanded={showTechDetails}
                  aria-controls="wizard-parse-diagnostics"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900"
                >
                  Technical diagnostics
                  {showTechDetails ? (
                    <ChevronUp className="w-3 h-3" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-3 h-3" aria-hidden="true" />
                  )}
                </button>
                {showTechDetails && (
                  <pre
                    id="wizard-parse-diagnostics"
                    className="mt-1.5 p-2.5 bg-white border border-red-200 rounded text-[11px] font-mono text-slate-700 whitespace-pre-wrap break-words"
                  >
                    File: {parseFailure.fileName}
                    {'\n'}
                    {parseFailure.technicalDetails}
                  </pre>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* STEP 2: COLUMN MAPPING & IMPORT RULES */}
      {step === 2 && parsedTable && validationReport && (
        <div className="p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div className="text-xs">
              <p className="font-semibold text-slate-900">
                File: <span className="font-mono">{fileName}</span>
              </p>
              <p className="text-slate-500 mt-0.5 tabular-nums">
                {parsedTable.rows.length.toLocaleString()} data rows · {parsedTable.headers.length}{' '}
                columns · Delimiter:{' '}
                <span className="font-mono">
                  {parsedTable.delimiter === '\t'
                    ? 'Tab'
                    : parsedTable.delimiter === ';'
                      ? 'Semicolon (;)'
                      : 'Comma (,)'}
                </span>{' '}
                · {mappedCount} fields auto-mapped
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setMapping(autoMapCsvColumns(parsedTable.headers));
                  setAnnouncement('Reset column mappings to automatic detection.');
                }}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
              >
                Auto-map columns
              </button>
              <button
                type="button"
                onClick={resetWizard}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
              >
                Change file
              </button>
            </div>
          </div>

          {parsedTable.parseWarnings.length > 0 && (
            <div
              role="status"
              className="border border-amber-200 border-l-[3px] border-l-amber-600 bg-amber-50/70 rounded-sm p-3 text-xs text-amber-950 space-y-1"
            >
              <p className="font-semibold inline-flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                Parser notices
              </p>
              <ul className="list-disc pl-5 space-y-0.5 text-amber-900">
                {parsedTable.parseWarnings.map((w, i) => (
                  <li key={`pw-${i}`}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {validationReport.missingMandatoryColumns.length > 0 && (
            <div
              role="alert"
              className="border border-red-200 border-l-[3px] border-l-red-700 bg-red-50/80 rounded-sm p-3 text-xs text-red-950"
            >
              <p className="font-semibold inline-flex items-center gap-1.5">
                <XCircle className="w-3.5 h-3.5 text-red-700" aria-hidden="true" />
                Map required columns before continuing:
              </p>
              <ul className="list-disc pl-5 mt-1 space-y-0.5">
                {validationReport.missingMandatoryColumns.map((col) => (
                  <li key={col}>{col}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Mapping sections */}
          <div className="space-y-5">
            {GROUP_META.map((group) => {
              const fields = CSV_FIELD_DEFINITIONS.filter((f) => f.group === group.key);
              return (
                <fieldset
                  key={group.key}
                  className="border border-slate-200 rounded-sm overflow-hidden"
                >
                  <legend className="sr-only">{group.title}</legend>
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">{group.title}</span>
                    <span className="text-[11px] text-slate-500">{group.subtitle}</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 gap-px bg-slate-100">
                    {fields.map((field) => {
                      const selectId = `map-${field.key}`;
                      const descId = `map-desc-${field.key}`;
                      const selectedHeader = mapping[field.key] ?? '';
                      const sample = selectedHeader ? sampleValueByHeader[selectedHeader] : '';
                      const isMissingRequired =
                        (field.key === 'poNumber' && !selectedHeader) ||
                        (field.key === 'supplierName' &&
                          !mapping.supplierName &&
                          !mapping.supplierIdentifier) ||
                        (field.key === 'originalPromisedDate' &&
                          !mapping.originalPromisedDate &&
                          !mapping.revisedPromisedDate);

                      return (
                        <div key={field.key} className="bg-white p-3.5 flex flex-col gap-1.5">
                          <div className="flex items-baseline justify-between gap-2">
                            <label
                              htmlFor={selectId}
                              className="text-xs font-semibold text-slate-800"
                            >
                              {field.label}
                            </label>
                            {field.requiredNote && (
                              <span
                                className={`text-[10px] font-mono uppercase tracking-wide ${
                                  isMissingRequired
                                    ? 'text-red-700 font-bold'
                                    : 'text-slate-500'
                                }`}
                              >
                                {field.requiredNote}
                              </span>
                            )}
                          </div>
                          <select
                            id={selectId}
                            aria-describedby={descId}
                            aria-invalid={isMissingRequired || undefined}
                            value={selectedHeader}
                            onChange={(e) => updateMapping(field.key, e.target.value)}
                            className={`w-full px-2.5 py-1.5 text-xs bg-white border rounded transition-colors ${
                              isMissingRequired
                                ? 'border-red-400 text-slate-900'
                                : selectedHeader
                                  ? 'border-slate-300 text-slate-900'
                                  : 'border-slate-200 text-slate-500'
                            }`}
                          >
                            <option value="">— Not mapped —</option>
                            {parsedTable.headers.map((header) => (
                              <option key={header} value={header}>
                                {header}
                              </option>
                            ))}
                          </select>
                          <p id={descId} className="text-[11px] text-slate-500 leading-snug">
                            {sample ? (
                              <>
                                Sample:{' '}
                                <span className="font-mono text-slate-700">{sample}</span>
                              </>
                            ) : (
                              field.description
                            )}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </fieldset>
              );
            })}
          </div>

          {/* Import policy rules */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2">
            <fieldset className="border border-slate-200 rounded-sm p-3.5 space-y-2">
              <legend className="text-xs font-bold text-slate-900 px-1">
                Duplicate PO handling
              </legend>
              <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="duplicate-policy"
                  checked={duplicatePolicy === 'skip'}
                  onChange={() => setDuplicatePolicy('skip')}
                  className="mt-0.5 accent-[#2563EB]"
                />
                <span>
                  <strong className="text-slate-900">Skip duplicates</strong> (safe repeat import —
                  keeps existing POs unchanged)
                </span>
              </label>
              <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="duplicate-policy"
                  checked={duplicatePolicy === 'update_safe'}
                  onChange={() => setDuplicatePolicy('update_safe')}
                  className="mt-0.5 accent-[#2563EB]"
                />
                <span>
                  <strong className="text-slate-900">Safe update</strong> (adds new revisions or
                  delivery receipts; never overwrites original promised date)
                </span>
              </label>
            </fieldset>

            <fieldset className="border border-slate-200 rounded-sm p-3.5 space-y-2">
              <legend className="text-xs font-bold text-slate-900 px-1">
                Unknown suppliers
              </legend>
              <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="unknown-supplier-policy"
                  checked={unknownSupplierPolicy === 'create_automatically'}
                  onChange={() => setUnknownSupplierPolicy('create_automatically')}
                  className="mt-0.5 accent-[#2563EB]"
                />
                <span>
                  <strong className="text-slate-900">Create automatically</strong> (matches existing
                  by code or name first, creates new profiles only when absent)
                </span>
              </label>
              <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="unknown-supplier-policy"
                  checked={unknownSupplierPolicy === 'reject_unknown'}
                  onChange={() => setUnknownSupplierPolicy('reject_unknown')}
                  className="mt-0.5 accent-[#2563EB]"
                />
                <span>
                  <strong className="text-slate-900">Reject unknown</strong> (only import POs for
                  suppliers already in My Workspace)
                </span>
              </label>
            </fieldset>

            <fieldset className="border border-slate-200 rounded-sm p-3.5 space-y-2">
              <legend className="text-xs font-bold text-slate-900 px-1">
                Target workspace action
              </legend>
              <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="target-mode"
                  checked={targetMode === 'merge_into_my_workspace'}
                  onChange={() => setTargetMode('merge_into_my_workspace')}
                  className="mt-0.5 accent-[#2563EB]"
                />
                <span>
                  <strong className="text-slate-900">Merge into My Workspace</strong> (
                  {hasExistingRealData
                    ? `adds to ${realBaseWorkspace.suppliers.length} suppliers, ${realBaseWorkspace.commitments.length} POs`
                    : 'currently empty'}
                  )
                </span>
              </label>
              <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="target-mode"
                  checked={targetMode === 'replace_my_workspace'}
                  onChange={() => setTargetMode('replace_my_workspace')}
                  className="mt-0.5 accent-[#2563EB]"
                />
                <span>
                  <strong className="text-slate-900">Replace My Workspace</strong> (replaces saved
                  real records only if at least 1 row is valid)
                </span>
              </label>
            </fieldset>
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Back
            </button>
            <button
              type="button"
              disabled={validationReport.missingMandatoryColumns.length > 0}
              onClick={() => {
                setStep(3);
                setAnnouncement(
                  `Validation preview ready. ${readyTotal} rows ready to import, ${validationReport.duplicateCount} duplicates, ${flaggedTotal} flagged.`
                );
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 disabled:text-slate-600 rounded transition-colors"
            >
              Preview &amp; validate rows
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: PREVIEW & VALIDATION */}
      {step === 3 && parsedTable && validationReport && (
        <div className="p-6 space-y-5">
          {/* KPI validation summary bar */}
          <div
            aria-label="CSV validation summary"
            className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 border border-slate-200 rounded-sm divide-y sm:divide-y-0 divide-slate-200 bg-slate-50/50 text-xs"
          >
            <div className="px-4 py-3 border-r border-slate-200">
              <p className="text-slate-500">Total rows</p>
              <p className="text-xl font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                {validationReport.totalRows}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {validationReport.newSuppliersToCreate.length} new ·{' '}
                {validationReport.matchedSuppliersCount} matched suppliers
              </p>
            </div>
            <div className="px-4 py-3 sm:border-r border-slate-200">
              <p className="text-emerald-800 font-medium inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                Ready to import
              </p>
              <p className="text-xl font-mono font-semibold text-emerald-800 tabular-nums mt-0.5">
                {readyTotal}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {validationReport.validCreateCount} new · {validationReport.validUpdateCount} safe
                updates
              </p>
            </div>
            <div className="px-4 py-3 border-r sm:border-r-0 lg:border-r border-slate-200">
              <p className="text-slate-700 font-medium inline-flex items-center gap-1">
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                Duplicates skipped
              </p>
              <p className="text-xl font-mono font-semibold text-slate-700 tabular-nums mt-0.5">
                {validationReport.duplicateCount}
              </p>
              <p className="text-[11px] text-slate-500">Existing or repeated PO</p>
            </div>
            <div className="px-4 py-3 sm:border-r border-slate-200">
              <p className="text-amber-800 font-medium inline-flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                Needs correction
              </p>
              <p className="text-xl font-mono font-semibold text-amber-800 tabular-nums mt-0.5">
                {validationReport.needsCorrectionCount}
              </p>
              <p className="text-[11px] text-slate-500">Fix date/number values</p>
            </div>
            <div className="px-4 py-3">
              <p className="text-red-800 font-medium inline-flex items-center gap-1">
                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                Rejected
              </p>
              <p className="text-xl font-mono font-semibold text-red-800 tabular-nums mt-0.5">
                {validationReport.rejectedCount}
              </p>
              <p className="text-[11px] text-slate-500">Missing ID/policy block</p>
            </div>
          </div>

          {validationReport.globalWarnings.length > 0 && (
            <div
              role="status"
              className="border border-amber-200 border-l-[3px] border-l-amber-600 bg-amber-50/70 rounded-sm px-4 py-2.5 text-xs text-amber-950"
            >
              <p className="font-semibold inline-flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                Validation notices
              </p>
              <ul className="list-disc pl-5 mt-1 space-y-0.5">
                {validationReport.globalWarnings.map((w, i) => (
                  <li key={`gw-${i}`}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Filter tabs + Rejected CSV download */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Filter preview rows by validation status"
              className="inline-flex flex-wrap border border-slate-200 rounded-sm overflow-hidden divide-x divide-slate-200 text-xs"
            >
              {(
                [
                  { id: 'all', label: `All (${validationReport.totalRows})` },
                  { id: 'valid', label: `Ready (${readyTotal})` },
                  { id: 'duplicate', label: `Duplicates (${validationReport.duplicateCount})` },
                  {
                    id: 'needs_correction',
                    label: `Needs correction (${validationReport.needsCorrectionCount})`,
                  },
                  { id: 'rejected', label: `Rejected (${validationReport.rejectedCount})` },
                ] as const
              ).map((tab) => {
                const active = previewFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setPreviewFilter(tab.id);
                      setPreviewLimit(50);
                    }}
                    className={`px-3 py-1.5 font-medium tabular-nums transition-colors ${
                      active
                        ? 'bg-[#0B1728] text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {rejectedCsvPreview && (
              <button
                type="button"
                onClick={() =>
                  downloadRawCsvContent(
                    `rejected-rows-${fileName.replace(/\.[^.]+$/, '')}.csv`,
                    rejectedCsvPreview
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                Download flagged / rejected rows (.csv)
              </button>
            )}
          </div>

          {/* Preview table */}
          <div className="border border-slate-200 rounded-sm overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <th className="py-2.5 pl-4 pr-2 w-12">Row</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">PO Number</th>
                  <th className="py-2.5 px-3">Supplier</th>
                  <th className="py-2.5 px-3">Original / Revised</th>
                  <th className="py-2.5 px-3">Actual delivery</th>
                  <th className="py-2.5 px-3 text-right">Qty</th>
                  <th className="py-2.5 pl-3 pr-4">Issues &amp; notices</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPreviewRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      No rows match the selected filter.
                    </td>
                  </tr>
                ) : (
                  filteredPreviewRows.slice(0, previewLimit).map((row) => {
                    const d = row.draft;
                    const poRaw =
                      d?.poNumber ||
                      (mapping.poNumber ? row.rawByHeader[mapping.poNumber] : '') ||
                      '—';
                    const supRaw =
                      d?.supplierName ||
                      (mapping.supplierName ? row.rawByHeader[mapping.supplierName] : '') ||
                      (mapping.supplierIdentifier
                        ? row.rawByHeader[mapping.supplierIdentifier]
                        : '') ||
                      '—';
                    return (
                      <tr
                        key={row.rowNumber}
                        className={
                          row.status === 'rejected'
                            ? 'bg-red-50/40'
                            : row.status === 'needs_correction'
                              ? 'bg-amber-50/40'
                              : 'hover:bg-slate-50/80'
                        }
                      >
                        <td className="py-2.5 pl-4 pr-2 font-mono tabular-nums text-slate-500 align-top">
                          {row.rowNumber}
                        </td>
                        <td className="py-2.5 px-3 align-top">
                          <RowStatusIndicator status={row.status} />
                          {d?.actionKind === 'update_safe' && (
                            <p className="text-[10px] text-slate-500 mt-0.5">Safe update</p>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap align-top">
                          {poRaw}
                        </td>
                        <td className="py-2.5 px-3 text-slate-800 align-top min-w-[140px]">
                          <p className="font-medium truncate max-w-[180px]" title={supRaw}>
                            {supRaw}
                          </p>
                          {d && (
                            <p className="text-[10px] text-slate-500 font-mono">
                              {d.supplierCode} ·{' '}
                              {d.supplierMatchKind === 'new_supplier'
                                ? 'New supplier'
                                : 'Matched'}
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap align-top">
                          {d ? (
                            <>
                              <span>
                                {d.originalPromisedDate ?? d.promisedDate}
                                {d.originalPromiseInferred ? ' (inferred)' : ''}
                              </span>
                              {d.revisedDate && (
                                <p className="text-[11px] text-amber-800">
                                  Rev: {d.revisedDate}
                                </p>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-400">
                              {(mapping.originalPromisedDate
                                ? row.rawByHeader[mapping.originalPromisedDate]
                                : '') || '—'}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap align-top">
                          {d?.actualDeliveryDate ?? (
                            <span className="text-slate-400">Open / none</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap align-top">
                          {d
                            ? `${d.deliveredQuantity.toLocaleString()}/${d.orderedQuantity.toLocaleString()}`
                            : '—'}
                          {d?.closedShort && (
                            <p className="text-[10px] text-amber-800">Closed short</p>
                          )}
                        </td>
                        <td className="py-2.5 pl-3 pr-4 align-top min-w-[220px]">
                          {row.errors.length === 0 && row.warnings.length === 0 ? (
                            <span className="text-slate-400">No issues</span>
                          ) : (
                            <ul className="space-y-1 text-[11px]">
                              {row.errors.map((err, i) => (
                                <li
                                  key={`e-${i}`}
                                  className="text-red-800 flex items-start gap-1 leading-snug"
                                >
                                  <XCircle
                                    className="w-3 h-3 mt-0.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>{err.message}</span>
                                </li>
                              ))}
                              {row.warnings.map((warn, i) => (
                                <li
                                  key={`w-${i}`}
                                  className="text-amber-900 flex items-start gap-1 leading-snug"
                                >
                                  <AlertTriangle
                                    className="w-3 h-3 mt-0.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>{warn.message}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {filteredPreviewRows.length > previewLimit && (
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>
                Showing {previewLimit} of {filteredPreviewRows.length} rows in this view.
              </span>
              <button
                type="button"
                onClick={() => setPreviewLimit((n) => n + 100)}
                className="font-semibold text-[#2563EB] hover:text-[#1D4ED8]"
              >
                Show 100 more rows
              </button>
            </div>
          )}

          {!validationReport.canImport && (
            <div
              role="alert"
              className="border border-red-200 border-l-[3px] border-l-red-700 bg-red-50/80 rounded-sm p-3.5 text-xs text-red-950"
            >
              <p className="font-semibold">No rows are currently ready to import.</p>
              <p className="mt-0.5 text-slate-700">
                {flaggedTotal > 0
                  ? `${flaggedTotal} ${
                      flaggedTotal === 1 ? 'record needs' : 'records need'
                    } correction. Download the rejected rows CSV to inspect exact field errors, or go back to adjust column mappings.`
                  : 'Every row matches an existing purchase order number in My Workspace. Switch duplicate handling to Safe Update if you are uploading new receipts or schedule revisions.'}
              </p>
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Back to mapping
            </button>

            <div className="flex flex-wrap items-center gap-2.5">
              {targetMode === 'replace_my_workspace' && hasExistingRealData && (
                <span className="text-[11px] font-medium text-amber-800">
                  Will replace {realBaseWorkspace.commitments.length} existing POs in My Workspace
                </span>
              )}
              <button
                type="button"
                disabled={isApplying || !validationReport.canImport}
                onClick={handleConfirmImport}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 disabled:text-slate-600 rounded transition-colors"
              >
                {isApplying ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    Importing records…
                  </>
                ) : (
                  <>
                    Confirm import ({readyTotal}{' '}
                    {readyTotal === 1 ? 'record' : 'records'})
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 4: IMPORT RESULT SUMMARY */}
      {step === 4 && lastResult && (
        <div className="p-6 space-y-5">
          <div
            role={lastResult.ok ? 'status' : 'alert'}
            aria-live="polite"
            className={`border rounded-sm p-5 border-l-[3px] ${
              lastResult.ok
                ? lastResult.auditEntry.status === 'partial'
                  ? 'border-amber-200 border-l-amber-600 bg-amber-50/60'
                  : 'border-emerald-200 border-l-emerald-700 bg-emerald-50/60'
                : 'border-red-200 border-l-red-700 bg-red-50/70'
            }`}
          >
            <div className="flex items-start gap-3">
              {lastResult.ok ? (
                lastResult.auditEntry.status === 'partial' ? (
                  <AlertTriangle
                    className="w-5 h-5 text-amber-700 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                ) : (
                  <CheckCircle2
                    className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                )
              ) : (
                <XCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div className="space-y-1 text-xs">
                <p className="text-sm font-bold text-slate-900">{lastResult.headline}</p>
                <p className="text-slate-600">
                  {lastResult.ok
                    ? 'All three intelligence engines (Commitment Risk Radar, Promise Integrity Engine, and Procurement Decision Intelligence) have recalculated using your imported records.'
                    : 'Your existing workspace records were preserved untouched.'}
                </p>
              </div>
            </div>

            <dl className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-4 border-t border-slate-200/80 text-xs">
              <div>
                <dt className="text-slate-500">New suppliers</dt>
                <dd className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                  {lastResult.auditEntry.importedSuppliersCount}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">New commitments</dt>
                <dd className="font-mono font-semibold text-emerald-800 tabular-nums mt-0.5">
                  {lastResult.auditEntry.importedCommitmentsCount}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Safe updates</dt>
                <dd className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                  {lastResult.auditEntry.updatedCommitmentsCount}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Duplicates skipped</dt>
                <dd className="font-mono font-semibold text-slate-700 tabular-nums mt-0.5">
                  {lastResult.auditEntry.duplicateCount}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Needs correction</dt>
                <dd className="font-mono font-semibold text-amber-800 tabular-nums mt-0.5">
                  {lastResult.auditEntry.needsCorrectionCount}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Rejected</dt>
                <dd className="font-mono font-semibold text-red-800 tabular-nums mt-0.5">
                  {lastResult.auditEntry.rejectedCount}
                </dd>
              </div>
            </dl>
          </div>

          {lastResult.auditEntry.warnings.length > 0 && (
            <div className="border border-slate-200 rounded-sm p-4 text-xs space-y-1.5">
              <p className="font-semibold text-slate-900">Recorded notices</p>
              <ul className="list-disc pl-5 text-slate-600 space-y-0.5">
                {lastResult.auditEntry.warnings.map((w, i) => (
                  <li key={`rw-${i}`}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex flex-wrap items-center gap-2.5">
              {lastResult.rejectedRowsCsv && (
                <button
                  type="button"
                  onClick={() =>
                    downloadRawCsvContent(
                      `rejected-rows-${lastResult.auditEntry.fileName.replace(/\.[^.]+$/, '')}.csv`,
                      lastResult.rejectedRowsCsv!
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  Download rejected rows (.csv)
                </button>
              )}
              <button
                type="button"
                onClick={resetWizard}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                Import another CSV
              </button>
            </div>

            {lastResult.ok && (
              <button
                type="button"
                onClick={onViewDashboard}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded transition-colors"
              >
                View updated dashboard
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
