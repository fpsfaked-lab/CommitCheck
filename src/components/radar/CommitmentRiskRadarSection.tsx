import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type {
  CommitmentRadarAssessment,
  CommitmentRadarRiskLevel,
  CommitmentRadarSummary,
  ComputedCommitment,
  ComputedSupplierProcurementDecision,
} from '../../types/domain';
import {
  formatCompactDate,
  formatPercent,
  formatSignedDays,
} from '../../utils/date';
import {
  ConfidenceLabel,
  PriorityLabel,
  RadarRiskLabel,
  RecommendationLabel,
  TrendLabel,
} from '../ui/StatusText';

type RiskFilter = 'all' | CommitmentRadarRiskLevel;
type HorizonFilter = 'all' | 'overdue' | 'upcoming_7' | 'upcoming_14' | 'upcoming_30';

interface CommitmentRiskRadarSectionProps {
  summary: CommitmentRadarSummary;
  title?: string;
  subtitle?: string;
  hideSupplierColumn?: boolean;
  /** Optional map of Feature 3 supplier procurement decisions to link risk signals directly to recommendations */
  supplierDecisions?: Record<string, ComputedSupplierProcurementDecision>;
  onViewSupplierDecision?: (supplierId: string) => void;
  onOpenSupplier?: (supplierId: string) => void;
  onRecordDelivery: (commitment: ComputedCommitment) => void;
  onReviseDate: (commitment: ComputedCommitment) => void;
  onViewCommitment: (commitment: ComputedCommitment) => void;
}

function formatDueHorizon(assessment: CommitmentRadarAssessment): string {
  if (assessment.isOverdue) {
    return `+${assessment.overdueDays}d overdue`;
  }
  if (assessment.daysUntilDue === 0) {
    return 'Due today';
  }
  return `In ${assessment.daysUntilDue}d`;
}

