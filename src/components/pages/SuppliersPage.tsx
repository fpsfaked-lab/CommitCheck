import { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, ChevronLeft, ChevronRight, Pencil, Search, Trash2 } from 'lucide-react';
import {
  SUPPLIER_CATEGORIES,
  type ComputedSupplierMetrics,
  type PortfolioProcurementDecisionSummary,
  type PromiseIntegrityConfig,
  type RiskLevel,
  type ScoringConfig,
  type Supplier,
} from '../../types/domain';
import { formatPercent, formatSignedDays } from '../../utils/date';
import { EmptyState } from '../ui/EmptyState';
import {
  getScoreTextClass,
  RecommendationLabel,
  RiskLabel,
  TrendLabel,
} from '../ui/StatusText';
import { SupplierDecisionComparison } from '../decisions/SupplierDecisionComparison';

type RiskFilter = 'all' | RiskLevel;
type SortKey = 'score_asc' | 'score_desc' | 'name' | 'otd_asc' | 'delay_desc' | 'orders_desc';
type SuppliersViewMode = 'directory' | 'compare';
const SUPPLIERS_PAGE_SIZE = 100;

interface SuppliersPageProps {
  supplierMetrics: ComputedSupplierMetrics[];
  decisionSummary: PortfolioProcurementDecisionSummary;
  scoringConfig: ScoringConfig;
  promiseIntegrityConfig: PromiseIntegrityConfig;
  onOpenSupplier: (supplierId: string) => void;
  onAddSupplier: () => void;
  onEditSupplier: (supplier: Supplier) => void;
  onDeleteSupplier: (supplier: Supplier, commitmentCount: number) => void;
}

