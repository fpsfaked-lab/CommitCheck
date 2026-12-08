import type {
  Commitment,
  CommitmentRadarRiskLevel,
  DashboardMetrics,
  DataSourceBannerState,
  ImportAuditEntry,
  LastImportErrorState,
  ProcurementRecommendationCategory,
  PromiseIntegrityTier,
  RiskLevel,
  WorkspaceDataSource,
  WorkspaceMode,
  WorkspaceState,
} from '../types/domain';
import { isValidISODate } from '../utils/date';

/**
 * Verbatim provenance and methodology disclosure for Olist Brazilian E-Commerce Dataset (2016–2018).
 */
export const OLIST_PROVENANCE_DISCLOSURE =
  'Source: Olist Brazilian E-Commerce Dataset (2016–2018). The original seller shipping deadline is used as a dispatch deadline proxy, and the carrier handoff date is used as dispatch completion. These are marketplace operational proxies, not contractual procurement promises or final customer receipt dates.';

export interface DatasetDateRange {
  start: string;
  end: string;
}

/**
 * Computes the earliest and latest valid ISO calendar date (YYYY-MM-DD) across a set of
 * commitment records without fabricating missing dates. Returns null when no valid dates exist.
 */
export function computeCommitmentDateRange(
  records: ReadonlyArray<
    Partial<
      Pick<
        Commitment,
        | 'orderDate'
        | 'promisedDate'
        | 'originalPromisedDate'
        | 'revisedDate'
        | 'actualDeliveryDate'
      >
    >
  >
): DatasetDateRange | null {
  let start: string | null = null;
  let end: string | null = null;

  for (const r of records) {
    const candidates = [
      r.orderDate,
      r.originalPromisedDate,
      r.promisedDate,
      r.revisedDate,
      r.actualDeliveryDate,
    ];
    for (const d of candidates) {
      if (typeof d !== 'string' || !isValidISODate(d)) continue;
      if (start === null || d < start) start = d;
      if (end === null || d > end) end = d;
    }
  }

  return start && end ? { start, end } : null;
}

/**
 * Formats an optional ISO date range for display, returning an explicit non-error label
 * ("Unavailable") when valid start/end dates are missing.
 */
export function formatDatasetDateRange(
  start?: string | null,
  end?: string | null
): string {
  const validStart = typeof start === 'string' && isValidISODate(start) ? start : null;
  const validEnd = typeof end === 'string' && isValidISODate(end) ? end : null;
  if (!validStart && !validEnd) return 'Unavailable';
  if (validStart && validEnd) {
    return validStart === validEnd ? validStart : `${validStart} – ${validEnd}`;
  }
  return validStart ?? validEnd ?? 'Unavailable';
}

/**
 * Resolves the total distinct supplier count for an ImportAuditEntry while remaining
 * backwards-compatible with entries recorded before `supplierCount` was added.
 */
export function resolveAuditSupplierCount(entry: ImportAuditEntry): number {
  if (typeof entry.supplierCount === 'number' && Number.isFinite(entry.supplierCount)) {
    return Math.max(0, Math.round(entry.supplierCount));
  }
  return Math.max(0, entry.importedSuppliersCount + entry.matchedSuppliersCount);
}

/**
 * Resolves the total imported record count (newly created + safely updated) for an ImportAuditEntry.
 */
export function resolveAuditImportedRecordCount(entry: ImportAuditEntry): number {
  return Math.max(0, entry.importedCommitmentsCount + entry.updatedCommitmentsCount);
}

const OLIST_TEXT_HINT =
  /(?:^|[^a-z0-9])(olist|shipping[_\s-]?limit[_\s-]?date|carrier[_\s-]?handoff)(?:$|[^a-z0-9])/i;

/**
 * Detects whether a set of imported filenames or commitment records corresponds to the
 * Olist Brazilian E-Commerce Dataset (2016–2018) so provenance disclosures can highlight match status.
 */
