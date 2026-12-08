import type {
  CommitmentRadarAssessment,
  CommitmentRadarEvidence,
  CommitmentRadarRiskLevel,
  CommitmentRadarSummary,
  ComputedCommitment,
  ComputedCommitmentPromiseIntegrity,
  ComputedSupplierMetrics,
  ComputedSupplierPromiseIntegrity,
  PortfolioPromiseIntegritySummary,
  ScoringConfig,
} from '../types/domain';
import {
  diffCalendarDays,
  formatPercent,
  formatSignedDays,
  getTodayISO,
} from '../utils/date';
import { computeCommitmentPromiseIntegrity } from './promiseIntegrity';

const RISK_TIER_BASE_RANK: Record<CommitmentRadarRiskLevel, number> = {
  Critical: 4000,
  Elevated: 3000,
  Watch: 2000,
  'Insufficient Data': 1000,
  Low: 100,
};

/**
 * Evaluates a single open purchase commitment using deterministic qualitative risk rules.
 *
 * Uses strictly observed supplier history and active commitment status:
 *  1. Historical on-time delivery rate
 *  2. Recent delivery trend (earlier vs. recent half)
 *  3. Average signed delivery delay
 *  4. Consecutive late delivery streaks
 *  5. Partial delivery frequency (and open partial balance)
 *  6. Historical sample size (confidence & minimum-sample safeguard)
 *  7. Current overdue commitments (this PO and concurrent vendor backlog)
 *
 * Never fabricates numeric probability forecasts (e.g., "78% chance of delay").
 */