export function SuppliersPage({
  supplierMetrics,
  decisionSummary,
  scoringConfig,
  promiseIntegrityConfig,
  onOpenSupplier,
  onAddSupplier,
  onEditSupplier,
  onDeleteSupplier,
}: SuppliersPageProps) {
  const [viewMode, setViewMode] = useState<SuppliersViewMode>('directory');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('all');
  const [sortBy, setSortBy] = useState<SortKey>('score_asc');
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [search, categoryFilter, riskFilter, sortBy]);

  const counts = useMemo(() => {
    return {
      all: supplierMetrics.length,
      'High Risk': supplierMetrics.filter((s) => s.riskLevel === 'High Risk').length,
      'Moderate Risk': supplierMetrics.filter((s) => s.riskLevel === 'Moderate Risk').length,
      'Low Risk': supplierMetrics.filter((s) => s.riskLevel === 'Low Risk').length,
      'Insufficient Data': supplierMetrics.filter((s) => s.riskLevel === 'Insufficient Data')
        .length,
    };
  }, [supplierMetrics]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = supplierMetrics.filter((sm) => {
      if (riskFilter !== 'all' && sm.riskLevel !== riskFilter) return false;
      if (categoryFilter !== 'all' && sm.supplier.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        sm.supplier.name.toLowerCase().includes(q) ||
        sm.supplier.code.toLowerCase().includes(q) ||
        sm.supplier.category.toLowerCase().includes(q) ||
        sm.supplier.contactName.toLowerCase().includes(q) ||
        sm.supplier.location.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'score_asc':
          return (a.reliabilityScore ?? 999) - (b.reliabilityScore ?? 999);
        case 'score_desc':
          return (b.reliabilityScore ?? -1) - (a.reliabilityScore ?? -1);
        case 'name':
          return a.supplier.name.localeCompare(b.supplier.name);
        case 'otd_asc':
          return (a.onTimeRate ?? 999) - (b.onTimeRate ?? 999);
        case 'delay_desc':
          return (b.averageDelay ?? -999) - (a.averageDelay ?? -999);
        case 'orders_desc':
          return b.totalCommitments - a.totalCommitments;
      }
    });
  }, [supplierMetrics, search, categoryFilter, riskFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / SUPPLIERS_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * SUPPLIERS_PAGE_SIZE;
  const visibleRows = useMemo(
    () => filtered.slice(pageStart, pageStart + SUPPLIERS_PAGE_SIZE),
    [filtered, pageStart]
  );

  const filterTabs: Array<{ id: RiskFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'High Risk', label: 'High Risk', count: counts['High Risk'] },
    { id: 'Moderate Risk', label: 'Moderate', count: counts['Moderate Risk'] },
    { id: 'Low Risk', label: 'Low Risk', count: counts['Low Risk'] },
    { id: 'Insufficient Data', label: 'Insufficient Data', count: counts['Insufficient Data'] },
  ];

  const activeCategories = useMemo(() => {
    const present = new Set(supplierMetrics.map((s) => s.supplier.category));
    return SUPPLIER_CATEGORIES.filter((c) => present.has(c));
  }, [supplierMetrics]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Suppliers</h1>
          <p className="text-sm text-slate-500 mt-1">
            Historical delivery performance, separate reliability &amp; promise integrity, and
            procurement recommendations · Min {scoringConfig.minSampleSize} completed orders
          </p>
        </div>
        {supplierMetrics.length > 0 && (
          <div
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded self-start sm:self-auto shrink-0"
            role="group"
            aria-label="Suppliers view mode"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'directory'}
              onClick={() => setViewMode('directory')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                viewMode === 'directory'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Supplier directory
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'compare'}
              onClick={() => setViewMode('compare')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                viewMode === 'compare'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Compare decisions
            </button>
          </div>
        )}
      </div>

      {supplierMetrics.length === 0 ? (
        <EmptyState
          title="No suppliers recorded yet"
          description="Create your first supplier profile to begin tracking purchase commitments, delivery variance, and recurring delay patterns."
          actionLabel="Add supplier"
          onAction={onAddSupplier}
        />
      ) : viewMode === 'compare' ? (
        <SupplierDecisionComparison
          summary={decisionSummary}
          scoringConfig={scoringConfig}
          promiseIntegrityConfig={promiseIntegrityConfig}
          onOpenSupplier={onOpenSupplier}
        />
      ) : (
        <>
          {/* Filter Toolbar */}
          <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-col gap-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Segmented risk filter */}
              <div
                className="flex items-center gap-1 p-1 bg-slate-100 rounded overflow-x-auto"
                role="group"
                aria-label="Filter suppliers by risk classification"
              >
                {filterTabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={riskFilter === tab.id}
                    onClick={() => setRiskFilter(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      riskFilter === tab.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                ))}
              </div>

              {/* Search, Category, Sort */}
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 sm:flex-initial min-w-[200px]">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search supplier, code, city..."
                    aria-label="Search suppliers"
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded bg-white text-slate-900"
                  />
                </div>

                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label="Filter by category"
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white text-slate-700"
                >
                  <option value="all">All categories</option>
                  {activeCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                <div className="inline-flex items-center gap-1.5">
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortKey)}
                    aria-label="Sort suppliers"
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white text-slate-700"
                  >
                    <option value="score_asc">Score: Lowest first</option>
                    <option value="score_desc">Score: Highest first</option>
                    <option value="delay_desc">Avg delay: Highest first</option>
                    <option value="otd_asc">On-time %: Lowest first</option>
                    <option value="orders_desc">Orders: Most first</option>
                    <option value="name">Name: A–Z</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title="No matching suppliers"
              description="Try clearing your search term or switching the risk classification filter."
              actionLabel="Reset filters"
              onAction={() => {
                setSearch('');
                setCategoryFilter('all');
                setRiskFilter('all');
              }}
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                      <th className="py-3 pl-5 pr-3">Supplier</th>
                      <th className="py-3 px-3">Category</th>
                      <th className="py-3 px-3 text-right">Orders</th>
                      <th className="py-3 px-3 text-right">On-time %</th>
                      <th className="py-3 px-3 text-right">Avg / Med delay</th>
                      <th className="py-3 px-3 text-right">Partial %</th>
                      <th className="py-3 px-3">Trend</th>
                      <th className="py-3 px-3 text-right">Score</th>
                      <th className="py-3 px-3">Classification</th>
                      <th className="py-3 px-3">Recommendation</th>
                      <th className="py-3 pl-3 pr-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {visibleRows.map((sm) => (
                      <tr
                        key={sm.supplier.id}
                        className="hover:bg-slate-50 transition-colors"
                      >
                        <td className="py-3 pl-5 pr-3 min-w-[220px]">
                          <button
                            type="button"
                            onClick={() => onOpenSupplier(sm.supplier.id)}
                            className="text-left group"
                          >
                            <p className="text-sm font-semibold text-slate-900 group-hover:text-[#2563EB] transition-colors">
                              {sm.supplier.name}
                            </p>
                            <p className="text-xs text-slate-500 mt-0.5">
                              <span className="font-mono">{sm.supplier.code}</span>
                              {sm.supplier.location && (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  <span>{sm.supplier.location}</span>
                                </>
                              )}
                              {sm.overdueCount > 0 && (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  <span className="text-red-700 font-medium">
                                    {sm.overdueCount} overdue
                                  </span>
                                </>
                              )}
                            </p>
                          </button>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-600 whitespace-nowrap">
                          {sm.supplier.category}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                          <span className="font-semibold text-slate-900">{sm.evaluatedCount}</span>
                          <span className="text-slate-400"> / {sm.totalCommitments}</span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-800 whitespace-nowrap">
                          {formatPercent(sm.onTimeRate, 1)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          <span
                            className={
                              sm.averageDelay === null
                                ? 'text-slate-400'
                                : sm.averageDelay > 0
                                  ? 'text-amber-700 font-medium'
                                  : 'text-emerald-700 font-medium'
                            }
                          >
                            {formatSignedDays(sm.averageDelay, 1)}
                          </span>
                          <span className="text-slate-400">
                            {' '}
                            / {formatSignedDays(sm.medianDelay, 1)}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                          {formatPercent(sm.partialDeliveryFrequency, 0)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <TrendLabel direction={sm.trend.direction} />
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          {sm.reliabilityScore !== null ? (
                            <span
                              className={`font-mono text-sm font-bold tabular-nums ${getScoreTextClass(
                                sm.reliabilityScore,
                                scoringConfig.highRiskThreshold,
                                scoringConfig.moderateRiskThreshold
                              )}`}
                            >
                              {sm.reliabilityScore.toFixed(1)}
                            </span>
                          ) : (
                            <span className="font-mono text-xs text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <RiskLabel level={sm.riskLevel} />
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {decisionSummary.bySupplierId[sm.supplier.id] ? (
                            <RecommendationLabel
                              category={decisionSummary.bySupplierId[sm.supplier.id].category}
                              compact
                            />
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onEditSupplier(sm.supplier)}
                              aria-label={`Edit ${sm.supplier.name}`}
                              title="Edit supplier"
                              className="p-1.5 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteSupplier(sm.supplier, sm.totalCommitments)}
                              aria-label={`Delete ${sm.supplier.name}`}
                              title="Delete supplier"
                              className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="px-5 py-2.5 border-t border-slate-200 bg-slate-50/70 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
                <span className="tabular-nums">
                  {totalPages > 1
                    ? `Showing ${pageStart + 1}–${Math.min(pageStart + visibleRows.length, filtered.length)} of ${filtered.length} matching suppliers (${supplierMetrics.length} total)`
                    : `Showing ${filtered.length} of ${supplierMetrics.length} suppliers`}
                </span>
                {totalPages > 1 ? (
                  <nav aria-label="Suppliers pagination" className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={safePage <= 1}
                      aria-label="Previous page"
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      Prev
                    </button>
                    <span className="px-1.5 tabular-nums text-slate-600">
                      Page {safePage} of {totalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={safePage >= totalPages}
                      aria-label="Next page"
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Next
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </nav>
                ) : (
                  <span>Orders column shows completed / total commitments</span>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
