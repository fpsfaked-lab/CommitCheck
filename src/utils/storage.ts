import {
  DEFAULT_PROMISE_INTEGRITY_CONFIG,
  DEFAULT_SCORING_CONFIG,
  SUPPLIER_CATEGORIES,
  type ActivityType,
  type AIInsightRecommendation,
  type AIInsightResult,
  type PromiseIntegrityConfig,
  type ScoringConfig,
  type SupplierCategory,
  type WorkspaceState,
} from '../types/domain';
import { createDemoWorkspace } from '../data/demoData';
import { diffCalendarDays, isValidISODate } from './date';

export const STORAGE_KEY = 'commitcheck_workspace_v1';
const CURRENT_VERSION = 1;
const MAX_AI_CACHE_ENTRIES = 100;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const VALID_ACTIVITY_TYPES = new Set<ActivityType>([
  'supplier_created',
  'supplier_updated',
  'supplier_deleted',
  'commitment_created',
  'commitment_updated',
  'commitment_deleted',
  'delivery_recorded',
  'date_revised',
  'csv_imported',
  'settings_updated',
]);

const VALID_RECOMMENDATION_PRIORITIES = new Set<AIInsightRecommendation['priority']>([
  'Immediate',
  'Near-Term',
  'Monitor',
]);

function isSafeRecordKey(key: string): boolean {
  const trimmed = key.trim();
  return trimmed.length > 0 && !FORBIDDEN_KEYS.has(trimmed);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clampNumber(val: unknown, fallback: number, min: number, max: number): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function sanitizeScoringConfig(raw: unknown): ScoringConfig {
  if (!isRecord(raw)) return { ...DEFAULT_SCORING_CONFIG };
  const onTimeWeight = Math.round(clampNumber(raw.onTimeWeight, 60, 0, 100));
  const delaySeverityWeight = Math.round(clampNumber(raw.delaySeverityWeight, 25, 0, 100));
  const partialDeliveryWeight = Math.round(clampNumber(raw.partialDeliveryWeight, 15, 0, 100));

  const sum = onTimeWeight + delaySeverityWeight + partialDeliveryWeight;
  const weightsValid = sum === 100;

  const highRiskThreshold = Math.round(clampNumber(raw.highRiskThreshold, 65, 20, 90));
  const moderateRiskThreshold = Math.round(
    clampNumber(raw.moderateRiskThreshold, 82, highRiskThreshold + 5, 99)
  );

  return {
    onTimeWeight: weightsValid ? onTimeWeight : DEFAULT_SCORING_CONFIG.onTimeWeight,
    delaySeverityWeight: weightsValid
      ? delaySeverityWeight
      : DEFAULT_SCORING_CONFIG.delaySeverityWeight,
    partialDeliveryWeight: weightsValid
      ? partialDeliveryWeight
      : DEFAULT_SCORING_CONFIG.partialDeliveryWeight,
    graceWindowDays: Math.round(clampNumber(raw.graceWindowDays, 0, 0, 14)),
    maxDelayCapDays: Math.round(clampNumber(raw.maxDelayCapDays, 14, 3, 90)),
    minSampleSize: Math.round(clampNumber(raw.minSampleSize, 3, 1, 20)),
    highRiskThreshold,
    moderateRiskThreshold,
    varianceBaseline: raw.varianceBaseline === 'revised' ? 'revised' : 'original',
  };
}

export function sanitizePromiseIntegrityConfig(raw: unknown): PromiseIntegrityConfig {
  if (!isRecord(raw)) return { ...DEFAULT_PROMISE_INTEGRITY_CONFIG };
  const originalAdherenceWeight = Math.round(
    clampNumber(raw.originalAdherenceWeight, DEFAULT_PROMISE_INTEGRITY_CONFIG.originalAdherenceWeight, 0, 100)
  );
  const revisionFrequencyWeight = Math.round(
    clampNumber(raw.revisionFrequencyWeight, DEFAULT_PROMISE_INTEGRITY_CONFIG.revisionFrequencyWeight, 0, 100)
  );
  const extensionSeverityWeight = Math.round(
    clampNumber(raw.extensionSeverityWeight, DEFAULT_PROMISE_INTEGRITY_CONFIG.extensionSeverityWeight, 0, 100)
  );
  const revisedConsistencyWeight = Math.round(
    clampNumber(raw.revisedConsistencyWeight, DEFAULT_PROMISE_INTEGRITY_CONFIG.revisedConsistencyWeight, 0, 100)
  );

  const sum =
    originalAdherenceWeight +
    revisionFrequencyWeight +
    extensionSeverityWeight +
    revisedConsistencyWeight;
  const weightsValid = sum === 100;

  const moderateIntegrityThreshold = Math.round(
    clampNumber(
      raw.moderateIntegrityThreshold,
      DEFAULT_PROMISE_INTEGRITY_CONFIG.moderateIntegrityThreshold,
      20,
      90
    )
  );
  const highIntegrityThreshold = Math.round(
    clampNumber(
      raw.highIntegrityThreshold,
      DEFAULT_PROMISE_INTEGRITY_CONFIG.highIntegrityThreshold,
      moderateIntegrityThreshold + 5,
      99
    )
  );

  return {
    originalAdherenceWeight: weightsValid
      ? originalAdherenceWeight
      : DEFAULT_PROMISE_INTEGRITY_CONFIG.originalAdherenceWeight,
    revisionFrequencyWeight: weightsValid
      ? revisionFrequencyWeight
      : DEFAULT_PROMISE_INTEGRITY_CONFIG.revisionFrequencyWeight,
    extensionSeverityWeight: weightsValid
      ? extensionSeverityWeight
      : DEFAULT_PROMISE_INTEGRITY_CONFIG.extensionSeverityWeight,
    revisedConsistencyWeight: weightsValid
      ? revisedConsistencyWeight
      : DEFAULT_PROMISE_INTEGRITY_CONFIG.revisedConsistencyWeight,
    maxAvgExtensionCapDays: Math.round(
      clampNumber(
        raw.maxAvgExtensionCapDays,
        DEFAULT_PROMISE_INTEGRITY_CONFIG.maxAvgExtensionCapDays,
        2,
        60
      )
    ),
    graceWindowDays: Math.round(
      clampNumber(raw.graceWindowDays, DEFAULT_PROMISE_INTEGRITY_CONFIG.graceWindowDays, 0, 14)
    ),
    minSampleSize: Math.round(
      clampNumber(raw.minSampleSize, DEFAULT_PROMISE_INTEGRITY_CONFIG.minSampleSize, 1, 20)
    ),
    moderateIntegrityThreshold,
    highIntegrityThreshold,
  };
}

export function validateWorkspaceImport(raw: unknown): {
  ok: true;
  state: WorkspaceState;
} | {
  ok: false;
  error: string;
} {
  if (!isRecord(raw)) {
    return { ok: false, error: 'Backup file must contain a JSON object.' };
  }
  if (!Array.isArray(raw.suppliers) || !Array.isArray(raw.commitments)) {
    return {
      ok: false,
      error: 'Backup file is missing required "suppliers" or "commitments" arrays.',
    };
  }
  if (raw.suppliers.length > 500 || raw.commitments.length > 5000) {
    return { ok: false, error: 'Backup file exceeds workspace size limits.' };
  }

  const validSupplierIds = new Set<string>();
  const suppliers = [];
  for (let i = 0; i < raw.suppliers.length; i += 1) {
    const s = raw.suppliers[i];
    if (!isRecord(s) || typeof s.id !== 'string' || typeof s.name !== 'string' || !s.name.trim()) {
      return { ok: false, error: `Invalid supplier record at index ${i}.` };
    }
    const category: SupplierCategory = SUPPLIER_CATEGORIES.includes(s.category as SupplierCategory)
      ? (s.category as SupplierCategory)
      : 'Other';
    const normalizedSupplierId = s.id.trim().slice(0, 64);
    if (!isSafeRecordKey(normalizedSupplierId)) {
      return { ok: false, error: `Invalid supplier identifier at index ${i}.` };
    }
    validSupplierIds.add(normalizedSupplierId);
    suppliers.push({
      id: normalizedSupplierId,
      code: typeof s.code === 'string' && s.code.trim() ? s.code.trim().slice(0, 24) : `SUP-${100 + i}`,
      name: s.name.trim().slice(0, 120),
      category,
      contactName: typeof s.contactName === 'string' ? s.contactName.trim().slice(0, 100) : '',
      contactEmail: typeof s.contactEmail === 'string' ? s.contactEmail.trim().slice(0, 120) : '',
      contactPhone: typeof s.contactPhone === 'string' ? s.contactPhone.trim().slice(0, 40) : '',
      location: typeof s.location === 'string' ? s.location.trim().slice(0, 100) : '',
      targetLeadTimeDays: Math.round(clampNumber(s.targetLeadTimeDays, 14, 1, 365)),
      notes: typeof s.notes === 'string' ? s.notes.slice(0, 1000) : '',
      createdAt: typeof s.createdAt === 'string' ? s.createdAt : new Date().toISOString(),
      updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : new Date().toISOString(),
    });
  }

  const commitments = [];
  for (let i = 0; i < raw.commitments.length; i += 1) {
    const c = raw.commitments[i];
    const normalizedCommitmentId =
      typeof c.id === 'string' ? c.id.trim().slice(0, 64) : '';
    const normalizedLinkedSupplierId =
      typeof c.supplierId === 'string' ? c.supplierId.trim().slice(0, 64) : '';
    if (
      !isRecord(c) ||
      !isSafeRecordKey(normalizedCommitmentId) ||
      !isSafeRecordKey(normalizedLinkedSupplierId) ||
      !validSupplierIds.has(normalizedLinkedSupplierId) ||
      typeof c.poNumber !== 'string' ||
      !c.poNumber.trim() ||
      typeof c.promisedDate !== 'string' ||
      !isValidISODate(c.promisedDate)
    ) {
      return {
        ok: false,
        error: `Invalid commitment record at index ${i} (check PO number, supplier link, and YYYY-MM-DD promised date).`,
      };
    }

    const orderedQuantity = clampNumber(c.orderedQuantity, 1, 1, 100_000_000);
    const deliveredQuantity = clampNumber(c.deliveredQuantity, 0, 0, orderedQuantity * 2);

    const parsedRevisions = Array.isArray(c.revisions)
      ? c.revisions
          .filter(
            (r): r is Record<string, unknown> =>
              isRecord(r) &&
              typeof r.previousDate === 'string' &&
              isValidISODate(r.previousDate) &&
              typeof r.newDate === 'string' &&
              isValidISODate(r.newDate)
          )
          .slice(0, 50)
          .map((r, ri) => {
            const recBy =
              typeof r.recordedBy === 'string' && r.recordedBy.trim()
                ? r.recordedBy.trim().slice(0, 80)
                : undefined;
            return {
              id: typeof r.id === 'string' ? r.id : `rev-${i}-${ri}`,
              previousDate: r.previousDate as string,
              newDate: r.newDate as string,
              reason: typeof r.reason === 'string' ? r.reason.slice(0, 300) : '',
              recordedAt: typeof r.recordedAt === 'string' ? r.recordedAt : new Date().toISOString(),
              ...(recBy ? { recordedBy: recBy } : {}),
            };
          })
      : [];

    const orderDate =
      typeof c.orderDate === 'string' && isValidISODate(c.orderDate)
        ? c.orderDate
        : c.promisedDate;
    const createdAt =
      typeof c.createdAt === 'string' && !Number.isNaN(new Date(c.createdAt).getTime())
        ? c.createdAt
        : `${orderDate}T00:00:00.000Z`;

    // Safely initialize missing originalPromisedDate from earliest reliable historical anchor
    // without inventing any historical revision records.
    const earliestRevisionPrev =
      parsedRevisions.length > 0
        ? [...parsedRevisions].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))[0]
            .previousDate
        : null;
    const originalPromisedDate =
      typeof c.originalPromisedDate === 'string' && isValidISODate(c.originalPromisedDate)
        ? c.originalPromisedDate
        : earliestRevisionPrev && diffCalendarDays(earliestRevisionPrev, c.promisedDate) > 0
          ? earliestRevisionPrev
          : c.promisedDate;
    const originalPromiseCreatedAt =
      typeof c.originalPromiseCreatedAt === 'string' &&
      !Number.isNaN(new Date(c.originalPromiseCreatedAt).getTime())
        ? c.originalPromiseCreatedAt
        : createdAt;

    commitments.push({
      id: normalizedCommitmentId,
      supplierId: normalizedLinkedSupplierId,
      poNumber: c.poNumber.trim().slice(0, 64),
      itemDescription:
        typeof c.itemDescription === 'string' && c.itemDescription.trim()
          ? c.itemDescription.trim().slice(0, 200)
          : 'Purchase order item',
      orderedQuantity,
      deliveredQuantity,
      unit: typeof c.unit === 'string' && c.unit.trim() ? c.unit.trim().slice(0, 20) : 'pcs',
      orderValueUsd:
        c.orderValueUsd !== undefined && c.orderValueUsd !== null && Number.isFinite(Number(c.orderValueUsd))
          ? Math.max(0, Number(c.orderValueUsd))
          : undefined,
      orderDate,
      promisedDate: c.promisedDate,
      originalPromisedDate,
      originalPromiseCreatedAt,
      revisedDate:
        typeof c.revisedDate === 'string' && isValidISODate(c.revisedDate)
          ? c.revisedDate
          : undefined,
      actualDeliveryDate:
        typeof c.actualDeliveryDate === 'string' && isValidISODate(c.actualDeliveryDate)
          ? c.actualDeliveryDate
          : undefined,
      hadPartialDelivery: Boolean(c.hadPartialDelivery),
      closedShort: Boolean(c.closedShort),
      notes: typeof c.notes === 'string' ? c.notes.slice(0, 1500) : '',
      evidenceRef: typeof c.evidenceRef === 'string' ? c.evidenceRef.slice(0, 120) : '',
      revisions: parsedRevisions,
      receipts: Array.isArray(c.receipts)
        ? c.receipts
            .filter(
              (r): r is Record<string, unknown> =>
                isRecord(r) &&
                typeof r.receivedDate === 'string' &&
                isValidISODate(r.receivedDate)
            )
            .slice(0, 50)
            .map((r, ri) => ({
              id: typeof r.id === 'string' ? r.id : `rcpt-${i}-${ri}`,
              receivedDate: r.receivedDate as string,
              quantity: clampNumber(r.quantity, 0, 0, 100_000_000),
              evidenceRef: typeof r.evidenceRef === 'string' ? r.evidenceRef.slice(0, 120) : '',
              notes: typeof r.notes === 'string' ? r.notes.slice(0, 400) : '',
              recordedAt: typeof r.recordedAt === 'string' ? r.recordedAt : new Date().toISOString(),
            }))
        : [],
      createdAt,
      updatedAt: typeof c.updatedAt === 'string' ? c.updatedAt : new Date().toISOString(),
    });
  }

  const activities = Array.isArray(raw.activities)
    ? raw.activities
        .filter((a): a is Record<string, unknown> => isRecord(a) && typeof a.title === 'string')
        .slice(0, 100)
        .map((a, ai) => {
          const activityType: ActivityType =
            typeof a.type === 'string' && VALID_ACTIVITY_TYPES.has(a.type as ActivityType)
              ? (a.type as ActivityType)
              : 'commitment_updated';
          return {
            id: typeof a.id === 'string' ? a.id.slice(0, 64) : `act-imp-${ai}`,
            type: activityType,
            title: (a.title as string).slice(0, 160),
          detail: typeof a.detail === 'string' ? a.detail.slice(0, 240) : '',
          supplierId: typeof a.supplierId === 'string' ? a.supplierId : undefined,
          commitmentId: typeof a.commitmentId === 'string' ? a.commitmentId : undefined,
            timestamp: typeof a.timestamp === 'string' ? a.timestamp : new Date().toISOString(),
          };
        })
    : [];

  const importHistory = sanitizeImportHistory(raw.importHistory);
  const dataSource = sanitizeDataSource(raw.dataSource);

  return {
    ok: true,
    state: {
      version: CURRENT_VERSION,
      suppliers,
      commitments,
      scoringConfig: sanitizeScoringConfig(raw.scoringConfig),
      promiseIntegrityConfig: sanitizePromiseIntegrityConfig(raw.promiseIntegrityConfig),
      activities,
      aiCache: {},
      ...(dataSource ? { dataSource } : {}),
      ...(importHistory.length > 0 ? { importHistory } : {}),
    },
  };
}

