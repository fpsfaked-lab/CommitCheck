import {
  DEFAULT_PROMISE_INTEGRITY_CONFIG,
  DEFAULT_SCORING_CONFIG,
  type CommitmentRadarAssessment,
  type CommitmentRadarRiskLevel,
  type CommitmentRadarSummary,
  type ComputedSupplierMetrics,
  type ComputedSupplierPromiseIntegrity,
  type ComputedSupplierProcurementDecision,
  type ConfidenceLevel,
  type CurrentCommitmentPosture,
  type DecisionActionItem,
  type DecisionChangeCondition,
  type DecisionEvidenceCompleteness,
  type DecisionEvidenceItem,
  type DecisionSeverity,
  type HistoricalPosture,
  type PortfolioProcurementDecisionSummary,
  type PortfolioPromiseIntegritySummary,
  type ProcurementRecommendationCategory,
  type PromiseIntegrityConfig,
  type ScoringConfig,
  type SupplierDecisionMetricsSnapshot,
} from '../types/domain';
import { formatPercent, formatSignedDays } from '../utils/date';

/**
 * PROCUREMENT DECISION INTELLIGENCE ENGINE (Feature 3)
 * ----------------------------------------------------
 * Pure, deterministic decision-support engine independent of React and Gemini.
 *
 * Source-of-truth contract:
 *  - Reuses pre-calculated Supplier Reliability (`ComputedSupplierMetrics`)
 *  - Reuses pre-calculated Promise Integrity (`ComputedSupplierPromiseIntegrity`)
 *  - Reuses pre-calculated Commitment Risk Radar (`CommitmentRadarAssessment[]`)
 *  - NEVER duplicates, alters, or recalculates Reliability, Promise Integrity, or Risk Radar scores.
 *  - NEVER invents missing evidence or numeric probability forecasts.
 *  - Explicitly distinguishes historical behaviour from current open commitment risk.
 *  - Treats schedule revisions as operational signals of date uncertainty, not proof of dishonesty.
 */

export const DECISION_SUPPORT_DISCLAIMER =
  'Decision-support suggestion derived from recorded historical and active commitment evidence — not an automated purchasing decision or guarantee of future delivery performance.';

export interface RecommendationMeta {
  label: string;
  shortLabel: string;
  severity: DecisionSeverity;
  baseRank: number;
}

export const PROCUREMENT_RECOMMENDATION_META: Record<
  ProcurementRecommendationCategory,
  RecommendationMeta
> = {
  CONSIDER_ALTERNATIVE: {
    label: 'Consider Alternative',
    shortLabel: 'Consider Alt.',
    severity: 'critical',
    baseRank: 5000,
  },
  LIMIT_EXPOSURE: {
    label: 'Limit Exposure',
    shortLabel: 'Limit Exposure',
    severity: 'high',
    baseRank: 4000,
  },
  REQUEST_CONFIRMATION: {
    label: 'Request Confirmation',
    shortLabel: 'Confirm',
    severity: 'moderate',
    baseRank: 3000,
  },
  INSUFFICIENT_EVIDENCE: {
    label: 'Insufficient Evidence',
    shortLabel: 'Insufficient',
    severity: 'neutral',
    baseRank: 2000,
  },
  PROCEED_WITH_MONITORING: {
    label: 'Proceed with Monitoring',
    shortLabel: 'Monitor',
    severity: 'low',
    baseRank: 1000,
  },
  PROCEED: {
    label: 'Proceed',
    shortLabel: 'Proceed',
    severity: 'low',
    baseRank: 100,
  },
};

export interface EvaluateSupplierDecisionParams {
  supplierMetrics: ComputedSupplierMetrics;
  /** Pass null/undefined when Promise Integrity data is unavailable; it will remain explicitly unavailable. */
  promiseIntegrity?: ComputedSupplierPromiseIntegrity | null;
  /** Open commitment risk assessments for this supplier (additional supplier IDs are safely filtered out). */
  openRadarAssessments: CommitmentRadarAssessment[];
  scoringConfig?: ScoringConfig;
  promiseIntegrityConfig?: PromiseIntegrityConfig;
}

const RADAR_SEVERITY_ORDER: Record<CommitmentRadarRiskLevel, number> = {
  Critical: 5,
  Elevated: 4,
  Watch: 3,
  'Insufficient Data': 2,
  Low: 1,
};

function getHighestOpenRisk(
  assessments: CommitmentRadarAssessment[]
): CommitmentRadarRiskLevel | null {
  if (assessments.length === 0) return null;
  let best = assessments[0].riskLevel;
  for (let i = 1; i < assessments.length; i += 1) {
    if (RADAR_SEVERITY_ORDER[assessments[i].riskLevel] > RADAR_SEVERITY_ORDER[best]) {
      best = assessments[i].riskLevel;
    }
  }
  return best;
}

function downgradeConfidence(level: ConfidenceLevel): ConfidenceLevel {
  switch (level) {
    case 'High':
      return 'Moderate';
    case 'Moderate':
      return 'Low';
    case 'Low':
      return 'Low';
    case 'Insufficient':
      return 'Insufficient';
  }
}

function deriveDecisionConfidence(params: {
  supplierMetrics: ComputedSupplierMetrics;
  promiseIntegrityPresent: boolean;
  promiseIntegrityAvailable: boolean;
  dataQualityWarnings: number;
  scoringConfig: ScoringConfig;
  promiseIntegrityConfig: PromiseIntegrityConfig;
}): { confidence: ConfidenceLevel; rationale: string } {
  const {
    supplierMetrics,
    promiseIntegrityPresent,
    promiseIntegrityAvailable,
    dataQualityWarnings,
    scoringConfig,
    promiseIntegrityConfig,
  } = params;

  if (!supplierMetrics.hasSufficientData || supplierMetrics.reliabilityScore === null) {
    const needed = Math.max(1, scoringConfig.minSampleSize - supplierMetrics.evaluatedCount);
    return {
      confidence: 'Insufficient',
      rationale: `${supplierMetrics.evaluatedCount} completed ${
        supplierMetrics.evaluatedCount === 1 ? 'delivery' : 'deliveries'
      } recorded (${needed} more needed to reach the ${scoringConfig.minSampleSize}-order minimum threshold).`,
    };
  }

  let confidence: ConfidenceLevel = supplierMetrics.confidence;
  const caveats: string[] = [];

  if (!promiseIntegrityPresent) {
    confidence = downgradeConfidence(confidence);
    caveats.push('Promise Integrity data is unavailable, lowering confidence by one tier');
  } else if (!promiseIntegrityAvailable) {
    confidence = downgradeConfidence(confidence);
    caveats.push(
      `Promise Integrity Score is withheld (requires ${promiseIntegrityConfig.minSampleSize} completed orders with valid original dates), lowering confidence by one tier`
    );
  }

  if (dataQualityWarnings >= 2) {
    confidence = downgradeConfidence(confidence);
    caveats.push(
      `${dataQualityWarnings} commitments carry date-sequence or missing-date audit notices`
    );
  } else if (dataQualityWarnings === 1) {
    caveats.push('1 commitment carries a date-audit notice');
  }

  const base = `${confidence} confidence based on ${supplierMetrics.evaluatedCount} completed deliveries`;
  if (caveats.length === 0) {
    return {
      confidence,
      rationale: `${base} with both Supplier Reliability and Promise Integrity evidence available.`,
    };
  }
  return {
    confidence,
    rationale: `${base}; ${caveats.join('; ')}.`,
  };
}

function sortEvidence(items: DecisionEvidenceItem[]): DecisionEvidenceItem[] {
  const sevRank: Record<DecisionEvidenceItem['severity'], number> = {
    high: 0,
    moderate: 1,
    low: 2,
    info: 3,
  };
  return [...items].sort((a, b) => {
    const diff = sevRank[a.severity] - sevRank[b.severity];
    if (diff !== 0) return diff;
    return a.id.localeCompare(b.id);
  });
}

function buildMetricsSnapshot(
  sm: ComputedSupplierMetrics,
  pi: ComputedSupplierPromiseIntegrity | null,
  scopedRadar: CommitmentRadarAssessment[]
): SupplierDecisionMetricsSnapshot {
  const criticalOpenCount = scopedRadar.filter((a) => a.riskLevel === 'Critical').length;
  const elevatedOpenCount = scopedRadar.filter((a) => a.riskLevel === 'Elevated').length;
  const watchOpenCount = scopedRadar.filter((a) => a.riskLevel === 'Watch').length;
  const lowOpenCount = scopedRadar.filter((a) => a.riskLevel === 'Low').length;
  const insufficientOpenCount = scopedRadar.filter(
    (a) => a.riskLevel === 'Insufficient Data'
  ).length;
  const radarOverdueCount = scopedRadar.filter((a) => a.isOverdue).length;

  return {
    reliabilityScore: sm.reliabilityScore,
    reliabilityRiskLevel: sm.riskLevel,
    onTimeRate: sm.onTimeRate,
    averageDelay: sm.averageDelay,
    currentConsecutiveDelays: sm.currentConsecutiveDelays,
    partialDeliveryFrequency: sm.partialDeliveryFrequency,
    trendDirection: sm.trend.direction,
    trendDelayDelta: sm.trend.delayDelta,
    evaluatedCount: sm.evaluatedCount,
    totalCommitments: sm.totalCommitments,
    overdueCount: Math.max(sm.overdueCount, radarOverdueCount),
    promiseIntegrityScore: pi && pi.hasSufficientData ? pi.integrityScore : null,
    promiseIntegrityTier: pi ? pi.integrityTier : null,
    originalPromiseAdherenceRate: pi ? pi.originalPromiseAdherenceRate : null,
    revisedPromiseAdherenceRate: pi ? pi.revisedPromiseAdherenceRate : null,
    revisionFrequency: pi ? pi.revisionFrequency : null,
    totalRevisions: pi ? pi.totalRevisions : 0,
    totalDaysExtended: pi ? pi.totalDaysExtended : 0,
    averageOriginalSlippage: pi ? pi.averageOriginalSlippage : null,
    revisedDatesMissedCount: pi ? pi.revisedDatesMissedCount : 0,
    openCommitmentsCount: scopedRadar.length,
    criticalOpenCount,
    elevatedOpenCount,
    watchOpenCount,
    lowOpenCount,
    insufficientOpenCount,
    highestOpenRisk: getHighestOpenRisk(scopedRadar),
  };
}

/**
 * Generates a deterministic fingerprint of a computed procurement decision so optional
 * Gemini natural-language briefs know when underlying evidence has changed.
 */
export function buildDecisionFingerprint(
  decision: ComputedSupplierProcurementDecision
): string {
  const m = decision.metricsSnapshot;
  return [
    decision.supplierId,
    decision.category,
    decision.confidence,
    decision.transparency.ruleId,
    m.reliabilityScore ?? 'null',
    m.promiseIntegrityScore ?? 'null',
    m.evaluatedCount,
    m.overdueCount,
    m.openCommitmentsCount,
    m.criticalOpenCount,
    m.elevatedOpenCount,
    m.watchOpenCount,
    m.totalRevisions,
    m.totalDaysExtended,
    m.revisedDatesMissedCount,
    m.trendDirection,
    m.currentConsecutiveDelays,
    decision.positiveEvidence.length,
    decision.negativeEvidence.length,
    decision.missingEvidence.length,
  ].join('|');
}

