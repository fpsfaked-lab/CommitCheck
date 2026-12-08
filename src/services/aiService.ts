import type {
  AIDecisionBriefResult,
  AIInsightResult,
  ComputedSupplierMetrics,
  ComputedSupplierProcurementDecision,
  DashboardMetrics,
  ScoringConfig,
} from '../types/domain';
import {
  buildPortfolioFingerprint,
  buildSupplierFingerprint,
} from '../engine/intelligence';
import { buildDecisionFingerprint } from '../engine/procurementDecision';

interface ServerInsightResponse {
  model: string;
  generatedAt: string;
  executiveSummary: string;
  keyFindings: string[];
  riskInterpretation: string;
  recommendations: Array<{
    action: string;
    rationale: string;
    priority: 'Immediate' | 'Near-Term' | 'Monitor';
  }>;
  caveats: string;
  error?: string;
}

const AI_REQUEST_TIMEOUT_MS = 32_000;

async function postAiJson<T extends { error?: string }>(
  url: string,
  payload: unknown,
  fallbackErrorPrefix: string,
  externalSignal?: AbortSignal
): Promise<Partial<T>> {
  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, AI_REQUEST_TIMEOUT_MS);

  const forwardAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      throw new Error('Request was cancelled.');
    }
    externalSignal.addEventListener('abort', forwardAbort, { once: true });
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => ({}))) as Partial<T>;
    if (!response.ok) {
      throw new Error(
        data.error || `${fallbackErrorPrefix} (HTTP ${response.status}).`
      );
    }
    return data;
  } catch (err) {
    if (timedOut) {
      throw new Error('The AI service took too long to respond. Please try again.');
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Request was cancelled.');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', forwardAbort);
  }
}

export async function requestSupplierInsight(
  sm: ComputedSupplierMetrics,
  config: ScoringConfig,
  signal?: AbortSignal
): Promise<AIInsightResult> {
  const statsPayload = {
    supplierName: sm.supplier.name,
    supplierCode: sm.supplier.code,
    category: sm.supplier.category,
    location: sm.supplier.location,
    targetLeadTimeDays: sm.supplier.targetLeadTimeDays,
    scoringModel: {
      onTimeWeightPct: config.onTimeWeight,
      delaySeverityWeightPct: config.delaySeverityWeight,
      partialDeliveryWeightPct: config.partialDeliveryWeight,
      graceWindowDays: config.graceWindowDays,
      maxDelayCapDays: config.maxDelayCapDays,
      minSampleSize: config.minSampleSize,
      highRiskThreshold: config.highRiskThreshold,
      moderateRiskThreshold: config.moderateRiskThreshold,
      varianceBaseline: config.varianceBaseline,
    },
    metrics: {
      totalCommitments: sm.totalCommitments,
      completedDeliveries: sm.evaluatedCount,
      activeCommitments: sm.activeCount,
      openOverdueCommitments: sm.overdueCount,
      onTimeCount: sm.onTimeCount,
      lateCount: sm.lateCount,
      earlyCount: sm.earlyCount,
      onTimeRatePct: sm.onTimeRate,
      signedAverageDelayDays: sm.averageDelay,
      averageExcessDelayDays: sm.averagePositiveDelay,
      medianDelayDays: sm.medianDelay,
      minDelayDays: sm.minDelay,
      maxDelayDays: sm.maxDelay,
      delayStdDevDays: sm.delayStdDev,
      partialDeliveryFrequencyPct: sm.partialDeliveryFrequency,
      partialAffectedOrders: sm.partialAffectedCount,
      closedShortOrders: sm.closedShortCount,
      averageFillRatePct: sm.averageFillRate,
      revisedCommitmentCount: sm.revisedCommitmentCount,
      totalRevisionEvents: sm.totalRevisionEvents,
      currentConsecutiveDelays: sm.currentConsecutiveDelays,
      maxConsecutiveDelays: sm.maxConsecutiveDelays,
      hasSufficientData: sm.hasSufficientData,
      confidence: sm.confidence,
      reliabilityScore: sm.reliabilityScore,
      riskLevel: sm.riskLevel,
      scoreBreakdown: sm.scoreBreakdown,
    },
    trend: sm.trend,
    detectedRiskSignals: sm.riskSignals.map((r) => ({
      label: r.label,
      severity: r.severity,
      evidence: r.evidence,
    })),
    recentCompletedDeliveries: sm.evaluatedHistory.slice(-8).map((c) => ({
      poNumber: c.commitment.poNumber,
      promisedDate: c.commitment.promisedDate,
      revisedDate: c.commitment.revisedDate ?? null,
      actualDeliveryDate: c.commitment.actualDeliveryDate ?? null,
      delayDaysVsBaseline: c.effectiveDelayDays,
      orderedQuantity: c.commitment.orderedQuantity,
      deliveredQuantity: c.commitment.deliveredQuantity,
      hadPartialDelivery: c.hasPartialHistory,
      closedShort: c.commitment.closedShort,
      noteExcerpt: c.commitment.notes.slice(0, 140),
    })),
    openOverdueOrders: sm.commitments
      .filter((c) => c.isOverdue)
      .slice(0, 5)
      .map((c) => ({
        poNumber: c.commitment.poNumber,
        currentDueDate: c.currentDueDate,
        overdueDays: c.overdueDays,
        fillRatePct: c.fillRate,
      })),
  };

  const data = await postAiJson<ServerInsightResponse>(
    '/api/ai/insights',
    { scope: 'supplier', stats: statsPayload },
    'Failed to generate AI assessment',
    signal
  );

  return {
    scope: 'supplier',
    targetId: sm.supplier.id,
    fingerprint: buildSupplierFingerprint(sm, config),
    generatedAt: data.generatedAt ?? new Date().toISOString(),
    model: data.model ?? 'gemini-4-hydrogen',
    executiveSummary: data.executiveSummary ?? '',
    keyFindings: Array.isArray(data.keyFindings) ? data.keyFindings : [],
    riskInterpretation: data.riskInterpretation ?? '',
    recommendations: Array.isArray(data.recommendations) ? data.recommendations : [],
    caveats: data.caveats ?? '',
  };
}