export const REAL_WORKSPACE_KEY = 'commitcheck_real_workspace_v1';
export const ACTIVE_MODE_KEY = 'commitcheck_workspace_mode_v1';

const BUILTIN_DEMO_SUPPLIER_IDS = new Set([
  'sup-kestrel',
  'sup-vanguard',
  'sup-meridian',
  'sup-atlas',
  'sup-northstar',
  'sup-redwood',
  'sup-solstice',
]);

function sanitizeDataSource(raw: unknown): WorkspaceState['dataSource'] {
  if (
    raw === 'demo' ||
    raw === 'real_csv' ||
    raw === 'real_manual' ||
    raw === 'real_backup' ||
    raw === 'mixed' ||
    raw === 'empty'
  ) {
    return raw;
  }
  return undefined;
}

/**
 * Strictly validates and bounds cached AI insights loaded from browser storage.
 * Strips forbidden prototype keys and malformed entries so corrupted storage cannot
 * throw rendering errors when iterating arrays like keyFindings or recommendations.
 */
export function sanitizeAiCache(raw: unknown): Record<string, AIInsightResult> {
  const safeCache: Record<string, AIInsightResult> = {};
  if (!isRecord(raw)) return safeCache;

  let count = 0;
  for (const key of Object.keys(raw)) {
    if (count >= MAX_AI_CACHE_ENTRIES) break;
    const normalizedKey = key.slice(0, 64);
    if (!isSafeRecordKey(normalizedKey)) continue;
    const entry = raw[key];
    if (!isRecord(entry)) continue;
    const scope = entry.scope === 'portfolio' ? 'portfolio' : entry.scope === 'supplier' ? 'supplier' : null;
    if (!scope || typeof entry.fingerprint !== 'string' || typeof entry.executiveSummary !== 'string') {
      continue;
    }

    const keyFindings = Array.isArray(entry.keyFindings)
      ? entry.keyFindings
          .filter((item): item is string => typeof item === 'string')
          .slice(0, 12)
          .map((item) => item.slice(0, 600))
      : [];

    const recommendations: AIInsightRecommendation[] = Array.isArray(entry.recommendations)
      ? entry.recommendations
          .filter((rec): rec is Record<string, unknown> => isRecord(rec) && typeof rec.action === 'string')
          .slice(0, 8)
          .map((rec) => {
            const priority: AIInsightRecommendation['priority'] =
              typeof rec.priority === 'string' &&
              VALID_RECOMMENDATION_PRIORITIES.has(rec.priority as AIInsightRecommendation['priority'])
                ? (rec.priority as AIInsightRecommendation['priority'])
                : 'Monitor';
            return {
              action: (rec.action as string).slice(0, 400),
              rationale: typeof rec.rationale === 'string' ? rec.rationale.slice(0, 600) : '',
              priority,
            };
          })
      : [];

    safeCache[normalizedKey] = {
      scope,
      targetId: typeof entry.targetId === 'string' ? entry.targetId.slice(0, 64) : normalizedKey,
      fingerprint: entry.fingerprint.slice(0, 200),
      generatedAt:
        typeof entry.generatedAt === 'string' && !Number.isNaN(new Date(entry.generatedAt).getTime())
          ? entry.generatedAt
          : new Date().toISOString(),
      model: typeof entry.model === 'string' ? entry.model.slice(0, 80) : 'gemini-4-hydrogen',
      executiveSummary: entry.executiveSummary.slice(0, 2500),
      keyFindings,
      riskInterpretation:
        typeof entry.riskInterpretation === 'string' ? entry.riskInterpretation.slice(0, 2000) : '',
      recommendations,
      caveats: typeof entry.caveats === 'string' ? entry.caveats.slice(0, 1500) : '',
    };
    count += 1;
  }

  return safeCache;
}

