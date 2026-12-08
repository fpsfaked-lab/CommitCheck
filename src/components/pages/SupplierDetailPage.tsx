import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowLeft, ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import type {
  AIDecisionBriefResult,
  AIInsightResult,
  CommitmentRadarSummary,
  ComputedCommitment,
  ComputedSupplierMetrics,
  ComputedSupplierProcurementDecision,
  ComputedSupplierPromiseIntegrity,
  PromiseIntegrityConfig,
  ScoringConfig,
  Supplier,
} from '../../types/domain';
import { buildSupplierFingerprint } from '../../engine/intelligence';
import {
  formatCompactDate,
  formatCurrency,
  formatPercent,
  formatSignedDays,
} from '../../utils/date';
import { AIInsightPanel } from '../ai/AIInsightPanel';
import { CommitmentRiskRadarSection } from '../radar/CommitmentRiskRadarSection';
import { ProcurementDecisionCard } from '../decisions/ProcurementDecisionCard';
import { PromiseIntegrityCard } from '../promise/PromiseIntegrityCard';
import { PromiseRevisionTimeline } from '../promise/PromiseRevisionTimeline';
import {
  CommitmentStatusLabel,
  ConfidenceLabel,
  getScoreTextClass,
  IntegrityTierLabel,
  PriorityLabel,
  RecommendationLabel,
  RiskLabel,
  TrendLabel,
} from '../ui/StatusText';

interface SupplierDetailPageProps {
  metrics: ComputedSupplierMetrics;
  promiseIntegrity: ComputedSupplierPromiseIntegrity;
  promiseIntegrityConfig: PromiseIntegrityConfig;
  decision: ComputedSupplierProcurementDecision;
  decisionBrief: AIDecisionBriefResult | undefined;
  decisionBriefLoading: boolean;
  decisionBriefError: string | null;
  onGenerateDecisionBrief: () => void;
  radarSummary: CommitmentRadarSummary;
  scoringConfig: ScoringConfig;
  insight: AIInsightResult | undefined;
  insightLoading: boolean;
  insightError: string | null;
  onGenerateInsight: () => void;
  onBack: () => void;
  onEditSupplier: (supplier: Supplier) => void;
  onDeleteSupplier: (supplier: Supplier, commitmentCount: number) => void;
  onAddCommitment: (supplierId: string) => void;
  onRecordDelivery: (commitment: ComputedCommitment) => void;
  onReviseDate: (commitment: ComputedCommitment) => void;
  onEditCommitment: (commitment: ComputedCommitment) => void;
  onViewCommitment: (commitment: ComputedCommitment) => void;
  onDeleteCommitment: (commitment: ComputedCommitment) => void;
}