export function evaluateOpenCommitmentRisk(
  computed: ComputedCommitment,
  supplierMetrics: ComputedSupplierMetrics | undefined,
  config: ScoringConfig,
  todayISO: string = getTodayISO(),
  supplierIntegrity?: ComputedSupplierPromiseIntegrity,
  commitmentIntegrity?: ComputedCommitmentPromiseIntegrity
): CommitmentRadarAssessment {
  const { commitment } = computed;
  const cmtIntegrity =
    commitmentIntegrity ?? computeCommitmentPromiseIntegrity(commitment, undefined, todayISO);
  const daysUntilDue = diffCalendarDays(todayISO, computed.currentDueDate);
  const sampleSize = supplierMetrics?.evaluatedCount ?? 0;
  const hasSufficientData = sampleSize >= config.minSampleSize;

  const onTimeRate = supplierMetrics?.onTimeRate ?? null;
  const trendDirection = supplierMetrics?.trend.direction ?? 'insufficient';
  const trendDelayDelta = supplierMetrics?.trend.delayDelta ?? null;
  const averageDelay = supplierMetrics?.averageDelay ?? null;
  const currentStreak = supplierMetrics?.currentConsecutiveDelays ?? 0;
  const maxStreak = supplierMetrics?.maxConsecutiveDelays ?? 0;
  const partialFreq = supplierMetrics?.partialDeliveryFrequency ?? null;
  const supplierOverdueCount = supplierMetrics?.overdueCount ?? (computed.isOverdue ? 1 : 0);
  const otherOverdueCount = Math.max(0, supplierOverdueCount - (computed.isOverdue ? 1 : 0));

  const commitmentRevisionCount = cmtIntegrity.totalRevisions;
  const commitmentTotalDaysExtended = cmtIntegrity.totalDaysExtended;
  const commitmentOriginalSlippage = cmtIntegrity.originalPromiseSlippage;
  const supplierRevisionFrequency = supplierIntegrity?.revisionFrequency ?? null;
  const supplierRecentRevisionCount = supplierIntegrity?.recentRevisionCount ?? 0;
  const supplierRevisedAdherenceRate = supplierIntegrity?.revisedPromiseAdherenceRate ?? null;
  const supplierPromiseIntegrityScore = supplierIntegrity?.integrityScore ?? null;

  const hasRevisedDate =
    Boolean(commitment.revisedDate) || commitment.revisions.length > 0;
  const evidence: CommitmentRadarEvidence[] = [];

  let highSignals = 0;
  let moderateSignals = 0;

  // 1. This commitment's own overdue state
  if (computed.isOverdue) {
    const severe = computed.overdueDays >= 5 || computed.isCurrentlyPartial;
    evidence.push({
      id: 'overdue-self',
      factor: 'overdue_self',
      label: 'Commitment is currently overdue',
      severity: severe ? 'high' : 'moderate',
      metricValue: `+${computed.overdueDays}d past due`,
      detail: computed.isCurrentlyPartial
        ? `${commitment.poNumber} is ${computed.overdueDays}d past its due date with only ${computed.fillRate.toFixed(0)}% delivered (${commitment.deliveredQuantity.toLocaleString()}/${commitment.orderedQuantity.toLocaleString()} ${commitment.unit}).`
        : `${commitment.poNumber} is ${computed.overdueDays}d past its committed due date (${computed.currentDueDate}) with no completed delivery logged.`,
    });
  }

  // 2. Concurrent overdue backlog at the same supplier
  if (otherOverdueCount > 0) {
    const isHighBacklog = otherOverdueCount >= 2;
    if (isHighBacklog) highSignals += 1;
    else moderateSignals += 1;

    evidence.push({
      id: 'supplier-overdue-load',
      factor: 'supplier_overdue_load',
      label:
        otherOverdueCount === 1
          ? '1 other open overdue PO at supplier'
          : `${otherOverdueCount} other open overdue POs at supplier`,
      severity: isHighBacklog ? 'high' : 'moderate',
      metricValue: `${otherOverdueCount} other overdue`,
      detail: `${computed.supplierName} currently has ${otherOverdueCount} other overdue ${otherOverdueCount === 1 ? 'commitment' : 'commitments'}, indicating potential active dispatch or capacity congestion.`,
    });
  }

  // 3. Supplier historical sample size & confidence baseline
  const confidence = supplierMetrics?.confidence ?? 'Insufficient';
  const confidenceNote = !hasSufficientData
    ? `${sampleSize} completed ${sampleSize === 1 ? 'delivery' : 'deliveries'} on record (${Math.max(0, config.minSampleSize - sampleSize)} more needed to reach the ${config.minSampleSize}-order scoring threshold).`
    : (supplierMetrics?.confidenceRationale ??
      `Based on ${sampleSize} completed historical deliveries.`);

  if (!hasSufficientData) {
    evidence.push({
      id: 'sample-size',
      factor: 'sample_size',
      label: 'Insufficient historical sample size',
      severity: 'info',
      metricValue: `n = ${sampleSize} / ${config.minSampleSize}`,
      detail:
        sampleSize === 0
          ? `No completed deliveries are recorded for ${computed.supplierName} yet; historical delivery reliability cannot be inferred.`
          : `Only ${sampleSize} completed ${sampleSize === 1 ? 'delivery' : 'deliveries'} recorded (minimum ${config.minSampleSize} required). Preliminary history is ${formatPercent(onTimeRate, 1)} on-time with ${formatSignedDays(averageDelay, 1)} average variance.`,
    });
  } else {
    // 4. Historical on-time delivery rate
    if (onTimeRate !== null) {
      if (onTimeRate < 60) {
        highSignals += 1;
        evidence.push({
          id: 'on-time-rate',
          factor: 'on_time_rate',
          label: 'Low historical on-time delivery rate',
          severity: 'high',
          metricValue: `${onTimeRate.toFixed(1)}% OTD`,
          detail: `${supplierMetrics?.onTimeCount ?? 0} of ${sampleSize} completed deliveries arrived on time (below 60% benchmark).`,
        });
      } else if (onTimeRate < 80) {
        moderateSignals += 1;
        evidence.push({
          id: 'on-time-rate',
          factor: 'on_time_rate',
          label: 'Below-target historical on-time rate',
          severity: 'moderate',
          metricValue: `${onTimeRate.toFixed(1)}% OTD`,
          detail: `${supplierMetrics?.onTimeCount ?? 0} of ${sampleSize} completed deliveries arrived on time (between 60% and 80%).`,
        });
      } else {
        evidence.push({
          id: 'on-time-rate',
          factor: 'on_time_rate',
          label: 'Strong historical on-time delivery rate',
          severity: 'low',
          metricValue: `${onTimeRate.toFixed(1)}% OTD`,
          detail: `${supplierMetrics?.onTimeCount ?? 0} of ${sampleSize} completed deliveries met the committed schedule.`,
        });
      }
    }

    // 5. Recent delivery trend
    if (trendDirection === 'worsening') {
      const severeTrend = (trendDelayDelta ?? 0) >= 4;
      if (severeTrend) highSignals += 1;
      else moderateSignals += 1;
      evidence.push({
        id: 'recent-trend',
        factor: 'recent_trend',
        label: severeTrend ? 'Sharply worsening delivery trend' : 'Worsening delivery trend',
        severity: severeTrend ? 'high' : 'moderate',
        metricValue: `${formatSignedDays(trendDelayDelta, 1)} shift`,
        detail:
          supplierMetrics?.trend.summary ??
          'Recent completed deliveries show higher average delay than earlier orders.',
      });
    } else if (trendDirection === 'improving') {
      evidence.push({
        id: 'recent-trend',
        factor: 'recent_trend',
        label: 'Improving recent delivery trend',
        severity: 'low',
        metricValue: `${formatSignedDays(trendDelayDelta, 1)} shift`,
        detail:
          supplierMetrics?.trend.summary ??
          'Recent completed deliveries improved compared with earlier history.',
      });
    } else if (trendDirection === 'stable') {
      evidence.push({
        id: 'recent-trend',
        factor: 'recent_trend',
        label: 'Stable delivery trajectory',
        severity: 'info',
        metricValue: `${formatSignedDays(trendDelayDelta, 1)} shift`,
        detail:
          supplierMetrics?.trend.summary ??
          'No material drift between earlier and recent delivery windows.',
      });
    }

    // 6. Average delivery delay
    if (averageDelay !== null) {
      if (averageDelay >= 5) {
        highSignals += 1;
        evidence.push({
          id: 'average-delay',
          factor: 'average_delay',
          label: 'High historical average delay',
          severity: 'high',
          metricValue: `${formatSignedDays(averageDelay, 1)} avg`,
          detail: `Completed deliveries average ${formatSignedDays(averageDelay, 1)} variance (median ${formatSignedDays(supplierMetrics?.medianDelay ?? null, 1)}, worst ${formatSignedDays(supplierMetrics?.maxDelay ?? null)}).`,
        });
      } else if (averageDelay >= 2) {
        moderateSignals += 1;
        evidence.push({
          id: 'average-delay',
          factor: 'average_delay',
          label: 'Moderate historical average delay',
          severity: 'moderate',
          metricValue: `${formatSignedDays(averageDelay, 1)} avg`,
          detail: `Completed deliveries average ${formatSignedDays(averageDelay, 1)} variance (median ${formatSignedDays(supplierMetrics?.medianDelay ?? null, 1)}).`,
        });
      } else {
        evidence.push({
          id: 'average-delay',
          factor: 'average_delay',
          label: 'Low historical delay variance',
          severity: 'low',
          metricValue: `${formatSignedDays(averageDelay, 1)} avg`,
          detail: `Completed deliveries average ${formatSignedDays(averageDelay, 1)} (median ${formatSignedDays(supplierMetrics?.medianDelay ?? null, 1)}).`,
        });
      }
    }

    // 7. Consecutive late deliveries
    if (currentStreak >= 3) {
      highSignals += 1;
      evidence.push({
        id: 'consecutive-delays',
        factor: 'consecutive_delays',
        label: `${currentStreak} consecutive late deliveries`,
        severity: 'high',
        metricValue: `${currentStreak} late in a row`,
        detail: `The supplier's last ${currentStreak} completed orders all arrived late, indicating an ongoing delivery bottleneck.`,
      });
    } else if (currentStreak === 2) {
      moderateSignals += 1;
      evidence.push({
        id: 'consecutive-delays',
        factor: 'consecutive_delays',
        label: '2 consecutive late deliveries',
        severity: 'moderate',
        metricValue: '2 late in a row',
        detail: 'The two most recent completed deliveries both arrived past their committed dates.',
      });
    } else if (currentStreak === 0 && maxStreak >= 3) {
      evidence.push({
        id: 'consecutive-delays',
        factor: 'consecutive_delays',
        label: `Past streak of ${maxStreak} late deliveries (resolved)`,
        severity: 'info',
        metricValue: '0 active streak',
        detail: `Most recent order delivered on time, though a prior streak of ${maxStreak} consecutive late orders occurred earlier.`,
      });
    }

    // 8. Partial delivery frequency
    if (partialFreq !== null) {
      if (partialFreq >= 40) {
        highSignals += 1;
        evidence.push({
          id: 'partial-frequency',
          factor: 'partial_frequency',
          label: 'Frequent partial or short deliveries',
          severity: 'high',
          metricValue: `${partialFreq.toFixed(0)}% partial`,
          detail: `${supplierMetrics?.partialAffectedCount ?? 0} delivered/in-progress orders experienced split shipments or short closes (${partialFreq.toFixed(0)}%).`,
        });
      } else if (partialFreq >= 25) {
        moderateSignals += 1;
        evidence.push({
          id: 'partial-frequency',
          factor: 'partial_frequency',
          label: 'Recurring partial shipments',
          severity: 'moderate',
          metricValue: `${partialFreq.toFixed(0)}% partial`,
          detail: `${supplierMetrics?.partialAffectedCount ?? 0} delivered/in-progress orders involved split or short receipts (${partialFreq.toFixed(0)}%).`,
        });
      }
    }

    // Always append concise sample-size evidence line for transparency
    evidence.push({
      id: 'sample-size',
      factor: 'sample_size',
      label: `${confidence} sample confidence`,
      severity: confidence === 'Low' ? 'info' : 'low',
      metricValue: `n = ${sampleSize} orders`,
      detail: confidenceNote,
    });
  }

  // Open commitment-specific state (partial open & already revised)
  if (computed.isCurrentlyPartial && !computed.isOverdue) {
    const remaining = Math.max(0, commitment.orderedQuantity - commitment.deliveredQuantity);
    evidence.push({
      id: 'partial-open',
      factor: 'partial_open',
      label: 'Partially delivered balance still open',
      severity: 'moderate',
      metricValue: `${computed.fillRate.toFixed(0)}% filled`,
      detail: `${remaining.toLocaleString()} ${commitment.unit} remain unshipped ahead of ${computed.currentDueDate}.`,
    });
  }

  if (hasRevisedDate && (computed.revisionSlipDays > 0 || commitmentTotalDaysExtended > 0 || commitmentRevisionCount >= 2)) {
    const repeatedHeavyReschedule =
      commitmentRevisionCount >= 3 || commitmentTotalDaysExtended >= 14;
    const multipleReschedule =
      commitmentRevisionCount >= 2 && commitmentTotalDaysExtended >= 10;

    // Only escalate open-PO revision beyond the baseline Watch trigger when multiple
    // revisions extend the schedule significantly, avoiding double-counting single slips.
    if (repeatedHeavyReschedule) highSignals += 1;
    else if (multipleReschedule) moderateSignals += 1;

    const origDateLabel = cmtIntegrity.originalPromisedDate ?? commitment.promisedDate;
    const revSummary =
      commitmentRevisionCount > 0
        ? `${commitmentRevisionCount} ${commitmentRevisionCount === 1 ? 'revision' : 'revisions'} · +${commitmentTotalDaysExtended}d extended`
        : `${formatSignedDays(computed.revisionSlipDays)} slip`;

    evidence.push({
      id: 'date-revision',
      factor: 'date_revision',
      label:
        commitmentRevisionCount >= 2
          ? `Committed date revised ${commitmentRevisionCount} times`
          : 'Committed date already revised',
      severity: repeatedHeavyReschedule
        ? 'high'
        : computed.revisionSlipDays >= 7 || commitmentRevisionCount >= 2
          ? 'moderate'
          : 'info',
      metricValue: revSummary,
      detail: `Original locked promise (${origDateLabel}) moved to ${computed.currentDueDate} (net ${formatSignedDays(computed.revisionSlipDays)}; ${commitmentTotalDaysExtended > 0 ? `+${commitmentTotalDaysExtended}d cumulative extended` : 'no positive extension'}).`,
    });
  }

  // Supplier-level Promise Integrity revision pattern (informational/contextual when
  // historical OTD already captures original-date lateness to prevent double-counting).
  if (
    hasSufficientData &&
    supplierIntegrity &&
    ((supplierRevisionFrequency !== null && supplierRevisionFrequency >= 25) ||
      supplierRecentRevisionCount >= 2 ||
      supplierIntegrity.revisedDatesMissedCount >= 2)
  ) {
    const missedCount = supplierIntegrity.revisedDatesMissedCount;
    const revFreqText =
      supplierRevisionFrequency !== null ? `${supplierRevisionFrequency.toFixed(0)}%` : '—';
    const recentClause =
      supplierRecentRevisionCount > 0
        ? ` (${supplierRecentRevisionCount} in last 60d)`
        : '';
    const missedClause =
      missedCount > 0
        ? ` Revised dates were missed on ${missedCount} ${missedCount === 1 ? 'order' : 'orders'}${
            supplierRevisedAdherenceRate !== null
              ? ` (${supplierRevisedAdherenceRate.toFixed(0)}% revised adherence)`
              : ''
          }.`
        : '';
    const scoreClause =
      supplierPromiseIntegrityScore !== null
        ? ` Separate Promise Integrity Score: ${supplierPromiseIntegrityScore.toFixed(1)}/100.`
        : '';

    evidence.push({
      id: 'promise-revision-pattern',
      factor: 'promise_revision_pattern',
      label:
        missedCount >= 2
          ? 'Recurring schedule revisions & missed revised dates'
          : 'Recurring supplier promise revisions',
      severity: missedCount >= 2 ? 'moderate' : 'info',
      metricValue: `${revFreqText} revised · +${supplierIntegrity.totalDaysExtended}d`,
      detail: `${computed.supplierName} revised ${supplierIntegrity.revisedCommitmentCount} of ${supplierIntegrity.totalCommitments} commitments (${supplierIntegrity.totalRevisions} events${recentClause}, +${supplierIntegrity.totalDaysExtended}d total extended).${missedClause}${scoreClause} Shown alongside delivery metrics without double-counting historical late orders.`,
    });
  }

  // Qualitative risk tier classification (deterministic, no invented probabilities)
  const isActivelyImproving =
    hasSufficientData &&
    trendDirection === 'improving' &&
    currentStreak === 0 &&
    !computed.isOverdue &&
    otherOverdueCount === 0;

  let riskLevel: CommitmentRadarRiskLevel;

  if (!hasSufficientData) {
    if (computed.isOverdue) {
      riskLevel =
        computed.overdueDays >= 5 || computed.isCurrentlyPartial ? 'Critical' : 'Elevated';
    } else {
      riskLevel = 'Insufficient Data';
    }
  } else if (computed.isOverdue) {
    riskLevel =
      computed.overdueDays >= 5 || computed.isCurrentlyPartial || highSignals >= 1
        ? 'Critical'
        : 'Elevated';
  } else if (isActivelyImproving) {
    // Historical legacy delays are acknowledged, but recent improvement caps tier below Critical
    if (highSignals >= 2 && daysUntilDue <= 7) {
      riskLevel = 'Elevated';
    } else if (highSignals >= 1 || moderateSignals >= 1 || computed.isCurrentlyPartial || computed.revisionSlipDays > 0) {
      riskLevel = 'Watch';
    } else {
      riskLevel = 'Low';
    }
  } else if (
    highSignals >= 3 ||
    (highSignals >= 2 && daysUntilDue <= 7)
  ) {
    riskLevel = 'Critical';
  } else if (
    highSignals >= 2 ||
    (highSignals === 1 && moderateSignals >= 2) ||
    (highSignals === 1 && moderateSignals >= 1 && daysUntilDue <= 7) ||
    (highSignals === 1 && computed.isCurrentlyPartial)
  ) {
    riskLevel = 'Elevated';
  } else if (
    highSignals === 1 ||
    moderateSignals >= 1 ||
    computed.isCurrentlyPartial ||
    computed.revisionSlipDays > 0
  ) {
    riskLevel = 'Watch';
  } else {
    riskLevel = 'Low';
  }

  // Qualitative headline & context-specific procurement action
  const { headline, recommendedAction, actionPriority, actionRationale } =
    buildQualitativeGuidance({
      riskLevel,
      computed,
      hasSufficientData,
      sampleSize,
      minSampleSize: config.minSampleSize,
      daysUntilDue,
      currentStreak,
      trendDirection,
      averageDelay,
      partialFreq,
      otherOverdueCount,
      isActivelyImproving,
    });

  // Deterministic urgency sort key (never displayed as a probability)
  const urgencyBonus = computed.isOverdue
    ? 500 + Math.min(400, computed.overdueDays * 10)
    : Math.max(0, 365 - Math.max(0, daysUntilDue));
  const signalBonus = highSignals * 25 + moderateSignals * 10;
  const priorityRank = RISK_TIER_BASE_RANK[riskLevel] + urgencyBonus + signalBonus;

  // Sort evidence so highest severity findings appear first
  const sevOrder: Record<CommitmentRadarEvidence['severity'], number> = {
    high: 0,
    moderate: 1,
    info: 2,
    low: 3,
  };
  evidence.sort((a, b) => sevOrder[a.severity] - sevOrder[b.severity]);

  return {
    commitmentId: commitment.id,
    poNumber: commitment.poNumber,
    itemDescription: commitment.itemDescription,
    supplierId: commitment.supplierId,
    supplierName: computed.supplierName,
    supplierCategory: computed.supplierCategory,
    dueDate: computed.currentDueDate,
    originalPromisedDate: commitment.promisedDate,
    daysUntilDue,
    isOverdue: computed.isOverdue,
    overdueDays: computed.overdueDays,
    isCurrentlyPartial: computed.isCurrentlyPartial,
    fillRate: computed.fillRate,
    hasRevisedDate,
    revisionSlipDays: computed.revisionSlipDays,
    riskLevel,
    headline,
    priorityRank,
    confidence,
    confidenceNote,
    sampleSize,
    inputs: {
      onTimeRate,
      trendDirection,
      trendDelayDelta,
      averageDelay,
      currentConsecutiveDelays: currentStreak,
      maxConsecutiveDelays: maxStreak,
      partialDeliveryFrequency: partialFreq,
      sampleSize,
      supplierOverdueCount,
      otherOverdueCount,
      commitmentRevisionCount,
      commitmentTotalDaysExtended,
      commitmentOriginalSlippage,
      supplierRevisionFrequency,
      supplierRecentRevisionCount,
      supplierRevisedAdherenceRate,
      supplierPromiseIntegrityScore,
    },
    evidence,
    recommendedAction,
    actionPriority,
    actionRationale,
    computedCommitment: computed,
  };
}

