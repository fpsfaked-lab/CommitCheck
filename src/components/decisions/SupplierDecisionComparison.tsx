import { useMemo, useState } from 'react';
import { ArrowRight, ArrowUpDown, X } from 'lucide-react';
import {
  SUPPLIER_CATEGORIES,
  type ComputedSupplierProcurementDecision,
  type PortfolioProcurementDecisionSummary,
  type ProcurementRecommendationCategory,
  type PromiseIntegrityConfig,
  type ScoringConfig,
} from '../../types/domain';
import { formatPercent, formatSignedDays } from '../../utils/date';
import {
  ConfidenceLabel,
  getScoreTextClass,
  IntegrityTierLabel,
  RadarRiskLabel,
  RECOMMENDATION_LABELS,
  RecommendationLabel,
} from '../ui/StatusText';

type CategoryFilter = 'all' | ProcurementRecommendationCategory;
type CompareSortKey =
  | 'attention_desc'
  | 'reliability_desc'
  | 'reliability_asc'
  | 'integrity_desc'
  | 'integrity_asc'
  | 'name';

interface SupplierDecisionComparisonProps {
  summary: PortfolioProcurementDecisionSummary;
  scoringConfig: ScoringConfig;
  promiseIntegrityConfig: PromiseIntegrityConfig;
  onOpenSupplier: (supplierId: string) => void;
  title?: string;
  subtitle?: string;
}

const MAX_PINNED = 4;