export async function requestPortfolioInsight(
  dashboard: DashboardMetrics,
  supplierMetrics: ComputedSupplierMetrics[],
  config: ScoringConfig,
  signal?: AbortSignal
): Promise<AIInsightResult> {
  const statsPayload = {
    scoringModel: {
      onTimeWeightPct: config.onTimeWeight,
      delaySeverityWeightPct: config.delaySeverityWeight,
      partialDeliveryWeightPct: config.partialDeliveryWeight,
      minSampleSize: config.minSampleSize,
      highRiskThreshold: config.highRiskThreshold,
      moderateRiskThreshold: config.moderateRiskThreshold,
      varianceBaseline: config.varianceBaseline,
    },
    portfolioSummary: {
      totalSuppliers: dashboard.totalSuppliers,
      evaluatedSuppliers: dashboard.evaluatedSuppliers,
      insufficientDataSuppliers: dashboard.insufficientDataSuppliers,
      totalCommitments: dashboard.totalCommitments,
      activeCommitments: dashboard.activeCommitments,
      overdueCommitments: dashboard.overdueCommitments,
      maxOverdueDays: dashboard.maxOverdueDays,
      evaluatedCommitments: dashboard.evaluatedCommitments,
      onTimeDeliveryRatePct: dashboard.onTimeDeliveryRate,
      averageDelayDays: dashboard.averageDelay,
      medianDelayDays: dashboard.medianDelay,
      highRiskSuppliersCount: dashboard.highRiskSuppliersCount,
      moderateRiskSuppliersCount: dashboard.moderateRiskSuppliersCount,
      lowRiskSuppliersCount: dashboard.lowRiskSuppliersCount,
      worseningSuppliersCount: dashboard.worseningSuppliersCount,
    },
    monthlyTrend: dashboard.monthlyPerformance.slice(-6),
    suppliers: supplierMetrics.map((sm) => ({
      name: sm.supplier.name,
      category: sm.supplier.category,
      evaluatedCount: sm.evaluatedCount,
      overdueCount: sm.overdueCount,
      reliabilityScore: sm.reliabilityScore,
      riskLevel: sm.riskLevel,
      confidence: sm.confidence,
      onTimeRatePct: sm.onTimeRate,
      averageDelayDays: sm.averageDelay,
      medianDelayDays: sm.medianDelay,
      partialDeliveryFrequencyPct: sm.partialDeliveryFrequency,
      currentConsecutiveDelays: sm.currentConsecutiveDelays,
      trendDirection: sm.trend.direction,
      trendDelayDelta: sm.trend.delayDelta,
      signals: sm.riskSignals.map((r) => r.label),
    })),
  };

  const data = await postAiJson<ServerInsightResponse>(
    '/api/ai/insights',
    { scope: 'portfolio', stats: statsPayload },
    'Failed to generate portfolio briefing',
    signal
  );

  return {
    scope: 'portfolio',
    targetId: 'portfolio',
    fingerprint: buildPortfolioFingerprint(dashboard, supplierMetrics, config),
    generatedAt: data.generatedAt ?? new Date().toISOString(),
    model: data.model ?? 'gemini-4-hydrogen',
    executiveSummary: data.executiveSummary ?? '',
    keyFindings: Array.isArray(data.keyFindings) ? data.keyFindings : [],
    riskInterpretation: data.riskInterpretation ?? '',
    recommendations: Array.isArray(data.recommendations) ? data.recommendations : [],
    caveats: data.caveats ?? '',
  };
}