/**
 * Evaluates a single supplier and converts existing Reliability, Promise Integrity, and
 * Commitment Risk Radar outputs into an evidence-backed, transparent procurement recommendation.
 */
export function evaluateSupplierProcurementDecision(
  params: EvaluateSupplierDecisionParams
): ComputedSupplierProcurementDecision {
  const {
    supplierMetrics: sm,
    openRadarAssessments,
    scoringConfig = DEFAULT_SCORING_CONFIG,
    promiseIntegrityConfig = DEFAULT_PROMISE_INTEGRITY_CONFIG,
  } = params;
  const pi = params.promiseIntegrity ?? null;

  // Deterministic ordering of this supplier's open Risk Radar assessments
  const scopedRadar = openRadarAssessments
    .filter((a) => a.supplierId === sm.supplier.id)
    .sort((a, b) => {
      if (b.priorityRank !== a.priorityRank) return b.priorityRank - a.priorityRank;
      return a.poNumber.localeCompare(b.poNumber);
    });

  const snapshot = buildMetricsSnapshot(sm, pi, scopedRadar);

  // Core derived boolean conditions (reusing existing source-of-truth metrics only)
  const hasRelHistory = sm.hasSufficientData && sm.reliabilityScore !== null;
  const relScore = sm.reliabilityScore;
  const relStrong = hasRelHistory && relScore !== null && relScore >= scoringConfig.moderateRiskThreshold;
  const relModerate =
    hasRelHistory &&
    relScore !== null &&
    relScore >= scoringConfig.highRiskThreshold &&
    relScore < scoringConfig.moderateRiskThreshold;
  const relWeak = hasRelHistory && relScore !== null && relScore < scoringConfig.highRiskThreshold;
  const relVeryWeak =
    hasRelHistory &&
    relScore !== null &&
    relScore < Math.max(45, scoringConfig.highRiskThreshold - 15);

  const piPresent = pi !== null;
  const piAvailable = Boolean(pi && pi.hasSufficientData && pi.integrityScore !== null);
  const piScore = piAvailable && pi ? pi.integrityScore : null;
  const piStrong = piAvailable && pi?.integrityTier === 'High Integrity';
  const piModerate = piAvailable && pi?.integrityTier === 'Moderate Integrity';
  const piWeak = piAvailable && pi?.integrityTier === 'Low Integrity';
  const dataQualityWarnings = pi ? pi.dataQualityWarningCount : 0;

  // Traceable Promise Integrity commitment highlights (sorted deterministically)
  const piCommitments = pi
    ? [...pi.commitments].sort((a, b) => a.poNumber.localeCompare(b.poNumber))
    : [];
  const multiRevisedCommitments = piCommitments
    .filter((c) => c.totalRevisions >= 2)
    .sort((a, b) => {
      if (b.totalRevisions !== a.totalRevisions) return b.totalRevisions - a.totalRevisions;
      if (b.totalDaysExtended !== a.totalDaysExtended) return b.totalDaysExtended - a.totalDaysExtended;
      return a.poNumber.localeCompare(b.poNumber);
    });
  const worstSlippageCommitment = piCommitments
    .filter((c) => c.actualVarianceVsOriginal !== null && c.actualVarianceVsOriginal > 0)
    .sort((a, b) => {
      const diff = (b.actualVarianceVsOriginal ?? 0) - (a.actualVarianceVsOriginal ?? 0);
      if (diff !== 0) return diff;
      return a.poNumber.localeCompare(b.poNumber);
    })[0];
  const missedRevisedCommitments = piCommitments
    .filter((c) => c.revisedDateMissed)
    .sort((a, b) => {
      const aVar = a.finalRevisedPromiseVariance ?? a.liveVarianceVsRevised ?? 0;
      const bVar = b.finalRevisedPromiseVariance ?? b.liveVarianceVsRevised ?? 0;
      if (bVar !== aVar) return bVar - aVar;
      return a.poNumber.localeCompare(b.poNumber);
    });

  const hasRepeatedExtensions = Boolean(
    pi &&
      (pi.totalRevisions >= 3 ||
        multiRevisedCommitments.length > 0 ||
        (pi.revisionFrequency !== null && pi.revisionFrequency >= 25 && pi.totalDaysExtended >= 10))
  );
  const hasHeavySlippage = Boolean(
    pi &&
      (pi.totalDaysExtended >= 14 ||
        pi.revisedDatesMissedCount >= 2 ||
        (pi.averageOriginalSlippage !== null && pi.averageOriginalSlippage >= 5))
  );
  const hasJustifiedMetRevisions = Boolean(
    pi &&
      pi.revisedCommitmentCount > 0 &&
      pi.evaluatedRevisedCount > 0 &&
      pi.revisedDatesMissedCount === 0 &&
      (pi.revisedPromiseAdherenceRate ?? 0) >= 80
  );

  // Delivery trend & fulfillment signals
  const isWorsening = sm.trend.direction === 'worsening';
  const isImproving = sm.trend.direction === 'improving';
  const severeStreak = sm.currentConsecutiveDelays >= 3;
  const activeStreak = sm.currentConsecutiveDelays >= 2;
  const highPartialFreq = (sm.partialDeliveryFrequency ?? 0) >= 35;
  const modPartialFreq = (sm.partialDeliveryFrequency ?? 0) >= 20 && !highPartialFreq;
  const severeAvgDelay = (sm.averageDelay ?? 0) >= 6;
  const veryLowOtd = sm.onTimeRate !== null && sm.onTimeRate < 45;

  // Current open commitment exposure
  const openCount = scopedRadar.length;
  const criticalOpenCount = snapshot.criticalOpenCount;
  const elevatedOpenCount = snapshot.elevatedOpenCount;
  const watchOpenCount = snapshot.watchOpenCount;
  const overdueOpenCount = snapshot.overdueCount;
  const overdueAssessments = scopedRadar.filter((a) => a.isOverdue);
  const maxOverdueDays = overdueAssessments.reduce((m, a) => Math.max(m, a.overdueDays), 0);
  const hasActiveOverdue = overdueOpenCount > 0;
  const hasSevereOverdue = overdueOpenCount >= 2 || maxOverdueDays >= 5;
  const hasOpenRevisedSlip = scopedRadar.some((a) => a.hasRevisedDate && a.revisionSlipDays > 0);

  // Evidence confidence (never invented numeric probabilities)
  const { confidence, rationale: confidenceRationale } = deriveDecisionConfidence({
    supplierMetrics: sm,
    promiseIntegrityPresent: piPresent,
    promiseIntegrityAvailable: piAvailable,
    dataQualityWarnings,
    scoringConfig,
    promiseIntegrityConfig,
  });

  // Collect traceable Positive, Negative, and Missing evidence
  const positiveEvidence: DecisionEvidenceItem[] = [];
  const negativeEvidence: DecisionEvidenceItem[] = [];
  const missingEvidence: DecisionEvidenceItem[] = [];

  // --- Reliability evidence ---
  if (!hasRelHistory) {
    const needed = Math.max(1, scoringConfig.minSampleSize - sm.evaluatedCount);
    missingEvidence.push({
      id: 'missing-reliability-sample',
      polarity: 'missing',
      domain: 'sample_size',
      severity: 'high',
      label: 'Insufficient completed deliveries for reliability rating',
      detail: `Only ${sm.evaluatedCount} completed ${
        sm.evaluatedCount === 1 ? 'delivery is' : 'deliveries are'
      } recorded; ${needed} more ${
        needed === 1 ? 'delivery is' : 'deliveries are'
      } needed to meet the ${scoringConfig.minSampleSize}-order scoring threshold.`,
      metricKey: 'supplierMetrics.evaluatedCount',
      metricValue: `${sm.evaluatedCount} / ${scoringConfig.minSampleSize} orders`,
      source: 'Supplier Reliability',
    });
    if (sm.evaluatedCount > 0) {
      // Preliminary factual observation for under-sampled supplier (never a reliable/unreliable label)
      missingEvidence.push({
        id: 'missing-preliminary-context',
        polarity: 'missing',
        domain: 'sample_size',
        severity: 'info',
        label: 'Early observations cannot establish a track record',
        detail: `${sm.evaluatedCount} completed ${
          sm.evaluatedCount === 1 ? 'order is' : 'orders are'
        } on record (${sm.onTimeCount} on time, avg ${formatSignedDays(sm.averageDelay, 1)}), which is too small to classify the supplier as reliable or unreliable.`,
        metricKey: 'supplierMetrics.onTimeCount',
        metricValue: `${sm.onTimeCount}/${sm.evaluatedCount} on time`,
        source: 'Supplier Reliability',
      });
    }
  } else if (relScore !== null) {
    if (relStrong) {
      positiveEvidence.push({
        id: 'pos-reliability-score',
        polarity: 'positive',
        domain: 'reliability',
        severity: 'high',
        label: 'Strong Supplier Reliability Score',
        detail: `Reliability score is ${relScore.toFixed(1)}/100 (${sm.riskLevel}, at or above the ${scoringConfig.moderateRiskThreshold} threshold) across ${sm.evaluatedCount} completed deliveries.`,
        metricKey: 'supplierMetrics.reliabilityScore',
        metricValue: `${relScore.toFixed(1)} / 100`,
        source: 'Supplier Reliability',
      });
    } else if (relModerate) {
      negativeEvidence.push({
        id: 'neg-reliability-moderate',
        polarity: 'negative',
        domain: 'reliability',
        severity: 'moderate',
        label: 'Moderate Supplier Reliability Score',
        detail: `Reliability score is ${relScore.toFixed(1)}/100 (${sm.riskLevel}), below the ${scoringConfig.moderateRiskThreshold} Low-Risk threshold across ${sm.evaluatedCount} completed deliveries.`,
        metricKey: 'supplierMetrics.reliabilityScore',
        metricValue: `${relScore.toFixed(1)} / 100`,
        source: 'Supplier Reliability',
      });
    } else {
      negativeEvidence.push({
        id: 'neg-reliability-weak',
        polarity: 'negative',
        domain: 'reliability',
        severity: 'high',
        label: 'Low Supplier Reliability Score',
        detail: `Reliability score is ${relScore.toFixed(1)}/100 (${sm.riskLevel}, below the ${scoringConfig.highRiskThreshold} High-Risk threshold) across ${sm.evaluatedCount} completed deliveries.`,
        metricKey: 'supplierMetrics.reliabilityScore',
        metricValue: `${relScore.toFixed(1)} / 100`,
        source: 'Supplier Reliability',
      });
    }

    if (sm.onTimeRate !== null) {
      if (sm.onTimeRate >= 85) {
        positiveEvidence.push({
          id: 'pos-on-time-rate',
          polarity: 'positive',
          domain: 'reliability',
          severity: 'moderate',
          label: 'Consistent on-time delivery rate',
          detail: `${sm.onTimeCount} of ${sm.evaluatedCount} completed deliveries (${formatPercent(sm.onTimeRate, 1)}) arrived within the ${scoringConfig.graceWindowDays}d grace window (${scoringConfig.varianceBaseline} baseline).`,
          metricKey: 'supplierMetrics.onTimeRate',
          metricValue: formatPercent(sm.onTimeRate, 1),
          source: 'Supplier Reliability',
        });
      } else if (sm.onTimeRate < 75) {
        negativeEvidence.push({
          id: 'neg-on-time-rate',
          polarity: 'negative',
          domain: 'reliability',
          severity: sm.onTimeRate < 60 ? 'high' : 'moderate',
          label: 'Below-target on-time delivery rate',
          detail: `Only ${sm.onTimeCount} of ${sm.evaluatedCount} completed deliveries (${formatPercent(sm.onTimeRate, 1)}) met the ${scoringConfig.varianceBaseline} baseline date.`,
          metricKey: 'supplierMetrics.onTimeRate',
          metricValue: formatPercent(sm.onTimeRate, 1),
          source: 'Supplier Reliability',
        });
      }
    }

    if (sm.averageDelay !== null) {
      if (sm.averageDelay <= 0) {
        positiveEvidence.push({
          id: 'pos-avg-delay',
          polarity: 'positive',
          domain: 'reliability',
          severity: 'low',
          label: 'Early or on-schedule average variance',
          detail: `Mean signed delivery variance is ${formatSignedDays(sm.averageDelay, 1)} (median ${formatSignedDays(sm.medianDelay, 1)}).`,
          metricKey: 'supplierMetrics.averageDelay',
          metricValue: formatSignedDays(sm.averageDelay, 1),
          source: 'Supplier Reliability',
        });
      } else if (sm.averageDelay >= 2) {
        negativeEvidence.push({
          id: 'neg-avg-delay',
          polarity: 'negative',
          domain: 'reliability',
          severity: sm.averageDelay >= 5 ? 'high' : 'moderate',
          label: 'Elevated average historical delay',
          detail: `Completed orders averaged ${formatSignedDays(sm.averageDelay, 1)} late (median ${formatSignedDays(sm.medianDelay, 1)}, worst ${formatSignedDays(sm.maxDelay)}).`,
          metricKey: 'supplierMetrics.averageDelay',
          metricValue: formatSignedDays(sm.averageDelay, 1),
          source: 'Supplier Reliability',
        });
      }
    }

    if (sm.currentConsecutiveDelays >= 2) {
      negativeEvidence.push({
        id: 'neg-consecutive-delays',
        polarity: 'negative',
        domain: 'reliability',
        severity: sm.currentConsecutiveDelays >= 3 ? 'high' : 'moderate',
        label: 'Active consecutive late-delivery streak',
        detail: `The last ${sm.currentConsecutiveDelays} consecutive completed deliveries arrived late (longest streak on record: ${sm.maxConsecutiveDelays}).`,
        metricKey: 'supplierMetrics.currentConsecutiveDelays',
        metricValue: `${sm.currentConsecutiveDelays} consecutive late`,
        source: 'Supplier Reliability',
      });
    }
  }

  // --- Trend evidence ---
  if (sm.trend.direction === 'worsening') {
    negativeEvidence.push({
      id: 'neg-trend-worsening',
      polarity: 'negative',
      domain: 'trend',
      severity: (sm.trend.delayDelta ?? 0) >= 4 ? 'high' : 'moderate',
      label: 'Worsening delivery trajectory',
      detail: sm.trend.summary,
      metricKey: 'supplierMetrics.trend.delayDelta',
      metricValue: formatSignedDays(sm.trend.delayDelta, 1),
      source: 'Supplier Reliability',
    });
  } else if (sm.trend.direction === 'improving') {
    positiveEvidence.push({
      id: 'pos-trend-improving',
      polarity: 'positive',
      domain: 'trend',
      severity: 'high',
      label: 'Improving delivery trajectory',
      detail: sm.trend.summary,
      metricKey: 'supplierMetrics.trend.delayDelta',
      metricValue: formatSignedDays(sm.trend.delayDelta, 1),
      source: 'Supplier Reliability',
    });
  } else if (sm.trend.direction === 'insufficient') {
    missingEvidence.push({
      id: 'missing-trend-history',
      polarity: 'missing',
      domain: 'trend',
      severity: 'info',
      label: 'Delivery trend unavailable',
      detail: `Split-window trajectory analysis requires at least 4 completed deliveries (${sm.evaluatedCount} currently recorded).`,
      metricKey: 'supplierMetrics.trend.direction',
      metricValue: `${sm.evaluatedCount} / 4 orders`,
      source: 'Supplier Reliability',
    });
  }

  // --- Partial delivery / fulfillment evidence ---
  if (sm.partialDeliveryFrequency !== null && sm.evaluatedCount >= scoringConfig.minSampleSize) {
    if (highPartialFreq || modPartialFreq) {
      negativeEvidence.push({
        id: 'neg-partial-frequency',
        polarity: 'negative',
        domain: 'fulfillment',
        severity: highPartialFreq ? 'high' : 'moderate',
        label: highPartialFreq
          ? 'Frequent partial or split shipments'
          : 'Notable partial-delivery frequency',
        detail: `${sm.partialAffectedCount} order${
          sm.partialAffectedCount === 1 ? '' : 's'
        } involved partial or short deliveries (${formatPercent(sm.partialDeliveryFrequency, 0)} frequency; avg fill rate ${formatPercent(sm.averageFillRate, 1)}).`,
        metricKey: 'supplierMetrics.partialDeliveryFrequency',
        metricValue: formatPercent(sm.partialDeliveryFrequency, 0),
        source: 'Supplier Reliability',
      });
    } else if (sm.partialDeliveryFrequency <= 10) {
      positiveEvidence.push({
        id: 'pos-complete-fulfillment',
        polarity: 'positive',
        domain: 'fulfillment',
        severity: 'low',
        label: 'Complete-quantity fulfillment',
        detail: `${formatPercent(sm.partialDeliveryFrequency, 0)} partial-delivery frequency across recorded deliveries (avg fill rate ${formatPercent(sm.averageFillRate, 1)}).`,
        metricKey: 'supplierMetrics.partialDeliveryFrequency',
        metricValue: formatPercent(sm.partialDeliveryFrequency, 0),
        source: 'Supplier Reliability',
      });
    }
  }

  // --- Promise Integrity evidence (explicitly handle unavailable / insufficient) ---
  if (!piPresent) {
    missingEvidence.push({
      id: 'missing-promise-integrity-module',
      polarity: 'missing',
      domain: 'promise_integrity',
      severity: 'high',
      label: 'Promise Integrity data unavailable',
      detail:
        'No Promise Integrity record was supplied for this supplier. Original-promise adherence, revision frequency, and extension severity cannot be verified and are intentionally left unavailable.',
      metricKey: 'promiseIntegrity',
      metricValue: 'Unavailable',
      source: 'Promise Integrity',
    });
  } else if (!piAvailable) {
    const needed = Math.max(1, promiseIntegrityConfig.minSampleSize - pi.evaluatedCount);
    missingEvidence.push({
      id: 'missing-promise-integrity-score',
      polarity: 'missing',
      domain: 'promise_integrity',
      severity: hasRelHistory ? 'moderate' : 'info',
      label: 'Promise Integrity Score unavailable (insufficient data)',
      detail: `Promise Integrity Score is withheld because ${pi.evaluatedCount} completed ${
        pi.evaluatedCount === 1 ? 'order has' : 'orders have'
      } valid locked original dates (${needed} more required to reach the ${promiseIntegrityConfig.minSampleSize}-order threshold).`,
      metricKey: 'promiseIntegrity.integrityScore',
      metricValue: `${pi.evaluatedCount} / ${promiseIntegrityConfig.minSampleSize} orders`,
      source: 'Promise Integrity',
    });
  } else if (piScore !== null) {
    if (piStrong) {
      positiveEvidence.push({
        id: 'pos-promise-integrity-score',
        polarity: 'positive',
        domain: 'promise_integrity',
        severity: 'high',
        label: 'High Promise Integrity Score',
        detail: `Separate Promise Integrity Score is ${piScore.toFixed(1)}/100 (${pi.integrityTier}; original-promise adherence ${formatPercent(pi.originalPromiseAdherenceRate, 1)}, revision frequency ${formatPercent(pi.revisionFrequency, 1)}).`,
        metricKey: 'promiseIntegrity.integrityScore',
        metricValue: `${piScore.toFixed(1)} / 100`,
        source: 'Promise Integrity',
      });
    } else if (piModerate) {
      negativeEvidence.push({
        id: 'neg-promise-integrity-moderate',
        polarity: 'negative',
        domain: 'promise_integrity',
        severity: 'moderate',
        label: 'Moderate Promise Integrity Score',
        detail: `Separate Promise Integrity Score is ${piScore.toFixed(1)}/100 (${pi.integrityTier}; original-promise adherence ${formatPercent(pi.originalPromiseAdherenceRate, 1)}, revision frequency ${formatPercent(pi.revisionFrequency, 1)}).`,
        metricKey: 'promiseIntegrity.integrityScore',
        metricValue: `${piScore.toFixed(1)} / 100`,
        source: 'Promise Integrity',
      });
    } else {
      negativeEvidence.push({
        id: 'neg-promise-integrity-weak',
        polarity: 'negative',
        domain: 'promise_integrity',
        severity: 'high',
        label: 'Low Promise Integrity Score',
        detail: `Separate Promise Integrity Score is ${piScore.toFixed(1)}/100 (${pi.integrityTier}, below the ${promiseIntegrityConfig.moderateIntegrityThreshold} threshold; original-promise adherence ${formatPercent(pi.originalPromiseAdherenceRate, 1)}).`,
        metricKey: 'promiseIntegrity.integrityScore',
        metricValue: `${piScore.toFixed(1)} / 100`,
        source: 'Promise Integrity',
      });
    }
  }

  // Specific traceable Promise Integrity observations (even if score is moderate/high)
  if (pi) {
    if (pi.totalRevisions === 0 && pi.totalCommitments >= scoringConfig.minSampleSize && hasRelHistory) {
      positiveEvidence.push({
        id: 'pos-zero-revisions',
        polarity: 'positive',
        domain: 'promise_integrity',
        severity: 'moderate',
        label: 'No delivery-date revisions recorded',
        detail: `Zero schedule revisions across all ${pi.totalCommitments} recorded commitments; original promised dates remained unchanged.`,
        metricKey: 'promiseIntegrity.totalRevisions',
        metricValue: '0 revisions',
        source: 'Promise Integrity',
      });
    } else if (hasJustifiedMetRevisions) {
      positiveEvidence.push({
        id: 'pos-revised-dates-honored',
        polarity: 'positive',
        domain: 'promise_integrity',
        severity: 'moderate',
        label: 'Revised delivery dates were honored',
        detail: `When dates were revised (${pi.evaluatedRevisedCount} completed PO${
          pi.evaluatedRevisedCount === 1 ? '' : 's'
        }), the supplier honored ${pi.revisedPromiseMetCount} of ${pi.evaluatedRevisedCount} revised dates (${formatPercent(pi.revisedPromiseAdherenceRate, 1)}). Revisions reflect schedule updates rather than dishonesty.`,
        metricKey: 'promiseIntegrity.revisedPromiseAdherenceRate',
        metricValue: formatPercent(pi.revisedPromiseAdherenceRate, 1),
        source: 'Promise Integrity',
      });
    }

    // Specific multi-revised PO traceability
    if (multiRevisedCommitments.length > 0) {
      const top = multiRevisedCommitments[0];
      negativeEvidence.push({
        id: `neg-multi-rev-${top.commitmentId}`,
        polarity: 'negative',
        domain: 'promise_integrity',
        severity: top.totalRevisions >= 3 || top.totalDaysExtended >= 8 ? 'high' : 'moderate',
        label: `Repeated extensions on ${top.poNumber}`,
        detail: `Original promised date on ${top.poNumber} was revised ${top.totalRevisions} times (+${top.totalDaysExtended}d total extended). Schedule extensions signal planning uncertainty and should be reviewed operationally with the supplier.`,
        metricKey: 'commitment.revisions',
        metricValue: `${top.totalRevisions} revs (+${top.totalDaysExtended}d)`,
        source: 'Commitment Record',
        commitmentId: top.commitmentId,
        poNumber: top.poNumber,
      });
    }

    // Aggregate revision extension severity
    if (pi.totalDaysExtended >= 7 && (pi.totalRevisions >= 2 || pi.totalDaysExtended >= 10)) {
      negativeEvidence.push({
        id: 'neg-total-days-extended',
        polarity: 'negative',
        domain: 'promise_integrity',
        severity: pi.totalDaysExtended >= 14 ? 'high' : 'moderate',
        label: 'Cumulative original-promise extensions',
        detail: `${pi.revisedCommitmentCount} of ${pi.totalCommitments} commitments (${formatPercent(pi.revisionFrequency, 1)}) were revised for +${pi.totalDaysExtended}d total extended${
          pi.averageExtensionPerRevision !== null
            ? ` (avg +${pi.averageExtensionPerRevision.toFixed(1)}d per revision)`
            : ''
        }.`,
        metricKey: 'promiseIntegrity.totalDaysExtended',
        metricValue: `+${pi.totalDaysExtended}d (${pi.totalRevisions} revs)`,
        source: 'Promise Integrity',
      });
    }

    // Worst historical original-promise slippage PO
    if (
      worstSlippageCommitment &&
      worstSlippageCommitment.actualVarianceVsOriginal !== null &&
      worstSlippageCommitment.actualVarianceVsOriginal >= 7 &&
      (piWeak || piModerate || hasRepeatedExtensions || relWeak)
    ) {
      negativeEvidence.push({
        id: `neg-orig-slip-${worstSlippageCommitment.commitmentId}`,
        polarity: 'negative',
        domain: 'promise_integrity',
        severity: worstSlippageCommitment.actualVarianceVsOriginal >= 10 ? 'high' : 'moderate',
        label: `Historical original-promise slippage on ${worstSlippageCommitment.poNumber}`,
        detail: `${worstSlippageCommitment.poNumber} delivered ${formatSignedDays(worstSlippageCommitment.actualVarianceVsOriginal)} after its locked original promised date (${worstSlippageCommitment.originalPromisedDate} → ${worstSlippageCommitment.actualDeliveryDate}).`,
        metricKey: 'commitment.actualVarianceVsOriginal',
        metricValue: formatSignedDays(worstSlippageCommitment.actualVarianceVsOriginal),
        source: 'Commitment Record',
        commitmentId: worstSlippageCommitment.commitmentId,
        poNumber: worstSlippageCommitment.poNumber,
      });
    }

    // Missed revised delivery dates
    if (missedRevisedCommitments.length > 0) {
      const worstMissed = missedRevisedCommitments[0];
      const missDays =
        worstMissed.finalRevisedPromiseVariance ?? worstMissed.liveVarianceVsRevised ?? 0;
      negativeEvidence.push({
        id: 'neg-missed-revised-dates',
        polarity: 'negative',
        domain: 'promise_integrity',
        severity: missedRevisedCommitments.length >= 2 || missDays >= 5 ? 'high' : 'moderate',
        label:
          missedRevisedCommitments.length === 1
            ? `Revised delivery date missed on ${worstMissed.poNumber}`
            : `${missedRevisedCommitments.length} revised delivery dates subsequently missed`,
        detail:
          missedRevisedCommitments.length === 1
            ? `${worstMissed.poNumber} slipped ${formatSignedDays(missDays)} past its revised date (${worstMissed.finalRevisedDate}).`
            : `${missedRevisedCommitments.length} revised POs missed their updated promise (largest miss: ${worstMissed.poNumber} at ${formatSignedDays(missDays)} past revised date).`,
        metricKey: 'promiseIntegrity.revisedDatesMissedCount',
        metricValue: `${missedRevisedCommitments.length} missed`,
        source: 'Promise Integrity',
        commitmentId: worstMissed.commitmentId,
        poNumber: worstMissed.poNumber,
      });
    }

    if (pi.openRevisedCount > 0 && pi.evaluatedRevisedCount === 0) {
      missingEvidence.push({
        id: 'missing-revised-adherence-test',
        polarity: 'missing',
        domain: 'promise_integrity',
        severity: 'info',
        label: 'Revised-date adherence not yet tested',
        detail: `${pi.openRevisedCount} revised commitment${
          pi.openRevisedCount === 1 ? ' is' : 's are'
        } currently open with zero completed revised orders yet to verify follow-through.`,
        metricKey: 'promiseIntegrity.evaluatedRevisedCount',
        metricValue: '0 tested',
        source: 'Promise Integrity',
      });
    }

    if (pi.dataQualityWarningCount > 0) {
      missingEvidence.push({
        id: 'missing-data-quality-warnings',
        polarity: 'missing',
        domain: 'promise_integrity',
        severity: pi.dataQualityWarningCount >= 2 ? 'moderate' : 'info',
        label: 'Date-history audit notices present',
        detail: `${pi.dataQualityWarningCount} commitment${
          pi.dataQualityWarningCount === 1 ? ' contains' : 's contain'
        } missing, inferred, or out-of-sequence date records flagged by the Promise Integrity engine.`,
        metricKey: 'promiseIntegrity.dataQualityWarningCount',
        metricValue: `${pi.dataQualityWarningCount} warning${pi.dataQualityWarningCount === 1 ? '' : 's'}`,
        source: 'Promise Integrity',
      });
    }
  }

  // --- Current Open Commitment Risk Radar evidence ---
  if (openCount === 0) {
    missingEvidence.push({
      id: 'missing-open-commitments',
      polarity: 'missing',
      domain: 'current_risk',
      severity: 'info',
      label: 'No active open commitments on Risk Radar',
      detail:
        'There are currently zero open purchase commitments with this supplier, so assessment rests on historical completed records rather than live active risk.',
      metricKey: 'openRadarAssessments.length',
      metricValue: '0 open POs',
      source: 'Commitment Risk Radar',
    });
  } else {
    // Cite overdue open commitments first (up to 2 individual POs to keep readable & traceable)
    for (const ov of overdueAssessments.slice(0, 2)) {
      negativeEvidence.push({
        id: `neg-overdue-${ov.commitmentId}`,
        polarity: 'negative',
        domain: 'current_risk',
        severity: ov.overdueDays >= 5 || ov.isCurrentlyPartial ? 'high' : 'moderate',
        label: `Open commitment ${ov.poNumber} is overdue`,
        detail: `${ov.poNumber} is +${ov.overdueDays}d past its committed due date (${ov.dueDate})${
          ov.isCurrentlyPartial ? ` with ${ov.fillRate.toFixed(0)}% quantity received` : ''
        } — Risk Radar tier: ${ov.riskLevel}.`,
        metricKey: 'openRadarAssessments.overdueDays',
        metricValue: `+${ov.overdueDays}d overdue`,
        source: 'Commitment Risk Radar',
        commitmentId: ov.commitmentId,
        poNumber: ov.poNumber,
      });
    }

    // If supplierMetrics shows overdue orders not present in scopedRadar (defensive fallback)
    if (sm.overdueCount > overdueAssessments.length) {
      const diff = sm.overdueCount - overdueAssessments.length;
      negativeEvidence.push({
        id: 'neg-overdue-unlisted',
        polarity: 'negative',
        domain: 'current_risk',
        severity: 'high',
        label: `${diff} additional overdue commitment${diff === 1 ? '' : 's'} recorded`,
        detail: `Supplier metrics report ${sm.overdueCount} open overdue PO${
          sm.overdueCount === 1 ? '' : 's'
        } in total.`,
        metricKey: 'supplierMetrics.overdueCount',
        metricValue: `${sm.overdueCount} overdue`,
        source: 'Supplier Reliability',
      });
    }

    // Non-overdue high-tier Risk Radar items
    const nonOverdueRisk = scopedRadar.filter(
      (a) => !a.isOverdue && (a.riskLevel === 'Critical' || a.riskLevel === 'Elevated')
    );
    if (nonOverdueRisk.length > 0) {
      const lead = nonOverdueRisk[0];
      negativeEvidence.push({
        id: `neg-radar-${lead.commitmentId}`,
        polarity: 'negative',
        domain: 'current_risk',
        severity: lead.riskLevel === 'Critical' ? 'high' : 'moderate',
        label:
          nonOverdueRisk.length === 1
            ? `Active ${lead.riskLevel.toLowerCase()} risk on ${lead.poNumber}`
            : `${nonOverdueRisk.length} open commitments flagged Critical/Elevated`,
        detail: `${lead.poNumber} (due in ${lead.daysUntilDue}d) carries a ${lead.riskLevel} Risk Radar classification: ${lead.headline}`,
        metricKey: 'openRadarAssessments.riskLevel',
        metricValue: lead.riskLevel,
        source: 'Commitment Risk Radar',
        commitmentId: lead.commitmentId,
        poNumber: lead.poNumber,
      });
    } else if (watchOpenCount > 0 && overdueAssessments.length === 0) {
      const leadWatch = scopedRadar.find((a) => a.riskLevel === 'Watch')!;
      negativeEvidence.push({
        id: `neg-radar-watch-${leadWatch.commitmentId}`,
        polarity: 'negative',
        domain: 'current_risk',
        severity: 'low',
        label:
          watchOpenCount === 1
            ? `Open PO ${leadWatch.poNumber} on Watch`
            : `${watchOpenCount} open POs on Watch`,
        detail: `${leadWatch.poNumber} (due in ${leadWatch.daysUntilDue}d) is flagged Watch on Commitment Risk Radar: ${leadWatch.headline}`,
        metricKey: 'openRadarAssessments.watchCount',
        metricValue: `${watchOpenCount} Watch`,
        source: 'Commitment Risk Radar',
        commitmentId: leadWatch.commitmentId,
        poNumber: leadWatch.poNumber,
      });
    } else if (!hasActiveOverdue && criticalOpenCount === 0 && elevatedOpenCount === 0 && watchOpenCount === 0) {
      if (snapshot.lowOpenCount > 0) {
        positiveEvidence.push({
          id: 'pos-open-orders-clear',
          polarity: 'positive',
          domain: 'current_risk',
          severity: 'moderate',
          label: 'All active open commitments are Low risk',
          detail: `${snapshot.lowOpenCount} open commitment${
            snapshot.lowOpenCount === 1 ? '' : 's'
          } currently carry Low Risk Radar status with zero overdue POs.`,
          metricKey: 'openRadarAssessments.lowCount',
          metricValue: `${snapshot.lowOpenCount} open · 0 overdue`,
          source: 'Commitment Risk Radar',
        });
      }
    }
  }

  // Distinct historical vs. current posture summaries (honoring separation requirement)
  let historicalPosture: HistoricalPosture;
  let historicalSummary: string;
  if (!hasRelHistory) {
    historicalPosture = 'insufficient';
    historicalSummary = `Only ${sm.evaluatedCount} of ${scoringConfig.minSampleSize} required completed deliveries recorded; historical posture cannot be classified yet.`;
  } else if (relStrong && (piStrong || (!piAvailable && !hasRepeatedExtensions))) {
    historicalPosture = 'strong';
    historicalSummary = piAvailable
      ? `Reliability ${relScore?.toFixed(1)}/100 and Promise Integrity ${piScore?.toFixed(1)}/100 (${pi?.integrityTier}) across ${sm.evaluatedCount} completed deliveries.`
      : `Reliability ${relScore?.toFixed(1)}/100 across ${sm.evaluatedCount} completed deliveries; Promise Integrity score is unavailable.`;
  } else if (
    (relWeak && !piStrong && !isImproving) ||
    (piWeak && !relStrong) ||
    (relWeak && piWeak)
  ) {
    historicalPosture = 'weak';
    historicalSummary = piAvailable
      ? `Reliability ${relScore?.toFixed(1)}/100 (${sm.riskLevel}) and Promise Integrity ${piScore?.toFixed(1)}/100 (${pi?.integrityTier}) with ${formatPercent(sm.onTimeRate, 1)} OTD.`
      : `Reliability ${relScore?.toFixed(1)}/100 (${sm.riskLevel}) with ${formatPercent(sm.onTimeRate, 1)} OTD; Promise Integrity unavailable.`;
  } else {
    historicalPosture = 'mixed';
    if (relStrong && piWeak) {
      historicalSummary = `Conflicting history: strong Reliability (${relScore?.toFixed(1)}/100) but Low Promise Integrity (${piScore?.toFixed(1)}/100) due to original-date slippage or revisions.`;
    } else if (relWeak && piStrong) {
      historicalSummary = `Conflicting history: low Reliability (${relScore?.toFixed(1)}/100) paired with High Promise Integrity (${piScore?.toFixed(1)}/100).`;
    } else if (isImproving) {
      historicalSummary = `Historically ${sm.riskLevel.toLowerCase()} (${relScore?.toFixed(1)}/100), but recent deliveries are actively improving (${formatSignedDays(sm.trend.delayDelta, 1)} shift).`;
    } else {
      historicalSummary = piAvailable
        ? `Mixed history: Reliability ${relScore?.toFixed(1)}/100 and Promise Integrity ${piScore?.toFixed(1)}/100 across ${sm.evaluatedCount} orders.`
        : `Reliability ${relScore?.toFixed(1)}/100 across ${sm.evaluatedCount} orders; Promise Integrity score is unavailable.`;
    }
  }

  let currentRiskPosture: CurrentCommitmentPosture;
  let currentRiskSummary: string;
  if (openCount === 0 && !hasActiveOverdue) {
    currentRiskPosture = 'none_open';
    currentRiskSummary =
      'Zero active open commitments — no immediate delivery failure is in progress.';
  } else if (criticalOpenCount > 0 || hasSevereOverdue) {
    currentRiskPosture = 'critical';
    currentRiskSummary = `${criticalOpenCount} Critical open PO${
      criticalOpenCount === 1 ? '' : 's'
    }${overdueOpenCount > 0 ? ` (${overdueOpenCount} currently overdue, up to +${maxOverdueDays}d)` : ''}.`;
  } else if (elevatedOpenCount > 0 || hasActiveOverdue) {
    currentRiskPosture = 'elevated';
    currentRiskSummary = `${elevatedOpenCount} Elevated open PO${
      elevatedOpenCount === 1 ? '' : 's'
    }${overdueOpenCount > 0 ? ` and ${overdueOpenCount} currently overdue` : ''} out of ${openCount} active.`;
  } else if (watchOpenCount > 0) {
    currentRiskPosture = 'watch';
    currentRiskSummary = `${watchOpenCount} of ${openCount} open commitment${
      openCount === 1 ? '' : 's'
    } flagged Watch on Risk Radar; zero overdue.`;
  } else if (snapshot.insufficientOpenCount === openCount) {
    currentRiskPosture = 'insufficient';
    currentRiskSummary = `${openCount} open commitment${
      openCount === 1 ? '' : 's'
    } currently on schedule, awaiting more completed history for Risk Radar triage.`;
  } else {
    currentRiskPosture = 'clear';
    currentRiskSummary = `All ${openCount} active open commitment${
      openCount === 1 ? '' : 's'
    } are Low risk and on schedule (0 overdue).`;
  }

  // Distinct serious risk dimensions (prevents double-counting related counters)
  const seriousDimensions: string[] = [];
  if (relWeak) seriousDimensions.push(`Low Reliability Score (${relScore?.toFixed(1)}/100)`);
  if (piWeak) seriousDimensions.push(`Low Promise Integrity (${piScore?.toFixed(1)}/100)`);
  if (severeStreak)
    seriousDimensions.push(`${sm.currentConsecutiveDelays} consecutive late deliveries`);
  if (isWorsening)
    seriousDimensions.push(`Worsening delay trend (${formatSignedDays(sm.trend.delayDelta, 1)})`);
  if (highPartialFreq)
    seriousDimensions.push(
      `High partial-delivery rate (${formatPercent(sm.partialDeliveryFrequency, 0)})`
    );
  if (hasHeavySlippage && pi) {
    seriousDimensions.push(
      `Severe original-promise slippage (+${pi.totalDaysExtended}d extended, ${pi.revisedDatesMissedCount} revised missed)`
    );
  }
  if (hasSevereOverdue)
    seriousDimensions.push(
      `Active overdue exposure (${overdueOpenCount} PO${overdueOpenCount === 1 ? '' : 's'}, max +${maxOverdueDays}d)`
    );
  if (severeAvgDelay || veryLowOtd) {
    seriousDimensions.push(
      `Chronic lateness (${formatPercent(sm.onTimeRate, 1)} OTD, avg ${formatSignedDays(sm.averageDelay, 1)})`
    );
  }
  const seriousCount = seriousDimensions.length;

  // Deterministic rule classification (6 mutually exclusive categories)
  let category: ProcurementRecommendationCategory;
  let ruleId: string;
  let title: string;
  let explanation: string;
  let whySelected: string;
  let whyNotStronger: string | null;
  let whyNotWeaker: string | null;
  let strongerCategory: ProcurementRecommendationCategory | null = null;
  let weakerCategory: ProcurementRecommendationCategory | null = null;
  const influencingSignals: string[] = [];

  const hasSubstantialSampleForAlternative =
    sm.evaluatedCount >= Math.max(scoringConfig.minSampleSize, 5);

  if (!hasRelHistory) {
    category = 'INSUFFICIENT_EVIDENCE';
    ruleId = 'RULE_INSUFFICIENT_SAMPLE';
    const needed = Math.max(1, scoringConfig.minSampleSize - sm.evaluatedCount);
    title = hasActiveOverdue
      ? 'Insufficient history — follow up on active overdue order'
      : 'Hold formal rating until more deliveries complete';
    explanation = hasActiveOverdue
      ? `${sm.supplier.name} has only ${sm.evaluatedCount} of ${scoringConfig.minSampleSize} completed deliveries required for a supplier recommendation, so it is not labelled reliable or unreliable. However, ${overdueOpenCount} active commitment${overdueOpenCount === 1 ? ' is' : 's are'} currently overdue and need direct follow-up.`
      : `Only ${sm.evaluatedCount} completed ${sm.evaluatedCount === 1 ? 'delivery is' : 'deliveries are'} on record for ${sm.supplier.name} (${needed} more required to reach the ${scoringConfig.minSampleSize}-order threshold). CommitCheck withholds reliable/unreliable conclusions until sufficient evidence exists.`;
    influencingSignals.push(
      `Completed deliveries: ${sm.evaluatedCount} / ${scoringConfig.minSampleSize} required`
    );
    if (!piPresent) influencingSignals.push('Promise Integrity data unavailable');
    if (hasActiveOverdue) {
      influencingSignals.push(
        `Active overdue orders: ${overdueOpenCount} (up to +${maxOverdueDays}d)`
      );
    }
    whySelected = `Historical sample size (${sm.evaluatedCount}) is below the configured ${scoringConfig.minSampleSize}-order minimum.`;
    strongerCategory = 'REQUEST_CONFIRMATION';
    weakerCategory = 'PROCEED_WITH_MONITORING';
    whyNotStronger =
      'Assigning a restrictive supplier tier (such as Limit Exposure or Consider Alternative) from fewer than the minimum required deliveries would over-react to a sparse trial sample.';
    whyNotWeaker =
      'Clearing the supplier to Proceed without sufficient delivery history would mask unverified execution risk.';
  } else if (
    hasSubstantialSampleForAlternative &&
    !(isImproving && !hasSevereOverdue) &&
    ((relVeryWeak && (seriousCount >= 4 || (piWeak && severeStreak))) ||
      (relWeak &&
        piWeak &&
        seriousCount >= 5 &&
        (severeStreak || hasActiveOverdue || isWorsening)))
  ) {
    category = 'CONSIDER_ALTERNATIVE';
    ruleId = 'RULE_CONSIDER_ALTERNATIVE_MULTI_SIGNAL';
    title = 'Evaluate alternative suppliers before placing major orders';
    explanation =
      openCount === 0
        ? `Across ${sm.evaluatedCount} completed deliveries, multiple serious historical signals (${seriousCount} distinct dimensions, Reliability ${relScore?.toFixed(1)}/100${piAvailable ? `, Promise Integrity ${piScore?.toFixed(1)}/100` : ''}) indicate substantial delivery risk. Although no open orders are currently active, qualifying a backup supplier is warranted before awarding major volume.`
        : `Across ${sm.evaluatedCount} completed deliveries, ${seriousCount} distinct serious risk dimensions (Reliability ${relScore?.toFixed(1)}/100${piAvailable ? `, Promise Integrity ${piScore?.toFixed(1)}/100` : ''}, ${formatPercent(sm.onTimeRate, 1)} OTD) indicate substantial delivery risk. ${currentRiskSummary}`;
    influencingSignals.push(...seriousDimensions);
    whySelected = `${seriousCount} distinct serious risk dimensions are corroborated across ${sm.evaluatedCount} completed deliveries (${confidence} confidence), with no active improving trajectory offsetting the pattern.`;
    strongerCategory = null;
    weakerCategory = 'LIMIT_EXPOSURE';
    whyNotStronger =
      'Consider Alternative is the highest caution category in CommitCheck. It remains a decision-support suggestion — not an automatic supplier block.';
    whyNotWeaker = `Limit Exposure alone is insufficient because ${sm.supplier.name} shows ${seriousCount} concurrent serious signals including ${
      relVeryWeak ? `very low reliability (${relScore?.toFixed(1)}/100)` : 'both weak reliability and weak promise integrity'
    } over a substantial sample (n = ${sm.evaluatedCount}).`;
  } else if (
    (relWeak && piWeak && !(isImproving && !hasActiveOverdue && criticalOpenCount === 0)) ||
    (relWeak &&
      !isImproving &&
      (isWorsening ||
        severeStreak ||
        hasRepeatedExtensions ||
        hasHeavySlippage ||
        criticalOpenCount > 0 ||
        hasSevereOverdue ||
        highPartialFreq)) ||
    (piWeak &&
      (hasRepeatedExtensions ||
        hasHeavySlippage ||
        criticalOpenCount > 0 ||
        hasActiveOverdue)) ||
    (seriousCount >= 3 && !(isImproving && !hasActiveOverdue && criticalOpenCount === 0)) ||
    (criticalOpenCount > 0 && hasSevereOverdue)
  ) {
    category = 'LIMIT_EXPOSURE';
    ruleId =
      relStrong && piWeak
        ? 'RULE_LIMIT_EXPOSURE_WEAK_INTEGRITY_MASKED'
        : 'RULE_LIMIT_EXPOSURE_COMPOUND_SIGNALS';
    title =
      relStrong && piWeak
        ? 'Limit order concentration — weak promise integrity despite strong reliability'
        : 'Split or stage new commitments to contain delivery exposure';
    explanation =
      relStrong && piWeak
        ? `Although ${sm.supplier.name}'s Reliability Score is ${relScore?.toFixed(1)}/100, its separate Promise Integrity Score is ${piScore?.toFixed(1)}/100 (${pi?.integrityTier}) with repeated or heavy original-promise extensions (+${pi?.totalDaysExtended ?? 0}d). Concentrating a large new order risks unscheduled lead-time creep.`
        : openCount === 0
          ? `Historical delivery performance (${relScore?.toFixed(1)}/100 Reliability${piAvailable ? `, ${piScore?.toFixed(1)}/100 Promise Integrity` : ''}) and recurring variance signals indicate elevated exposure for large commitments. Note: there are currently zero open orders with this supplier.`
          : `Historical delivery performance${piWeak || hasRepeatedExtensions ? ' and repeated extensions of original promised dates' : ''} indicate that relying on ${sm.supplier.name} for a large new commitment may create delivery uncertainty. ${currentRiskSummary}`;
    if (seriousDimensions.length > 0) {
      influencingSignals.push(...seriousDimensions);
    }
    if (hasRepeatedExtensions && pi) {
      influencingSignals.push(
        `Repeated schedule revisions (${pi.totalRevisions} events across ${pi.revisedCommitmentCount} POs)`
      );
    }
    if (criticalOpenCount > 0) {
      influencingSignals.push(`${criticalOpenCount} Critical open PO on Risk Radar`);
    }
    whySelected =
      relStrong && piWeak
        ? 'Strong Reliability Score cannot mask Low Promise Integrity combined with repeated or heavy extensions of original promised dates.'
        : 'Multiple compounding delivery or promise-integrity risk signals exceed routine confirmation checks.';
    strongerCategory = 'CONSIDER_ALTERNATIVE';
    weakerCategory = 'REQUEST_CONFIRMATION';
    whyNotStronger = !hasSubstantialSampleForAlternative
      ? `Sample size (n = ${sm.evaluatedCount}) is below 5 completed deliveries, which is required before recommending switching to an alternative supplier.`
      : isImproving
        ? 'Recent delivery performance shows an improving trend, making staged exposure more proportionate than replacing the supplier immediately.'
        : `Serious risk dimensions (${seriousCount}) and overall score depth do not cross the multi-signal threshold reserved for Consider Alternative.`;
    whyNotWeaker =
      'Request Confirmation alone does not mitigate financial or production exposure when repeated delays or multi-step original-promise extensions are already established in the record.';
  } else if (
    piWeak ||
    relWeak ||
    hasActiveOverdue ||
    criticalOpenCount > 0 ||
    elevatedOpenCount > 0 ||
    (!piPresent &&
      (relModerate || activeStreak || isWorsening || watchOpenCount > 0 || hasOpenRevisedSlip)) ||
    (relModerate &&
      (isWorsening ||
        activeStreak ||
        hasRepeatedExtensions ||
        hasHeavySlippage ||
        highPartialFreq ||
        (piModerate && hasOpenRevisedSlip))) ||
    (hasRepeatedExtensions && !hasJustifiedMetRevisions)
  ) {
    category = 'REQUEST_CONFIRMATION';
    if (relStrong && piWeak) {
      ruleId = 'RULE_CONFIRM_CONFLICT_INTEGRITY';
      title = 'Obtain written firm delivery date — promise integrity lags reliability';
      explanation = `${sm.supplier.name} holds a strong Reliability Score (${relScore?.toFixed(1)}/100), but its separate Promise Integrity Score is low (${piScore?.toFixed(1)}/100). Request written confirmation of an achievable original delivery date before committing.`;
    } else if (relWeak && piStrong) {
      ruleId = 'RULE_CONFIRM_CONFLICT_RELIABILITY';
      title = 'Request written confirmation — conflicting reliability and promise integrity';
      explanation = `Signals conflict for ${sm.supplier.name}: Reliability Score is ${relScore?.toFixed(1)}/100 (${sm.riskLevel}), yet Promise Integrity is strong (${piScore?.toFixed(1)}/100). Clarify lead-time assumptions and confirm capacity in writing before releasing the next order.`;
    } else if (isImproving && relWeak) {
      ruleId = 'RULE_CONFIRM_IMPROVING_RECOVERY';
      title = 'Confirm capacity in writing while recent recovery continues';
      explanation = `${sm.supplier.name} has a weak overall historical Reliability Score (${relScore?.toFixed(1)}/100), but recent deliveries are actively improving (${formatSignedDays(sm.trend.delayDelta, 1)} shift). ${currentRiskSummary} Request written confirmation to verify the recovery holds.`;
    } else if (hasActiveOverdue || criticalOpenCount > 0 || elevatedOpenCount > 0) {
      ruleId = 'RULE_CONFIRM_ACTIVE_RISK';
      title = 'Request written confirmation before adding new commitments';
      explanation = `Historical performance alone is not severe enough to restrict ${sm.supplier.name}, but active commitment exposure (${currentRiskSummary.replace(/\.$/, '')}) introduces near-term uncertainty for another purchase order.`;
    } else if (!piPresent) {
      ruleId = 'RULE_CONFIRM_MISSING_INTEGRITY_WITH_WARNINGS';
      title = 'Request written confirmation — Promise Integrity unavailable alongside warnings';
      explanation = `Promise Integrity history is unavailable for ${sm.supplier.name}, and moderate delivery warning signals exist (Reliability ${relScore?.toFixed(1)}/100). Verify original lead time and commitment terms in writing.`;
    } else {
      ruleId = 'RULE_CONFIRM_UNCERTAINTY';
      title = 'Obtain written delivery confirmation before placing next order';
      explanation = `${sm.supplier.name} shows notable schedule uncertainty across historical records (Reliability ${relScore?.toFixed(1)}/100${piAvailable ? `, Promise Integrity ${piScore?.toFixed(1)}/100` : ''}). Written date confirmation and milestone checkpoints are advisable before committing.`;
    }

    if (relStrong && piWeak) {
      influencingSignals.push(
        `Conflicting scores: Reliability ${relScore?.toFixed(1)} vs. Promise Integrity ${piScore?.toFixed(1)}`
      );
    } else if (relWeak && piStrong) {
      influencingSignals.push(
        `Conflicting scores: Reliability ${relScore?.toFixed(1)} vs. Promise Integrity ${piScore?.toFixed(1)}`
      );
    } else {
      if (relWeak) influencingSignals.push(`Low Reliability Score (${relScore?.toFixed(1)}/100)`);
      if (relModerate)
        influencingSignals.push(`Moderate Reliability Score (${relScore?.toFixed(1)}/100)`);
      if (piWeak)
        influencingSignals.push(`Low Promise Integrity Score (${piScore?.toFixed(1)}/100)`);
    }
    if (isImproving)
      influencingSignals.push(
        `Improving delivery trend (${formatSignedDays(sm.trend.delayDelta, 1)} shift)`
      );
    if (hasActiveOverdue)
      influencingSignals.push(`${overdueOpenCount} active overdue commitment(s)`);
    if (elevatedOpenCount > 0 || criticalOpenCount > 0)
      influencingSignals.push(
        `${criticalOpenCount + elevatedOpenCount} Critical/Elevated open PO(s) on Risk Radar`
      );
    if (hasRepeatedExtensions && pi)
      influencingSignals.push(`${pi.totalRevisions} schedule revision events logged`);
    if (isWorsening)
      influencingSignals.push(`Worsening trend (${formatSignedDays(sm.trend.delayDelta, 1)})`);
    if (activeStreak)
      influencingSignals.push(`${sm.currentConsecutiveDelays} consecutive late deliveries`);
    if (highPartialFreq)
      influencingSignals.push(
        `High partial frequency (${formatPercent(sm.partialDeliveryFrequency, 0)})`
      );
    if (!piPresent) influencingSignals.push('Promise Integrity data unavailable');

    whySelected =
      'Material uncertainty, conflicting positive/negative evidence, or active open-order risk warrants written delivery confirmation without imposing full volume limits.';
    strongerCategory = 'LIMIT_EXPOSURE';
    weakerCategory = 'PROCEED_WITH_MONITORING';
    whyNotStronger =
      isImproving && relWeak
        ? 'Recent deliveries show measurable improvement with no compounding severe overdue crisis, so splitting/limiting volume is withheld pending continued execution.'
        : relWeak && piStrong
          ? 'Strong Promise Integrity conflicts with weak reliability, indicating specific delivery/fulfillment variances rather than systemic commitment failure.'
          : 'The supplier does not exhibit the compounding severe delays, multi-step slippage, and concurrent overdue exposure required to trigger Limit Exposure.';
    whyNotWeaker =
      'Passive milestone monitoring does not resolve the active overdue risk, low score dimension, or conflicting evidence before a new PO is issued.';
  } else if (
    relModerate ||
    piModerate ||
    !piAvailable ||
    watchOpenCount > 0 ||
    hasOpenRevisedSlip ||
    isWorsening ||
    activeStreak ||
    modPartialFreq ||
    highPartialFreq ||
    (sm.averageDelay ?? 0) > 1.5 ||
    (pi !== null && pi.revisedDatesMissedCount > 0) ||
    confidence === 'Low' ||
    dataQualityWarnings > 0
  ) {
    category = 'PROCEED_WITH_MONITORING';
    ruleId = !piAvailable
      ? 'RULE_MONITOR_MISSING_INTEGRITY'
      : 'RULE_MONITOR_WARNING_SIGNALS';
    title = !piAvailable
      ? 'Proceed with monitoring — Promise Integrity score unavailable'
      : 'Suitable to proceed with milestone monitoring';
    explanation = !piAvailable
      ? `${sm.supplier.name} shows strong Reliability (${relScore?.toFixed(1)}/100) with no severe active risk signals, but Promise Integrity data is unavailable. Monitor pre-shipment milestones until original-promise tracking is complete.`
      : `${sm.supplier.name} remains suitable for new commitments, though moderate warning signals warrant tracking delivery milestones and advance shipping notices. ${
          openCount === 0
            ? 'No open commitments are currently at risk.'
            : currentRiskSummary
        }`;

    if (relModerate)
      influencingSignals.push(`Moderate Reliability Score (${relScore?.toFixed(1)}/100)`);
    if (piModerate)
      influencingSignals.push(`Moderate Promise Integrity Score (${piScore?.toFixed(1)}/100)`);
    if (!piPresent) influencingSignals.push('Promise Integrity data unavailable');
    else if (!piAvailable) influencingSignals.push('Promise Integrity score withheld (sample size)');
    if (watchOpenCount > 0) influencingSignals.push(`${watchOpenCount} open PO(s) on Watch`);
    if (hasOpenRevisedSlip) influencingSignals.push('Open PO has an extended revised date');
    if (isWorsening) influencingSignals.push('Worsening delay trend');
    if (activeStreak)
      influencingSignals.push(`${sm.currentConsecutiveDelays} consecutive late deliveries`);
    if (modPartialFreq)
      influencingSignals.push(
        `Partial delivery frequency ${formatPercent(sm.partialDeliveryFrequency, 0)}`
      );
    if ((sm.averageDelay ?? 0) > 1.5)
      influencingSignals.push(`Avg delay ${formatSignedDays(sm.averageDelay, 1)}`);
    if (pi && pi.revisedDatesMissedCount > 0)
      influencingSignals.push(`${pi.revisedDatesMissedCount} missed revised date(s)`);
    if (confidence === 'Low')
      influencingSignals.push(`Low confidence (n = ${sm.evaluatedCount} completed deliveries)`);
    if (dataQualityWarnings > 0)
      influencingSignals.push(`${dataQualityWarnings} date-audit notice(s)`);

    whySelected =
      'No severe risk triggers are active, but at least one moderate warning signal, small sample tier, or missing Promise Integrity signal prevents an unqualified Proceed.';
    strongerCategory = 'REQUEST_CONFIRMATION';
    weakerCategory = 'PROCEED';
    whyNotStronger =
      'There are no currently overdue commitments, Critical/Elevated open Risk Radar items, or Low-tier score dimensions that require halting release for written re-confirmation.';
    whyNotWeaker = !piAvailable
      ? 'Unqualified Proceed requires verified Promise Integrity alongside Reliability; missing integrity data prevents upgrading.'
      : `Unqualified Proceed requires Low-Risk Reliability (≥ ${scoringConfig.moderateRiskThreshold}), High Promise Integrity (≥ ${promiseIntegrityConfig.highIntegrityThreshold}), at least Moderate confidence (≥ 5 orders), and zero Watch/warning signals.`;
  } else {
    category = 'PROCEED';
    ruleId = 'RULE_PROCEED_ALL_CHECKS_PASSED';
    title = 'Evidence supports proceeding with this supplier';
    explanation = `${sm.supplier.name} demonstrates both strong Reliability (${relScore?.toFixed(1)}/100, ${formatPercent(sm.onTimeRate, 1)} OTD) and High Promise Integrity (${piScore?.toFixed(1)}/100) across ${sm.evaluatedCount} completed deliveries, with no significant current risk signals.${
      hasJustifiedMetRevisions
        ? ' Historical revised dates were honored without misses.'
        : ''
    }`;
    influencingSignals.push(
      `Reliability ${relScore?.toFixed(1)}/100 (≥ ${scoringConfig.moderateRiskThreshold})`,
      `Promise Integrity ${piScore?.toFixed(1)}/100 (High Integrity)`,
      `Sample size n = ${sm.evaluatedCount} (${confidence} confidence)`,
      openCount === 0
        ? 'Zero open overdue commitments'
        : `All ${openCount} open commitment(s) Low risk (0 overdue)`
    );
    whySelected =
      'All historical reliability, separate Promise Integrity, confidence, and current open commitment checks pass cleanly.';
    strongerCategory = 'PROCEED_WITH_MONITORING';
    weakerCategory = null;
    whyNotStronger =
      'No moderate warning signals, active late streaks, overdue commitments, Watch-level open POs, or missing evidence fields were detected.';
    whyNotWeaker = 'Proceed is already the strongest endorsement category in CommitCheck.';
  }

  const actions = buildActions({
    category,
    sm,
    pi,
    piPresent,
    overdueOpenCount,
    maxOverdueDays,
    relStrong,
    piWeak,
    hasRepeatedExtensions,
    highPartialFreq,
    isImproving,
    scoringConfig,
  });

  const conditionsToChange = buildChangeConditions({
    category,
    sm,
    piAvailable,
    overdueOpenCount,
    scoringConfig,
    promiseIntegrityConfig,
  });

  const meta = PROCUREMENT_RECOMMENDATION_META[category];

  // Deterministic attention rank for prioritizing Dashboard / Comparison lists (never a probability)
  const scorePenalty = relScore !== null ? Math.max(0, 100 - relScore) : 20;
  const piPenalty = piScore !== null ? Math.max(0, 100 - piScore) * 0.5 : 10;
  const overdueBonus = overdueOpenCount * 40 + Math.min(80, maxOverdueDays * 4);
  const attentionRank = Math.round(meta.baseRank + scorePenalty + piPenalty + overdueBonus);

  return {
    supplierId: sm.supplier.id,
    supplierName: sm.supplier.name,
    supplierCode: sm.supplier.code,
    supplierCategory: sm.supplier.category,
    category,
    categoryLabel: meta.label,
    title,
    explanation,
    severity: meta.severity,
    attentionRank,
    confidence,
    confidenceRationale,
    positiveEvidence: sortEvidence(positiveEvidence),
    negativeEvidence: sortEvidence(negativeEvidence),
    missingEvidence: sortEvidence(missingEvidence),
    recommendedNextAction: actions[0]?.action ?? 'Review recorded supplier history before ordering.',
    actions,
    conditionsToChange,
    transparency: {
      ruleId,
      influencingSignals,
      whySelected,
      whyNotStronger,
      whyNotWeaker,
      strongerCategory,
      weakerCategory,
      historicalPosture,
      historicalSummary,
      currentRiskPosture,
      currentRiskSummary,
      evidenceCompleteness: {
        reliabilityAvailable: hasRelHistory,
        promiseIntegrityAvailable: piAvailable,
        promiseIntegrityPresent: piPresent,
        riskRadarOpenCount: openCount,
        completedOrders: sm.evaluatedCount,
        minRequiredOrders: scoringConfig.minSampleSize,
        dataQualityWarnings,
      } satisfies DecisionEvidenceCompleteness,
    },
    metricsSnapshot: snapshot,
    linkedOpenCommitmentIds: scopedRadar.map((a) => a.commitmentId),
    decisionSupportDisclaimer: DECISION_SUPPORT_DISCLAIMER,
  };
}