export function SupplierDetailPage({
  metrics,
  promiseIntegrity,
  promiseIntegrityConfig,
  decision,
  decisionBrief,
  decisionBriefLoading,
  decisionBriefError,
  onGenerateDecisionBrief,
  radarSummary,
  scoringConfig,
  insight,
  insightLoading,
  insightError,
  onGenerateInsight,
  onBack,
  onEditSupplier,
  onDeleteSupplier,
  onAddCommitment,
  onRecordDelivery,
  onReviseDate,
  onEditCommitment,
  onViewCommitment,
  onDeleteCommitment,
}: SupplierDetailPageProps) {
  const { supplier, scoreBreakdown } = metrics;
  const fingerprint = buildSupplierFingerprint(metrics, scoringConfig);
  const revisedHistory = promiseIntegrity.commitments.filter((c) => c.wasRevised);
  const [expandedTimelineId, setExpandedTimelineId] = useState<string | null>(
    revisedHistory[0]?.commitmentId ?? null
  );

  const varianceSeries = metrics.evaluatedHistory.map((item) => ({
    po: item.commitment.poNumber.replace(/^PO-\d{4}-/, '#'),
    fullPo: item.commitment.poNumber,
    date: formatCompactDate(item.commitment.actualDeliveryDate),
    delay: item.effectiveDelayDays ?? 0,
    isLate: item.isLate,
    item: item.commitment.itemDescription,
  }));

  const weightSum =
    scoringConfig.onTimeWeight +
    scoringConfig.delaySeverityWeight +
    scoringConfig.partialDeliveryWeight;
  const normOtd = weightSum > 0 ? Math.round((scoringConfig.onTimeWeight / weightSum) * 100) : 60;
  const normDelay =
    weightSum > 0 ? Math.round((scoringConfig.delaySeverityWeight / weightSum) * 100) : 25;
  const normPartial =
    weightSum > 0 ? Math.round((scoringConfig.partialDeliveryWeight / weightSum) * 100) : 15;

  return (
    <div className="space-y-6">
      {/* Back + Header */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Back to Suppliers
          </button>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">{supplier.name}</h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-1">
            <span className="font-mono text-slate-700">{supplier.code}</span>
            <span aria-hidden="true">·</span>
            <span>{supplier.category}</span>
            {supplier.location && (
              <>
                <span aria-hidden="true">·</span>
                <span>{supplier.location}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Target lead {supplier.targetLeadTimeDays}d</span>
            <span aria-hidden="true">·</span>
            <RiskLabel level={metrics.riskLevel} />
            <span aria-hidden="true">·</span>
            <IntegrityTierLabel tier={promiseIntegrity.integrityTier} />
            <span aria-hidden="true">·</span>
            <RecommendationLabel category={decision.category} />
            <span aria-hidden="true">·</span>
            <ConfidenceLabel level={decision.confidence} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onEditSupplier(supplier)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
            Edit profile
          </button>
          <button
            type="button"
            onClick={() => onDeleteSupplier(supplier, metrics.totalCommitments)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white border border-slate-300 rounded hover:bg-red-50 transition-colors whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Delete
          </button>
          <button
            type="button"
            onClick={() => onAddCommitment(supplier.id)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            New commitment
          </button>
        </div>
      </div>

      {/* 6-Metric KPI Strip */}
      <section className="bg-white border border-slate-200 rounded-md grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-y md:divide-y-0 divide-slate-200">
        <div className="px-5 py-4 border-r border-slate-200">
          <p className="text-xs text-slate-500">Reliability score</p>
          <p
            className={`text-2xl font-mono font-bold tabular-nums mt-1.5 ${getScoreTextClass(
              metrics.reliabilityScore,
              scoringConfig.highRiskThreshold,
              scoringConfig.moderateRiskThreshold
            )}`}
          >
            {metrics.reliabilityScore !== null ? metrics.reliabilityScore.toFixed(1) : '—'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {metrics.hasSufficientData
              ? 'out of 100'
              : `Need ${metrics.recordsNeededForScore} more completed`}
          </p>
        </div>

        <div className="px-5 py-4 md:border-r border-slate-200">
          <p className="text-xs text-slate-500">On-time rate</p>
          <p className="text-2xl font-mono font-semibold text-slate-900 tabular-nums mt-1.5">
            {formatPercent(metrics.onTimeRate, 1)}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {metrics.onTimeCount} of {metrics.evaluatedCount} completed
          </p>
        </div>

        <div className="px-5 py-4 border-r md:border-r-0 xl:border-r border-slate-200">
          <p className="text-xs text-slate-500">Avg / median delay</p>
          <p className="text-2xl font-mono font-semibold text-slate-900 tabular-nums mt-1.5">
            {formatSignedDays(metrics.averageDelay, 1)}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            Median {formatSignedDays(metrics.medianDelay, 1)}
          </p>
        </div>

        <div className="px-5 py-4 md:border-t xl:border-t-0 md:border-r border-slate-200">
          <p className="text-xs text-slate-500">Delivery variance</p>
          <p className="text-2xl font-mono font-semibold text-slate-900 tabular-nums mt-1.5">
            {metrics.delayStdDev !== null ? `±${metrics.delayStdDev.toFixed(1)}d` : '—'}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {metrics.minDelay !== null
              ? `Range ${formatSignedDays(metrics.minDelay)} to ${formatSignedDays(metrics.maxDelay)}`
              : 'No history'}
          </p>
        </div>

        <div className="px-5 py-4 border-r md:border-t xl:border-t-0 border-slate-200">
          <p className="text-xs text-slate-500">Partial frequency</p>
          <p className="text-2xl font-mono font-semibold text-slate-900 tabular-nums mt-1.5">
            {formatPercent(metrics.partialDeliveryFrequency, 0)}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            Avg fill {formatPercent(metrics.averageFillRate, 1)}
          </p>
        </div>

        <div className="px-5 py-4 md:border-t xl:border-t-0 border-slate-200">
          <p className="text-xs text-slate-500">Consecutive delays</p>
          <p
            className={`text-2xl font-mono font-semibold tabular-nums mt-1.5 ${
              metrics.currentConsecutiveDelays >= 3
                ? 'text-red-700'
                : metrics.currentConsecutiveDelays >= 2
                  ? 'text-amber-700'
                  : 'text-slate-900'
            }`}
          >
            {metrics.currentConsecutiveDelays}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            Longest streak: {metrics.maxConsecutiveDelays}
          </p>
        </div>
      </section>

      {/* Feature 3: Dedicated Procurement Recommendation */}
      <ProcurementDecisionCard
        decision={decision}
        scoringConfig={scoringConfig}
        promiseIntegrityConfig={promiseIntegrityConfig}
        heading="Procurement Recommendation"
        onInspectCommitmentId={(commitmentId) => {
          const matched = metrics.commitments.find((m) => m.commitment.id === commitmentId);
          if (matched) onViewCommitment(matched);
        }}
        aiBrief={decisionBrief}
        aiBriefLoading={decisionBriefLoading}
        aiBriefError={decisionBriefError}
        onGenerateAiBrief={onGenerateDecisionBrief}
      />

      {/* Score Breakdown + Variance Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Transparent Reliability Score Explanation */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-md flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200 flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Score methodology & breakdown</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Weights: {normOtd}% OTD · {normDelay}% delay severity · {normPartial}% partial
              </p>
            </div>
            <TrendLabel direction={metrics.trend.direction} />
          </div>

          <div className="p-6 flex-1 space-y-5">
            {!metrics.hasSufficientData || !scoreBreakdown ? (
              <div className="space-y-3">
                <p className="text-sm font-semibold text-slate-900">
                  Insufficient historical data ({metrics.evaluatedCount} /{' '}
                  {scoringConfig.minSampleSize} orders)
                </p>
                <p className="text-xs text-slate-600 leading-relaxed">
                  CommitCheck intentionally withholds reliability scores and risk labels when fewer
                  than {scoringConfig.minSampleSize} completed deliveries exist so a single early
                  or late trial shipment never distorts procurement decisions.
                </p>
                <div className="pt-2">
                  <div className="flex justify-between text-xs text-slate-500 mb-1 tabular-nums">
                    <span>Data qualification progress</span>
                    <span className="font-mono">
                      {metrics.evaluatedCount} of {scoringConfig.minSampleSize}
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-xs overflow-hidden">
                    <div
                      className="h-full bg-[#2563EB]"
                      style={{
                        width: `${Math.min(
                          100,
                          (metrics.evaluatedCount / Math.max(1, scoringConfig.minSampleSize)) * 100
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <div className="flex items-baseline justify-between text-xs mb-1 tabular-nums">
                    <span className="font-medium text-slate-700">
                      On-time delivery ({normOtd}%)
                    </span>
                    <span className="font-mono text-slate-900 font-semibold">
                      {scoreBreakdown.onTimeWeightedPoints.toFixed(1)} / {normOtd} pts
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-xs overflow-hidden">
                    <div
                      className="h-full bg-[#2563EB]"
                      style={{ width: `${scoreBreakdown.onTimeComponentScore}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    {metrics.onTimeCount} of {metrics.evaluatedCount} orders within{' '}
                    {scoringConfig.graceWindowDays}d grace ({scoreBreakdown.onTimeComponentScore}%)
                  </p>
                </div>

                <div>
                  <div className="flex items-baseline justify-between text-xs mb-1 tabular-nums">
                    <span className="font-medium text-slate-700">
                      Delay severity ({normDelay}%)
                    </span>
                    <span className="font-mono text-slate-900 font-semibold">
                      {scoreBreakdown.delaySeverityWeightedPoints.toFixed(1)} / {normDelay} pts
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-xs overflow-hidden">
                    <div
                      className="h-full bg-slate-700"
                      style={{ width: `${scoreBreakdown.delaySeverityComponentScore}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    Avg excess delay {metrics.averagePositiveDelay?.toFixed(1)}d vs.{' '}
                    {scoringConfig.maxDelayCapDays}d cap (component{' '}
                    {scoreBreakdown.delaySeverityComponentScore}%)
                  </p>
                </div>

                <div>
                  <div className="flex items-baseline justify-between text-xs mb-1 tabular-nums">
                    <span className="font-medium text-slate-700">
                      Partial delivery performance ({normPartial}%)
                    </span>
                    <span className="font-mono text-slate-900 font-semibold">
                      {scoreBreakdown.partialWeightedPoints.toFixed(1)} / {normPartial} pts
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-xs overflow-hidden">
                    <div
                      className="h-full bg-emerald-700"
                      style={{ width: `${scoreBreakdown.partialComponentScore}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    {metrics.partialAffectedCount} order
                    {metrics.partialAffectedCount === 1 ? '' : 's'} had partial/short receipts (
                    {metrics.partialDeliveryFrequency}% frequency)
                  </p>
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-slate-100 space-y-1.5">
              <p className="text-xs font-semibold text-slate-700">Deterministic explanation</p>
              <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed list-disc pl-4">
                {metrics.explanations.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <p className="text-[11px] text-slate-500 pt-1">{metrics.confidenceRationale}</p>
            </div>
          </div>
        </section>

        {/* Delivery Variance Timeline */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-md flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">
              Delivery variance history (chronological)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Days relative to{' '}
              {scoringConfig.varianceBaseline === 'original'
                ? 'original promised date'
                : 'latest revised date'}{' '}
              (negative = early, positive = late)
            </p>
          </div>
          <div className="p-6 flex-1 min-h-[280px]">
            {varianceSeries.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500 py-10">
                No completed deliveries logged yet for this supplier.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart
                  data={varianceSeries}
                  margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
                >
                  <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="po"
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v) => `${v > 0 ? '+' : ''}${v}d`}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <ReferenceLine y={0} stroke="#334155" strokeWidth={1} />
                  {scoringConfig.graceWindowDays > 0 && (
                    <ReferenceLine
                      y={scoringConfig.graceWindowDays}
                      stroke="#D97706"
                      strokeDasharray="3 3"
                    />
                  )}
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #CBD5E1',
                      borderRadius: '4px',
                      fontSize: '12px',
                    }}
                    formatter={(val) => [formatSignedDays(Number(val)), 'Variance']}
                    labelFormatter={(_label, payload) => {
                      const row = payload?.[0]?.payload as (typeof varianceSeries)[number] | undefined;
                      return row ? `${row.fullPo} · ${row.date} · ${row.item}` : '';
                    }}
                  />
                  <Bar dataKey="delay" barSize={28} radius={[2, 2, 0, 0]}>
                    {varianceSeries.map((pt, i) => (
                      <Cell
                        key={i}
                        fill={
                          pt.delay <= scoringConfig.graceWindowDays
                            ? '#15803D'
                            : pt.delay >= 7
                              ? '#B91C1C'
                              : '#D97706'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
            <p className="text-xs text-slate-500 mt-3">{metrics.trend.summary}</p>
          </div>
        </section>
      </div>

      {/* Feature 2: Separate Promise Integrity Score & Revision Timelines */}
      <PromiseIntegrityCard
        integrity={promiseIntegrity}
        config={promiseIntegrityConfig}
      />

      {revisedHistory.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-baseline justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Auditable schedule revision timelines ({revisedHistory.length}{' '}
                {revisedHistory.length === 1 ? 'PO' : 'POs'} · {promiseIntegrity.totalRevisions}{' '}
                {promiseIntegrity.totalRevisions === 1 ? 'revision' : 'revisions'})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Expand any commitment to inspect its locked original promise, every date revision,
                stated reason, and final variance
              </p>
            </div>
            <span className="font-mono text-xs text-amber-700 font-semibold tabular-nums whitespace-nowrap">
              +{promiseIntegrity.totalDaysExtended}d total extended
            </span>
          </div>
          <div className="divide-y divide-slate-200">
            {revisedHistory.map((item) => {
              const isOpen = expandedTimelineId === item.commitmentId;
              const matchedComputed = metrics.commitments.find(
                (m) => m.commitment.id === item.commitmentId
              );
              return (
                <div key={item.commitmentId}>
                  <div className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedTimelineId(isOpen ? null : item.commitmentId)
                      }
                      aria-expanded={isOpen}
                      className="flex items-center gap-2 text-left min-w-0 flex-1"
                    >
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                      )}
                      <span className="font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {item.poNumber}
                      </span>
                      <span className="text-slate-600 truncate">{item.itemDescription}</span>
                    </button>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums pl-6 sm:pl-0 shrink-0">
                      <span className="text-slate-500">
                        Orig {formatCompactDate(item.originalPromisedDate)} →{' '}
                        {formatCompactDate(item.finalRevisedDate)}
                      </span>
                      <span className="text-amber-700 font-semibold">
                        {item.totalRevisions} rev{item.totalRevisions === 1 ? '' : 's'} (+
                        {item.totalDaysExtended}d)
                      </span>
                      {item.finalRevisedPromiseVariance !== null && (
                        <span
                          className={
                            item.revisedDateMissed
                              ? 'text-red-700 font-semibold'
                              : 'text-emerald-700 font-semibold'
                          }
                        >
                          {formatSignedDays(item.finalRevisedPromiseVariance)} vs rev
                        </span>
                      )}
                      {matchedComputed && (
                        <button
                          type="button"
                          onClick={() => onViewCommitment(matchedComputed)}
                          className="font-sans font-medium text-[#2563EB] hover:text-[#1D4ED8]"
                        >
                          Detail
                        </button>
                      )}
                    </div>
                  </div>
                  {isOpen && (
                    <div className="px-6 pb-5 pt-3 pl-12 bg-slate-50/50 border-t border-slate-100">
                      <PromiseRevisionTimeline integrity={item} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Gemini AI Insight Panel */}
      <AIInsightPanel
        title="AI Reliability Interpretation (Gemini)"
        subtitle={`Translates ${supplier.name}'s calculated delivery metrics into concise operational guidance`}
        insight={insight}
        currentFingerprint={fingerprint}
        loading={insightLoading}
        error={insightError}
        disabled={metrics.totalCommitments === 0}
        disabledReason="Add at least one commitment before generating an AI assessment."
        onGenerate={onGenerateInsight}
      />

      {/* Detected Signals, Rule-Based Recommendations & Contact Details */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-md p-6">
          <h2 className="text-sm font-bold text-slate-900">Detected patterns & signals</h2>
          {metrics.riskSignals.length === 0 ? (
            <p className="text-xs text-slate-500 mt-3 leading-relaxed">
              No recurring delay, slippage, or partial-shipment risk signals detected across{' '}
              {metrics.evaluatedCount} completed deliveries.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 mt-3">
              {metrics.riskSignals.map((sig) => (
                <li key={sig.id} className="py-2.5 first:pt-0 last:pb-0">
                  <p
                    className={`text-xs font-semibold ${
                      sig.severity === 'high'
                        ? 'text-red-700'
                        : sig.severity === 'moderate'
                          ? 'text-amber-700'
                          : 'text-slate-700'
                    }`}
                  >
                    {sig.label}
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{sig.evidence}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-6">
          <h2 className="text-sm font-bold text-slate-900">Evidence-based recommendations</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Rule-derived suggestions from historical delivery behaviour (never deterministic guarantees)
          </p>
          <ul className="divide-y divide-slate-100 mt-3">
            {metrics.recommendations.map((rec, i) => (
              <li key={i} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900">{rec.action}</p>
                  <PriorityLabel priority={rec.priority} />
                </div>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{rec.rationale}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="lg:col-span-3 bg-white border border-slate-200 rounded-md p-6 text-xs space-y-2.5">
          <h2 className="text-sm font-bold text-slate-900">Contact & account profile</h2>
          <div>
            <p className="text-slate-500">Primary contact</p>
            <p className="text-slate-900 font-medium mt-0.5">
              {supplier.contactName || 'Not specified'}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Email</p>
            <p className="text-slate-900 font-mono mt-0.5 break-all">
              {supplier.contactEmail || '—'}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Phone</p>
            <p className="text-slate-900 font-mono mt-0.5">{supplier.contactPhone || '—'}</p>
          </div>
          <div>
            <p className="text-slate-500">Cumulative PO value</p>
            <p className="text-slate-900 font-mono font-semibold mt-0.5 tabular-nums">
              {formatCurrency(metrics.totalOrderValueUsd)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Schedule revisions</p>
            <p className="text-slate-900 font-mono mt-0.5 tabular-nums">
              {metrics.revisedCommitmentCount} POs ({metrics.totalRevisionEvents} events)
            </p>
          </div>
          {supplier.notes && (
            <div className="pt-2 border-t border-slate-100">
              <p className="text-slate-500">Notes</p>
              <p className="text-slate-700 mt-0.5 leading-relaxed">{supplier.notes}</p>
            </div>
          )}
        </section>
      </div>

      {/* Supplier-scoped Open Commitment Risk Radar */}
      {radarSummary.totalOpen > 0 && (
        <CommitmentRiskRadarSection
          summary={radarSummary}
          title="Open commitment risk radar"
          subtitle={`Qualitative risk triage for ${supplier.name}'s open commitments using its recorded history and concurrent overdue backlog.`}
          hideSupplierColumn
          onRecordDelivery={onRecordDelivery}
          onReviseDate={onReviseDate}
          onViewCommitment={onViewCommitment}
        />
      )}

      {/* Supplier Commitments Table */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Purchase commitments ({metrics.commitments.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Complete historical and open commitment record for {supplier.name}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onAddCommitment(supplier.id)}
            className="text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap"
          >
            + Add commitment
          </button>
        </div>

        {metrics.commitments.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500">
            No purchase commitments recorded for this supplier yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 pl-6 pr-3">PO number</th>
                  <th className="py-2.5 px-3">Order item</th>
                  <th className="py-2.5 px-3">Promised</th>
                  <th className="py-2.5 px-3">Revised</th>
                  <th className="py-2.5 px-3">Actual</th>
                  <th className="py-2.5 px-3 text-right">Delivered / Qty</th>
                  <th className="py-2.5 px-3 text-right">Variance</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 pl-3 pr-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {metrics.commitments.map((row) => (
                  <tr key={row.commitment.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 pl-6 pr-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onViewCommitment(row)}
                        className="hover:text-[#2563EB] transition-colors"
                      >
                        {row.commitment.poNumber}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 max-w-[220px] truncate">
                      {row.commitment.itemDescription}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatCompactDate(row.commitment.promisedDate)}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {row.commitment.revisedDate ? (
                        <>
                          {formatCompactDate(row.commitment.revisedDate)}
                          {row.commitment.revisions.length > 0 && (
                            <span className="ml-1 text-[10px] text-amber-700 font-semibold">
                              (×{row.commitment.revisions.length})
                            </span>
                          )}
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatCompactDate(row.commitment.actualDeliveryDate)}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                      {row.commitment.deliveredQuantity.toLocaleString()} /{' '}
                      {row.commitment.orderedQuantity.toLocaleString()} {row.commitment.unit}
                    </td>
                    <td
                      className={`py-2.5 px-3 font-mono font-semibold tabular-nums text-right whitespace-nowrap ${
                        row.isOverdue
                          ? 'text-red-700'
                          : row.effectiveDelayDays === null
                            ? 'text-slate-400'
                            : row.isLate
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                      }`}
                    >
                      {row.isOverdue
                        ? `+${row.overdueDays}d open`
                        : formatSignedDays(row.effectiveDelayDays)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <CommitmentStatusLabel
                        status={row.status}
                        isOverduePartial={row.isCurrentlyPartial && row.isOverdue}
                      />
                    </td>
                    <td className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap space-x-2.5">
                      {row.isActive && (
                        <>
                          <button
                            type="button"
                            onClick={() => onRecordDelivery(row)}
                            className="font-semibold text-[#2563EB] hover:text-[#1D4ED8]"
                          >
                            Log delivery
                          </button>
                          <button
                            type="button"
                            onClick={() => onReviseDate(row)}
                            className="text-slate-600 hover:text-slate-900"
                          >
                            Revise
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => onEditCommitment(row)}
                        className="text-slate-500 hover:text-slate-900"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCommitment(row)}
                        className="text-slate-400 hover:text-red-700"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