interface ServerDecisionBriefResponse {
  model: string;
  generatedAt: string;
  summary: string;
  keyTakeaways: string[];
  buyerTalkTrack: string;
  caveat: string;
  error?: string;
}

/**
 * Requests an optional Gemini plain-language translation of an already-calculated
 * deterministic procurement recommendation. Never sends personal contact info,
 * user names, email addresses, phone numbers, or raw free-text notes.
 */
export async function requestDecisionBrief(
  decision: ComputedSupplierProcurementDecision,
  signal?: AbortSignal
): Promise<AIDecisionBriefResult> {
  const sanitizedPayload = {
    supplierCode: decision.supplierCode,
    supplierName: decision.supplierName,
    supplierCategory: decision.supplierCategory,
    recommendationCategory: decision.category,
    recommendationLabel: decision.categoryLabel,
    recommendationTitle: decision.title,
    deterministicExplanation: decision.explanation,
    confidence: decision.confidence,
    confidenceRationale: decision.confidenceRationale,
    historicalPosture: decision.transparency.historicalPosture,
    historicalSummary: decision.transparency.historicalSummary,
    currentRiskPosture: decision.transparency.currentRiskPosture,
    currentRiskSummary: decision.transparency.currentRiskSummary,
    metrics: decision.metricsSnapshot,
    positiveEvidence: decision.positiveEvidence.slice(0, 6).map((e) => ({
      label: e.label,
      metricValue: e.metricValue,
      source: e.source,
      poNumber: e.poNumber ?? null,
    })),
    negativeEvidence: decision.negativeEvidence.slice(0, 8).map((e) => ({
      label: e.label,
      metricValue: e.metricValue,
      source: e.source,
      poNumber: e.poNumber ?? null,
    })),
    missingEvidence: decision.missingEvidence.slice(0, 6).map((e) => ({
      label: e.label,
      metricValue: e.metricValue,
    })),
    recommendedNextAction: decision.recommendedNextAction,
  };

  const data = await postAiJson<ServerDecisionBriefResponse>(
    '/api/ai/decision-brief',
    { decision: sanitizedPayload },
    'Failed to generate plain-language brief',
    signal
  );

  return {
    supplierId: decision.supplierId,
    fingerprint: buildDecisionFingerprint(decision),
    generatedAt: data.generatedAt ?? new Date().toISOString(),
    model: data.model ?? 'gemini-4-hydrogen',
    summary: data.summary ?? '',
    keyTakeaways: Array.isArray(data.keyTakeaways) ? data.keyTakeaways : [],
    buyerTalkTrack: data.buyerTalkTrack ?? '',
    caveat: data.caveat ?? '',
  };
}