function sanitizeImportHistory(raw: unknown): NonNullable<WorkspaceState['importHistory']> {
  if (!Array.isArray(raw)) return [];
  const entries: NonNullable<WorkspaceState['importHistory']> = [];
  for (let i = 0; i < Math.min(raw.length, 25); i += 1) {
    const item = raw[i];
    if (!isRecord(item) || typeof item.fileName !== 'string') continue;
    const status =
      item.status === 'success' || item.status === 'partial' || item.status === 'failed'
        ? item.status
        : 'success';
    const sourceType = item.sourceType === 'json_backup' ? 'json_backup' : 'csv';
    const mode =
      item.mode === 'replace_my_workspace' || item.mode === 'json_restore'
        ? item.mode
        : 'merge_into_my_workspace';
    entries.push({
      id: typeof item.id === 'string' ? item.id.slice(0, 64) : `imp-hist-${i}`,
      importedAt:
        typeof item.importedAt === 'string' && !Number.isNaN(new Date(item.importedAt).getTime())
          ? item.importedAt
          : new Date().toISOString(),
      sourceType,
      fileName: item.fileName.slice(0, 120),
      mode,
      totalRows: Math.round(clampNumber(item.totalRows, 0, 0, 100_000)),
      importedSuppliersCount: Math.round(clampNumber(item.importedSuppliersCount, 0, 0, 10_000)),
      matchedSuppliersCount: Math.round(clampNumber(item.matchedSuppliersCount, 0, 0, 10_000)),
      ...(item.supplierCount !== undefined && Number.isFinite(Number(item.supplierCount))
        ? { supplierCount: Math.round(clampNumber(item.supplierCount, 0, 0, 10_000)) }
        : {}),
      importedCommitmentsCount: Math.round(
        clampNumber(item.importedCommitmentsCount, 0, 0, 100_000)
      ),
      updatedCommitmentsCount: Math.round(
        clampNumber(item.updatedCommitmentsCount, 0, 0, 100_000)
      ),
      duplicateCount: Math.round(clampNumber(item.duplicateCount, 0, 0, 100_000)),
      needsCorrectionCount: Math.round(clampNumber(item.needsCorrectionCount, 0, 0, 100_000)),
      rejectedCount: Math.round(clampNumber(item.rejectedCount, 0, 0, 100_000)),
      warningCount: Math.round(clampNumber(item.warningCount, 0, 0, 100_000)),
      ...(typeof item.dateRangeStart === 'string' && isValidISODate(item.dateRangeStart)
        ? { dateRangeStart: item.dateRangeStart }
        : {}),
      ...(typeof item.dateRangeEnd === 'string' && isValidISODate(item.dateRangeEnd)
        ? { dateRangeEnd: item.dateRangeEnd }
        : {}),
      status,
      summaryMessage:
        typeof item.summaryMessage === 'string' ? item.summaryMessage.slice(0, 300) : '',
      warnings: Array.isArray(item.warnings)
        ? item.warnings
            .filter((w): w is string => typeof w === 'string')
            .slice(0, 10)
            .map((w) => w.slice(0, 240))
        : [],
    });
  }
  return entries;
}