interface GuidanceParams {
  riskLevel: CommitmentRadarRiskLevel;
  computed: ComputedCommitment;
  hasSufficientData: boolean;
  sampleSize: number;
  minSampleSize: number;
  daysUntilDue: number;
  currentStreak: number;
  trendDirection: ComputedSupplierMetrics['trend']['direction'];
  averageDelay: number | null;
  partialFreq: number | null;
  otherOverdueCount: number;
  isActivelyImproving: boolean;
}

function buildQualitativeGuidance(params: GuidanceParams): {
  headline: string;
  recommendedAction: string;
  actionPriority: 'Immediate' | 'Near-Term' | 'Monitor';
  actionRationale: string;
} {
  const {
    riskLevel,
    computed,
    hasSufficientData,
    sampleSize,
    minSampleSize,
    daysUntilDue,
    currentStreak,
    trendDirection,
    averageDelay,
    partialFreq,
    otherOverdueCount,
    isActivelyImproving,
  } = params;

  const { commitment } = computed;
  const remaining = Math.max(0, commitment.orderedQuantity - commitment.deliveredQuantity);

  if (computed.isOverdue) {
    if (computed.isCurrentlyPartial) {
      return {
        headline: `Overdue partial shipment (+${computed.overdueDays}d) with ${remaining.toLocaleString()} ${commitment.unit} still outstanding.`,
        recommendedAction: `Escalate remaining ${remaining.toLocaleString()} ${commitment.unit} balance and request carrier tracking or close short if unusable.`,
        actionPriority: 'Immediate',
        actionRationale: hasSufficientData
          ? `Already past due with partial fulfillment${partialFreq !== null ? ` at a supplier with ${partialFreq.toFixed(0)}% partial-shipment history` : ''}.`
          : `Already ${computed.overdueDays}d past due; supplier history is limited (${sampleSize} completed).`,
      };
    }
    return {
      headline: `Past committed due date by ${computed.overdueDays}d with full order still undelivered.`,
      recommendedAction:
        'Obtain a written revised dispatch date with carrier reference, and assess backup supply for affected production.',
      actionPriority: 'Immediate',
      actionRationale:
        currentStreak >= 2
          ? `Open breach compounds an active streak of ${currentStreak} consecutive late deliveries.`
          : hasSufficientData
            ? `Commitment missed its scheduled date (${computed.currentDueDate}).`
            : `Observed overdue breach; note supplier still has only ${sampleSize} completed deliveries on record.`,
    };
  }

  if (riskLevel === 'Insufficient Data') {
    const needed = Math.max(1, minSampleSize - sampleSize);
    return {
      headline: `Trial-level history (${sampleSize}/${minSampleSize} completed orders); qualitative risk cannot be reliably established.`,
      recommendedAction:
        'Confirm dispatch readiness 48–72 hours prior to due date and record actual receipt to build baseline history.',
      actionPriority: 'Monitor',
      actionRationale: `${needed} more completed ${needed === 1 ? 'delivery is' : 'deliveries are'} needed before assigning a historical risk rating.`,
    };
  }

  if (riskLevel === 'Critical') {
    const bufferSuggestion =
      averageDelay !== null && averageDelay > 0
        ? ` and evaluate a ${Math.ceil(averageDelay)}d contingency buffer`
        : '';
    return {
      headline:
        currentStreak >= 3
          ? `Multiple high-risk indicators including ${currentStreak} consecutive late deliveries${otherOverdueCount > 0 ? ` and ${otherOverdueCount} concurrent overdue PO${otherOverdueCount > 1 ? 's' : ''}` : ''}.`
          : `Multiple severe historical delay or fulfillment risks ahead of a ${daysUntilDue}d due window.`,
      recommendedAction: `Verify production/raw-material status directly with supplier immediately${bufferSuggestion}; prepare secondary-source contingency.`,
      actionPriority: 'Immediate',
      actionRationale:
        trendDirection === 'worsening'
          ? 'Historical performance is actively deteriorating and open backlog increases exposure on this upcoming delivery.'
          : 'Converging delay, partial-fulfillment, or backlog signals indicate strong exposure to slippage.',
    };
  }

  if (riskLevel === 'Elevated') {
    if (partialFreq !== null && partialFreq >= 40) {
      return {
        headline: `Elevated fulfillment risk driven by ${partialFreq.toFixed(0)}% partial-delivery history${otherOverdueCount > 0 ? ' and active overdue backlog' : ''}.`,
        recommendedAction:
          'Request pre-shipment pack list verification confirming full ordered quantity before carrier pickup.',
        actionPriority: 'Near-Term',
        actionRationale:
          'Historical record shows repeated split or short deliveries that can stall downstream kitting even if the first truck arrives.',
      };
    }
    return {
      headline: `Elevated schedule exposure based on supplier delay history ahead of ${daysUntilDue === 0 ? 'today’s' : `${daysUntilDue}d`} due date.`,
      recommendedAction:
        'Request pre-dispatch confirmation 5 business days before due date and alert production scheduling to hold contingency slack.',
      actionPriority: 'Near-Term',
      actionRationale:
        averageDelay !== null && averageDelay > 0
          ? `Historical deliveries average ${formatSignedDays(averageDelay, 1)} against baseline${otherOverdueCount > 0 ? ` with ${otherOverdueCount} other overdue PO open` : ''}.`
          : 'Combination of historical on-time rate and secondary operational signals merits proactive follow-up.',
    };
  }

  if (riskLevel === 'Watch') {
    if (isActivelyImproving) {
      return {
        headline:
          'Historical delays keep this order on watch, though recent deliveries show an improving trajectory.',
        recommendedAction:
          'Perform standard ASN check 3–4 days prior to dispatch to verify recent improvement holds.',
        actionPriority: 'Monitor',
        actionRationale:
          'Earlier late deliveries still weigh on cumulative averages, but zero active late streak and recent on-time arrivals moderate risk.',
      };
    }
    return {
      headline: computed.isCurrentlyPartial
        ? `Partial delivery in progress (${computed.fillRate.toFixed(0)}% filled); monitor remaining ${remaining.toLocaleString()} ${commitment.unit}.`
        : computed.revisionSlipDays > 0
          ? `Schedule already revised (${formatSignedDays(computed.revisionSlipDays)}); watch for secondary slippage.`
          : 'Moderate historical variance warrants routine pre-shipment check-in.',
      recommendedAction:
        'Send a brief delivery confirmation check 3 business days before the due date.',
      actionPriority: 'Monitor',
      actionRationale:
        'No severe convergence of risk triggers, but isolated variance indicators are present in historical records.',
    };
  }

  return {
    headline: 'Supplier demonstrates consistent historical on-time performance with no active overdue backlog.',
    recommendedAction: 'Maintain standard receiving check-in; no escalation needed.',
    actionPriority: 'Monitor',
    actionRationale: `Backed by ${sampleSize} completed deliveries with strong on-time execution and low variance.`,
  };
}