function buildActions(params: {
  category: ProcurementRecommendationCategory;
  sm: ComputedSupplierMetrics;
  pi: ComputedSupplierPromiseIntegrity | null;
  piPresent: boolean;
  overdueOpenCount: number;
  maxOverdueDays: number;
  relStrong: boolean;
  piWeak: boolean;
  hasRepeatedExtensions: boolean;
  highPartialFreq: boolean;
  isImproving: boolean;
  scoringConfig: ScoringConfig;
}): DecisionActionItem[] {
  const {
    category,
    sm,
    pi,
    piPresent,
    overdueOpenCount,
    maxOverdueDays,
    relStrong,
    piWeak,
    hasRepeatedExtensions,
    highPartialFreq,
    isImproving,
    scoringConfig,
  } = params;
  const actions: DecisionActionItem[] = [];

  switch (category) {
    case 'CONSIDER_ALTERNATIVE':
      actions.push({
        id: 'act-qualify-alt',
        priority: 'Immediate',
        action: `Evaluate and qualify an alternative ${sm.supplier.category} supplier before awarding new volume.`,
        rationale: `Substantial multi-signal risk across ${sm.evaluatedCount} completed orders (Reliability ${sm.reliabilityScore?.toFixed(1)}/100${pi?.integrityScore !== null && pi?.integrityScore !== undefined ? `, Integrity ${pi.integrityScore.toFixed(1)}/100` : ''}).`,
      });
      if (overdueOpenCount > 0) {
        actions.push({
          id: 'act-resolve-overdue',
          priority: 'Immediate',
          action: `Resolve ${overdueOpenCount} currently overdue open commitment${overdueOpenCount === 1 ? '' : 's'} (up to +${maxOverdueDays}d) with carrier confirmation before releasing further POs.`,
          rationale: 'Active overdue exposure compounds historical delay patterns.',
        });
      }
      actions.push({
        id: 'act-cap-bridge',
        priority: 'Near-Term',
        action:
          'Restrict any unavoidable bridge orders to small, non-critical quantities with realistic buffer lead times.',
        rationale: `Historical average variance is ${formatSignedDays(sm.averageDelay, 1)} with ${formatPercent(sm.onTimeRate, 1)} on-time delivery.`,
      });
      break;

    case 'LIMIT_EXPOSURE':
      actions.push({
        id: 'act-split-order',
        priority: 'Immediate',
        action:
          relStrong && piWeak
            ? 'Cap individual order size and require realistic original promised dates rather than relying on post-order revisions.'
            : 'Split the next purchase into smaller or staged commitments and request written delivery confirmation.',
        rationale:
          hasRepeatedExtensions && pi
            ? `${pi.totalRevisions} schedule revision events added +${pi.totalDaysExtended}d across ${pi.revisedCommitmentCount} POs.`
            : `Elevated exposure across Reliability (${sm.reliabilityScore?.toFixed(1)}/100) and active commitment risk.`,
      });
      if (overdueOpenCount > 0) {
        actions.push({
          id: 'act-clear-overdue',
          priority: 'Immediate',
          action: `Obtain firm dispatch updates for ${overdueOpenCount} overdue open PO${overdueOpenCount === 1 ? '' : 's'} before releasing the next batch.`,
          rationale: `Oldest active overdue commitment is +${maxOverdueDays}d past due.`,
        });
      }
      if (highPartialFreq) {
        actions.push({
          id: 'act-full-lot-clause',
          priority: 'Near-Term',
          action: 'Agree on explicit shipment-lot schedules and confirm inventory availability prior to dispatch.',
          rationale: `${formatPercent(sm.partialDeliveryFrequency, 0)} of deliveries involved partial or short receipts.`,
        });
      } else {
        actions.push({
          id: 'act-lead-buffer',
          priority: 'Near-Term',
          action: `Align planned lead time with observed actuals (target ${sm.supplier.targetLeadTimeDays}d vs. avg variance ${formatSignedDays(sm.averageDelay, 1)}).`,
          rationale: 'Setting realistic initial dates reduces downstream schedule slippage.',
        });
      }
      break;

    case 'REQUEST_CONFIRMATION':
      actions.push({
        id: 'act-written-confirm',
        priority: overdueOpenCount > 0 ? 'Immediate' : 'Near-Term',
        action:
          'Request written confirmation of production slot, raw-material readiness, and a firm original delivery date before issuing the next PO.',
        rationale: isImproving
          ? `Recent delivery trend is improving (${formatSignedDays(sm.trend.delayDelta, 1)}), warranting verification that recovery holds.`
          : 'Targeted confirmation resolves material uncertainty without unnecessarily restricting supply.',
      });
      if (overdueOpenCount > 0) {
        actions.push({
          id: 'act-overdue-status',
          priority: 'Immediate',
          action: `Verify dispatch status on ${overdueOpenCount} open overdue PO${overdueOpenCount === 1 ? '' : 's'} (+${maxOverdueDays}d max) before adding queue load.`,
          rationale: 'Prevents stacking new demand onto an active backlog.',
        });
      }
      if (!piPresent) {
        actions.push({
          id: 'act-capture-orig-dates',
          priority: 'Near-Term',
          action: 'Ensure locked original promised dates and revision reasons are captured for upcoming orders.',
          rationale: 'Promise Integrity history is currently unavailable for this supplier.',
        });
      } else if (piWeak) {
        actions.push({
          id: 'act-review-revisions',
          priority: 'Near-Term',
          action: 'Review past schedule-revision causes with the supplier to set realistic initial lead times.',
          rationale: `Promise Integrity Score is ${pi?.integrityScore?.toFixed(1)}/100 despite Reliability of ${sm.reliabilityScore?.toFixed(1)}/100.`,
        });
      }
      break;

    case 'INSUFFICIENT_EVIDENCE': {
      const needed = Math.max(1, scoringConfig.minSampleSize - sm.evaluatedCount);
      if (overdueOpenCount > 0) {
        actions.push({
          id: 'act-insuff-overdue',
          priority: 'Immediate',
          action: `Follow up on ${overdueOpenCount} currently overdue open commitment${overdueOpenCount === 1 ? '' : 's'} (+${maxOverdueDays}d max) and log delivery receipts once received.`,
          rationale: 'Active overdue orders need immediate attention even while historical sample size is insufficient.',
        });
      }
      actions.push({
        id: 'act-build-sample',
        priority: 'Near-Term',
        action: `Use appropriately sized trial commitments and record ${needed} more completed ${needed === 1 ? 'delivery' : 'deliveries'} with locked original promised dates.`,
        rationale: `${sm.evaluatedCount} of ${scoringConfig.minSampleSize} minimum completed deliveries are currently on record.`,
      });
      actions.push({
        id: 'act-log-evidence',
        priority: 'Monitor',
        action: 'Record any delivery-date revisions and reasons to build an auditable Promise Integrity history.',
        rationale: 'Prevents unlogged date changes from masking early lead-time variability.',
      });
      break;
    }

    case 'PROCEED_WITH_MONITORING':
      actions.push({
        id: 'act-monitor-milestones',
        priority: 'Monitor',
        action: 'Proceed with standard order sizing while tracking mid-cycle production updates and 48-hour advance shipping notices.',
        rationale: !piPresent
          ? 'Reliability is strong, but Promise Integrity history is unavailable.'
          : 'Moderate warning signals or lower sample confidence warrant active milestone tracking.',
      });
      actions.push({
        id: 'act-log-changes',
        priority: 'Monitor',
        action: 'Log actual delivery dates and any schedule revisions promptly to refine confidence.',
        rationale: `Currently backed by ${sm.evaluatedCount} completed deliveries.`,
      });
      break;

    case 'PROCEED':
      actions.push({
        id: 'act-standard-po',
        priority: 'Monitor',
        action: 'Proceed under standard procurement terms and routine ASN check-ins.',
        rationale: `Reliability (${sm.reliabilityScore?.toFixed(1)}/100) and Promise Integrity (${pi?.integrityScore?.toFixed(1)}/100) both meet strong thresholds with no active high-risk signals.`,
      });
      actions.push({
        id: 'act-maintain-audit',
        priority: 'Monitor',
        action: 'Continue recording locked original promised dates and delivery receipts on future orders.',
        rationale: 'Maintains high evidence confidence and detects any future drift early.',
      });
      break;
  }

  return actions;
}