export function CommitmentRiskRadarSection({
  summary,
  title = 'Commitment Risk Radar',
  subtitle = 'Qualitative risk triage for open and upcoming purchase commitments derived strictly from supplier history and active backlog (no fabricated probability forecasts).',
  hideSupplierColumn = false,
  supplierDecisions,
  onViewSupplierDecision,
  onOpenSupplier,
  onRecordDelivery,
  onReviseDate,
  onViewCommitment,
}: CommitmentRiskRadarSectionProps) {
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('all');
  const [horizonFilter, setHorizonFilter] = useState<HorizonFilter>('all');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() => {
    const first = summary.assessments[0];
    if (first && (first.riskLevel === 'Critical' || first.riskLevel === 'Elevated')) {
      return { [first.commitmentId]: true };
    }
    return {};
  });

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const filtered = useMemo(() => {
    return summary.assessments.filter((item) => {
      if (riskFilter !== 'all' && item.riskLevel !== riskFilter) return false;
      if (horizonFilter === 'overdue' && !item.isOverdue) return false;
      if (
        horizonFilter === 'upcoming_7' &&
        (item.isOverdue || item.daysUntilDue < 0 || item.daysUntilDue > 7)
      ) {
        return false;
      }
      if (
        horizonFilter === 'upcoming_14' &&
        (item.isOverdue || item.daysUntilDue < 0 || item.daysUntilDue > 14)
      ) {
        return false;
      }
      if (
        horizonFilter === 'upcoming_30' &&
        (item.isOverdue || item.daysUntilDue < 0 || item.daysUntilDue > 30)
      ) {
        return false;
      }
      return true;
    });
  }, [summary.assessments, riskFilter, horizonFilter]);

  const filterTabs: Array<{ id: RiskFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: summary.totalOpen },
    { id: 'Critical', label: 'Critical', count: summary.criticalCount },
    { id: 'Elevated', label: 'Elevated', count: summary.elevatedCount },
    { id: 'Watch', label: 'Watch', count: summary.watchCount },
    { id: 'Low', label: 'Low', count: summary.lowCount },
    { id: 'Insufficient Data', label: 'Insufficient Data', count: summary.insufficientDataCount },
  ];

  const showFilters = summary.totalOpen > 1 && !hideSupplierColumn;

  return (
    <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-baseline justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            {title} ({summary.totalOpen} open)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{subtitle}</p>
        </div>
        {summary.totalOpen > 0 && (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs tabular-nums shrink-0 text-slate-500">
            <span className="text-red-700 font-semibold">{summary.criticalCount} critical</span>
            <span aria-hidden="true">·</span>
            <span className="text-amber-700 font-semibold">{summary.elevatedCount} elevated</span>
            <span aria-hidden="true">·</span>
            <span className="text-blue-700 font-medium">{summary.watchCount} watch</span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-700 font-medium">{summary.lowCount} low</span>
            {summary.insufficientDataCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-slate-500">
                  {summary.insufficientDataCount} insufficient data
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {showFilters && (
        <div className="px-6 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div
            className="flex items-center gap-1 p-1 bg-slate-100 rounded overflow-x-auto"
            role="group"
            aria-label="Filter open commitments by qualitative risk tier"
          >
            {filterTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRiskFilter(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  riskFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label} ({tab.count})
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs shrink-0">
            <label htmlFor="radar-horizon" className="text-slate-500 whitespace-nowrap">
              Due window
            </label>
            <select
              id="radar-horizon"
              value={horizonFilter}
              onChange={(e) => setHorizonFilter(e.target.value as HorizonFilter)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white text-slate-700"
            >
              <option value="all">All open ({summary.totalOpen})</option>
              <option value="overdue">Overdue now ({summary.overdueCount})</option>
              <option value="upcoming_7">Upcoming ≤ 7d ({summary.dueWithin7DaysCount})</option>
              <option value="upcoming_14">Upcoming ≤ 14d ({summary.dueWithin14DaysCount})</option>
              <option value="upcoming_30">Upcoming ≤ 30d</option>
            </select>
          </div>
        </div>
      )}

      {summary.totalOpen === 0 ? (
        <div className="px-6 py-8 text-center text-xs text-slate-500">
          No open purchase commitments to evaluate. Create a new commitment to monitor upcoming
          delivery risk.
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-6 py-8 text-center text-xs text-slate-500">
          No open commitments match the active risk tier and due-window filter.{' '}
          <button
            type="button"
            onClick={() => {
              setRiskFilter('all');
              setHorizonFilter('all');
            }}
            className="font-semibold text-[#2563EB] hover:text-[#1D4ED8] underline"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="divide-y divide-slate-200">
          {filtered.map((item) => {
            const isExpanded = Boolean(expandedIds[item.commitmentId]);
            return (
              <div key={item.commitmentId} className="bg-white">
                {/* Summary Row */}
                <div className="px-6 py-4 flex flex-col lg:flex-row lg:items-start justify-between gap-4 hover:bg-slate-50/70 transition-colors">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => toggleExpand(item.commitmentId)}
                      aria-expanded={isExpanded}
                      aria-label={
                        isExpanded
                          ? `Collapse evidence for ${item.poNumber}`
                          : `Expand evidence for ${item.poNumber}`
                      }
                      className="p-1 -ml-1 mt-0.5 text-slate-400 hover:text-slate-700 rounded transition-colors shrink-0"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                        <button
                          type="button"
                          onClick={() => onViewCommitment(item.computedCommitment)}
                          className="font-mono text-xs font-bold text-slate-900 hover:text-[#2563EB] transition-colors whitespace-nowrap"
                        >
                          {item.poNumber}
                        </button>
                        <span className="text-xs font-medium text-slate-800 truncate max-w-[300px]">
                          {item.itemDescription}
                        </span>
                        <span className="text-xs text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <RadarRiskLabel level={item.riskLevel} />
                        <span className="text-xs text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <ConfidenceLabel level={item.confidence} />
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-1 tabular-nums">
                        {!hideSupplierColumn && (
                          <>
                            {onOpenSupplier ? (
                              <button
                                type="button"
                                onClick={() => onOpenSupplier(item.supplierId)}
                                className="font-medium text-slate-700 hover:text-[#2563EB] transition-colors"
                              >
                                {item.supplierName}
                              </button>
                            ) : (
                              <span className="font-medium text-slate-700">
                                {item.supplierName}
                              </span>
                            )}
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span className="font-mono">
                          Due {formatCompactDate(item.dueDate)}
                        </span>
                        <span
                          className={`font-mono font-semibold ${
                            item.isOverdue
                              ? 'text-red-700'
                              : item.daysUntilDue <= 7
                                ? 'text-amber-700'
                                : 'text-slate-600'
                          }`}
                        >
                          ({formatDueHorizon(item)})
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>n = {item.sampleSize} completed</span>
                        {item.isCurrentlyPartial && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-blue-700 font-medium">
                              {item.fillRate.toFixed(0)}% filled
                            </span>
                          </>
                        )}
                        {item.hasRevisedDate && item.revisionSlipDays > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700">
                              Revised {formatSignedDays(item.revisionSlipDays)}
                            </span>
                          </>
                        )}
                      </div>

                      <p className="text-xs text-slate-700 mt-2 leading-relaxed">
                        {item.headline}
                      </p>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        <span className="mr-1.5">
                          <PriorityLabel priority={item.actionPriority} />
                        </span>
                        <span className="font-medium text-slate-900">Action:</span>{' '}
                        {item.recommendedAction}
                      </p>
                      {supplierDecisions?.[item.supplierId] && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 mt-1.5">
                          <span>Supplier decision:</span>
                          <RecommendationLabel
                            category={supplierDecisions[item.supplierId].category}
                          />
                          {onViewSupplierDecision && (
                            <>
                              <span aria-hidden="true">·</span>
                              <button
                                type="button"
                                onClick={() => onViewSupplierDecision(item.supplierId)}
                                className="font-medium text-[#2563EB] hover:text-[#1D4ED8] transition-colors"
                              >
                                View recommendation →
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Row Actions */}
                  <div className="flex items-center gap-3 pl-6 lg:pl-0 shrink-0 whitespace-nowrap text-xs">
                    <button
                      type="button"
                      onClick={() => toggleExpand(item.commitmentId)}
                      className="text-slate-600 hover:text-slate-900 font-medium transition-colors"
                    >
                      {isExpanded ? 'Hide evidence' : `Evidence (${item.evidence.length})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => onReviseDate(item.computedCommitment)}
                      className="text-slate-600 hover:text-slate-900 transition-colors"
                    >
                      Revise
                    </button>
                    <button
                      type="button"
                      onClick={() => onRecordDelivery(item.computedCommitment)}
                      className="font-semibold text-[#2563EB] hover:text-[#1D4ED8] transition-colors"
                    >
                      Log delivery
                    </button>
                  </div>
                </div>

                {/* Expanded Supporting Evidence & 7-Factor Input Snapshot */}
                {isExpanded && (
                  <div className="px-6 pb-5 pt-3 pl-12 border-t border-slate-100 bg-slate-50/50 space-y-4">
                    {/* Compact 7-Factor Input Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs pb-3 border-b border-slate-200/80">
                      <div>
                        <p className="text-[11px] text-slate-500">Supplier OTD</p>
                        <p className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                          {formatPercent(item.inputs.onTimeRate, 1)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Recent trend</p>
                        <div className="mt-0.5">
                          <TrendLabel direction={item.inputs.trendDirection} />
                        </div>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Avg delay</p>
                        <p className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                          {formatSignedDays(item.inputs.averageDelay, 1)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Late streak</p>
                        <p className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                          {item.inputs.currentConsecutiveDelays} active
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Partial freq</p>
                        <p className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                          {formatPercent(item.inputs.partialDeliveryFrequency, 0)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Sample size</p>
                        <p className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                          n = {item.inputs.sampleSize}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Open overdue</p>
                        <p
                          className={`font-mono font-semibold tabular-nums mt-0.5 ${
                            item.inputs.supplierOverdueCount > 0
                              ? 'text-red-700'
                              : 'text-slate-900'
                          }`}
                        >
                          {item.inputs.supplierOverdueCount} PO
                          {item.inputs.supplierOverdueCount === 1 ? '' : 's'}
                        </p>
                      </div>
                    </div>

                    {/* Feature 2 Promise Integrity Signal Row */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs pb-3 border-b border-slate-200/80">
                      <div>
                        <p className="text-[11px] text-slate-500">PO revisions</p>
                        <p className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                          {item.inputs.commitmentRevisionCount}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">PO days extended</p>
                        <p
                          className={`font-mono font-semibold tabular-nums mt-0.5 ${
                            item.inputs.commitmentTotalDaysExtended > 0
                              ? 'text-amber-700'
                              : 'text-slate-900'
                          }`}
                        >
                          {item.inputs.commitmentTotalDaysExtended > 0
                            ? `+${item.inputs.commitmentTotalDaysExtended}d`
                            : '0d'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">PO orig. slippage</p>
                        <p className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                          {item.inputs.commitmentOriginalSlippage !== null
                            ? formatSignedDays(item.inputs.commitmentOriginalSlippage)
                            : '0d / open'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Supplier rev. freq</p>
                        <p className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                          {item.inputs.supplierRevisionFrequency !== null
                            ? `${item.inputs.supplierRevisionFrequency.toFixed(0)}% (${item.inputs.supplierRecentRevisionCount} in 60d)`
                            : '—'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Integrity score</p>
                        <p className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                          {item.inputs.supplierPromiseIntegrityScore !== null
                            ? `${item.inputs.supplierPromiseIntegrityScore.toFixed(1)} / 100`
                            : 'Insufficient'}
                        </p>
                      </div>
                    </div>

                    {/* Evidence Breakdown */}
                    <div>
                      <p className="text-xs font-semibold text-slate-700 mb-2">
                        Supporting qualitative evidence
                      </p>
                      <ul className="space-y-1.5 text-xs leading-relaxed">
                        {item.evidence.map((ev) => (
                          <li
                            key={ev.id}
                            className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 sm:gap-4"
                          >
                            <div className="min-w-0">
                              <span
                                className={`font-semibold ${
                                  ev.severity === 'high'
                                    ? 'text-red-700'
                                    : ev.severity === 'moderate'
                                      ? 'text-amber-700'
                                      : ev.severity === 'low'
                                        ? 'text-emerald-700'
                                        : 'text-slate-700'
                                }`}
                              >
                                {ev.label}:
                              </span>{' '}
                              <span className="text-slate-600">{ev.detail}</span>
                            </div>
                            <span className="font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap shrink-0">
                              {ev.metricValue}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <p className="text-[11px] text-slate-500 pt-1">
                      Action rationale: {item.actionRationale} · Qualitative assessment summarizes
                      recorded supplier history and does not assign a certainty or delay percentage.
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
