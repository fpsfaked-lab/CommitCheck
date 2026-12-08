import type {
  CategoryPerformancePoint,
  Commitment,
  ComputedCommitment,
  ComputedSupplierMetrics,
  ConfidenceLevel,
  DashboardMetrics,
  DelayBucket,
  DeliveryTrend,
  DerivedCommitmentStatus,
  DeterministicRecommendation,
  MonthlyPerformancePoint,
  RiskLevel,
  RiskSignal,
  ScoreBreakdown,
  ScoringConfig,
  Supplier,
} from '../types/domain';
import {
  diffCalendarDays,
  formatMonthKeyLabel,
  formatSignedDays,
  getTodayISO,
  isValidISODate,
} from '../utils/date';

function roundTo(value: number, decimals = 1): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function calculateMean(values: number[]): number | null {
  if (values.length === 0) return null;
  const total = values.reduce((sum, v) => sum + v, 0);
  return total / values.length;
}

export function calculateMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

export function calculateStdDev(values: number[]): number | null {
  if (values.length === 0) return null;
  if (values.length === 1) return 0;
  const mean = calculateMean(values) ?? 0;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Computes deterministic delivery variance and derived lifecycle status for a single purchase commitment.
 */
export function computeCommitmentMetrics(
  commitment: Commitment,
  supplier: Supplier | undefined,
  config: ScoringConfig,
  todayISO: string = getTodayISO()
): ComputedCommitment {
  const currentDueDate =
    commitment.revisedDate && isValidISODate(commitment.revisedDate)
      ? commitment.revisedDate
      : commitment.promisedDate;

  const baselineDate =
    config.varianceBaseline === 'revised' &&
    commitment.revisedDate &&
    isValidISODate(commitment.revisedDate)
      ? commitment.revisedDate
      : commitment.promisedDate;

  const hasActualDate = isValidISODate(commitment.actualDeliveryDate);
  const ordered = Math.max(0, commitment.orderedQuantity);
  const delivered = Math.max(0, commitment.deliveredQuantity);
  const fillRate = ordered > 0 ? roundTo(Math.min(100, (delivered / ordered) * 100), 1) : 0;

  const isFullyDelivered = hasActualDate && delivered >= ordered && ordered > 0;
  const isClosedShort = hasActualDate && commitment.closedShort;
  const isEvaluated = isFullyDelivered || isClosedShort;
  const isActive = !isEvaluated;
  const isCurrentlyPartial = isActive && delivered > 0 && delivered < ordered;
  const hasPartialHistory =
    commitment.hadPartialDelivery ||
    commitment.closedShort ||
    (delivered > 0 && delivered < ordered) ||
    commitment.receipts.length > 1;

  const revisionSlipDays =
    commitment.revisedDate && isValidISODate(commitment.revisedDate)
      ? diffCalendarDays(commitment.promisedDate, commitment.revisedDate)
      : 0;

  const delayDaysVsOriginal = hasActualDate
    ? diffCalendarDays(commitment.promisedDate, commitment.actualDeliveryDate!)
    : null;

  const delayDaysVsRevised =
    hasActualDate && commitment.revisedDate && isValidISODate(commitment.revisedDate)
      ? diffCalendarDays(commitment.revisedDate, commitment.actualDeliveryDate!)
      : null;

  const effectiveDelayDays = isEvaluated
    ? diffCalendarDays(baselineDate, commitment.actualDeliveryDate!)
    : null;

  const isLate =
    isEvaluated &&
    effectiveDelayDays !== null &&
    effectiveDelayDays > config.graceWindowDays;

  const isOnTime =
    isEvaluated &&
    effectiveDelayDays !== null &&
    effectiveDelayDays <= config.graceWindowDays;

  const isEarly =
    isEvaluated && effectiveDelayDays !== null && effectiveDelayDays < 0;

  const overdueDiff = isActive ? diffCalendarDays(currentDueDate, todayISO) : 0;
  const isOverdue = isActive && overdueDiff > 0;
  const overdueDays = isOverdue ? overdueDiff : 0;

  let status: DerivedCommitmentStatus;
  if (isEvaluated) {
    status = isLate ? 'delayed' : 'completed';
  } else if (isCurrentlyPartial) {
    status = 'partial';
  } else if (isOverdue) {
    status = 'overdue';
  } else {
    status = 'pending';
  }

  return {
    commitment,
    supplierName: supplier?.name ?? 'Unknown Supplier',
    supplierCategory: supplier?.category ?? 'Other',
    currentDueDate,
    baselineDate,
    isEvaluated,
    isActive,
    isOverdue,
    overdueDays,
    delayDaysVsOriginal,
    delayDaysVsRevised,
    effectiveDelayDays,
    revisionSlipDays,
    isLate,
    isOnTime,
    isEarly,
    isCurrentlyPartial,
    hasPartialHistory,
    fillRate,
    status,
  };
}

function computeConsecutiveDelays(chronologicalEvaluated: ComputedCommitment[]): {
  current: number;
  max: number;
} {
  let max = 0;
  let running = 0;
  for (const item of chronologicalEvaluated) {
    if (item.isLate) {
      running += 1;
      if (running > max) max = running;
    } else {
      running = 0;
    }
  }
  return { current: running, max };
}

function computeDeliveryTrend(chronologicalEvaluated: ComputedCommitment[]): DeliveryTrend {
  const n = chronologicalEvaluated.length;
  if (n < 4) {
    return {
      direction: 'insufficient',
      earlierAvgDelay: null,
      recentAvgDelay: null,
      earlierOnTimeRate: null,
      recentOnTimeRate: null,
      delayDelta: null,
      earlierCount: 0,
      recentCount: n,
      summary: `Needs at least 4 completed deliveries to compare recent vs. earlier performance (${n} recorded).`,
    };
  }

  const splitIndex = Math.floor(n / 2);
  const earlier = chronologicalEvaluated.slice(0, splitIndex);
  const recent = chronologicalEvaluated.slice(splitIndex);

  const earlierDelays = earlier.map((c) => c.effectiveDelayDays ?? 0);
  const recentDelays = recent.map((c) => c.effectiveDelayDays ?? 0);

  const earlierAvg = roundTo(calculateMean(earlierDelays) ?? 0, 1);
  const recentAvg = roundTo(calculateMean(recentDelays) ?? 0, 1);
  const delayDelta = roundTo(recentAvg - earlierAvg, 1);

  const earlierOtd = roundTo(
    (earlier.filter((c) => c.isOnTime).length / earlier.length) * 100,
    1
  );
  const recentOtd = roundTo(
    (recent.filter((c) => c.isOnTime).length / recent.length) * 100,
    1
  );

  let direction: DeliveryTrend['direction'] = 'stable';
  let summary = `Average delay shifted by ${formatSignedDays(delayDelta, 1)} between the earlier ${earlier.length} deliveries (${formatSignedDays(earlierAvg, 1)}) and most recent ${recent.length} deliveries (${formatSignedDays(recentAvg, 1)}), indicating stable execution.`;

  if (delayDelta >= 2.0 || (delayDelta >= 1.2 && recentOtd <= earlierOtd - 20)) {
    direction = 'worsening';
    summary = `Average delay increased from ${formatSignedDays(earlierAvg, 1)} across the earlier ${earlier.length} deliveries to ${formatSignedDays(recentAvg, 1)} across the last ${recent.length} (${formatSignedDays(delayDelta, 1)} shift; on-time rate moved from ${earlierOtd}% to ${recentOtd}%).`;
  } else if (delayDelta <= -2.0 || (delayDelta <= -1.2 && recentOtd >= earlierOtd + 20)) {
    direction = 'improving';
    summary = `Average delay improved from ${formatSignedDays(earlierAvg, 1)} across the earlier ${earlier.length} deliveries to ${formatSignedDays(recentAvg, 1)} across the last ${recent.length} (${formatSignedDays(delayDelta, 1)} shift; on-time rate moved from ${earlierOtd}% to ${recentOtd}%).`;
  }

  return {
    direction,
    earlierAvgDelay: earlierAvg,
    recentAvgDelay: recentAvg,
    earlierOnTimeRate: earlierOtd,
    recentOnTimeRate: recentOtd,
    delayDelta,
    earlierCount: earlier.length,
    recentCount: recent.length,
    summary,
  };
}

function resolveConfidence(
  evaluatedCount: number,
  minSampleSize: number
): { level: ConfidenceLevel; rationale: string } {
  if (evaluatedCount < minSampleSize) {
    const needed = minSampleSize - evaluatedCount;
    return {
      level: 'Insufficient',
      rationale: `${evaluatedCount} completed ${evaluatedCount === 1 ? 'delivery' : 'deliveries'} on record; ${needed} more required to reach the ${minSampleSize}-order scoring threshold.`,
    };
  }
  if (evaluatedCount >= 8) {
    return {
      level: 'High',
      rationale: `Based on ${evaluatedCount} completed deliveries, providing a dependable statistical sample for pattern detection.`,
    };
  }
  if (evaluatedCount >= 5) {
    return {
      level: 'Moderate',
      rationale: `Based on ${evaluatedCount} completed deliveries; reliable for directional monitoring, though outlier orders can still shift averages.`,
    };
  }
  return {
    level: 'Low',
    rationale: `Based on ${evaluatedCount} completed deliveries; meets the minimum threshold (${minSampleSize}), but sample size remains small.`,
  };
}

/**
 * Computes full deterministic reliability metrics, weighted score breakdown,
 * detected risk signals, explanations, and rule-based recommendations for one supplier.
 */
export function computeSupplierMetrics(
  supplier: Supplier,
  allComputedCommitments: ComputedCommitment[],
  config: ScoringConfig
): ComputedSupplierMetrics {
  const supplierCommitments = allComputedCommitments
    .filter((c) => c.commitment.supplierId === supplier.id)
    .sort((a, b) => b.commitment.promisedDate.localeCompare(a.commitment.promisedDate));

  const evaluatedChronological = supplierCommitments
    .filter((c) => c.isEvaluated && c.effectiveDelayDays !== null)
    .sort((a, b) => {
      const dateA = a.commitment.actualDeliveryDate ?? a.commitment.promisedDate;
      const dateB = b.commitment.actualDeliveryDate ?? b.commitment.promisedDate;
      return dateA.localeCompare(dateB) || a.commitment.poNumber.localeCompare(b.commitment.poNumber);
    });

  const evaluatedCount = evaluatedChronological.length;
  const activeCount = supplierCommitments.filter((c) => c.isActive).length;
  const overdueCommitments = supplierCommitments.filter((c) => c.isOverdue);
  const overdueCount = overdueCommitments.length;

  const onTimeCount = evaluatedChronological.filter((c) => c.isOnTime).length;
  const lateCount = evaluatedChronological.filter((c) => c.isLate).length;
  const earlyCount = evaluatedChronological.filter((c) => c.isEarly).length;

  const deliveredOrPartial = supplierCommitments.filter(
    (c) => c.isEvaluated || c.isCurrentlyPartial
  );
  const partialAffectedCount = deliveredOrPartial.filter((c) => c.hasPartialHistory).length;
  const closedShortCount = evaluatedChronological.filter((c) => c.commitment.closedShort).length;

  const revisedCommitments = supplierCommitments.filter(
    (c) => c.commitment.revisions.length > 0 || Boolean(c.commitment.revisedDate)
  );
  const revisedCommitmentCount = revisedCommitments.length;
  const totalRevisionEvents = supplierCommitments.reduce(
    (sum, c) => sum + c.commitment.revisions.length,
    0
  );

  const totalOrderValueUsd = supplierCommitments.reduce(
    (sum, c) => sum + (c.commitment.orderValueUsd ?? 0),
    0
  );

  const delays = evaluatedChronological.map((c) => c.effectiveDelayDays ?? 0);
  const excessDelays = delays.map((d) => Math.max(0, d - config.graceWindowDays));

  const onTimeRate =
    evaluatedCount > 0 ? roundTo((onTimeCount / evaluatedCount) * 100, 1) : null;
  const averageDelay =
    evaluatedCount > 0 ? roundTo(calculateMean(delays) ?? 0, 1) : null;
  const averagePositiveDelay =
    evaluatedCount > 0 ? roundTo(calculateMean(excessDelays) ?? 0, 1) : null;
  const medianDelay =
    evaluatedCount > 0 ? roundTo(calculateMedian(delays) ?? 0, 1) : null;
  const minDelay = evaluatedCount > 0 ? Math.min(...delays) : null;
  const maxDelay = evaluatedCount > 0 ? Math.max(...delays) : null;
  const delayStdDev =
    evaluatedCount > 0 ? roundTo(calculateStdDev(delays) ?? 0, 1) : null;

  const partialDeliveryFrequency =
    deliveredOrPartial.length > 0
      ? roundTo((partialAffectedCount / deliveredOrPartial.length) * 100, 1)
      : null;

  const averageFillRate =
    deliveredOrPartial.length > 0
      ? roundTo(
          calculateMean(deliveredOrPartial.map((c) => c.fillRate)) ?? 0,
          1
        )
      : null;

  const streaks = computeConsecutiveDelays(evaluatedChronological);
  const trend = computeDeliveryTrend(evaluatedChronological);

  const lastDeliveryDate =
    evaluatedCount > 0
      ? evaluatedChronological[evaluatedCount - 1].commitment.actualDeliveryDate ?? null
      : null;

  const hasSufficientData = evaluatedCount >= config.minSampleSize;
  const recordsNeededForScore = Math.max(0, config.minSampleSize - evaluatedCount);
  const { level: confidence, rationale: confidenceRationale } = resolveConfidence(
    evaluatedCount,
    config.minSampleSize
  );

  let scoreBreakdown: ScoreBreakdown | null = null;
  let reliabilityScore: number | null = null;
  let riskLevel: RiskLevel = 'Insufficient Data';

  const weightSum =
    config.onTimeWeight + config.delaySeverityWeight + config.partialDeliveryWeight;
  const normalizedOtdWeight = weightSum > 0 ? (config.onTimeWeight / weightSum) * 100 : 60;
  const normalizedDelayWeight =
    weightSum > 0 ? (config.delaySeverityWeight / weightSum) * 100 : 25;
  const normalizedPartialWeight =
    weightSum > 0 ? (config.partialDeliveryWeight / weightSum) * 100 : 15;

  if (
    hasSufficientData &&
    onTimeRate !== null &&
    averagePositiveDelay !== null &&
    partialDeliveryFrequency !== null
  ) {
    const onTimeComponentScore = roundTo(onTimeRate, 1);
    const delaySeverityComponentScore = roundTo(
      Math.max(0, 100 * (1 - averagePositiveDelay / Math.max(1, config.maxDelayCapDays))),
      1
    );
    const partialComponentScore = roundTo(Math.max(0, 100 - partialDeliveryFrequency), 1);

    const onTimeWeightedPoints = roundTo(
      (onTimeComponentScore * normalizedOtdWeight) / 100,
      1
    );
    const delaySeverityWeightedPoints = roundTo(
      (delaySeverityComponentScore * normalizedDelayWeight) / 100,
      1
    );
    const partialWeightedPoints = roundTo(
      (partialComponentScore * normalizedPartialWeight) / 100,
      1
    );

    const rawTotal =
      (onTimeComponentScore * normalizedOtdWeight +
        delaySeverityComponentScore * normalizedDelayWeight +
        partialComponentScore * normalizedPartialWeight) /
      100;
    const totalScore = roundTo(Math.min(100, Math.max(0, rawTotal)), 1);

    scoreBreakdown = {
      onTimeComponentScore,
      onTimeWeightedPoints,
      delaySeverityComponentScore,
      delaySeverityWeightedPoints,
      partialComponentScore,
      partialWeightedPoints,
      totalScore,
    };
    reliabilityScore = totalScore;

    if (totalScore < config.highRiskThreshold) {
      riskLevel = 'High Risk';
    } else if (totalScore < config.moderateRiskThreshold) {
      riskLevel = 'Moderate Risk';
    } else {
      riskLevel = 'Low Risk';
    }
  }

  // Deterministic Risk Signals
  const riskSignals: RiskSignal[] = [];

  if (!hasSufficientData) {
    riskSignals.push({
      id: 'insufficient-history',
      label: 'Insufficient historical data',
      severity: 'info',
      evidence: `Only ${evaluatedCount} completed ${evaluatedCount === 1 ? 'delivery' : 'deliveries'} recorded (${config.minSampleSize} required before assigning a risk classification).`,
    });
  }

  if (overdueCount > 0) {
    const worstOverdue = Math.max(...overdueCommitments.map((c) => c.overdueDays));
    const poList = overdueCommitments
      .slice(0, 3)
      .map((c) => c.commitment.poNumber)
      .join(', ');
    riskSignals.push({
      id: 'active-overdue',
      label: `${overdueCount} open overdue ${overdueCount === 1 ? 'commitment' : 'commitments'}`,
      severity: worstOverdue >= 5 || overdueCount >= 2 ? 'high' : 'moderate',
      evidence: `${poList} currently past due date (up to ${worstOverdue}d overdue).`,
    });
  }

  if (streaks.current >= 2) {
    const recentLatePOs = evaluatedChronological
      .slice(-streaks.current)
      .map((c) => `${c.commitment.poNumber} (${formatSignedDays(c.effectiveDelayDays)})`)
      .join(', ');
    riskSignals.push({
      id: 'consecutive-delays',
      label: `${streaks.current} consecutive late deliveries`,
      severity: streaks.current >= 3 ? 'high' : 'moderate',
      evidence: `Ongoing late streak across recent orders: ${recentLatePOs}.`,
    });
  } else if (streaks.max >= 3) {
    riskSignals.push({
      id: 'past-delay-streak',
      label: `Historical streak of ${streaks.max} consecutive delays`,
      severity: 'info',
      evidence: `Previously experienced ${streaks.max} back-to-back late deliveries, though the most recent delivery arrived on time.`,
    });
  }

  if (trend.direction === 'worsening') {
    riskSignals.push({
      id: 'worsening-trend',
      label: 'Worsening delivery trend',
      severity: (trend.delayDelta ?? 0) >= 4 ? 'high' : 'moderate',
      evidence: trend.summary,
    });
  } else if (trend.direction === 'improving') {
    riskSignals.push({
      id: 'improving-trend',
      label: 'Improving delivery trend',
      severity: 'info',
      evidence: trend.summary,
    });
  }

  if (
    hasSufficientData &&
    partialDeliveryFrequency !== null &&
    partialDeliveryFrequency >= 25
  ) {
    riskSignals.push({
      id: 'partial-deliveries',
      label: 'Frequent partial or short deliveries',
      severity: partialDeliveryFrequency >= 40 ? 'high' : 'moderate',
      evidence: `${partialAffectedCount} of ${deliveredOrPartial.length} delivered/in-progress orders (${partialDeliveryFrequency}%) involved partial shipments${closedShortCount > 0 ? `, including ${closedShortCount} closed short` : ''}.`,
    });
  }

  if (hasSufficientData && delayStdDev !== null && delayStdDev >= 4.0) {
    riskSignals.push({
      id: 'high-variance',
      label: 'High delivery variance',
      severity: delayStdDev >= 6.0 ? 'high' : 'moderate',
      evidence: `Delivery times vary widely from ${formatSignedDays(minDelay)} to ${formatSignedDays(maxDelay)} (std. dev. ${delayStdDev.toFixed(1)} days), making lead-time planning unreliable.`,
    });
  }

  if (supplierCommitments.length >= 3 && revisedCommitmentCount / supplierCommitments.length >= 0.25) {
    riskSignals.push({
      id: 'date-revisions',
      label: 'Repeated schedule revisions',
      severity: 'moderate',
      evidence: `${revisedCommitmentCount} of ${supplierCommitments.length} commitments (${roundTo((revisedCommitmentCount / supplierCommitments.length) * 100, 0)}%) had promised dates revised (${totalRevisionEvents} revision events).`,
    });
  }

  // Deterministic plain-English score explanations
  const baselineLabel =
    config.varianceBaseline === 'original'
      ? 'original promised date'
      : 'latest revised date';

  const explanations: string[] = [];
  if (!hasSufficientData || !scoreBreakdown) {
    explanations.push(
      `Reliability score is withheld because only ${evaluatedCount} completed ${evaluatedCount === 1 ? 'delivery' : 'deliveries'} exist. At least ${config.minSampleSize} completed deliveries are required to avoid misleading risk ratings.`
    );
    if (evaluatedCount > 0 && onTimeRate !== null && averageDelay !== null) {
      explanations.push(
        `Preliminary observation only: ${onTimeCount} of ${evaluatedCount} delivered on time (${onTimeRate}%), average variance ${formatSignedDays(averageDelay, 1)} vs. ${baselineLabel}.`
      );
    }
  } else {
    explanations.push(
      `On-time delivery (${roundTo(normalizedOtdWeight, 0)}% weight): ${onTimeCount} of ${evaluatedCount} deliveries arrived within the ${config.graceWindowDays}-day grace window of the ${baselineLabel} (${onTimeRate}% → ${scoreBreakdown.onTimeWeightedPoints} pts).`
    );
    explanations.push(
      `Delay severity (${roundTo(normalizedDelayWeight, 0)}% weight): Mean excess delay is ${averagePositiveDelay?.toFixed(1)}d against a ${config.maxDelayCapDays}d severity cap (signed avg ${formatSignedDays(averageDelay, 1)}, median ${formatSignedDays(medianDelay, 1)} → ${scoreBreakdown.delaySeverityWeightedPoints} pts).`
    );
    explanations.push(
      `Partial delivery performance (${roundTo(normalizedPartialWeight, 0)}% weight): ${partialAffectedCount} of ${deliveredOrPartial.length} delivered/partial commitments experienced split or short shipments (${partialDeliveryFrequency}% → ${scoreBreakdown.partialWeightedPoints} pts).`
    );
    explanations.push(
      `Combined score ${reliabilityScore}/100 classifies as ${riskLevel} (thresholds: High < ${config.highRiskThreshold}, Moderate ${config.highRiskThreshold}–${roundTo(config.moderateRiskThreshold - 0.1, 1)}, Low ≥ ${config.moderateRiskThreshold}).`
    );
  }

  // Evidence-based deterministic recommendations
  const recommendations: DeterministicRecommendation[] = [];
  if (!hasSufficientData) {
    recommendations.push({
      priority: 'Monitor',
      action: `Track ${recordsNeededForScore} additional completed ${recordsNeededForScore === 1 ? 'order' : 'orders'} before locking long-term volume.`,
      rationale: `Current history (${evaluatedCount} completed) is below the ${config.minSampleSize}-order reliability threshold.`,
    });
  } else {
    if (overdueCount > 0) {
      recommendations.push({
        priority: 'Immediate',
        action: `Request confirmed dispatch dates and carrier tracking for ${overdueCount} overdue PO${overdueCount > 1 ? 's' : ''}.`,
        rationale: `Open orders are already past their committed due date and may disrupt downstream production schedules.`,
      });
    }
    if (streaks.current >= 3 || trend.direction === 'worsening') {
      recommendations.push({
        priority: 'Immediate',
        action: 'Hold a supplier delivery review and qualify a secondary source for critical SKUs.',
        rationale:
          streaks.current >= 3
            ? `${streaks.current} consecutive late deliveries indicate an active operational bottleneck rather than an isolated incident.`
            : trend.summary,
      });
    }
    if (averagePositiveDelay !== null && averagePositiveDelay >= 4 && riskLevel !== 'Low Risk') {
      const bufferDays = Math.max(2, Math.ceil(medianDelay && medianDelay > 0 ? medianDelay : averagePositiveDelay));
      recommendations.push({
        priority: 'Near-Term',
        action: `Add a ${bufferDays}-day scheduling buffer when issuing new purchase commitments.`,
        rationale: `Historical deliveries average ${formatSignedDays(averageDelay, 1)} variance (median ${formatSignedDays(medianDelay, 1)}, worst ${formatSignedDays(maxDelay)}).`,
      });
    }
    if (partialDeliveryFrequency !== null && partialDeliveryFrequency >= 30) {
      recommendations.push({
        priority: 'Near-Term',
        action: 'Require pre-shipment quantity verification or complete-shipment clauses on critical POs.',
        rationale: `${partialDeliveryFrequency}% of orders experienced partial or short fulfillment (avg fill rate ${averageFillRate?.toFixed(1)}%).`,
      });
    }
    if (revisedCommitmentCount >= 2 && totalRevisionEvents >= 2) {
      recommendations.push({
        priority: 'Near-Term',
        action: 'Confirm raw-material allocation before accepting supplier promised dates.',
        rationale: `${revisedCommitmentCount} commitments required date revisions (${totalRevisionEvents} total schedule changes).`,
      });
    }
    if (recommendations.length === 0) {
      recommendations.push({
        priority: 'Monitor',
        action: 'Maintain preferred allocation and review quarterly as new deliveries close.',
        rationale: `Consistent execution across ${evaluatedCount} completed deliveries (${onTimeRate}% on-time, ${formatSignedDays(averageDelay, 1)} avg variance).`,
      });
    }
  }

  return {
    supplier,
    totalCommitments: supplierCommitments.length,
    evaluatedCount,
    activeCount,
    overdueCount,
    onTimeCount,
    lateCount,
    earlyCount,
    partialAffectedCount,
    closedShortCount,
    revisedCommitmentCount,
    totalRevisionEvents,
    totalOrderValueUsd,
    onTimeRate,
    averageDelay,
    averagePositiveDelay,
    medianDelay,
    minDelay,
    maxDelay,
    delayStdDev,
    partialDeliveryFrequency,
    averageFillRate,
    currentConsecutiveDelays: streaks.current,
    maxConsecutiveDelays: streaks.max,
    lastDeliveryDate,
    trend,
    hasSufficientData,
    recordsNeededForScore,
    confidence,
    confidenceRationale,
    reliabilityScore,
    scoreBreakdown,
    riskLevel,
    riskSignals,
    explanations,
    recommendations,
    evaluatedHistory: evaluatedChronological,
    commitments: supplierCommitments,
  };
}

/**
 * Computes all portfolio-level dashboard KPIs, time-series trends, delay distributions,
 * category comparisons, and the overdue/delayed attention queue directly from live records.
 */
export function computeDashboardMetrics(
  supplierMetrics: ComputedSupplierMetrics[],
  computedCommitments: ComputedCommitment[]
): DashboardMetrics {
  const evaluated = computedCommitments.filter(
    (c) => c.isEvaluated && c.effectiveDelayDays !== null
  );
  const active = computedCommitments.filter((c) => c.isActive);
  const overdue = computedCommitments.filter((c) => c.isOverdue);

  const onTimeCommitments = evaluated.filter((c) => c.isOnTime).length;
  const lateCommitments = evaluated.filter((c) => c.isLate).length;
  const partialAffectedCommitments = computedCommitments.filter(
    (c) => (c.isEvaluated || c.isCurrentlyPartial) && c.hasPartialHistory
  ).length;

  const delays = evaluated.map((c) => c.effectiveDelayDays ?? 0);
  const onTimeDeliveryRate =
    evaluated.length > 0
      ? roundTo((onTimeCommitments / evaluated.length) * 100, 1)
      : null;
  const averageDelay =
    evaluated.length > 0 ? roundTo(calculateMean(delays) ?? 0, 1) : null;
  const medianDelay =
    evaluated.length > 0 ? roundTo(calculateMedian(delays) ?? 0, 1) : null;

  const maxOverdueDays =
    overdue.length > 0 ? Math.max(...overdue.map((c) => c.overdueDays)) : 0;

  // Monthly performance roll-up (grouped by actualDeliveryDate YYYY-MM, up to last 8 months present)
  const monthMap = new Map<string, ComputedCommitment[]>();
  for (const item of evaluated) {
    const dt = item.commitment.actualDeliveryDate;
    if (!dt) continue;
    const key = dt.slice(0, 7);
    const list = monthMap.get(key) ?? [];
    list.push(item);
    monthMap.set(key, list);
  }
  const sortedMonthKeys = Array.from(monthMap.keys()).sort().slice(-8);
  const monthlyPerformance: MonthlyPerformancePoint[] = sortedMonthKeys.map((monthKey) => {
    const list = monthMap.get(monthKey) ?? [];
    const onTimeCount = list.filter((c) => c.isOnTime).length;
    const lateCount = list.filter((c) => c.isLate).length;
    const avg = calculateMean(list.map((c) => c.effectiveDelayDays ?? 0)) ?? 0;
    return {
      monthKey,
      label: formatMonthKeyLabel(monthKey),
      completedCount: list.length,
      onTimeCount,
      lateCount,
      onTimeRate: roundTo((onTimeCount / list.length) * 100, 1),
      averageDelay: roundTo(avg, 1),
    };
  });

  // Delay distribution buckets
  const bucketDefs: Array<{
    bucket: string;
    test: (d: number) => boolean;
    tone: DelayBucket['tone'];
  }> = [
    { bucket: 'Early (< 0d)', test: (d) => d < 0, tone: 'positive' },
    { bucket: 'On time (0d)', test: (d) => d === 0, tone: 'positive' },
    { bucket: '1–3d late', test: (d) => d >= 1 && d <= 3, tone: 'warning' },
    { bucket: '4–7d late', test: (d) => d >= 4 && d <= 7, tone: 'warning' },
    { bucket: '8–14d late', test: (d) => d >= 8 && d <= 14, tone: 'danger' },
    { bucket: '15+d late', test: (d) => d >= 15, tone: 'danger' },
  ];

  const delayBuckets: DelayBucket[] = bucketDefs.map((def) => {
    const count = delays.filter(def.test).length;
    return {
      bucket: def.bucket,
      count,
      percentage: evaluated.length > 0 ? roundTo((count / evaluated.length) * 100, 1) : 0,
      tone: def.tone,
    };
  });

  // Category performance
  const catMap = new Map<
    string,
    { supplierIds: Set<string>; evaluated: ComputedCommitment[] }
  >();
  for (const sm of supplierMetrics) {
    const cat = sm.supplier.category;
    const entry = catMap.get(cat) ?? { supplierIds: new Set<string>(), evaluated: [] };
    entry.supplierIds.add(sm.supplier.id);
    entry.evaluated.push(...sm.evaluatedHistory);
    catMap.set(cat, entry);
  }
  const categoryPerformance: CategoryPerformancePoint[] = Array.from(catMap.entries())
    .filter(([, v]) => v.evaluated.length > 0)
    .map(([category, v]) => {
      const ot = v.evaluated.filter((c) => c.isOnTime).length;
      const avg = calculateMean(v.evaluated.map((c) => c.effectiveDelayDays ?? 0)) ?? 0;
      return {
        category,
        supplierCount: v.supplierIds.size,
        evaluatedCount: v.evaluated.length,
        onTimeRate: roundTo((ot / v.evaluated.length) * 100, 1),
        averageDelay: roundTo(avg, 1),
      };
    })
    .sort((a, b) => a.onTimeRate - b.onTimeRate);

  // Attention queue: open overdue first (most overdue at top), then partial active, then recently late completed
  const overdueSorted = [...overdue].sort((a, b) => b.overdueDays - a.overdueDays);
  const partialNotOverdue = active
    .filter((c) => c.isCurrentlyPartial && !c.isOverdue)
    .sort((a, b) => a.currentDueDate.localeCompare(b.currentDueDate));
  const recentLate = evaluated
    .filter((c) => c.isLate)
    .sort((a, b) =>
      (b.commitment.actualDeliveryDate ?? '').localeCompare(
        a.commitment.actualDeliveryDate ?? ''
      )
    );

  const attentionQueue = [...overdueSorted, ...partialNotOverdue, ...recentLate].slice(0, 6);

  return {
    totalSuppliers: supplierMetrics.length,
    evaluatedSuppliers: supplierMetrics.filter((s) => s.hasSufficientData).length,
    insufficientDataSuppliers: supplierMetrics.filter((s) => !s.hasSufficientData).length,
    totalCommitments: computedCommitments.length,
    activeCommitments: active.length,
    overdueCommitments: overdue.length,
    maxOverdueDays,
    evaluatedCommitments: evaluated.length,
    onTimeCommitments,
    lateCommitments,
    partialAffectedCommitments,
    onTimeDeliveryRate,
    averageDelay,
    medianDelay,
    highRiskSuppliersCount: supplierMetrics.filter((s) => s.riskLevel === 'High Risk').length,
    moderateRiskSuppliersCount: supplierMetrics.filter(
      (s) => s.riskLevel === 'Moderate Risk'
    ).length,
    lowRiskSuppliersCount: supplierMetrics.filter((s) => s.riskLevel === 'Low Risk').length,
    worseningSuppliersCount: supplierMetrics.filter(
      (s) => s.trend.direction === 'worsening'
    ).length,
    monthlyPerformance,
    delayBuckets,
    categoryPerformance,
    attentionQueue,
  };
}

/**
 * Generates a compact deterministic fingerprint string so cached Gemini explanations
 * know immediately when underlying data or scoring weights change.
 */
export function buildSupplierFingerprint(
  sm: ComputedSupplierMetrics,
  config: ScoringConfig
): string {
  return [
    sm.supplier.id,
    sm.totalCommitments,
    sm.evaluatedCount,
    sm.overdueCount,
    sm.reliabilityScore ?? 'na',
    sm.onTimeRate ?? 'na',
    sm.averageDelay ?? 'na',
    sm.partialDeliveryFrequency ?? 'na',
    sm.currentConsecutiveDelays,
    sm.totalRevisionEvents,
    config.onTimeWeight,
    config.delaySeverityWeight,
    config.partialDeliveryWeight,
    config.graceWindowDays,
    config.maxDelayCapDays,
    config.minSampleSize,
    config.varianceBaseline,
  ].join('|');
}

export function buildPortfolioFingerprint(
  dashboard: DashboardMetrics,
  supplierMetrics: ComputedSupplierMetrics[],
  config: ScoringConfig
): string {
  const supplierKey = supplierMetrics
    .map((s) => `${s.supplier.id}:${s.evaluatedCount}:${s.reliabilityScore ?? 'na'}:${s.overdueCount}`)
    .sort()
    .join(',');
  return [
    dashboard.totalCommitments,
    dashboard.evaluatedCommitments,
    dashboard.overdueCommitments,
    dashboard.onTimeDeliveryRate ?? 'na',
    dashboard.averageDelay ?? 'na',
    config.onTimeWeight,
    config.delaySeverityWeight,
    config.partialDeliveryWeight,
    config.varianceBaseline,
    supplierKey,
  ].join('|');
}