function buildChangeConditions(params: {
  category: ProcurementRecommendationCategory;
  sm: ComputedSupplierMetrics;
  piAvailable: boolean;
  overdueOpenCount: number;
  scoringConfig: ScoringConfig;
  promiseIntegrityConfig: PromiseIntegrityConfig;
}): DecisionChangeCondition[] {
  const { category, sm, piAvailable, overdueOpenCount, scoringConfig, promiseIntegrityConfig } =
    params;
  const conditions: DecisionChangeCondition[] = [];

  switch (category) {
    case 'INSUFFICIENT_EVIDENCE': {
      const needed = Math.max(1, scoringConfig.minSampleSize - sm.evaluatedCount);
      conditions.push({
        id: 'cond-reach-sample',
        direction: 'improve',
        targetCategory: 'PROCEED_WITH_MONITORING',
        condition: `Complete and record ${needed} more delivered commitment${needed === 1 ? '' : 's'} to reach the ${scoringConfig.minSampleSize}-order minimum threshold and unlock full recommendation classification.`,
      });
      break;
    }
    case 'CONSIDER_ALTERNATIVE':
      conditions.push({
        id: 'cond-alt-to-limit',
        direction: 'improve',
        targetCategory: 'LIMIT_EXPOSURE',
        condition:
          'Resolve active overdue commitments, break the consecutive late-delivery streak, and establish an improving delivery trajectory on recent orders.',
      });
      conditions.push({
        id: 'cond-alt-to-confirm',
        direction: 'improve',
        targetCategory: 'REQUEST_CONFIRMATION',
        condition: `Lift Reliability above ${scoringConfig.highRiskThreshold}/100 or sustain an improving trend with zero active overdue orders.`,
      });
      break;

    case 'LIMIT_EXPOSURE':
      conditions.push({
        id: 'cond-limit-to-confirm',
        direction: 'improve',
        targetCategory: 'REQUEST_CONFIRMATION',
        condition: `Deliver upcoming staged orders on their original promised dates to lift Promise Integrity to ≥ ${promiseIntegrityConfig.moderateIntegrityThreshold} and Reliability to ≥ ${scoringConfig.highRiskThreshold} (with 0 overdue POs).`,
      });
      conditions.push({
        id: 'cond-limit-to-alt',
        direction: 'escalate',
        targetCategory: 'CONSIDER_ALTERNATIVE',
        condition:
          'Further slippage accumulating 4+ serious risk dimensions across ≥ 5 completed deliveries (especially Reliability below 50/100 or 3+ consecutive late deliveries).',
      });
      break;

    case 'REQUEST_CONFIRMATION':
      conditions.push({
        id: 'cond-confirm-to-monitor',
        direction: 'improve',
        targetCategory: 'PROCEED_WITH_MONITORING',
        condition:
          overdueOpenCount > 0
            ? `Close the ${overdueOpenCount} active overdue commitment${overdueOpenCount === 1 ? '' : 's'} and keep both Reliability ≥ ${scoringConfig.highRiskThreshold} and Promise Integrity ≥ ${promiseIntegrityConfig.moderateIntegrityThreshold}.`
            : `Maintain both Reliability ≥ ${scoringConfig.highRiskThreshold} and Promise Integrity ≥ ${promiseIntegrityConfig.moderateIntegrityThreshold} with no Elevated/Critical open Risk Radar items.`,
      });
      conditions.push({
        id: 'cond-confirm-to-limit',
        direction: 'escalate',
        targetCategory: 'LIMIT_EXPOSURE',
        condition:
          'Repeated original-promise extensions, missed revised dates, a new Critical open commitment, or both Reliability and Promise Integrity dropping below risk thresholds.',
      });
      break;

    case 'PROCEED_WITH_MONITORING':
      conditions.push({
        id: 'cond-monitor-to-proceed',
        direction: 'improve',
        targetCategory: 'PROCEED',
        condition: !piAvailable
          ? `Make Promise Integrity history available (≥ ${promiseIntegrityConfig.minSampleSize} completed orders with valid original dates) and score ≥ ${promiseIntegrityConfig.highIntegrityThreshold}/100.`
          : `Reach Reliability ≥ ${scoringConfig.moderateRiskThreshold}/100, Promise Integrity ≥ ${promiseIntegrityConfig.highIntegrityThreshold}/100, ≥ 5 completed orders (Moderate+ confidence), and zero Watch/warning signals.`,
      });
      conditions.push({
        id: 'cond-monitor-to-confirm',
        direction: 'escalate',
        targetCategory: 'REQUEST_CONFIRMATION',
        condition:
          'Any open commitment becoming overdue or Elevated on Risk Radar, or either Reliability or Promise Integrity dropping into its low tier.',
      });
      break;

    case 'PROCEED':
      conditions.push({
        id: 'cond-proceed-to-monitor',
        direction: 'escalate',
        targetCategory: 'PROCEED_WITH_MONITORING',
        condition: `A Watch-level open PO, Reliability slipping below ${scoringConfig.moderateRiskThreshold}/100, Promise Integrity slipping below ${promiseIntegrityConfig.highIntegrityThreshold}/100, or a missed revised date.`,
      });
      conditions.push({
        id: 'cond-proceed-to-confirm',
        direction: 'escalate',
        targetCategory: 'REQUEST_CONFIRMATION',
        condition:
          'An active overdue open commitment, an Elevated/Critical Risk Radar alert, or either score falling below its low threshold.',
      });
      break;
  }

  return conditions;
}