export function isLikelyDemoWorkspace(state: WorkspaceState): boolean {
  if (state.dataSource === 'demo') return true;
  if (
    state.dataSource === 'real_csv' ||
    state.dataSource === 'real_manual' ||
    state.dataSource === 'real_backup' ||
    state.dataSource === 'empty'
  ) {
    return false;
  }
  if (state.suppliers.length === 0) return false;
  const demoMatches = state.suppliers.filter((s) => BUILTIN_DEMO_SUPPLIER_IDS.has(s.id)).length;
  return demoMatches >= 4 && demoMatches === state.suppliers.length;
}

/**
 * Returns true if the visitor already has any persisted CommitCheck workspace or mode key
 * in browser localStorage. Never writes to storage so first-time initialization can safely
 * decide whether to preload the public Olist dataset without overwriting existing data.
 */
export function hasExistingSavedWorkspace(): boolean {
  try {
    return (
      window.localStorage.getItem(STORAGE_KEY) !== null ||
      window.localStorage.getItem(REAL_WORKSPACE_KEY) !== null ||
      window.localStorage.getItem(ACTIVE_MODE_KEY) !== null
    );
  } catch {
    return false;
  }
}

export function loadWorkspaceState(): WorkspaceState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const storedMode = window.localStorage.getItem(ACTIVE_MODE_KEY);
      if (storedMode !== 'demo') {
        const savedReal = loadSavedRealWorkspace();
        if (savedReal) {
          return savedReal;
        }
      }
      const demo: WorkspaceState = { ...createDemoWorkspace(), dataSource: 'demo' };
      saveWorkspaceState(demo);
      return demo;
    }
    const parsed: unknown = JSON.parse(raw);
    const validated = validateWorkspaceImport(parsed);
    if (!validated.ok) {
      const demo: WorkspaceState = { ...createDemoWorkspace(), dataSource: 'demo' };
      saveWorkspaceState(demo);
      return demo;
    }
    if (!validated.state.dataSource) {
      validated.state.dataSource = isLikelyDemoWorkspace(validated.state)
        ? 'demo'
        : validated.state.suppliers.length === 0 && validated.state.commitments.length === 0
          ? 'empty'
          : 'real_manual';
    }
    // Preserve cached AI insights only after strict shape & key validation
    if (isRecord(parsed) && isRecord(parsed.aiCache)) {
      validated.state.aiCache = sanitizeAiCache(parsed.aiCache);
    }
    return validated.state;
  } catch {
    return { ...createDemoWorkspace(), dataSource: 'demo' };
  }
}