export function detectOlistProvenance(params: {
  importHistory?: ReadonlyArray<Pick<ImportAuditEntry, 'fileName' | 'dateRangeStart' | 'dateRangeEnd'>>;
  commitments?: ReadonlyArray<
    Partial<
      Pick<
        Commitment,
        | 'orderDate'
        | 'promisedDate'
        | 'originalPromisedDate'
        | 'revisedDate'
        | 'actualDeliveryDate'
        | 'evidenceRef'
        | 'notes'
      >
    >
  >;
}): boolean {
  const { importHistory = [], commitments = [] } = params;

  for (const entry of importHistory) {
    if (OLIST_TEXT_HINT.test(entry.fileName)) return true;
    if (
      entry.dateRangeStart &&
      entry.dateRangeEnd &&
      entry.dateRangeStart >= '2016-01-01' &&
      entry.dateRangeEnd <= '2018-12-31'
    ) {
      return true;
    }
  }

  for (const c of commitments) {
    if (typeof c.notes === 'string' && OLIST_TEXT_HINT.test(c.notes)) return true;
    if (typeof c.evidenceRef === 'string' && OLIST_TEXT_HINT.test(c.evidenceRef)) return true;
  }

  const range = computeCommitmentDateRange(commitments);
  if (range && range.start >= '2016-01-01' && range.end <= '2018-12-31') {
    return true;
  }

  return false;
}

/**
 * Determines whether the Olist provenance and methodology disclosure should be shown on Reports.
 * Visible on imported-data reports (CSV import, JSON backup restore, logged import history,
 * or detected Olist operational proxy records), and kept separate from pure illustrative demo mode.
 */
export function shouldShowOlistReportDisclosure(params: {
  mode: WorkspaceMode;
  dataSource?: WorkspaceDataSource;
  importHistory?: ReadonlyArray<Pick<ImportAuditEntry, 'fileName' | 'dateRangeStart' | 'dateRangeEnd'>>;
  commitments?: ReadonlyArray<
    Partial<
      Pick<
        Commitment,
        | 'orderDate'
        | 'promisedDate'
        | 'originalPromisedDate'
        | 'revisedDate'
        | 'actualDeliveryDate'
        | 'evidenceRef'
        | 'notes'
      >
    >
  >;
}): boolean {
  const { mode, dataSource, importHistory = [], commitments = [] } = params;
  if (mode === 'demo') return false;
  if (dataSource === 'real_csv' || dataSource === 'real_backup') return true;
  if (importHistory.length > 0) return true;
  return detectOlistProvenance({ importHistory, commitments });
}

export type SignalDisplayKind =
  | 'risk_finding'
  | 'positive_signal'
  | 'neutral_active'
  | 'insufficient_evidence'
  | 'missing_date'
  | 'unavailable';

/**
 * Classifies UI display states to guarantee that insufficient evidence, missing dates,
 * and unavailable signals are never conflated with actual risk findings.
 */
export function classifySignalKind(
  value:
    | RiskLevel
    | CommitmentRadarRiskLevel
    | PromiseIntegrityTier
    | ProcurementRecommendationCategory
): SignalDisplayKind {
  switch (value) {
    case 'Insufficient Data':
    case 'INSUFFICIENT_EVIDENCE':
      return 'insufficient_evidence';
    case 'High Risk':
    case 'Moderate Risk':
    case 'Critical':
    case 'Elevated':
    case 'Low Integrity':
    case 'Moderate Integrity':
    case 'CONSIDER_ALTERNATIVE':
    case 'LIMIT_EXPOSURE':
    case 'REQUEST_CONFIRMATION':
      return 'risk_finding';
    case 'Low Risk':
    case 'Low':
    case 'High Integrity':
    case 'PROCEED':
      return 'positive_signal';
    case 'Watch':
    case 'PROCEED_WITH_MONITORING':
      return 'neutral_active';
  }
}

export interface DerivedDataSourceStatus {
  state: DataSourceBannerState;
  codeLabel: string;
  sourceLabel: string;
  headline: string;
  description: string;
  tone: 'real' | 'demo' | 'error' | 'insufficient';
  isMixedWithDemo: boolean;
}

export function formatWorkspaceSourceLabel(
  mode: WorkspaceMode,
  dataSource?: WorkspaceDataSource
): string {
  if (mode === 'demo') {
    if (dataSource === 'mixed') {
      return 'Illustrative Demo Dataset (with local edits)';
    }
    return 'Illustrative Demo Dataset';
  }
  switch (dataSource) {
    case 'real_csv':
      return 'CSV Import (My Workspace)';
    case 'real_backup':
      return 'JSON Backup Restore (My Workspace)';
    case 'real_manual':
      return 'Manual Entry (My Workspace)';
    case 'mixed':
      return 'Mixed Real & Edited Records (My Workspace)';
    case 'empty':
      return 'Empty Workspace (My Workspace)';
    default:
      return 'My Workspace';
  }
}

