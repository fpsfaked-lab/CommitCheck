import { ArrowRight, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import type {
  AIDecisionBriefResult,
  ComputedSupplierProcurementDecision,
  PromiseIntegrityConfig,
  ScoringConfig,
} from '../../types/domain';
import { buildDecisionFingerprint } from '../../engine/procurementDecision';
import { formatTimestamp } from '../../utils/date';
import {
  ConfidenceLabel,
  getRecommendationAccentBorderClass,
  getScoreTextClass,
  IntegrityTierLabel,
  RadarRiskLabel,
  RecommendationLabel,
} from '../ui/StatusText';
import { DecisionActionList } from './DecisionActionList';
import { DecisionEvidencePanel } from './DecisionEvidencePanel';

interface ProcurementDecisionCardProps {
  decision: ComputedSupplierProcurementDecision;
  scoringConfig: ScoringConfig;
  promiseIntegrityConfig: PromiseIntegrityConfig;
  heading?: string;
  showSupplierLink?: boolean;
  defaultEvidenceOpen?: boolean;
  onOpenSupplier?: (supplierId: string) => void;
  onInspectCommitmentId?: (commitmentId: string) => void;
  /** Optional Gemini plain-language translation of the already-calculated decision */
  aiBrief?: AIDecisionBriefResult;
  aiBriefLoading?: boolean;
  aiBriefError?: string | null;
  onGenerateAiBrief?: () => void;
}

const SEVERITY_LABEL: Record<ComputedSupplierProcurementDecision['severity'], string> = {
  critical: 'Critical attention',
  high: 'High caution',
  moderate: 'Moderate caution',
  low: 'Low caution',
  neutral: 'Unrated (evidence needed)',
};

export function ProcurementDecisionCard({
  decision,
  scoringConfig,
  promiseIntegrityConfig,
  heading = 'Procurement Recommendation',
  showSupplierLink = false,
  defaultEvidenceOpen = false,
  onOpenSupplier,
  onInspectCommitmentId,
  aiBrief,
  aiBriefLoading = false,
  aiBriefError = null,
  onGenerateAiBrief,
}: ProcurementDecisionCardProps) {
  const m = decision.metricsSnapshot;
  const currentFingerprint = buildDecisionFingerprint(decision);
  const briefIsStale = Boolean(aiBrief && aiBrief.fingerprint !== currentFingerprint);

  return (
    <section
      aria-label={`${heading} for ${decision.supplierName}`}
      className={`bg-white border border-slate-200 border-l-4 ${getRecommendationAccentBorderClass(
        decision.category
      )} rounded-md overflow-hidden`}
    >
      {/* Card Header */}
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {heading}
            </span>
            {showSupplierLink && (
              <>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                {onOpenSupplier ? (
                  <button
                    type="button"
                    onClick={() => onOpenSupplier(decision.supplierId)}
                    className="text-sm font-bold text-slate-900 hover:text-[#2563EB] transition-colors"
                  >
                    {decision.supplierName}
                  </button>
                ) : (
                  <span className="text-sm font-bold text-slate-900">
                    {decision.supplierName}
                  </span>
                )}
                <span className="text-xs text-slate-500">{decision.supplierCategory}</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 mt-1.5">
            <h2 className="text-base font-bold text-slate-900 leading-snug">
              {decision.title}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-1 tabular-nums">
            <RecommendationLabel category={decision.category} />
            <span aria-hidden="true">·</span>
            <span>{SEVERITY_LABEL[decision.severity]}</span>
            <span aria-hidden="true">·</span>
            <ConfidenceLabel level={decision.confidence} />
            <span>(n = {m.evaluatedCount} completed)</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onGenerateAiBrief && (
            <button
              type="button"
              onClick={onGenerateAiBrief}
              disabled={aiBriefLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {aiBriefLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB]" aria-hidden="true" />
              ) : aiBrief ? (
                <RefreshCw className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
              )}
              {aiBriefLoading
                ? 'Summarizing…'
                : aiBrief
                  ? briefIsStale
                    ? 'Refresh brief'
                    : 'Regenerate brief'
                  : 'Plain-language brief (Gemini)'}
            </button>
          )}
          {showSupplierLink && onOpenSupplier && (
            <button
              type="button"
              onClick={() => onOpenSupplier(decision.supplierId)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap"
            >
              Open profile
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Explanation + Historical vs. Current Risk Distinction */}
      <div className="px-6 py-4 space-y-4">
        <p className="text-sm text-slate-700 leading-relaxed">{decision.explanation}</p>

        {/* 4-Metric Reused Source-of-Truth Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded divide-y lg:divide-y-0 divide-slate-200 text-xs">
          <div className="px-4 py-3 border-r border-slate-200">
            <p className="text-[11px] text-slate-500">Supplier Reliability</p>
            <p
              className={`font-mono text-base font-bold tabular-nums mt-0.5 ${getScoreTextClass(
                m.reliabilityScore,
                scoringConfig.highRiskThreshold,
                scoringConfig.moderateRiskThreshold
              )}`}
            >
              {m.reliabilityScore !== null ? `${m.reliabilityScore.toFixed(1)} / 100` : 'Unavailable'}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">{m.reliabilityRiskLevel}</p>
          </div>

          <div className="px-4 py-3 lg:border-r border-slate-200">
            <p className="text-[11px] text-slate-500">Promise Integrity (separate)</p>
            <p
              className={`font-mono text-base font-bold tabular-nums mt-0.5 ${getScoreTextClass(
                m.promiseIntegrityScore,
                promiseIntegrityConfig.moderateIntegrityThreshold,
                promiseIntegrityConfig.highIntegrityThreshold
              )}`}
            >
              {m.promiseIntegrityScore !== null
                ? `${m.promiseIntegrityScore.toFixed(1)} / 100`
                : 'Unavailable'}
            </p>
            <div className="mt-0.5">
              {m.promiseIntegrityTier ? (
                <IntegrityTierLabel tier={m.promiseIntegrityTier} />
              ) : (
                <span className="text-[11px] text-slate-400">Not supplied</span>
              )}
            </div>
          </div>

          <div className="px-4 py-3 border-r border-slate-200">
            <p className="text-[11px] text-slate-500">Current commitment risk</p>
            <div className="mt-1">
              {m.highestOpenRisk ? (
                <RadarRiskLabel level={m.highestOpenRisk} />
              ) : (
                <span className="text-xs font-semibold text-slate-600">No open POs</span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {m.openCommitmentsCount} open ·{' '}
              <span className={m.overdueCount > 0 ? 'text-red-700 font-semibold' : ''}>
                {m.overdueCount} overdue
              </span>
            </p>
          </div>

          <div className="px-4 py-3">
            <p className="text-[11px] text-slate-500">Schedule revisions</p>
            <p className="font-mono text-base font-semibold text-slate-900 tabular-nums mt-0.5">
              {m.totalRevisions} rev{m.totalRevisions === 1 ? '' : 's'}
              {m.totalDaysExtended > 0 ? ` (+${m.totalDaysExtended}d)` : ''}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {m.revisedDatesMissedCount > 0
                ? `${m.revisedDatesMissedCount} revised date${
                    m.revisedDatesMissedCount === 1 ? '' : 's'
                  } missed`
                : '0 revised dates missed'}
            </p>
          </div>
        </div>

        {/* Distinct Historical Behaviour vs. Active Order Risk */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="bg-slate-50 border border-slate-200/80 rounded px-3.5 py-2.5">
            <p className="font-semibold text-slate-700">Historical track record</p>
            <p className="text-slate-600 mt-0.5 leading-relaxed">
              {decision.transparency.historicalSummary}
            </p>
          </div>
          <div className="bg-slate-50 border border-slate-200/80 rounded px-3.5 py-2.5">
            <p className="font-semibold text-slate-700">Current open commitments</p>
            <p className="text-slate-600 mt-0.5 leading-relaxed">
              {decision.transparency.currentRiskSummary}
            </p>
          </div>
        </div>

        {/* Optional Gemini Plain-Language Brief (deterministic recommendation always stays visible) */}
        {aiBriefError && (
          <div
            role="alert"
            className="border border-amber-200 bg-amber-50/70 rounded px-4 py-2.5 text-xs text-amber-900"
          >
            <span className="font-semibold">Gemini summary unavailable:</span> {aiBriefError}{' '}
            <span className="text-amber-800">
              The deterministic recommendation and traceable evidence above remain authoritative.
            </span>
          </div>
        )}

        {aiBrief && (
          <div className="border border-blue-200 bg-blue-50/40 rounded px-4 py-3.5 space-y-2 text-xs">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                Plain-language brief (Gemini · translated from deterministic evidence)
              </span>
              <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                {briefIsStale ? 'Outdated — refresh recommended · ' : ''}
                {formatTimestamp(aiBrief.generatedAt)}
              </span>
            </div>
            <p className="text-slate-800 leading-relaxed">{aiBrief.summary}</p>
            {aiBrief.keyTakeaways.length > 0 && (
              <ul className="list-disc pl-4 space-y-0.5 text-slate-700">
                {aiBrief.keyTakeaways.map((pt, i) => (
                  <li key={i}>{pt}</li>
                ))}
              </ul>
            )}
            {aiBrief.buyerTalkTrack && (
              <p className="text-slate-700 pt-1 border-t border-blue-100">
                <span className="font-semibold text-slate-900">Supplier discussion note:</span>{' '}
                {aiBrief.buyerTalkTrack}
              </p>
            )}
            {aiBrief.caveat && (
              <p className="text-[11px] text-slate-500">{aiBrief.caveat}</p>
            )}
          </div>
        )}

        {/* Next Actions & Conditions to Change */}
        <div className="pt-2 border-t border-slate-100">
          <DecisionActionList
            actions={decision.actions}
            conditionsToChange={decision.conditionsToChange}
          />
        </div>

        <p className="text-[11px] text-slate-500 leading-relaxed">
          {decision.confidenceRationale} {decision.decisionSupportDisclaimer}
        </p>
      </div>

      {/* Expandable Transparency Section: "Why this recommendation?" */}
      <DecisionEvidencePanel
        decision={decision}
        defaultOpen={defaultEvidenceOpen}
        onInspectCommitmentId={onInspectCommitmentId}
      />
    </section>
  );
}
