import type {
  ComputedSupplierPromiseIntegrity,
  PromiseIntegrityConfig,
} from '../../types/domain';
import { formatPercent, formatSignedDays } from '../../utils/date';
import {
  ConfidenceLabel,
  getScoreTextClass,
  IntegrityTierLabel,
} from '../ui/StatusText';

interface PromiseIntegrityCardProps {
  integrity: ComputedSupplierPromiseIntegrity;
  config: PromiseIntegrityConfig;
}

export function PromiseIntegrityCard({
  integrity,
  config,
}: PromiseIntegrityCardProps) {
  const { scoreBreakdown } = integrity;
  const wSum =
    config.originalAdherenceWeight +
    config.revisionFrequencyWeight +
    config.extensionSeverityWeight +
    config.revisedConsistencyWeight;
  const wOrig = wSum > 0 ? Math.round((config.originalAdherenceWeight / wSum) * 100) : 35;
  const wFreq = wSum > 0 ? Math.round((config.revisionFrequencyWeight / wSum) * 100) : 25;
  const wExt = wSum > 0 ? Math.round((config.extensionSeverityWeight / wSum) * 100) : 20;
  const wCons = wSum > 0 ? Math.round((config.revisedConsistencyWeight / wSum) * 100) : 20;

  return (
    <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            Promise Integrity Score{' '}
            <span className="font-normal text-slate-500">(separate from Reliability Score)</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Measures how faithfully original and revised delivery dates are kept · Weights:{' '}
            {wOrig}% original adherence · {wFreq}% revision frequency · {wExt}% extension severity ·{' '}
            {wCons}% revised consistency
          </p>
        </div>
        <div className="flex items-baseline gap-2.5 shrink-0">
          <IntegrityTierLabel tier={integrity.integrityTier} />
          <span className="text-xs text-slate-300" aria-hidden="true">
            ·
          </span>
          <span
            className={`text-xl font-mono font-bold tabular-nums ${getScoreTextClass(
              integrity.integrityScore,
              config.moderateIntegrityThreshold,
              config.highIntegrityThreshold
            )}`}
          >
            {integrity.integrityScore !== null ? integrity.integrityScore.toFixed(1) : '—'}
          </span>
          <span className="text-xs font-mono text-slate-400">/ 100</span>
        </div>
      </div>

      {/* 6-metric Promise Integrity Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 border-b border-slate-200 divide-y md:divide-y-0 divide-slate-200 text-xs">
        <div className="px-5 py-3.5 border-r border-slate-200">
          <p className="text-slate-500">Original adherence</p>
          <p className="text-lg font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
            {formatPercent(integrity.originalPromiseAdherenceRate, 1)}
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {integrity.originalPromiseMetCount} / {integrity.evaluatedCount} completed
          </p>
        </div>

        <div className="px-5 py-3.5 md:border-r border-slate-200">
          <p className="text-slate-500">Revised adherence</p>
          <p className="text-lg font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
            {integrity.evaluatedRevisedCount > 0
              ? formatPercent(integrity.revisedPromiseAdherenceRate, 1)
              : '—'}
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {integrity.evaluatedRevisedCount > 0
              ? `${integrity.revisedPromiseMetCount} / ${integrity.evaluatedRevisedCount} revised POs`
              : integrity.openRevisedCount > 0
                ? `${integrity.openRevisedCount} open revised`
                : 'No revised POs'}
          </p>
        </div>

        <div className="px-5 py-3.5 border-r md:border-r-0 xl:border-r border-slate-200">
          <p className="text-slate-500">Revision frequency</p>
          <p className="text-lg font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
            {formatPercent(integrity.revisionFrequency, 1)}
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {integrity.revisedCommitmentCount} / {integrity.totalCommitments} POs ({integrity.totalRevisions} revs)
          </p>
        </div>

        <div className="px-5 py-3.5 md:border-t xl:border-t-0 md:border-r border-slate-200">
          <p className="text-slate-500">Total days extended</p>
          <p
            className={`text-lg font-mono font-semibold tabular-nums mt-0.5 ${
              integrity.totalDaysExtended >= 14
                ? 'text-red-700'
                : integrity.totalDaysExtended > 0
                  ? 'text-amber-700'
                  : 'text-slate-900'
            }`}
          >
            {integrity.totalDaysExtended > 0 ? `+${integrity.totalDaysExtended}d` : '0d'}
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {integrity.averageExtensionPerRevision !== null
              ? `Avg +${integrity.averageExtensionPerRevision.toFixed(1)}d / rev`
              : 'No extensions'}
          </p>
        </div>

        <div className="px-5 py-3.5 border-r md:border-t xl:border-t-0 border-slate-200">
          <p className="text-slate-500">Largest single ext.</p>
          <p className="text-lg font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
            {integrity.largestSingleExtension !== null
              ? integrity.largestSingleExtension > 0
                ? `+${integrity.largestSingleExtension}d`
                : '0d'
              : '—'}
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {integrity.recentRevisionCount} rev{integrity.recentRevisionCount === 1 ? '' : 's'} in last 60d
          </p>
        </div>

        <div className="px-5 py-3.5 md:border-t xl:border-t-0 border-slate-200">
          <p className="text-slate-500">Avg orig. slippage</p>
          <p
            className={`text-lg font-mono font-semibold tabular-nums mt-0.5 ${
              integrity.averageOriginalSlippage === null
                ? 'text-slate-400'
                : integrity.averageOriginalSlippage <= 0
                  ? 'text-emerald-700'
                  : integrity.averageOriginalSlippage <= 3
                    ? 'text-amber-700'
                    : 'text-red-700'
            }`}
          >
            {formatSignedDays(integrity.averageOriginalSlippage, 1)}
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {integrity.revisedDatesMissedCount > 0
              ? `${integrity.revisedDatesMissedCount} revised missed`
              : '0 revised missed'}
          </p>
        </div>
      </div>

      <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-3.5">
          {!integrity.hasSufficientData || !scoreBreakdown ? (
            <div className="space-y-2.5">
              <p className="text-sm font-semibold text-slate-900">
                Insufficient historical data ({integrity.evaluatedCount} / {config.minSampleSize}{' '}
                completed orders)
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Promise Integrity Score requires at least {config.minSampleSize} completed
                deliveries so early trial orders do not produce misleading integrity ratings.
              </p>
              <div className="pt-1 max-w-sm">
                <div className="flex justify-between text-xs text-slate-500 mb-1 tabular-nums">
                  <span>Qualification progress</span>
                  <span className="font-mono">
                    {integrity.evaluatedCount} / {config.minSampleSize}
                  </span>
                </div>
                <div className="h-2 bg-slate-100 rounded-xs overflow-hidden">
                  <div
                    className="h-full bg-[#2563EB]"
                    style={{
                      width: `${Math.min(
                        100,
                        (integrity.evaluatedCount / Math.max(1, config.minSampleSize)) * 100
                      )}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-baseline justify-between text-xs mb-1 tabular-nums">
                  <span className="font-medium text-slate-700">
                    Original adherence ({wOrig}%)
                  </span>
                  <span className="font-mono text-slate-900 font-semibold">
                    {scoreBreakdown.originalAdherenceWeightedPoints.toFixed(1)} / {wOrig}
                  </span>
                </div>
                <div className="h-2 bg-slate-100 rounded-xs overflow-hidden">
                  <div
                    className="h-full bg-[#2563EB]"
                    style={{ width: `${scoreBreakdown.originalAdherenceComponentScore}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  {integrity.originalPromiseMetCount}/{integrity.evaluatedCount} met locked original
                  ({scoreBreakdown.originalAdherenceComponentScore}%)
                </p>
              </div>

              <div>
                <div className="flex items-baseline justify-between text-xs mb-1 tabular-nums">
                  <span className="font-medium text-slate-700">
                    Revision frequency ({wFreq}%)
                  </span>
                  <span className="font-mono text-slate-900 font-semibold">
                    {scoreBreakdown.revisionFrequencyWeightedPoints.toFixed(1)} / {wFreq}
                  </span>
                </div>
                <div className="h-2 bg-slate-100 rounded-xs overflow-hidden">
                  <div
                    className="h-full bg-slate-700"
                    style={{ width: `${scoreBreakdown.revisionFrequencyComponentScore}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  100 − {integrity.revisionFrequency?.toFixed(1)}% revised POs (
                  {scoreBreakdown.revisionFrequencyComponentScore}%)
                </p>
              </div>

              <div>
                <div className="flex items-baseline justify-between text-xs mb-1 tabular-nums">
                  <span className="font-medium text-slate-700">
                    Extension severity ({wExt}%)
                  </span>
                  <span className="font-mono text-slate-900 font-semibold">
                    {scoreBreakdown.extensionSeverityWeightedPoints.toFixed(1)} / {wExt}
                  </span>
                </div>
                <div className="h-2 bg-slate-100 rounded-xs overflow-hidden">
                  <div
                    className="h-full bg-amber-600"
                    style={{ width: `${scoreBreakdown.extensionSeverityComponentScore}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  Avg {integrity.averageExtensionPerCommitment?.toFixed(1) ?? '0.0'}d / PO vs.{' '}
                  {config.maxAvgExtensionCapDays}d cap (
                  {scoreBreakdown.extensionSeverityComponentScore}%)
                </p>
              </div>

              <div>
                <div className="flex items-baseline justify-between text-xs mb-1 tabular-nums">
                  <span className="font-medium text-slate-700">
                    Revised consistency ({wCons}%)
                  </span>
                  <span className="font-mono text-slate-900 font-semibold">
                    {scoreBreakdown.revisedConsistencyWeightedPoints.toFixed(1)} / {wCons}
                  </span>
                </div>
                <div className="h-2 bg-slate-100 rounded-xs overflow-hidden">
                  <div
                    className="h-full bg-emerald-700"
                    style={{ width: `${scoreBreakdown.revisedConsistencyComponentScore}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  {scoreBreakdown.revisedConsistencyTestedCount > 0
                    ? `${integrity.revisedPromiseMetCount}/${scoreBreakdown.revisedConsistencyTestedCount} tested revised dates met (${scoreBreakdown.revisedConsistencyComponentScore}%)`
                    : integrity.revisedCommitmentCount === 0
                      ? 'No revisions required (100%)'
                      : 'Open revised dates pending outcome (100%)'}
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 lg:border-l lg:border-slate-100 lg:pl-6 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold text-slate-700">Evidence-based explanation</p>
            <ConfidenceLabel level={integrity.confidence} />
          </div>
          <ul className="space-y-1.5 text-slate-600 leading-relaxed list-disc pl-4">
            {integrity.explanations.map((line, idx) => (
              <li key={idx}>{line}</li>
            ))}
          </ul>
          <p className="text-[11px] text-slate-400 pt-1">
            All slippage and extension metrics use whole UTC calendar days.
          </p>
        </div>
      </div>
    </section>
  );
}