/**
 * Evaluates Procurement Decision Intelligence across all suppliers in a portfolio.
 * Accepts optional/null `promiseIntegritySummary` so missing Promise Integrity data
 * remains explicitly unavailable rather than fabricated.
 */
export function computePortfolioProcurementDecisions(
  supplierMetricsList: ComputedSupplierMetrics[],
  promiseIntegritySummary: PortfolioPromiseIntegritySummary | null | undefined,
  radarSummary: CommitmentRadarSummary,
  scoringConfig: ScoringConfig = DEFAULT_SCORING_CONFIG,
  promiseIntegrityConfig: PromiseIntegrityConfig = DEFAULT_PROMISE_INTEGRITY_CONFIG
): PortfolioProcurementDecisionSummary {
  const integrityBySupplierId = new Map<string, ComputedSupplierPromiseIntegrity>();
  if (promiseIntegritySummary) {
    for (const item of promiseIntegritySummary.bySupplier) {
      integrityBySupplierId.set(item.supplierId, item);
    }
  }

  const radarBySupplierId = new Map<string, CommitmentRadarAssessment[]>();
  for (const assessment of radarSummary.assessments) {
    const existing = radarBySupplierId.get(assessment.supplierId);
    if (existing) existing.push(assessment);
    else radarBySupplierId.set(assessment.supplierId, [assessment]);
  }

  const evaluated = supplierMetricsList
    .map((sm) =>
      evaluateSupplierProcurementDecision({
        supplierMetrics: sm,
        promiseIntegrity: promiseIntegritySummary
          ? integrityBySupplierId.get(sm.supplier.id) ?? null
          : null,
        openRadarAssessments: radarBySupplierId.get(sm.supplier.id) ?? [],
        scoringConfig,
        promiseIntegrityConfig,
      })
    )
    .sort((a, b) => {
      if (b.attentionRank !== a.attentionRank) return b.attentionRank - a.attentionRank;
      return a.supplierName.localeCompare(b.supplierName);
    });

  const bySupplierId: Record<string, ComputedSupplierProcurementDecision> = {};
  for (const dec of evaluated) {
    bySupplierId[dec.supplierId] = dec;
  }

  const proceedCount = evaluated.filter((d) => d.category === 'PROCEED').length;
  const proceedWithMonitoringCount = evaluated.filter(
    (d) => d.category === 'PROCEED_WITH_MONITORING'
  ).length;
  const requestConfirmationCount = evaluated.filter(
    (d) => d.category === 'REQUEST_CONFIRMATION'
  ).length;
  const limitExposureCount = evaluated.filter((d) => d.category === 'LIMIT_EXPOSURE').length;
  const considerAlternativeCount = evaluated.filter(
    (d) => d.category === 'CONSIDER_ALTERNATIVE'
  ).length;
  const insufficientEvidenceCount = evaluated.filter(
    (d) => d.category === 'INSUFFICIENT_EVIDENCE'
  ).length;

  return {
    totalSuppliers: evaluated.length,
    proceedCount,
    proceedWithMonitoringCount,
    requestConfirmationCount,
    limitExposureCount,
    considerAlternativeCount,
    insufficientEvidenceCount,
    attentionRequiredCount:
      considerAlternativeCount + limitExposureCount + requestConfirmationCount,
    bySupplier: evaluated,
    bySupplierId,
  };
}
