import { useMemo, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type {
  AIInsightResult,
  CommitmentRadarSummary,
  ComputedCommitment,
  ComputedSupplierMetrics,
  DashboardMetrics,
  PortfolioProcurementDecisionSummary,
  PortfolioPromiseIntegritySummary,
  PromiseIntegrityConfig,
  ScoringConfig,
} from '../../types/domain';
import { buildPortfolioFingerprint } from '../../engine/intelligence';
import { formatPercent, formatSignedDays } from '../../utils/date';
import { AIInsightPanel } from '../ai/AIInsightPanel';
import { CommitmentRiskRadarSection } from '../radar/CommitmentRiskRadarSection';
import { ProcurementDecisionCard } from '../decisions/ProcurementDecisionCard';
import { SupplierDecisionComparison } from '../decisions/SupplierDecisionComparison';
import { EmptyState } from '../ui/EmptyState';
import {
  ConfidenceLabel,
  getScoreTextClass,
  IntegrityTierLabel,
  PriorityLabel,
  RiskLabel,
  TrendLabel,
} from '../ui/StatusText';

interface RiskAnalysisPageProps {
  dashboard: DashboardMetrics;
  radarSummary: CommitmentRadarSummary;
  promiseIntegrity: PortfolioPromiseIntegritySummary;
  promiseIntegrityConfig: PromiseIntegrityConfig;
  decisionSummary: PortfolioProcurementDecisionSummary;
  supplierMetrics: ComputedSupplierMetrics[];
  scoringConfig: ScoringConfig;
  portfolioInsight: AIInsightResult | undefined;
  insightLoading: boolean;
  insightError: string | null;
  onGeneratePortfolioInsight: () => void;
  onOpenSupplier: (supplierId: string) => void;
  onAddSupplier: () => void;
  onRecordDelivery: (commitment: ComputedCommitment) => void;
  onReviseDate: (commitment: ComputedCommitment) => void;
  onViewCommitment: (commitment: ComputedCommitment) => void;
  onInspectCommitmentId: (commitmentId: string) => void;
}

export function RiskAnalysisPage({
  dashboard,
  radarSummary,
  promiseIntegrity,
  promiseIntegrityConfig,
  decisionSummary,
  supplierMetrics,
  scoringConfig,
  portfolioInsight,
  insightLoading,
  insightError,
  onGeneratePortfolioInsight,
  onOpenSupplier,
  onAddSupplier,
  onRecordDelivery,
  onReviseDate,
  onViewCommitment,
  onInspectCommitmentId,
}: RiskAnalysisPageProps) {
  const [focusedDecisionSupplierId, setFocusedDecisionSupplierId] = useState<string | null>(
    () => decisionSummary.bySupplier[0]?.supplierId ?? null
  );
  const decisionFocusRef = useRef<HTMLDivElement | null>(null);

  const handleJumpToSupplierDecision = (supplierId: string) => {
    setFocusedDecisionSupplierId(supplierId);
    window.requestAnimationFrame(() => {
      decisionFocusRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const focusedDecision =
    (focusedDecisionSupplierId
      ? decisionSummary.bySupplierId[focusedDecisionSupplierId]
      : null) ?? decisionSummary.bySupplier[0] ?? null;
  const fingerprint = useMemo(
    () => buildPortfolioFingerprint(dashboard, supplierMetrics, scoringConfig),
    [dashboard, supplierMetrics, scoringConfig]
  );

  const highAndModerate = useMemo(
    () =>
      supplierMetrics
        .filter((s) => s.riskLevel === 'High Risk' || s.riskLevel === 'Moderate Risk')
        .sort((a, b) => (a.reliabilityScore ?? 100) - (b.reliabilityScore ?? 100)),
    [supplierMetrics]
  );

  const repeatedDelaySuppliers = useMemo(
    () =>
      supplierMetrics.filter(
        (s) => s.currentConsecutiveDelays >= 2 || s.maxConsecutiveDelays >= 3
      ),
    [supplierMetrics]
  );

  const trendCandidates = useMemo(
    () =>
      supplierMetrics
        .filter((s) => s.trend.direction !== 'insufficient')
        .sort((a, b) => (b.trend.delayDelta ?? 0) - (a.trend.delayDelta ?? 0)),
    [supplierMetrics]
  );

  const insufficientSuppliers = useMemo(
    () => supplierMetrics.filter((s) => !s.hasSufficientData),
    [supplierMetrics]
  );

  const reliabilityBySupplier = useMemo(
    () => new Map(supplierMetrics.map((sm) => [sm.supplier.id, sm])),
    [supplierMetrics]
  );

  const sortedIntegrity = useMemo(
    () =>
      [...promiseIntegrity.bySupplier].sort(
        (a, b) => (a.integrityScore ?? 999) - (b.integrityScore ?? 999)
      ),
    [promiseIntegrity.bySupplier]
  );

  if (supplierMetrics.length === 0) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Risk Analysis</h1>
          <p className="text-sm text-slate-500 mt-1">
            Identify repeated delays, worsening delivery trends, and suppliers needing additional history.
          </p>
        </div>
        <EmptyState
          title="No suppliers available to evaluate"
          description="Add supplier profiles and record completed deliveries to surface delay patterns, worsening trends, and confidence-graded risk assessments."
          actionLabel="Add supplier"
          onAction={onAddSupplier}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Risk Analysis</h1>
        <p className="text-sm text-slate-500 mt-1">
          Evidence-based risk classifications derived from historical delivery patterns. Assessments
          indicate elevated probability of delay—never guaranteed future outcomes.
        </p>
      </div>

      {/* Risk Summary Strip */}
      <section className="bg-white border border-slate-200 rounded-md grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 divide-slate-200">
        <div className="px-5 py-4 border-r border-slate-200">
          <p className="text-xs text-slate-500">High-risk suppliers</p>
          <p
            className={`text-2xl font-mono font-semibold tabular-nums mt-1 ${
              dashboard.highRiskSuppliersCount > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {dashboard.highRiskSuppliersCount}
          </p>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            Score &lt; {scoringConfig.highRiskThreshold}
          </p>
        </div>

        <div className="px-5 py-4 md:border-r border-slate-200">
          <p className="text-xs text-slate-500">Moderate-risk suppliers</p>
          <p className="text-2xl font-mono font-semibold text-amber-700 tabular-nums mt-1">
            {dashboard.moderateRiskSuppliersCount}
          </p>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            Score {scoringConfig.highRiskThreshold}–{scoringConfig.moderateRiskThreshold - 1}
          </p>
        </div>

        <div className="px-5 py-4 border-r border-slate-200">
          <p className="text-xs text-slate-500">Worsening trends</p>
          <p
            className={`text-2xl font-mono font-semibold tabular-nums mt-1 ${
              dashboard.worseningSuppliersCount > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {dashboard.worseningSuppliersCount}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">Recent vs. earlier half</p>
        </div>

        <div className="px-5 py-4 md:border-r border-slate-200">
          <p className="text-xs text-slate-500">Repeated delay streaks</p>
          <p className="text-2xl font-mono font-semibold text-slate-900 tabular-nums mt-1">
            {repeatedDelaySuppliers.length}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">2+ active or 3+ past late</p>
        </div>

        <div className="px-5 py-4 col-span-2 md:col-span-1">
          <p className="text-xs text-slate-500">Insufficient data</p>
          <p className="text-2xl font-mono font-semibold text-slate-600 tabular-nums mt-1">
            {insufficientSuppliers.length}
          </p>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            &lt; {scoringConfig.minSampleSize} completed orders
          </p>
        </div>
      </section>

      {/* Feature 1: Commitment Risk Radar (linked directly to Feature 3 Procurement Decisions) */}
      <CommitmentRiskRadarSection
        summary={radarSummary}
        supplierDecisions={decisionSummary.bySupplierId}
        onViewSupplierDecision={handleJumpToSupplierDecision}
        onOpenSupplier={onOpenSupplier}
        onRecordDelivery={onRecordDelivery}
        onReviseDate={onReviseDate}
        onViewCommitment={onViewCommitment}
      />

      {/* Feature 3: Focused Procurement Decision linked from Risk Radar + Side-by-Side Comparison */}
      {focusedDecision && (
        <div ref={decisionFocusRef} className="space-y-3 scroll-mt-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Procurement Decision Intelligence
              </h2>
              <p className="text-xs text-slate-500">
                Select any supplier — or click &ldquo;View recommendation&rdquo; on a Risk Radar
                row above — to inspect how Reliability, Promise Integrity, and active risks combine.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label htmlFor="focused-decision-supplier" className="text-xs text-slate-500">
                Supplier
              </label>
              <select
                id="focused-decision-supplier"
                value={focusedDecision.supplierId}
                onChange={(e) => setFocusedDecisionSupplierId(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white text-slate-800"
              >
                {decisionSummary.bySupplier.map((d) => (
                  <option key={d.supplierId} value={d.supplierId}>
                    {d.supplierName} — {d.categoryLabel}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <ProcurementDecisionCard
            key={focusedDecision.supplierId}
            decision={focusedDecision}
            scoringConfig={scoringConfig}
            promiseIntegrityConfig={promiseIntegrityConfig}
            heading="Procurement Recommendation"
            showSupplierLink
            onOpenSupplier={onOpenSupplier}
            onInspectCommitmentId={onInspectCommitmentId}
          />
        </div>
      )}

      <SupplierDecisionComparison
        summary={decisionSummary}
        scoringConfig={scoringConfig}
        promiseIntegrityConfig={promiseIntegrityConfig}
        onOpenSupplier={onOpenSupplier}
      />

      {/* Portfolio AI Briefing */}
      <AIInsightPanel
        title="Portfolio Risk Briefing (Gemini)"
        subtitle="Synthesizes calculated metrics across all active suppliers without modifying scores or fabricating records"
        insight={portfolioInsight}
        currentFingerprint={fingerprint}
        loading={insightLoading}
        error={insightError}
        disabled={dashboard.evaluatedCommitments === 0}
        disabledReason="Record at least one completed delivery before generating a portfolio briefing."
        onGenerate={onGeneratePortfolioInsight}
      />

      {/* Prioritized Risk Assessments */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-sm font-bold text-slate-900">
            Elevated-risk supplier assessments ({highAndModerate.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Suppliers scoring below {scoringConfig.moderateRiskThreshold}/100 with supporting
            evidence, confidence tier, and suggested actions
          </p>
        </div>

        {highAndModerate.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-600">
            All evaluated suppliers currently score at or above{' '}
            {scoringConfig.moderateRiskThreshold}/100 (Low Risk).
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {highAndModerate.map((sm) => (
              <article key={sm.supplier.id} className="p-6 space-y-4">
                <div className="flex flex-col md:flex-row md:items-baseline justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                      <button
                        type="button"
                        onClick={() => onOpenSupplier(sm.supplier.id)}
                        className="text-base font-bold text-slate-900 hover:text-[#2563EB] transition-colors"
                      >
                        {sm.supplier.name}
                      </button>
                      <RiskLabel level={sm.riskLevel} />
                      <span className="text-xs text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <TrendLabel direction={sm.trend.direction} />
                    </div>
                    <p className="text-xs text-slate-500 mt-1 tabular-nums">
                      {sm.supplier.category}
                      {' · '}
                      <ConfidenceLabel level={sm.confidence} /> (n = {sm.evaluatedCount} completed)
                      {' · '}
                      On-time {formatPercent(sm.onTimeRate, 1)}
                      {' · '}
                      Avg delay {formatSignedDays(sm.averageDelay, 1)} (med{' '}
                      {formatSignedDays(sm.medianDelay, 1)})
                      {' · '}
                      Partial {formatPercent(sm.partialDeliveryFrequency, 0)}
                    </p>
                  </div>

                  <div className="flex items-baseline gap-4 shrink-0">
                    <div className="text-right">
                      <span
                        className={`text-xl font-mono font-bold tabular-nums ${getScoreTextClass(
                          sm.reliabilityScore,
                          scoringConfig.highRiskThreshold,
                          scoringConfig.moderateRiskThreshold
                        )}`}
                      >
                        {sm.reliabilityScore?.toFixed(1)}
                      </span>
                      <span className="text-xs font-mono text-slate-400"> / 100</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenSupplier(sm.supplier.id)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap"
                    >
                      Inspect
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-3 border-t border-slate-100">
                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-2">
                      Observed evidence & signals
                    </p>
                    <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed">
                      {sm.riskSignals.map((sig) => (
                        <li key={sig.id}>
                          <span
                            className={`font-semibold ${
                              sig.severity === 'high'
                                ? 'text-red-700'
                                : sig.severity === 'moderate'
                                  ? 'text-amber-700'
                                  : 'text-slate-800'
                            }`}
                          >
                            {sig.label}:
                          </span>{' '}
                          {sig.evidence}
                        </li>
                      ))}
                    </ul>
                    <p className="text-[11px] text-slate-500 mt-2.5">{sm.confidenceRationale}</p>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-2">
                      Suggested mitigation steps
                    </p>
                    <ul className="space-y-2 text-xs">
                      {sm.recommendations.slice(0, 3).map((rec, i) => (
                        <li key={i} className="leading-relaxed">
                          <span className="inline-block mr-2">
                            <PriorityLabel priority={rec.priority} />
                          </span>
                          <span className="font-medium text-slate-900">{rec.action}</span>
                          <p className="text-slate-500 mt-0.5">{rec.rationale}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Delivery Trend Comparison Table */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-sm font-bold text-slate-900">Delivery trajectory comparison</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Splits each supplier&apos;s chronological completed deliveries into an earlier half and
            a recent half (minimum 4 completed orders)
          </p>
        </div>

        {trendCandidates.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-slate-500">
            No supplier has reached 4 completed deliveries yet for split-window trend analysis.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-600">
                  <th className="py-2.5 pl-6 pr-3">Supplier</th>
                  <th className="py-2.5 px-3 text-right">Sample</th>
                  <th className="py-2.5 px-3 text-right">Earlier avg delay</th>
                  <th className="py-2.5 px-3 text-right">Recent avg delay</th>
                  <th className="py-2.5 px-3 text-right">Shift (Δ)</th>
                  <th className="py-2.5 px-3 text-right">OTD shift</th>
                  <th className="py-2.5 px-3 text-right">Active streak</th>
                  <th className="py-2.5 pl-3 pr-6">Direction</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {trendCandidates.map((sm) => (
                  <tr key={sm.supplier.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 pl-6 pr-3 font-medium text-slate-900 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenSupplier(sm.supplier.id)}
                        className="hover:text-[#2563EB] transition-colors"
                      >
                        {sm.supplier.name}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-600 whitespace-nowrap">
                      {sm.trend.earlierCount} vs {sm.trend.recentCount}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                      {formatSignedDays(sm.trend.earlierAvgDelay, 1)}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-900 font-medium whitespace-nowrap">
                      {formatSignedDays(sm.trend.recentAvgDelay, 1)}
                    </td>
                    <td
                      className={`py-2.5 px-3 font-mono tabular-nums font-semibold text-right whitespace-nowrap ${
                        (sm.trend.delayDelta ?? 0) >= 2
                          ? 'text-red-700'
                          : (sm.trend.delayDelta ?? 0) <= -2
                            ? 'text-emerald-700'
                            : 'text-slate-600'
                      }`}
                    >
                      {formatSignedDays(sm.trend.delayDelta, 1)}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-600 whitespace-nowrap">
                      {sm.trend.earlierOnTimeRate}% → {sm.trend.recentOnTimeRate}%
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                      {sm.currentConsecutiveDelays > 0
                        ? `${sm.currentConsecutiveDelays} late`
                        : '0'}
                    </td>
                    <td className="py-2.5 pl-3 pr-6 whitespace-nowrap">
                      <TrendLabel direction={sm.trend.direction} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Feature 2: Separate Promise Integrity Comparison Table */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Promise Integrity &amp; schedule revision comparison
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Separate Promise Integrity Score compared alongside Supplier Reliability Score (UTC
              calendar days · min {promiseIntegrityConfig.minSampleSize} completed orders)
            </p>
          </div>
          <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
            {promiseIntegrity.totalRevisions} revisions · +{promiseIntegrity.totalDaysExtended}d
            extended · {promiseIntegrity.revisedDatesMissedCount} revised missed
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-600">
                <th className="py-2.5 pl-6 pr-3">Supplier</th>
                <th className="py-2.5 px-3 text-right">Reliability</th>
                <th className="py-2.5 px-3 text-right">Integrity</th>
                <th className="py-2.5 px-3 text-right">Orig adherence</th>
                <th className="py-2.5 px-3 text-right">Rev adherence</th>
                <th className="py-2.5 px-3 text-right">Rev freq</th>
                <th className="py-2.5 px-3 text-right">Revs / Ext.</th>
                <th className="py-2.5 px-3 text-right">60d revs</th>
                <th className="py-2.5 px-3 text-right">Rev missed</th>
                <th className="py-2.5 pl-3 pr-6">Integrity tier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedIntegrity.map((si) => {
                const rel = reliabilityBySupplier.get(si.supplierId);
                return (
                  <tr key={si.supplierId} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 pl-6 pr-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenSupplier(si.supplierId)}
                        className="font-medium text-slate-900 hover:text-[#2563EB] transition-colors"
                      >
                        {si.supplierName}
                      </button>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        n = {si.evaluatedCount} completed · {si.totalCommitments} total
                      </p>
                    </td>
                    <td
                      className={`py-2.5 px-3 font-mono tabular-nums text-right font-semibold whitespace-nowrap ${getScoreTextClass(
                        rel?.reliabilityScore ?? null,
                        scoringConfig.highRiskThreshold,
                        scoringConfig.moderateRiskThreshold
                      )}`}
                    >
                      {rel?.reliabilityScore !== null && rel?.reliabilityScore !== undefined
                        ? rel.reliabilityScore.toFixed(1)
                        : '—'}
                    </td>
                    <td
                      className={`py-2.5 px-3 font-mono tabular-nums text-right font-bold whitespace-nowrap ${getScoreTextClass(
                        si.integrityScore,
                        promiseIntegrityConfig.moderateIntegrityThreshold,
                        promiseIntegrityConfig.highIntegrityThreshold
                      )}`}
                    >
                      {si.integrityScore !== null ? si.integrityScore.toFixed(1) : '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                      {formatPercent(si.originalPromiseAdherenceRate, 1)}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                      {si.evaluatedRevisedCount > 0
                        ? formatPercent(si.revisedPromiseAdherenceRate, 1)
                        : '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                      {formatPercent(si.revisionFrequency, 1)}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                      {si.totalRevisions > 0
                        ? `${si.totalRevisions} (+${si.totalDaysExtended}d)`
                        : '0'}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-600 whitespace-nowrap">
                      {si.recentRevisionCount}
                    </td>
                    <td
                      className={`py-2.5 px-3 font-mono tabular-nums text-right whitespace-nowrap ${
                        si.revisedDatesMissedCount > 0
                          ? 'text-red-700 font-semibold'
                          : 'text-slate-500'
                      }`}
                    >
                      {si.revisedDatesMissedCount}
                    </td>
                    <td className="py-2.5 pl-3 pr-6 whitespace-nowrap">
                      <IntegrityTierLabel tier={si.integrityTier} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Insufficient Data Watchlist */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-sm font-bold text-slate-900">
            Insufficient historical data watchlist ({insufficientSuppliers.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Suppliers below the {scoringConfig.minSampleSize}-order minimum are never assigned a
            misleading risk label
          </p>
        </div>

        {insufficientSuppliers.length === 0 ? (
          <div className="px-6 py-6 text-xs text-slate-500">
            All suppliers currently meet the minimum completed delivery threshold (
            {scoringConfig.minSampleSize} orders).
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {insufficientSuppliers.map((sm) => (
              <div
                key={sm.supplier.id}
                className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div>
                  <button
                    type="button"
                    onClick={() => onOpenSupplier(sm.supplier.id)}
                    className="text-sm font-semibold text-slate-900 hover:text-[#2563EB] transition-colors"
                  >
                    {sm.supplier.name}
                  </button>
                  <p className="text-slate-500 mt-0.5 tabular-nums">
                    {sm.supplier.category} · {sm.evaluatedCount} completed, {sm.activeCount} open ·{' '}
                    {sm.recordsNeededForScore} more completed{' '}
                    {sm.recordsNeededForScore === 1 ? 'delivery' : 'deliveries'} required to score
                  </p>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <div className="w-32">
                    <div className="h-1.5 bg-slate-100 rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-[#2563EB]"
                        style={{
                          width: `${Math.min(
                            100,
                            (sm.evaluatedCount / Math.max(1, scoringConfig.minSampleSize)) * 100
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                  <span className="font-mono tabular-nums text-slate-600">
                    {sm.evaluatedCount}/{scoringConfig.minSampleSize}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