/**
 * Deterministically derives one of the four explicit CommitCheck data-source states:
 *   1. IMPORT_ERROR      - Failed or invalid import; existing workspace preserved intact.
 *   2. DEMO_DATA         - Built-in illustrative sample records; never presented as real evidence.
 *   3. INSUFFICIENT_DATA - Real workspace exists, but lacks enough completed delivery history
 *                          for reliable statistical scoring (not a risk finding).
 *   4. REAL_DATA         - User-imported or manually recorded procurement evidence.
 */
export function deriveWorkspaceDataState(params: {
  mode: WorkspaceMode;
  workspace: WorkspaceState;
  dashboard: Pick<
    DashboardMetrics,
    | 'totalSuppliers'
    | 'evaluatedSuppliers'
    | 'insufficientDataSuppliers'
    | 'totalCommitments'
    | 'evaluatedCommitments'
  >;
  lastImportError: LastImportErrorState | null;
}): DerivedDataSourceStatus {
  const { mode, workspace, dashboard, lastImportError } = params;
  const sourceLabel = formatWorkspaceSourceLabel(mode, workspace.dataSource);
  const minSample = workspace.scoringConfig.minSampleSize;

  if (lastImportError) {
    return {
      state: 'IMPORT_ERROR',
      codeLabel: 'IMPORT ERROR',
      sourceLabel,
      headline: lastImportError.headline,
      description: `${lastImportError.correctiveAction} Your existing workspace records remain unchanged.`,
      tone: 'error',
      isMixedWithDemo: mode === 'demo' && workspace.dataSource === 'mixed',
    };
  }

  if (mode === 'demo') {
    const isMixed = workspace.dataSource === 'mixed';
    return {
      state: 'DEMO_DATA',
      codeLabel: isMixed ? 'DEMO DATA · EDITED' : 'DEMO DATA',
      sourceLabel,
      headline: isMixed
        ? 'Viewing illustrative demo data with temporary edits'
        : 'Viewing illustrative demo workspace',
      description: isMixed
        ? 'Recommendations below reflect sample suppliers plus manual changes made in Demo Mode — do not treat them as real supplier findings. Your saved real workspace is kept separate.'
        : 'Built-in 7-supplier industrial sample dataset for evaluation. Do not treat demo scores or recommendations as real procurement findings.',
      tone: 'demo',
      isMixedWithDemo: isMixed,
    };
  }

  // Real workspace with no records yet
  if (dashboard.totalSuppliers === 0 && dashboard.totalCommitments === 0) {
    return {
      state: 'INSUFFICIENT_DATA',
      codeLabel: 'INSUFFICIENT DATA',
      sourceLabel,
      headline: 'My Workspace is empty — no procurement records loaded yet',
      description:
        'Import a purchase order CSV, enter a supplier manually, or switch to the isolated Demo Workspace to explore CommitCheck safely.',
      tone: 'insufficient',
      isMixedWithDemo: false,
    };
  }

  // Real workspace with records, but zero suppliers have reached the minimum evaluated delivery count
  if (dashboard.evaluatedSuppliers === 0) {
    const pluralOrder = minSample === 1 ? 'delivery' : 'deliveries';
    return {
      state: 'INSUFFICIENT_DATA',
      codeLabel: 'INSUFFICIENT DATA',
      sourceLabel,
      headline: `Limited history (${dashboard.totalSuppliers} ${
        dashboard.totalSuppliers === 1 ? 'supplier' : 'suppliers'
      }, ${dashboard.evaluatedCommitments} completed ${
        dashboard.evaluatedCommitments === 1 ? 'delivery' : 'deliveries'
      }) — not a risk finding`,
      description: `Source: ${sourceLabel}. At least ${minSample} completed ${pluralOrder} per supplier are required before deterministic Reliability and Promise Integrity scores activate.`,
      tone: 'insufficient',
      isMixedWithDemo: false,
    };
  }

  const pendingNote =
    dashboard.insufficientDataSuppliers > 0
      ? ` · ${dashboard.insufficientDataSuppliers} withheld (insufficient evidence)`
      : '';

  return {
    state: 'REAL_DATA',
    codeLabel: 'REAL DATA',
    sourceLabel,
    headline: `${sourceLabel} — ${dashboard.totalSuppliers} ${
      dashboard.totalSuppliers === 1 ? 'supplier' : 'suppliers'
    }, ${dashboard.totalCommitments} ${
      dashboard.totalCommitments === 1 ? 'commitment' : 'commitments'
    }`,
    description: `${dashboard.evaluatedSuppliers} scored across ${dashboard.evaluatedCommitments} completed deliveries${pendingNote}. Saved locally in browser storage.`,
    tone: 'real',
    isMixedWithDemo: false,
  };
}