export function SupplierDecisionComparison({
  summary,
  scoringConfig,
  promiseIntegrityConfig,
  onOpenSupplier,
  title = 'Supplier procurement comparison',
  subtitle = 'Compare existing suppliers side-by-side across Reliability, separate Promise Integrity, current Risk Radar exposure, evidence confidence, and recommendation. Select up to 4 rows to compare directly.',
}: SupplierDecisionComparisonProps) {
  const [recFilter, setRecFilter] = useState<CategoryFilter>('all');
  const [industryFilter, setIndustryFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<CompareSortKey>('attention_desc');
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);

  const presentCategories = useMemo(() => {
    const set = new Set(summary.bySupplier.map((d) => d.supplierCategory));
    return SUPPLIER_CATEGORIES.filter((c) => set.has(c));
  }, [summary.bySupplier]);

  const filtered = useMemo(() => {
    const list = summary.bySupplier.filter((d) => {
      if (recFilter !== 'all' && d.category !== recFilter) return false;
      if (industryFilter !== 'all' && d.supplierCategory !== industryFilter) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'attention_desc':
          return b.attentionRank - a.attentionRank;
        case 'reliability_desc':
          return (b.metricsSnapshot.reliabilityScore ?? -1) - (a.metricsSnapshot.reliabilityScore ?? -1);
        case 'reliability_asc':
          return (a.metricsSnapshot.reliabilityScore ?? 999) - (b.metricsSnapshot.reliabilityScore ?? 999);
        case 'integrity_desc':
          return (
            (b.metricsSnapshot.promiseIntegrityScore ?? -1) -
            (a.metricsSnapshot.promiseIntegrityScore ?? -1)
          );
        case 'integrity_asc':
          return (
            (a.metricsSnapshot.promiseIntegrityScore ?? 999) -
            (b.metricsSnapshot.promiseIntegrityScore ?? 999)
          );
        case 'name':
          return a.supplierName.localeCompare(b.supplierName);
      }
    });
  }, [summary.bySupplier, recFilter, industryFilter, sortBy]);

  const pinnedDecisions: ComputedSupplierProcurementDecision[] = useMemo(
    () =>
      pinnedIds
        .map((id) => summary.bySupplierId[id])
        .filter((d): d is ComputedSupplierProcurementDecision => Boolean(d)),
    [pinnedIds, summary.bySupplierId]
  );

  const togglePin = (supplierId: string) => {
    setPinnedIds((prev) => {
      if (prev.includes(supplierId)) {
        return prev.filter((id) => id !== supplierId);
      }
      if (prev.length >= MAX_PINNED) {
        return [...prev.slice(1), supplierId];
      }
      return [...prev, supplierId];
    });
  };

  const filterTabs: Array<{ id: CategoryFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: summary.totalSuppliers },
    { id: 'CONSIDER_ALTERNATIVE', label: 'Consider Alt.', count: summary.considerAlternativeCount },
    { id: 'LIMIT_EXPOSURE', label: 'Limit Exposure', count: summary.limitExposureCount },
    { id: 'REQUEST_CONFIRMATION', label: 'Confirm', count: summary.requestConfirmationCount },
    { id: 'PROCEED_WITH_MONITORING', label: 'Monitor', count: summary.proceedWithMonitoringCount },
    { id: 'PROCEED', label: 'Proceed', count: summary.proceedCount },
    { id: 'INSUFFICIENT_EVIDENCE', label: 'Insufficient', count: summary.insufficientEvidenceCount },
  ];

  return (
    <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-baseline justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900">{title}</h2>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{subtitle}</p>
        </div>
        {pinnedDecisions.length > 0 && (
          <button
            type="button"
            onClick={() => setPinnedIds([])}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            Clear selection ({pinnedDecisions.length}/{MAX_PINNED})
          </button>
        )}
      </div>

      {/* Filters & Sort Toolbar */}
      <div className="px-6 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div
          className="flex items-center gap-1 p-1 bg-slate-100 rounded overflow-x-auto"
          role="group"
          aria-label="Filter suppliers by procurement recommendation"
        >
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRecFilter(tab.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                recFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
          <select
            value={industryFilter}
            onChange={(e) => setIndustryFilter(e.target.value)}
            aria-label="Filter comparison by supplier category"
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white text-slate-700"
          >
            <option value="all">All categories</option>
            {presentCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center gap-1.5">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as CompareSortKey)}
              aria-label="Sort supplier comparison"
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white text-slate-700"
            >
              <option value="attention_desc">Priority: Attention first</option>
              <option value="reliability_desc">Reliability: Highest first</option>
              <option value="reliability_asc">Reliability: Lowest first</option>
              <option value="integrity_desc">Promise Integrity: Highest first</option>
              <option value="integrity_asc">Promise Integrity: Lowest first</option>
              <option value="name">Supplier name: A–Z</option>
            </select>
          </div>
        </div>
      </div>

      {/* Inline Side-by-Side Matrix when 2+ suppliers selected */}
      {pinnedDecisions.length >= 2 && (
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              Side-by-side comparison ({pinnedDecisions.length} selected)
            </h3>
            <span className="text-[11px] text-slate-500">
              Decision-support comparison — scores shown separately
            </span>
          </div>
          <div className="overflow-x-auto bg-white border border-slate-200 rounded">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80">
                  <th className="py-2.5 pl-4 pr-3 font-semibold text-slate-600 w-40">
                    Criterion
                  </th>
                  {pinnedDecisions.map((d) => (
                    <th key={d.supplierId} className="py-2.5 px-3 font-semibold text-slate-900 min-w-[190px]">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenSupplier(d.supplierId)}
                          className="text-left hover:text-[#2563EB] transition-colors"
                        >
                          {d.supplierName}
                        </button>
                        <button
                          type="button"
                          onClick={() => togglePin(d.supplierId)}
                          aria-label={`Remove ${d.supplierName} from side-by-side comparison`}
                          className="text-slate-400 hover:text-slate-700 shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-[11px] font-normal text-slate-500 mt-0.5">
                        {d.supplierCategory}
                      </p>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-2.5 pl-4 pr-3 text-slate-500 font-medium">Recommendation</td>
                  {pinnedDecisions.map((d) => (
                    <td key={d.supplierId} className="py-2.5 px-3">
                      <RecommendationLabel category={d.category} />
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pl-4 pr-3 text-slate-500 font-medium">Reliability score</td>
                  {pinnedDecisions.map((d) => (
                    <td
                      key={d.supplierId}
                      className={`py-2.5 px-3 font-mono font-semibold tabular-nums ${getScoreTextClass(
                        d.metricsSnapshot.reliabilityScore,
                        scoringConfig.highRiskThreshold,
                        scoringConfig.moderateRiskThreshold
                      )}`}
                    >
                      {d.metricsSnapshot.reliabilityScore !== null
                        ? `${d.metricsSnapshot.reliabilityScore.toFixed(1)} / 100`
                        : 'Unavailable'}
                      <span className="block font-sans font-normal text-[11px] text-slate-500">
                        OTD {formatPercent(d.metricsSnapshot.onTimeRate, 1)} · avg{' '}
                        {formatSignedDays(d.metricsSnapshot.averageDelay, 1)}
                      </span>
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pl-4 pr-3 text-slate-500 font-medium">
                    Promise Integrity
                  </td>
                  {pinnedDecisions.map((d) => (
                    <td
                      key={d.supplierId}
                      className={`py-2.5 px-3 font-mono font-semibold tabular-nums ${getScoreTextClass(
                        d.metricsSnapshot.promiseIntegrityScore,
                        promiseIntegrityConfig.moderateIntegrityThreshold,
                        promiseIntegrityConfig.highIntegrityThreshold
                      )}`}
                    >
                      {d.metricsSnapshot.promiseIntegrityScore !== null
                        ? `${d.metricsSnapshot.promiseIntegrityScore.toFixed(1)} / 100`
                        : 'Unavailable'}
                      <span className="block font-sans font-normal text-[11px] text-slate-500">
                        {d.metricsSnapshot.totalRevisions} rev
                        {d.metricsSnapshot.totalRevisions === 1 ? '' : 's'}
                        {d.metricsSnapshot.totalDaysExtended > 0
                          ? ` (+${d.metricsSnapshot.totalDaysExtended}d)`
                          : ''}
                        {' · '}
                        {d.metricsSnapshot.revisedDatesMissedCount} rev missed
                      </span>
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pl-4 pr-3 text-slate-500 font-medium">
                    Current open risk
                  </td>
                  {pinnedDecisions.map((d) => (
                    <td key={d.supplierId} className="py-2.5 px-3">
                      {d.metricsSnapshot.highestOpenRisk ? (
                        <RadarRiskLabel level={d.metricsSnapshot.highestOpenRisk} />
                      ) : (
                        <span className="text-slate-500">No open POs</span>
                      )}
                      <span className="block text-[11px] text-slate-500 tabular-nums">
                        {d.metricsSnapshot.openCommitmentsCount} open ·{' '}
                        {d.metricsSnapshot.overdueCount} overdue
                      </span>
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pl-4 pr-3 text-slate-500 font-medium">
                    Evidence confidence
                  </td>
                  {pinnedDecisions.map((d) => (
                    <td key={d.supplierId} className="py-2.5 px-3 tabular-nums">
                      <ConfidenceLabel level={d.confidence} />
                      <span className="block text-[11px] text-slate-500">
                        n = {d.metricsSnapshot.evaluatedCount} completed
                      </span>
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pl-4 pr-3 text-slate-500 font-medium align-top">
                    Primary concern
                  </td>
                  {pinnedDecisions.map((d) => (
                    <td key={d.supplierId} className="py-2.5 px-3 text-slate-600 align-top leading-relaxed">
                      {d.negativeEvidence[0]?.label ??
                        d.missingEvidence[0]?.label ??
                        'None detected'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pl-4 pr-3 text-slate-500 font-medium align-top">
                    Next action
                  </td>
                  {pinnedDecisions.map((d) => (
                    <td key={d.supplierId} className="py-2.5 px-3 text-slate-700 align-top leading-relaxed">
                      {d.recommendedNextAction}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {pinnedDecisions.length === 1 && (
        <div className="px-6 py-2 bg-blue-50/50 border-b border-slate-200 text-xs text-slate-700">
          Selected <strong>{pinnedDecisions[0].supplierName}</strong> — check one more supplier to
          open the side-by-side comparison matrix.
        </div>
      )}

      {/* Main Comparison Table */}
      {filtered.length === 0 ? (
        <div className="px-6 py-8 text-center text-xs text-slate-500">
          No suppliers match the selected recommendation and category filters.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-600">
                <th className="py-2.5 pl-5 pr-2 w-8">
                  <span className="sr-only">Compare</span>
                </th>
                <th className="py-2.5 px-3">Supplier</th>
                <th className="py-2.5 px-3 text-right">Reliability</th>
                <th className="py-2.5 px-3 text-right">Promise Integrity</th>
                <th className="py-2.5 px-3">Current PO risk</th>
                <th className="py-2.5 px-3">Confidence</th>
                <th className="py-2.5 px-3">Recommendation</th>
                <th className="py-2.5 px-3">Suggested next step</th>
                <th className="py-2.5 pl-3 pr-5 text-right">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((d) => {
                const m = d.metricsSnapshot;
                const isPinned = pinnedIds.includes(d.supplierId);
                return (
                  <tr
                    key={d.supplierId}
                    className={`transition-colors ${
                      isPinned ? 'bg-blue-50/30 hover:bg-blue-50/50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-3 pl-5 pr-2">
                      <input
                        type="checkbox"
                        checked={isPinned}
                        onChange={() => togglePin(d.supplierId)}
                        aria-label={`Select ${d.supplierName} for side-by-side comparison`}
                        className="rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                      />
                    </td>
                    <td className="py-3 px-3 min-w-[200px]">
                      <button
                        type="button"
                        onClick={() => onOpenSupplier(d.supplierId)}
                        className="font-semibold text-slate-900 hover:text-[#2563EB] transition-colors text-left"
                      >
                        {d.supplierName}
                      </button>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {d.supplierCategory} · <span className="font-mono">{d.supplierCode}</span>
                      </p>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={`font-bold ${getScoreTextClass(
                          m.reliabilityScore,
                          scoringConfig.highRiskThreshold,
                          scoringConfig.moderateRiskThreshold
                        )}`}
                      >
                        {m.reliabilityScore !== null ? m.reliabilityScore.toFixed(1) : '—'}
                      </span>
                      <span className="block text-[11px] font-sans text-slate-500">
                        {m.onTimeRate !== null ? `${m.onTimeRate.toFixed(0)}% OTD` : 'No history'}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={`font-bold ${getScoreTextClass(
                          m.promiseIntegrityScore,
                          promiseIntegrityConfig.moderateIntegrityThreshold,
                          promiseIntegrityConfig.highIntegrityThreshold
                        )}`}
                      >
                        {m.promiseIntegrityScore !== null
                          ? m.promiseIntegrityScore.toFixed(1)
                          : '—'}
                      </span>
                      <span className="block text-[11px] font-sans">
                        {m.promiseIntegrityTier ? (
                          <IntegrityTierLabel tier={m.promiseIntegrityTier} />
                        ) : (
                          <span className="text-slate-400">Unavailable</span>
                        )}
                      </span>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {m.highestOpenRisk ? (
                        <RadarRiskLabel level={m.highestOpenRisk} />
                      ) : (
                        <span className="text-slate-500 font-medium">No open POs</span>
                      )}
                      <span className="block text-[11px] text-slate-500 tabular-nums">
                        {m.openCommitmentsCount} open
                        {m.overdueCount > 0 ? ` · ${m.overdueCount} overdue` : ''}
                      </span>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap tabular-nums">
                      <ConfidenceLabel level={d.confidence} />
                      <span className="block text-[11px] text-slate-500 font-mono">
                        n = {m.evaluatedCount}
                      </span>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <RecommendationLabel category={d.category} />
                      <span className="block text-[11px] text-slate-500 tabular-nums">
                        +{d.positiveEvidence.length} / −{d.negativeEvidence.length} signals
                      </span>
                    </td>
                    <td className="py-3 px-3 text-slate-600 max-w-[260px]">
                      <p className="line-clamp-2 leading-snug" title={d.recommendedNextAction}>
                        {d.recommendedNextAction}
                      </p>
                    </td>
                    <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenSupplier(d.supplierId)}
                        className="inline-flex items-center gap-1 font-semibold text-[#2563EB] hover:text-[#1D4ED8] transition-colors"
                      >
                        Review
                        <ArrowRight className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="px-6 py-2.5 border-t border-slate-200 bg-slate-50/70 text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
        <span className="tabular-nums">
          Showing {filtered.length} of {summary.totalSuppliers} suppliers ·{' '}
          {RECOMMENDATION_LABELS.PROCEED} requires both high Reliability and high Promise Integrity
        </span>
        <span>Decision-support guidance only — never automated purchasing</span>
      </div>
    </section>
  );
}