/**
 * Evaluates all open (active) commitments across the workspace and returns a
 * triaged summary sorted from highest qualitative risk & nearest urgency downward.
 */
export function computeCommitmentRiskRadar(
  computedCommitments: ComputedCommitment[],
  supplierMetrics: ComputedSupplierMetrics[],
  config: ScoringConfig,
  todayISO: string = getTodayISO(),
  promiseIntegritySummary?: PortfolioPromiseIntegritySummary
): CommitmentRadarSummary {
  const metricsBySupplier = new Map(
    supplierMetrics.map((sm) => [sm.supplier.id, sm])
  );
  const integrityBySupplier = promiseIntegritySummary
    ? new Map(promiseIntegritySummary.bySupplier.map((si) => [si.supplierId, si]))
    : null;

  const openCommitments = computedCommitments.filter((c) => c.isActive);

  const assessments = openCommitments
    .map((c) =>
      evaluateOpenCommitmentRisk(
        c,
        metricsBySupplier.get(c.commitment.supplierId),
        config,
        todayISO,
        integrityBySupplier?.get(c.commitment.supplierId),
        promiseIntegritySummary?.byCommitmentId[c.commitment.id]
      )
    )
    .sort((a, b) => {
      if (b.priorityRank !== a.priorityRank) return b.priorityRank - a.priorityRank;
      return a.dueDate.localeCompare(b.dueDate) || a.poNumber.localeCompare(b.poNumber);
    });

  return {
    totalOpen: assessments.length,
    criticalCount: assessments.filter((a) => a.riskLevel === 'Critical').length,
    elevatedCount: assessments.filter((a) => a.riskLevel === 'Elevated').length,
    watchCount: assessments.filter((a) => a.riskLevel === 'Watch').length,
    lowCount: assessments.filter((a) => a.riskLevel === 'Low').length,
    insufficientDataCount: assessments.filter((a) => a.riskLevel === 'Insufficient Data')
      .length,
    overdueCount: assessments.filter((a) => a.isOverdue).length,
    dueWithin7DaysCount: assessments.filter(
      (a) => !a.isOverdue && a.daysUntilDue >= 0 && a.daysUntilDue <= 7
    ).length,
    dueWithin14DaysCount: assessments.filter(
      (a) => !a.isOverdue && a.daysUntilDue >= 0 && a.daysUntilDue <= 14
    ).length,
    assessments,
  };
}
