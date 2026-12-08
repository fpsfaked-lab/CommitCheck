import type { WorkspaceState } from '../types/domain';
import {
  applyCsvImportToWorkspace,
  autoMapCsvColumns,
  parseCsvText,
  validateAndPreviewCsvImport,
} from './csvPipeline';
import {
  commitRealWorkspaceSession,
  createEmptyWorkspace,
  hasExistingSavedWorkspace,
  loadWorkspaceSession,
  type WorkspaceSessionBundle,
} from '../utils/storage';

/**
 * Static asset path to the prepared Olist Brazilian E-Commerce CSV dataset
 * (2,000 dispatch records across 40 sellers, 2016-10-04 to 2018-09-06).
 * Served from /public in both Vite dev and production builds so every first-time
 * visitor receives the exact same dataset across browsers and devices.
 */
export const PRELOADED_OLIST_CSV_URL = '/assets/aistudio/commitcheck_olist_import_520562c7.csv';

/** Display filename logged into the workspace import history for provenance clarity. */
export const PRELOADED_OLIST_FILE_NAME = 'commitcheck_olist_import.csv';

/**
 * Parses and normalizes the prepared Olist CSV text using CommitCheck's existing
 * deterministic CSV ingestion pipeline (no custom shortcut, no synthetic substitution).
 * Throws an explicit Error if the CSV cannot be parsed or yields zero records.
 */
export function buildInitialOlistWorkspaceFromCsv(
  csvText: string,
  nowISO: string = new Date().toISOString()
): WorkspaceState {
  if (typeof csvText !== 'string' || csvText.trim().length === 0) {
    throw new Error('Prepared Olist CSV dataset is empty.');
  }

  const parsed = parseCsvText(csvText);
  if (!parsed.ok) {
    throw new Error(parsed.headline);
  }

  const mapping = autoMapCsvColumns(parsed.table.headers);
  const report = validateAndPreviewCsvImport({
    fileName: PRELOADED_OLIST_FILE_NAME,
    table: parsed.table,
    mapping,
    existingSuppliers: [],
    existingCommitments: [],
    duplicatePolicy: 'skip',
    unknownSupplierPolicy: 'create_automatically',
    targetMode: 'replace_my_workspace',
  });

  const execution = applyCsvImportToWorkspace({
    baseWorkspace: createEmptyWorkspace(),
    table: parsed.table,
    report,
    targetMode: 'replace_my_workspace',
    nowISO,
  });

  if (
    !execution.ok ||
    execution.nextWorkspace.commitments.length === 0 ||
    execution.nextWorkspace.suppliers.length === 0
  ) {
    throw new Error(
      execution.headline || 'Prepared Olist CSV dataset contained zero importable records.'
    );
  }

  const commitmentCount = execution.nextWorkspace.commitments.length;
  const supplierCount = execution.nextWorkspace.suppliers.length;
  const summaryMessage = `Preloaded public Olist dataset (${commitmentCount.toLocaleString()} records across ${supplierCount} suppliers). Shipping deadlines and carrier handoff dates are operational proxies.`;

  const nextHistory = (execution.nextWorkspace.importHistory ?? []).map((entry, idx) =>
    idx === 0 ? { ...entry, summaryMessage } : entry
  );

  const nextActivities = execution.nextWorkspace.activities.map((activity, idx) =>
    idx === 0
      ? {
          ...activity,
          title: `Preloaded public Olist dataset: ${PRELOADED_OLIST_FILE_NAME}`,
        }
      : activity
  );

  return {
    ...execution.nextWorkspace,
    dataSource: 'real_csv',
    importHistory: nextHistory,
    activities: nextActivities,
  };
}

/**
 * Fetches the prepared static Olist CSV asset and builds a validated WorkspaceState.
 * Never falls back silently to synthetic demo data.
 */
export async function fetchInitialOlistWorkspace(signal?: AbortSignal): Promise<WorkspaceState> {
  const response = await fetch(PRELOADED_OLIST_CSV_URL, {
    signal,
    cache: 'default',
  });
  if (!response.ok) {
    throw new Error(`Unable to fetch prepared Olist dataset (HTTP ${response.status}).`);
  }
  const csvText = await response.text();
  return buildInitialOlistWorkspaceFromCsv(csvText);
}

/**
 * Resolves the startup workspace session safely:
 * - Returning visitors (any existing CommitCheck localStorage key) keep their exact saved
 *   workspace without triggering a fetch or overwriting data.
 * - First-time visitors preload the prepared Olist CSV dataset and persist it as their
 *   initial real workspace (`dataSource: 'real_csv'`).
 * - Re-checks localStorage after the async load to guard against multi-tab races.
 */
export async function resolveInitialPublicWorkspaceSession(
  loadOlistWorkspace: () => Promise<WorkspaceState> = () => fetchInitialOlistWorkspace()
): Promise<{ session: WorkspaceSessionBundle; preloaded: boolean }> {
  if (hasExistingSavedWorkspace()) {
    return { session: loadWorkspaceSession(), preloaded: false };
  }

  const olistWorkspace = await loadOlistWorkspace();

  // Guard against another tab saving a workspace while the CSV was downloading
  if (hasExistingSavedWorkspace()) {
    return { session: loadWorkspaceSession(), preloaded: false };
  }

  const session = commitRealWorkspaceSession(olistWorkspace);
  return { session, preloaded: true };
}
