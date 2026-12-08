export type NavigationPage =
  | 'dashboard'
  | 'suppliers'
  | 'commitments'
  | 'pipeline'
  | 'risk'
  | 'reports'
  | 'settings';

export type SupplierCategory =
  | 'CNC & Metalwork'
  | 'Hardware & Fasteners'
  | 'Plastics & Molding'
  | 'Fluid Power & Valves'
  | 'Corrugated & Crating'
  | 'Electronics & Controls'
  | 'Surface Finishing'
  | 'Raw Materials'
  | 'Logistics & Freight'
  | 'Other';

export const SUPPLIER_CATEGORIES: SupplierCategory[] = [
  'CNC & Metalwork',
  'Hardware & Fasteners',
  'Plastics & Molding',
  'Fluid Power & Valves',
  'Corrugated & Crating',
  'Electronics & Controls',
  'Surface Finishing',
  'Raw Materials',
  'Logistics & Freight',
  'Other',
];

export const ORDER_UNITS = ['pcs', 'units', 'kg', 'sets', 'pallets', 'meters', 'boxes', 'liters'] as const;
export type OrderUnit = (typeof ORDER_UNITS)[number];

export interface Supplier {
  id: string;
  code: string;
  name: string;
  category: SupplierCategory;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  location: string;
  targetLeadTimeDays: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface DateRevision {
  id: string;
  previousDate: string;
  newDate: string;
  reason: string;
  recordedAt: string;
  /** Optional name/identifier of the person who recorded the revision */
  recordedBy?: string;
}

export interface DeliveryReceipt {
  id: string;
  receivedDate: string;
  quantity: number;
  evidenceRef: string;
  notes: string;
  recordedAt: string;
}

export interface Commitment {
  id: string;
  supplierId: string;
  poNumber: string;
  itemDescription: string;
  orderedQuantity: number;
  deliveredQuantity: number;
  unit: string;
  orderValueUsd?: number;
  orderDate: string;
  /** Original promised delivery date (immutable baseline; kept as promisedDate for legacy compatibility) */
  promisedDate: string;
  /** Explicit immutable copy of the original promised date preserved across edits and revisions */
  originalPromisedDate?: string;
  /** ISO timestamp capturing when the original promise was first created */
  originalPromiseCreatedAt?: string;
  revisedDate?: string;
  actualDeliveryDate?: string;
  /** True if commitment experienced at least one partial shipment prior to or at completion */
  hadPartialDelivery: boolean;
  /** True if buyer closed the PO permanently despite deliveredQuantity < orderedQuantity */
  closedShort: boolean;
  notes: string;
  evidenceRef: string;
  revisions: DateRevision[];
  receipts: DeliveryReceipt[];
  createdAt: string;
  updatedAt: string;
}

export type VarianceBaseline = 'original' | 'revised';

export interface ScoringConfig {
  onTimeWeight: number;       // default 60
  delaySeverityWeight: number; // default 25
  partialDeliveryWeight: number; // default 15
  graceWindowDays: number;    // default 0 (deliveries <= graceWindowDays late still count on-time)
  maxDelayCapDays: number;    // default 14 (avg positive delay >= cap scores 0 on delay severity)
  minSampleSize: number;      // default 3 (below this -> Insufficient Data)
  highRiskThreshold: number;  // default 65 (< 65 -> High Risk)
  moderateRiskThreshold: number; // default 82 (< 82 -> Moderate Risk, >= 82 -> Low Risk)
  varianceBaseline: VarianceBaseline; // default 'original'
}

export const DEFAULT_SCORING_CONFIG: ScoringConfig = {
  onTimeWeight: 60,
  delaySeverityWeight: 25,
  partialDeliveryWeight: 15,
  graceWindowDays: 0,
  maxDelayCapDays: 14,
  minSampleSize: 3,
  highRiskThreshold: 65,
  moderateRiskThreshold: 82,
  varianceBaseline: 'original',
};

/**
 * Separate, transparent configuration for the Promise Integrity Score (0–100).
 * Intentionally independent from Supplier Reliability ScoringConfig.
 */
export interface PromiseIntegrityConfig {
  /** Weight (%) for adherence to the original promised date (default 35) */
  originalAdherenceWeight: number;
  /** Weight (%) for how infrequently promises are revised (default 25) */
  revisionFrequencyWeight: number;
  /** Weight (%) for average cumulative calendar days extended per commitment (default 20) */
  extensionSeverityWeight: number;
  /** Weight (%) for honoring revised commitments once issued (default 20) */
  revisedConsistencyWeight: number;
  /** Avg total extension days per commitment that produces 0 pts on extension severity (default 7) */
  maxAvgExtensionCapDays: number;
  /** Calendar days beyond promised/revised date still counted as met (default 0) */
  graceWindowDays: number;
  /** Minimum evaluated (completed) deliveries required before issuing a score (default 3) */
  minSampleSize: number;
  /** Score below this is Low Integrity (default 65) */
  moderateIntegrityThreshold: number;
  /** Score at or above this is High Integrity (default 82) */
  highIntegrityThreshold: number;
}

export const DEFAULT_PROMISE_INTEGRITY_CONFIG: PromiseIntegrityConfig = {
  originalAdherenceWeight: 35,
  revisionFrequencyWeight: 25,
  extensionSeverityWeight: 20,
  revisedConsistencyWeight: 20,
  maxAvgExtensionCapDays: 7,
  graceWindowDays: 0,
  minSampleSize: 3,
  moderateIntegrityThreshold: 65,
  highIntegrityThreshold: 82,
};

export type ActivityType =
  | 'supplier_created'
  | 'supplier_updated'
  | 'supplier_deleted'
  | 'commitment_created'
  | 'commitment_updated'
  | 'commitment_deleted'
  | 'delivery_recorded'
  | 'date_revised'
  | 'csv_imported'
  | 'settings_updated';

export interface ActivityEvent {
  id: string;
  type: ActivityType;
  title: string;
  detail: string;
  supplierId?: string;
  commitmentId?: string;
  timestamp: string;
}

export type DerivedCommitmentStatus =
  | 'pending'
  | 'overdue'
  | 'partial'
  | 'delayed'
  | 'completed';

export interface ComputedCommitment {
  commitment: Commitment;
  supplierName: string;
  supplierCategory: SupplierCategory;
  /** Date used for open due-date monitoring (revisedDate if present, otherwise promisedDate) */
  currentDueDate: string;
  /** Date used as variance baseline according to ScoringConfig.varianceBaseline */
  baselineDate: string;
  /** True when the commitment is closed / finalized and counts in supplier historical reliability */
  isEvaluated: boolean;
  /** True when commitment is still open (awaiting full delivery) */
  isActive: boolean;
  /** True when commitment is open and past currentDueDate */
  isOverdue: boolean;
  /** Positive days past currentDueDate if open & overdue, else 0 */
  overdueDays: number;
  /** Calendar days: actualDeliveryDate - promisedDate (null if not yet delivered) */
  delayDaysVsOriginal: number | null;
  /** Calendar days: actualDeliveryDate - revisedDate (null if no revised date or not delivered) */
  delayDaysVsRevised: number | null;
  /** Delay days measured against the configured baselineDate (null if not evaluated) */
  effectiveDelayDays: number | null;
  /** Total days pushed out by revisions (revisedDate - promisedDate), 0 if unrevised */
  revisionSlipDays: number;
  /** True when evaluated and effectiveDelayDays > graceWindowDays */
  isLate: boolean;
  /** True when evaluated and effectiveDelayDays <= graceWindowDays */
  isOnTime: boolean;
  /** True when evaluated and effectiveDelayDays < 0 */
  isEarly: boolean;
  /** True when delivered quantity is between 0 (exclusive) and orderedQuantity (exclusive) */
  isCurrentlyPartial: boolean;
  /** True when order involved partial shipment or closed short */
  hasPartialHistory: boolean;
  /** Percentage delivered (0 to 100) */
  fillRate: number;
  /** Primary display status */
  status: DerivedCommitmentStatus;
}

export type RiskLevel =
  | 'Insufficient Data'
  | 'Low Risk'
  | 'Moderate Risk'
  | 'High Risk';

export type ConfidenceLevel = 'High' | 'Moderate' | 'Low' | 'Insufficient';

export type TrendDirection = 'worsening' | 'improving' | 'stable' | 'insufficient';

export interface ScoreBreakdown {
  onTimeComponentScore: number;         // 0-100
  onTimeWeightedPoints: number;         // 0-onTimeWeight
  delaySeverityComponentScore: number;  // 0-100
  delaySeverityWeightedPoints: number;  // 0-delaySeverityWeight
  partialComponentScore: number;        // 0-100
  partialWeightedPoints: number;        // 0-partialDeliveryWeight
  totalScore: number;                   // 0-100 rounded to 1 decimal
}

export interface RiskSignal {
  id: string;
  label: string;
  severity: 'high' | 'moderate' | 'info';
  evidence: string;
}

export interface DeliveryTrend {
  direction: TrendDirection;
  earlierAvgDelay: number | null;
  recentAvgDelay: number | null;
  earlierOnTimeRate: number | null;
  recentOnTimeRate: number | null;
  delayDelta: number | null; // positive = worsening
  earlierCount: number;
  recentCount: number;
  summary: string;
}

export interface DeterministicRecommendation {
  action: string;
  rationale: string;
  priority: 'Immediate' | 'Near-Term' | 'Monitor';
}

export interface ComputedSupplierMetrics {
  supplier: Supplier;
  totalCommitments: number;
  evaluatedCount: number;
  activeCount: number;
  overdueCount: number;
  onTimeCount: number;
  lateCount: number;
  earlyCount: number;
  partialAffectedCount: number;
  closedShortCount: number;
  revisedCommitmentCount: number;
  totalRevisionEvents: number;
  totalOrderValueUsd: number;
  /** Percentage 0-100, null when evaluatedCount === 0 */
  onTimeRate: number | null;
  /** Signed mean delay days vs baseline (negative = early), null when evaluatedCount === 0 */
  averageDelay: number | null;
  /** Mean excess delay days > graceWindowDays (floored at 0), null when evaluatedCount === 0 */
  averagePositiveDelay: number | null;
  /** Signed median delay days vs baseline, null when evaluatedCount === 0 */
  medianDelay: number | null;
  /** Best (most negative / smallest) delay days */
  minDelay: number | null;
  /** Worst (largest) delay days */
  maxDelay: number | null;
  /** Population standard deviation of delay days (delivery variance / volatility) */
  delayStdDev: number | null;
  /** Percentage of delivered/partial commitments that had a partial delivery or short close */
  partialDeliveryFrequency: number | null;
  /** Mean quantity fill rate across evaluated/partial commitments */
  averageFillRate: number | null;
  /** Consecutive late deliveries ending at the most recent evaluated commitment */
  currentConsecutiveDelays: number;
  /** Longest consecutive streak of late deliveries on record */
  maxConsecutiveDelays: number;
  /** Latest delivery date string */
  lastDeliveryDate: string | null;
  /** Trend comparison (second half vs first half of chronological evaluated commitments) */
  trend: DeliveryTrend;
  /** True when evaluatedCount >= config.minSampleSize */
  hasSufficientData: boolean;
  recordsNeededForScore: number;
  confidence: ConfidenceLevel;
  confidenceRationale: string;
  /** Null when !hasSufficientData so unreliable scores are never fabricated */
  reliabilityScore: number | null;
  scoreBreakdown: ScoreBreakdown | null;
  riskLevel: RiskLevel;
  riskSignals: RiskSignal[];
  explanations: string[];
  recommendations: DeterministicRecommendation[];
  /** Chronological evaluated commitments for sparklines/charts */
  evaluatedHistory: ComputedCommitment[];
  /** All commitments for this supplier sorted newest first */
  commitments: ComputedCommitment[];
}

export interface MonthlyPerformancePoint {
  monthKey: string;   // YYYY-MM
  label: string;      // e.g. "Jul 26"
  completedCount: number;
  onTimeCount: number;
  lateCount: number;
  onTimeRate: number;
  averageDelay: number;
}

export interface DelayBucket {
  bucket: string;
  count: number;
  percentage: number;
  tone: 'positive' | 'neutral' | 'warning' | 'danger';
}

export interface CategoryPerformancePoint {
  category: string;
  supplierCount: number;
  evaluatedCount: number;
  onTimeRate: number;
  averageDelay: number;
}

export interface DashboardMetrics {
  totalSuppliers: number;
  evaluatedSuppliers: number;
  insufficientDataSuppliers: number;
  totalCommitments: number;
  activeCommitments: number;
  overdueCommitments: number;
  maxOverdueDays: number;
  evaluatedCommitments: number;
  onTimeCommitments: number;
  lateCommitments: number;
  partialAffectedCommitments: number;
  onTimeDeliveryRate: number | null;
  averageDelay: number | null;
  medianDelay: number | null;
  highRiskSuppliersCount: number;
  moderateRiskSuppliersCount: number;
  lowRiskSuppliersCount: number;
  worseningSuppliersCount: number;
  monthlyPerformance: MonthlyPerformancePoint[];
  delayBuckets: DelayBucket[];
  categoryPerformance: CategoryPerformancePoint[];
  attentionQueue: ComputedCommitment[];
}

export interface AIInsightRecommendation {
  action: string;
  rationale: string;
  priority: 'Immediate' | 'Near-Term' | 'Monitor';
}

export interface AIInsightResult {
  scope: 'supplier' | 'portfolio';
  targetId: string;
  fingerprint: string;
  generatedAt: string;
  model: string;
  executiveSummary: string;
  keyFindings: string[];
  riskInterpretation: string;
  recommendations: AIInsightRecommendation[];
  caveats: string;
}

export type CommitmentRadarRiskLevel =
  | 'Critical'
  | 'Elevated'
  | 'Watch'
  | 'Low'
  | 'Insufficient Data';

export type RadarFactorSeverity = 'high' | 'moderate' | 'low' | 'info';

export type RadarFactorKey =
  | 'overdue_self'
  | 'on_time_rate'
  | 'recent_trend'
  | 'average_delay'
  | 'consecutive_delays'
  | 'partial_frequency'
  | 'supplier_overdue_load'
  | 'sample_size'
  | 'date_revision'
  | 'partial_open'
  | 'promise_revision_pattern';

export interface CommitmentRadarEvidence {
  id: string;
  factor: RadarFactorKey;
  label: string;
  severity: RadarFactorSeverity;
  detail: string;
  metricValue: string;
}

export interface CommitmentRadarInputs {
  onTimeRate: number | null;
  trendDirection: TrendDirection;
  trendDelayDelta: number | null;
  averageDelay: number | null;
  currentConsecutiveDelays: number;
  maxConsecutiveDelays: number;
  partialDeliveryFrequency: number | null;
  sampleSize: number;
  supplierOverdueCount: number;
  otherOverdueCount: number;
  /** Feature 2 Promise Integrity signals exposed on Risk Radar */
  commitmentRevisionCount: number;
  commitmentTotalDaysExtended: number;
  commitmentOriginalSlippage: number | null;
  supplierRevisionFrequency: number | null;
  supplierRecentRevisionCount: number;
  supplierRevisedAdherenceRate: number | null;
  supplierPromiseIntegrityScore: number | null;
}

export interface CommitmentRadarAssessment {
  commitmentId: string;
  poNumber: string;
  itemDescription: string;
  supplierId: string;
  supplierName: string;
  supplierCategory: SupplierCategory;
  dueDate: string;
  originalPromisedDate: string;
  /** Whole calendar days until current due date (negative = already overdue, 0 = due today) */
  daysUntilDue: number;
  isOverdue: boolean;
  overdueDays: number;
  isCurrentlyPartial: boolean;
  fillRate: number;
  hasRevisedDate: boolean;
  revisionSlipDays: number;
  /** Qualitative risk classification; CommitCheck never fabricates delay probabilities */
  riskLevel: CommitmentRadarRiskLevel;
  headline: string;
  /** Internal deterministic ordering weight for triage (not a probability or score) */
  priorityRank: number;
  confidence: ConfidenceLevel;
  confidenceNote: string;
  sampleSize: number;
  inputs: CommitmentRadarInputs;
  evidence: CommitmentRadarEvidence[];
  recommendedAction: string;
  actionPriority: 'Immediate' | 'Near-Term' | 'Monitor';
  actionRationale: string;
  computedCommitment: ComputedCommitment;
}

export interface CommitmentRadarSummary {
  totalOpen: number;
  criticalCount: number;
  elevatedCount: number;
  watchCount: number;
  lowCount: number;
  insufficientDataCount: number;
  overdueCount: number;
  dueWithin7DaysCount: number;
  dueWithin14DaysCount: number;
  assessments: CommitmentRadarAssessment[];
}

// Feature 2: Promise Integrity Engine domain models

export type PromiseIntegrityTier =
  | 'High Integrity'
  | 'Moderate Integrity'
  | 'Low Integrity'
  | 'Insufficient Data';

export type OriginalPromiseSource =
  | 'explicit'
  | 'promised_date'
  | 'earliest_revision'
  | 'revised_date'
  | 'missing';

export type PromiseSlippageBasis =
  | 'actual_delivery'
  | 'open_overdue'
  | 'open_revised'
  | 'open_on_track'
  | 'missing_date';

export type PromiseDeliveryTiming =
  | 'early'
  | 'same_day'
  | 'late_within_grace'
  | 'late'
  | 'overdue'
  | 'open_revised'
  | 'open_on_track'
  | 'missing_date';

export type PromiseDataWarningCode =
  | 'missing_original_date'
  | 'invalid_order_date'
  | 'invalid_revision_date'
  | 'revision_chain_gap'
  | 'date_before_order'
  | 'actual_before_order'
  | 'unlogged_revision_date'
  | 'legacy_original_inferred'
  | 'missing_actual_date_for_delivery';

export interface PromiseDataWarning {
  code: PromiseDataWarningCode;
  message: string;
}

export interface PromiseRevisionStep {
  id: string;
  sequenceNumber: number;
  previousDate: string;
  newDate: string;
  reason: string;
  recordedAt: string;
  recordedBy?: string;
  /** Whole calendar days (newDate - previousDate); null if either date is invalid */
  deltaDays: number | null;
  /** True when deltaDays > 0 */
  isExtension: boolean;
  /** True when deltaDays < 0 (date pulled earlier) */
  isPullIn: boolean;
  /** Whole calendar days (newDate - originalPromisedDate); null if invalid */
  cumulativeSlipVsOriginalDays: number | null;
  /** False if previousDate does not match the expected prior committed date in the chain */
  sequenceValid: boolean;
  hasValidDates: boolean;
}

export type PromiseTimelineNodeKind =
  | 'order'
  | 'original_promise'
  | 'revision'
  | 'partial_receipt'
  | 'actual_delivery'
  | 'open_status';

export interface PromiseTimelineNode {
  id: string;
  kind: PromiseTimelineNodeKind;
  date: string | null;
  label: string;
  sublabel: string;
  deltaLabel?: string;
  tone: 'neutral' | 'primary' | 'positive' | 'warning' | 'danger';
  recordedAt?: string | null;
  recordedBy?: string;
  reason?: string;
  sequenceValid?: boolean;
}

export interface ComputedCommitmentPromiseIntegrity {
  commitmentId: string;
  supplierId: string;
  poNumber: string;
  itemDescription: string;
  orderDate: string | null;
  /** Immutable baseline promised delivery date (null only when source record has no valid date) */
  originalPromisedDate: string | null;
  originalPromiseSource: OriginalPromiseSource;
  originalPromiseCreatedAt: string | null;
  /** Latest revised promised date (null if commitment was never revised) */
  finalRevisedDate: string | null;
  /** Active target due date (finalRevisedDate ?? originalPromisedDate) */
  currentCommittedDate: string | null;
  actualDeliveryDate: string | null;
  /** Chronological, auditable revision history (never fabricated) */
  revisionSteps: PromiseRevisionStep[];
  /** Total recorded revision entries */
  totalRevisions: number;
  validRevisionCount: number;
  extensionRevisionCount: number;
  pullInRevisionCount: number;
  /** True if commitment has recorded revisions or a legacy revisedDate distinct from original */
  wasRevised: boolean;
  /** True when revisedDate differs from originalPromisedDate but revisions array is empty (legacy data) */
  hasUnloggedRevision: boolean;
  /** Sum of positive extension days across valid revisions (monotonic; pull-ins do not erase extensions) */
  totalDaysExtended: number;
  /** Net calendar-day shift from originalPromisedDate to finalRevisedDate (0 if unrevised) */
  netRevisionShiftDays: number;
  /** Mean positive extension days per valid revision (null if no valid revisions) */
  averageExtensionPerRevision: number | null;
  /** Largest single positive extension step in calendar days (null if no valid revisions) */
  largestSingleExtension: number | null;
  /**
   * Original promise slippage in whole calendar days:
   * - Delivered: actualDeliveryDate - originalPromisedDate (negative = early, 0 = same-day, positive = late)
   * - Open & overdue past currentCommittedDate: todayISO - originalPromisedDate
   * - Open & revised (not yet overdue): finalRevisedDate - originalPromisedDate
   * - Open, unrevised & on track: null
   */
  originalPromiseSlippage: number | null;
  slippageBasis: PromiseSlippageBasis;
  /** Strictly realized variance: actualDeliveryDate - originalPromisedDate (null if undelivered) */
  actualVarianceVsOriginal: number | null;
  /** Strictly realized variance: actualDeliveryDate - finalRevisedDate (null if unrevised or undelivered) */
  finalRevisedPromiseVariance: number | null;
  /** If open, revised, and overdue past finalRevisedDate: todayISO - finalRevisedDate, else null */
  liveVarianceVsRevised: number | null;
  isEvaluated: boolean;
  isActive: boolean;
  isPartial: boolean;
  isClosedShort: boolean;
  isOverdueVsOriginal: boolean;
  isOverdueVsCurrent: boolean;
  overdueDaysVsOriginal: number;
  overdueDaysVsCurrent: number;
  metOriginalPromise: boolean | null;
  metRevisedPromise: boolean | null;
  /** True when a revised date existed and was missed (delivered late vs revised, or open & past revised date) */
  revisedDateMissed: boolean;
  deliveryTiming: PromiseDeliveryTiming;
  dataQualityWarnings: PromiseDataWarning[];
  timelineNodes: PromiseTimelineNode[];
}

export interface PromiseIntegrityScoreBreakdown {
  originalAdherenceComponentScore: number;   // 0-100
  originalAdherenceWeightedPoints: number;
  revisionFrequencyComponentScore: number;   // 0-100
  revisionFrequencyWeightedPoints: number;
  extensionSeverityComponentScore: number;   // 0-100
  extensionSeverityWeightedPoints: number;
  revisedConsistencyComponentScore: number;  // 0-100
  revisedConsistencyWeightedPoints: number;
  revisedConsistencyTestedCount: number;
  totalScore: number;                        // 0-100 rounded to 1 decimal
}

export interface ComputedSupplierPromiseIntegrity {
  supplierId: string;
  supplierName: string;
  supplierCode: string;
  supplierCategory: SupplierCategory;
  totalCommitments: number;
  evaluatedCount: number;
  activeCount: number;
  /** Number of commitments (open or closed) that had at least one revision */
  revisedCommitmentCount: number;
  evaluatedRevisedCount: number;
  openRevisedCount: number;
  openOverdueRevisedCount: number;
  /** Total individual revision events recorded across all commitments */
  totalRevisions: number;
  validRevisionCount: number;
  /** Revision events recorded within the trailing 60 calendar days of todayISO */
  recentRevisionCount: number;
  /** Number of unique commitments revised within the trailing 60 calendar days */
  recentRevisedCommitmentCount: number;
  /** Sum of positive extension days across all commitments */
  totalDaysExtended: number;
  /** Mean positive extension days per valid revision (null if no valid revisions) */
  averageExtensionPerRevision: number | null;
  /** Mean cumulative positive extension days across all commitments (null if totalCommitments === 0) */
  averageExtensionPerCommitment: number | null;
  /** Largest single extension step across all supplier commitments (null if no valid revisions) */
  largestSingleExtension: number | null;
  /** Mean signed slippage vs original promise across evaluated deliveries (null if evaluatedCount === 0) */
  averageOriginalSlippage: number | null;
  /** Mean signed variance vs final revised promise across evaluated revised deliveries */
  averageRevisedVariance: number | null;
  /** Percentage (0-100) of total commitments that were revised */
  revisionFrequency: number | null;
  /** Percentage (0-100) of evaluated commitments that were revised */
  evaluatedRevisionFrequency: number | null;
  /** Percentage (0-100) of evaluated deliveries arriving <= graceWindowDays from original promise */
  originalPromiseAdherenceRate: number | null;
  originalPromiseMetCount: number;
  /** Percentage (0-100) of evaluated revised deliveries arriving <= graceWindowDays from revised date */
  revisedPromiseAdherenceRate: number | null;
  revisedPromiseMetCount: number;
  /** Count of revised commitments missed (evaluated late vs revised + open overdue past revised) */
  revisedDatesMissedCount: number;
  /** Commitments with one or more data-quality or date-sequence warnings */
  dataQualityWarningCount: number;
  hasSufficientData: boolean;
  recordsNeededForScore: number;
  confidence: ConfidenceLevel;
  confidenceRationale: string;
  /** Separate Promise Integrity Score (0-100), null when !hasSufficientData */
  integrityScore: number | null;
  scoreBreakdown: PromiseIntegrityScoreBreakdown | null;
  integrityTier: PromiseIntegrityTier;
  explanations: string[];
  commitments: ComputedCommitmentPromiseIntegrity[];
}

export interface PortfolioPromiseIntegritySummary {
  totalCommitments: number;
  evaluatedCount: number;
  revisedCommitmentCount: number;
  totalRevisions: number;
  recentRevisionCount: number;
  totalDaysExtended: number;
  averageExtensionPerRevision: number | null;
  largestSingleExtension: number | null;
  revisionFrequency: number | null;
  originalPromiseAdherenceRate: number | null;
  originalPromiseMetCount: number;
  revisedPromiseAdherenceRate: number | null;
  revisedPromiseMetCount: number;
  evaluatedRevisedCount: number;
  revisedDatesMissedCount: number;
  scoredSuppliersCount: number;
  insufficientDataSuppliersCount: number;
  highIntegrityCount: number;
  moderateIntegrityCount: number;
  lowIntegrityCount: number;
  averageIntegrityScore: number | null;
  dataQualityWarningCount: number;
  bySupplier: ComputedSupplierPromiseIntegrity[];
  byCommitmentId: Record<string, ComputedCommitmentPromiseIntegrity>;
}

// Feature 3: Procurement Decision Intelligence domain models

export type ProcurementRecommendationCategory =
  | 'PROCEED'
  | 'PROCEED_WITH_MONITORING'
  | 'REQUEST_CONFIRMATION'
  | 'LIMIT_EXPOSURE'
  | 'CONSIDER_ALTERNATIVE'
  | 'INSUFFICIENT_EVIDENCE';

export type DecisionSeverity = 'critical' | 'high' | 'moderate' | 'low' | 'neutral';

export type DecisionEvidencePolarity = 'positive' | 'negative' | 'missing';

export type DecisionEvidenceDomain =
  | 'reliability'
  | 'promise_integrity'
  | 'current_risk'
  | 'trend'
  | 'fulfillment'
  | 'sample_size';

export type DecisionEvidenceSource =
  | 'Supplier Reliability'
  | 'Promise Integrity'
  | 'Commitment Risk Radar'
  | 'Commitment Record';

export interface DecisionEvidenceItem {
  id: string;
  polarity: DecisionEvidencePolarity;
  domain: DecisionEvidenceDomain;
  severity: 'high' | 'moderate' | 'low' | 'info';
  label: string;
  detail: string;
  metricKey: string;
  metricValue: string;
  source: DecisionEvidenceSource;
  commitmentId?: string;
  poNumber?: string;
}

export interface DecisionActionItem {
  id: string;
  action: string;
  rationale: string;
  priority: 'Immediate' | 'Near-Term' | 'Monitor';
}

export interface DecisionChangeCondition {
  id: string;
  direction: 'improve' | 'escalate';
  targetCategory: ProcurementRecommendationCategory;
  condition: string;
}

export type HistoricalPosture = 'strong' | 'mixed' | 'weak' | 'insufficient';

export type CurrentCommitmentPosture =
  | 'clear'
  | 'watch'
  | 'elevated'
  | 'critical'
  | 'none_open'
  | 'insufficient';

export interface DecisionEvidenceCompleteness {
  reliabilityAvailable: boolean;
  promiseIntegrityAvailable: boolean;
  promiseIntegrityPresent: boolean;
  riskRadarOpenCount: number;
  completedOrders: number;
  minRequiredOrders: number;
  dataQualityWarnings: number;
}

export interface DecisionTransparency {
  ruleId: string;
  influencingSignals: string[];
  whySelected: string;
  whyNotStronger: string | null;
  whyNotWeaker: string | null;
  strongerCategory: ProcurementRecommendationCategory | null;
  weakerCategory: ProcurementRecommendationCategory | null;
  historicalPosture: HistoricalPosture;
  historicalSummary: string;
  currentRiskPosture: CurrentCommitmentPosture;
  currentRiskSummary: string;
  evidenceCompleteness: DecisionEvidenceCompleteness;
}

export interface SupplierDecisionMetricsSnapshot {
  reliabilityScore: number | null;
  reliabilityRiskLevel: RiskLevel;
  onTimeRate: number | null;
  averageDelay: number | null;
  currentConsecutiveDelays: number;
  partialDeliveryFrequency: number | null;
  trendDirection: TrendDirection;
  trendDelayDelta: number | null;
  evaluatedCount: number;
  totalCommitments: number;
  overdueCount: number;
  promiseIntegrityScore: number | null;
  promiseIntegrityTier: PromiseIntegrityTier | null;
  originalPromiseAdherenceRate: number | null;
  revisedPromiseAdherenceRate: number | null;
  revisionFrequency: number | null;
  totalRevisions: number;
  totalDaysExtended: number;
  averageOriginalSlippage: number | null;
  revisedDatesMissedCount: number;
  openCommitmentsCount: number;
  criticalOpenCount: number;
  elevatedOpenCount: number;
  watchOpenCount: number;
  lowOpenCount: number;
  insufficientOpenCount: number;
  highestOpenRisk: CommitmentRadarRiskLevel | null;
}

export interface ComputedSupplierProcurementDecision {
  supplierId: string;
  supplierName: string;
  supplierCode: string;
  supplierCategory: SupplierCategory;
  category: ProcurementRecommendationCategory;
  categoryLabel: string;
  title: string;
  explanation: string;
  severity: DecisionSeverity;
  /** Deterministic sorting key (higher = requires attention sooner; never a probability) */
  attentionRank: number;
  confidence: ConfidenceLevel;
  confidenceRationale: string;
  positiveEvidence: DecisionEvidenceItem[];
  negativeEvidence: DecisionEvidenceItem[];
  missingEvidence: DecisionEvidenceItem[];
  recommendedNextAction: string;
  actions: DecisionActionItem[];
  conditionsToChange: DecisionChangeCondition[];
  transparency: DecisionTransparency;
  metricsSnapshot: SupplierDecisionMetricsSnapshot;
  /** Open commitment IDs evaluated from Feature 1 Risk Radar */
  linkedOpenCommitmentIds: string[];
  /** Reminder metadata: recommendation is decision support, never auto-purchasing */
  decisionSupportDisclaimer: string;
}

export interface PortfolioProcurementDecisionSummary {
  totalSuppliers: number;
  proceedCount: number;
  proceedWithMonitoringCount: number;
  requestConfirmationCount: number;
  limitExposureCount: number;
  considerAlternativeCount: number;
  insufficientEvidenceCount: number;
  /** Count of suppliers in CONSIDER_ALTERNATIVE, LIMIT_EXPOSURE, or REQUEST_CONFIRMATION */
  attentionRequiredCount: number;
  /** Ordered by attentionRank descending (highest-concern suppliers first) */
  bySupplier: ComputedSupplierProcurementDecision[];
  bySupplierId: Record<string, ComputedSupplierProcurementDecision>;
}

export interface AIDecisionBriefResult {
  supplierId: string;
  fingerprint: string;
  generatedAt: string;
  model: string;
  summary: string;
  keyTakeaways: string[];
  buyerTalkTrack: string;
  caveat: string;
}

// Data Pipeline, CSV Ingestion & Demo Fallback domain models

export type WorkspaceMode = 'real' | 'demo';

export type WorkspaceDataSource =
  | 'demo'
  | 'real_csv'
  | 'real_manual'
  | 'real_backup'
  | 'mixed'
  | 'empty';

export type DataSourceBannerState =
  | 'REAL_DATA'
  | 'DEMO_DATA'
  | 'IMPORT_ERROR'
  | 'INSUFFICIENT_DATA';

export interface ImportAuditEntry {
  id: string;
  importedAt: string;
  sourceType: 'csv' | 'json_backup';
  /** Sanitized file basename only (no directory path or sensitive values) */
  fileName: string;
  mode: 'merge_into_my_workspace' | 'replace_my_workspace' | 'json_restore';
  totalRows: number;
  importedSuppliersCount: number;
  matchedSuppliersCount: number;
  /** Total distinct suppliers represented in the imported records (optional for backwards compatibility) */
  supplierCount?: number;
  importedCommitmentsCount: number;
  updatedCommitmentsCount: number;
  duplicateCount: number;
  needsCorrectionCount: number;
  rejectedCount: number;
  warningCount: number;
  /** Earliest and latest valid ISO dates (YYYY-MM-DD) found across imported records, when available */
  dateRangeStart?: string;
  dateRangeEnd?: string;
  status: 'success' | 'partial' | 'failed';
  summaryMessage: string;
  /** Up to 10 high-level validation warning summaries (no personal contact data) */
  warnings: string[];
}

export interface LastImportErrorState {
  occurredAt: string;
  sourceType: 'csv' | 'json_backup';
  fileName: string;
  headline: string;
  correctiveAction: string;
  technicalDetails?: string;
  rejectedCsvContent?: string;
  rejectedCount?: number;
}

export type CsvTargetField =
  | 'supplierName'
  | 'supplierIdentifier'
  | 'supplierCategory'
  | 'poNumber'
  | 'itemDescription'
  | 'orderDate'
  | 'originalPromisedDate'
  | 'revisedPromisedDate'
  | 'actualDeliveryDate'
  | 'deliveryStatus'
  | 'orderedQuantity'
  | 'deliveredQuantity'
  | 'unit'
  | 'orderValueUsd'
  | 'revisionReason'
  | 'revisionRecordedDate'
  | 'buyerAttribution'
  | 'notes'
  | 'evidenceRef';

export type CsvColumnMapping = Partial<Record<CsvTargetField, string>>;

export type DuplicatePoPolicy = 'skip' | 'update_safe';

export type UnknownSupplierPolicy = 'create_automatically' | 'reject_unknown';

export type CsvImportTargetMode = 'merge_into_my_workspace' | 'replace_my_workspace';

export type CsvRowValidationStatus =
  | 'valid'
  | 'duplicate'
  | 'needs_correction'
  | 'rejected';

export interface CsvFieldIssue {
  field: CsvTargetField | 'row';
  severity: 'error' | 'warning';
  code: string;
  message: string;
}

export interface CsvParsedTable {
  headers: string[];
  originalHeaders: string[];
  rows: string[][];
  delimiter: ',' | ';' | '\t';
  parseWarnings: string[];
}

export interface NormalizedCsvCommitmentDraft {
  supplierMatchKind: 'existing_by_code' | 'existing_by_name' | 'new_supplier';
  existingSupplierId?: string;
  supplierName: string;
  supplierCode: string;
  supplierCategory: SupplierCategory;
  poNumber: string;
  itemDescription: string;
  orderDate: string;
  promisedDate: string;
  originalPromisedDate?: string;
  originalPromiseInferred: boolean;
  revisedDate?: string;
  actualDeliveryDate?: string;
  orderedQuantity: number;
  deliveredQuantity: number;
  unit: string;
  orderValueUsd?: number;
  hadPartialDelivery: boolean;
  closedShort: boolean;
  revisionReason?: string;
  revisionRecordedDate?: string;
  buyerAttribution?: string;
  notes: string;
  evidenceRef: string;
  existingCommitmentId?: string;
  actionKind: 'create' | 'update_safe' | 'skip_duplicate' | 'none';
}

export interface CsvPreviewRow {
  /** 1-indexed spreadsheet row number (header = row 1, first data row = row 2) */
  rowNumber: number;
  rawValues: string[];
  rawByHeader: Record<string, string>;
  status: CsvRowValidationStatus;
  errors: CsvFieldIssue[];
  warnings: CsvFieldIssue[];
  draft: NormalizedCsvCommitmentDraft | null;
}

export interface CsvValidationReport {
  fileName: string;
  totalRows: number;
  missingMandatoryColumns: string[];
  canImport: boolean;
  validCreateCount: number;
  validUpdateCount: number;
  duplicateCount: number;
  needsCorrectionCount: number;
  rejectedCount: number;
  warningRowCount: number;
  newSuppliersToCreate: Array<{ code: string; name: string; category: SupplierCategory }>;
  matchedSuppliersCount: number;
  globalWarnings: string[];
  rows: CsvPreviewRow[];
}

export interface CsvImportExecutionResult {
  ok: boolean;
  nextWorkspace: WorkspaceState;
  auditEntry: ImportAuditEntry;
  headline: string;
  rejectedRowsCsv: string | null;
}

export interface WorkspaceState {
  version: number;
  suppliers: Supplier[];
  commitments: Commitment[];
  scoringConfig: ScoringConfig;
  promiseIntegrityConfig: PromiseIntegrityConfig;
  activities: ActivityEvent[];
  aiCache: Record<string, AIInsightResult>;
  /** Backwards-compatible optional metadata describing record origin */
  dataSource?: WorkspaceDataSource;
  /** Backwards-compatible compact audit log of past CSV/JSON imports (no PII) */
  importHistory?: ImportAuditEntry[];
}