export function saveWorkspaceState(state: WorkspaceState): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function loadSavedRealWorkspace(): WorkspaceState | null {
  try {
    const raw = window.localStorage.getItem(REAL_WORKSPACE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const validated = validateWorkspaceImport(parsed);
    if (!validated.ok) return null;
    if (isRecord(parsed) && isRecord(parsed.aiCache)) {
      validated.state.aiCache = sanitizeAiCache(parsed.aiCache);
    }
    return validated.state;
  } catch {
    return null;
  }
}

export function saveRealWorkspaceSnapshot(state: WorkspaceState): boolean {
  try {
    window.localStorage.setItem(REAL_WORKSPACE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

/**
 * Serializes a real workspace once and persists it to both active storage and the isolated
 * real-workspace snapshot key, avoiding double JSON.stringify on large datasets.
 */
export function saveWorkspaceStatePair(state: WorkspaceState): boolean {
  try {
    const serialized = JSON.stringify(state);
    window.localStorage.setItem(REAL_WORKSPACE_KEY, serialized);
    try {
      window.localStorage.setItem(STORAGE_KEY, serialized);
    } catch {
      // If duplicating a large real workspace (~2 MB for 2,000 Olist rows) exceeds tight
      // browser localStorage quotas, keep the authoritative REAL_WORKSPACE_KEY snapshot and
      // clear any stale STORAGE_KEY copy so loadWorkspaceSession() restores REAL_WORKSPACE_KEY.
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore secondary storage errors
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function saveActiveWorkspaceMode(mode: 'real' | 'demo'): boolean {
  try {
    window.localStorage.setItem(ACTIVE_MODE_KEY, mode);
    return true;
  } catch {
    return false;
  }
}

export interface WorkspaceSessionBundle {
  mode: 'real' | 'demo';
  workspace: WorkspaceState;
  savedRealWorkspace: WorkspaceState | null;
}

/**
 * Loads the active workspace session while strictly isolating the user's real workspace
 * (REAL_WORKSPACE_KEY) from illustrative Demo Mode. Never silently replaces real data with demo data.
 */
export function loadWorkspaceSession(): WorkspaceSessionBundle {
  const savedReal = loadSavedRealWorkspace();

  let storedMode: 'real' | 'demo' | null = null;
  let hasActiveKey = false;
  try {
    const rawMode = window.localStorage.getItem(ACTIVE_MODE_KEY);
    if (rawMode === 'real' || rawMode === 'demo') storedMode = rawMode;
    hasActiveKey = window.localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    storedMode = null;
    hasActiveKey = false;
  }

  // Restore single-copy real snapshot when STORAGE_KEY was omitted under tight browser quota
  if (!hasActiveKey && savedReal && storedMode !== 'demo') {
    saveActiveWorkspaceMode('real');
    return {
      mode: 'real',
      workspace: savedReal,
      savedRealWorkspace: savedReal,
    };
  }

  const active = loadWorkspaceState();

  const mode: 'real' | 'demo' =
    storedMode ?? (active.dataSource === 'demo' || isLikelyDemoWorkspace(active) ? 'demo' : 'real');

  // If upgrading from a pre-isolation session containing real records, mirror them into REAL_WORKSPACE_KEY
  if (mode === 'real' && !savedReal && (active.suppliers.length > 0 || active.commitments.length > 0)) {
    saveRealWorkspaceSnapshot(active);
    saveActiveWorkspaceMode('real');
    return { mode: 'real', workspace: active, savedRealWorkspace: active };
  }

  saveActiveWorkspaceMode(mode);
  return {
    mode,
    workspace: active,
    savedRealWorkspace: mode === 'real' ? active : savedReal,
  };
}

/**
 * Switches into illustrative Demo Mode WITHOUT destroying any existing real workspace records.
 */
export function switchToDemoSession(
  currentMode: 'real' | 'demo',
  currentWorkspace: WorkspaceState
): WorkspaceSessionBundle {
  let savedReal = loadSavedRealWorkspace();
  if (currentMode === 'real') {
    saveRealWorkspaceSnapshot(currentWorkspace);
    savedReal = currentWorkspace;
  }
  const demo: WorkspaceState = {
    ...createDemoWorkspace(),
    dataSource: 'demo',
  };
  saveWorkspaceState(demo);
  saveActiveWorkspaceMode('demo');
  return {
    mode: 'demo',
    workspace: demo,
    savedRealWorkspace: savedReal,
  };
}

/**
 * Returns from Demo Mode back to the user's preserved real workspace (or starts a clean empty
 * real workspace if none exists yet).
 */
export function returnToRealSession(): WorkspaceSessionBundle {
  const savedReal = loadSavedRealWorkspace();
  const nextReal: WorkspaceState = savedReal ?? createEmptyWorkspace();
  saveWorkspaceStatePair(nextReal);
  saveActiveWorkspaceMode('real');
  return {
    mode: 'real',
    workspace: nextReal,
    savedRealWorkspace: nextReal,
  };
}

/**
 * Persists a new or updated real workspace state safely across both active and real snapshot keys.
 */
export function commitRealWorkspaceSession(nextReal: WorkspaceState): WorkspaceSessionBundle {
  saveWorkspaceStatePair(nextReal);
  saveActiveWorkspaceMode('real');
  return {
    mode: 'real',
    workspace: nextReal,
    savedRealWorkspace: nextReal,
  };
}

export function createEmptyWorkspace(): WorkspaceState {
  return {
    version: CURRENT_VERSION,
    suppliers: [],
    commitments: [],
    scoringConfig: { ...DEFAULT_SCORING_CONFIG },
    promiseIntegrityConfig: { ...DEFAULT_PROMISE_INTEGRITY_CONFIG },
    activities: [],
    aiCache: {},
    dataSource: 'empty',
    importHistory: [],
  };
}
