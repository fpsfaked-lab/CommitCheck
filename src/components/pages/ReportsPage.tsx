import { Fragment, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChevronDown, ChevronRight, Download, Printer } from 'lucide-react';
import type {
  Commitment,
  ImportAuditEntry,
  PromiseIntegrityConfig,
  ScoringConfig,
  Supplier,
  WorkspaceDataSource,
  WorkspaceMode,
} from '../../types/domain';
import {
  computeCommitmentMetrics,
  computeDashboardMetrics,
  computeSupplierMetrics,
} from '../../engine/intelligence';
import { computePortfolioPromiseIntegrity } from '../../engine/promiseIntegrity';
import {
  computeCommitmentDateRange,
  detectOlistProvenance,
  formatDatasetDateRange,
  formatWorkspaceSourceLabel,
  shouldShowOlistReportDisclosure,
} from '../../engine/dataSourceState';
import { downloadCsvFile } from '../../utils/csv';
import {
  formatCompactDate,
  formatCurrency,
  formatPercent,
  formatSignedDays,
  getTodayISO,
} from '../../utils/date';
import { EmptyState } from '../ui/EmptyState';
import { PromiseRevisionTimeline } from '../promise/PromiseRevisionTimeline';
import { OlistProvenanceNotice } from '../pipeline/OlistProvenanceNotice';
import {
  CommitmentStatusLabel,
  getScoreTextClass,
  IntegrityTierLabel,
  RiskLabel,
  SignalDistinctionLegend,
  TrendLabel,
  UnavailableSignal,
} from '../ui/StatusText';

type ReportTab = 'performance' | 'history' | 'delays';

interface ReportsPageProps {
  suppliers: Supplier[];
  commitments: Commitment[];
  scoringConfig: ScoringConfig;
  promiseIntegrityConfig: PromiseIntegrityConfig;
  workspaceMode?: WorkspaceMode;
  dataSource?: WorkspaceDataSource;
  importHistory?: ImportAuditEntry[];
  onOpenSupplier: (supplierId: string) => void;
  onExportSuccess: (message: string) => void;
}

export function ReportsPage({
  suppliers,
  commitments,
  scoringConfig,
  promiseIntegrityConfig,
  workspaceMode = 'real',
  dataSource,
  importHistory,
  onOpenSupplier,
  onExportSuccess,
}: ReportsPageProps) {
  const [activeTab, setActiveTab] = useState<ReportTab>('performance');
  const [supplierFilter, setSupplierFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [expandedRevPoId, setExpandedRevPoId] = useState<string | null>(null);

  const todayISO = getTodayISO();

  const supplierMap = useMemo(
    () => new Map(suppliers.map((s) => [s.id, s])),
    [suppliers]
  );

  const filteredCommitments = useMemo(() => {
    return commitments.filter((c) => {
      if (supplierFilter !== 'all' && c.supplierId !== supplierFilter) return false;
      const refDate = c.actualDeliveryDate ?? c.promisedDate;
      if (dateFrom && refDate < dateFrom) return false;
      if (dateTo && refDate > dateTo) return false;
      return true;
    });
  }, [commitments, supplierFilter, dateFrom, dateTo]);

  const filteredSuppliers = useMemo(() => {
    if (supplierFilter === 'all') return suppliers;
    return suppliers.filter((s) => s.id === supplierFilter);
  }, [suppliers, supplierFilter]);

  const computedCommitments = useMemo(
    () =>
      filteredCommitments
        .map((c) =>
          computeCommitmentMetrics(c, supplierMap.get(c.supplierId), scoringConfig, todayISO)
        )
        .sort((a, b) => b.commitment.promisedDate.localeCompare(a.commitment.promisedDate)),
    [filteredCommitments, supplierMap, scoringConfig, todayISO]
  );

  const reportSupplierMetrics = useMemo(
    () =>
      filteredSuppliers
        .map((s) => computeSupplierMetrics(s, computedCommitments, scoringConfig))
        .sort((a, b) => (a.reliabilityScore ?? 999) - (b.reliabilityScore ?? 999)),
    [filteredSuppliers, computedCommitments, scoringConfig]
  );

  const reportDashboard = useMemo(
    () => computeDashboardMetrics(reportSupplierMetrics, computedCommitments),
    [reportSupplierMetrics, computedCommitments]
  );

  const reportPromiseIntegrity = useMemo(
    () =>
      computePortfolioPromiseIntegrity(
        filteredSuppliers,
        filteredCommitments,
        promiseIntegrityConfig,
        todayISO
      ),
    [filteredSuppliers, filteredCommitments, promiseIntegrityConfig, todayISO]
  );

  const integrityBySupplier = useMemo(
    () => new Map(reportPromiseIntegrity.bySupplier.map((s) => [s.supplierId, s])),
    [reportPromiseIntegrity.bySupplier]
  );

  const revisedOrders = useMemo(
    () =>
      computedCommitments
        .filter((c) => {
          const pi = reportPromiseIntegrity.byCommitmentId[c.commitment.id];
          return Boolean(pi?.wasRevised);
        })
        .sort((a, b) => {
          const extA = reportPromiseIntegrity.byCommitmentId[a.commitment.id]?.totalDaysExtended ?? 0;
          const extB = reportPromiseIntegrity.byCommitmentId[b.commitment.id]?.totalDaysExtended ?? 0;
          if (extB !== extA) return extB - extA;
          return b.revisionSlipDays - a.revisionSlipDays;
        }),
    [computedCommitments, reportPromiseIntegrity.byCommitmentId]
  );

  const handleExportCsv = () => {
    const stamp = todayISO;
    if (activeTab === 'performance') {
      const headers = [
        'Supplier Code',
        'Supplier Name',
        'Category',
        'Location',
        'Total Commitments',
        'Completed Deliveries',
        'Open Overdue',
        'On-Time Rate (%)',
        'Signed Avg Delay (days)',
        'Median Delay (days)',
        'Delay Std Dev (days)',
        'Partial Delivery Freq (%)',
        'Avg Fill Rate (%)',
        'Current Late Streak',
        'Max Late Streak',
        'Trend Direction',
        'OTD Weighted Pts',
        'Delay Severity Weighted Pts',
        'Partial Weighted Pts',
        'Reliability Score (0-100)',
        'Risk Classification',
        'Confidence',
        'Original Promise Adherence (%)',
        'Revised Promise Adherence (%)',
        'Revision Frequency (%)',
        'Total Revisions',
        'Total Days Extended',
        'Avg Extension / Rev (days)',
        'Largest Single Extension (days)',
        'Revised Dates Missed',
        'Promise Integrity Score (0-100)',
        'Promise Integrity Tier',
      ];
      const rows = reportSupplierMetrics.map((sm) => {
        const pi = integrityBySupplier.get(sm.supplier.id);
        return [
          sm.supplier.code,
          sm.supplier.name,
          sm.supplier.category,
          sm.supplier.location,
          sm.totalCommitments,
          sm.evaluatedCount,
          sm.overdueCount,
          sm.onTimeRate ?? '',
          sm.averageDelay ?? '',
          sm.medianDelay ?? '',
          sm.delayStdDev ?? '',
          sm.partialDeliveryFrequency ?? '',
          sm.averageFillRate ?? '',
          sm.currentConsecutiveDelays,
          sm.maxConsecutiveDelays,
          sm.trend.direction,
          sm.scoreBreakdown?.onTimeWeightedPoints ?? '',
          sm.scoreBreakdown?.delaySeverityWeightedPoints ?? '',
          sm.scoreBreakdown?.partialWeightedPoints ?? '',
          sm.reliabilityScore ?? '',
          sm.riskLevel,
          sm.confidence,
          pi?.originalPromiseAdherenceRate ?? '',
          pi?.revisedPromiseAdherenceRate ?? '',
          pi?.revisionFrequency ?? '',
          pi?.totalRevisions ?? 0,
          pi?.totalDaysExtended ?? 0,
          pi?.averageExtensionPerRevision ?? '',
          pi?.largestSingleExtension ?? '',
          pi?.revisedDatesMissedCount ?? 0,
          pi?.integrityScore ?? '',
          pi?.integrityTier ?? 'Insufficient Data',
        ];
      });
      downloadCsvFile(`commitcheck-supplier-performance-${stamp}.csv`, headers, rows);
      onExportSuccess(`Exported supplier performance report (${rows.length} rows).`);
      return;
    }

    if (activeTab === 'history') {
      const headers = [
        'PO Number',
        'Supplier',
        'Category',
        'Item Description',
        'Order Date',
        'Original Promised Date',
        'Original Promise Locked At',
        'Revised Date',
        'Revision Count',
        'Total Days Extended',
        'Largest Single Extension (days)',
        'Actual Delivery Date',
        'Ordered Qty',
        'Delivered Qty',
        'Unit',
        'Fill Rate (%)',
        'Order Value (USD)',
        'Original Promise Slippage (days)',
        'Variance vs Revised (days)',
        'Revised Date Missed',
        'Effective Variance (days)',
        'Status',
        'Partial History',
        'Closed Short',
        'Evidence Reference',
        'Notes',
      ];
      const rows = computedCommitments.map((row) => {
        const pi = reportPromiseIntegrity.byCommitmentId[row.commitment.id];
        return [
          row.commitment.poNumber,
          row.supplierName,
          row.supplierCategory,
          row.commitment.itemDescription,
          row.commitment.orderDate,
          pi?.originalPromisedDate ?? row.commitment.promisedDate,
          pi?.originalPromiseCreatedAt ?? '',
          pi?.finalRevisedDate ?? row.commitment.revisedDate ?? '',
          pi?.totalRevisions ?? row.commitment.revisions.length,
          pi?.totalDaysExtended ?? 0,
          pi?.largestSingleExtension ?? '',
          row.commitment.actualDeliveryDate ?? '',
          row.commitment.orderedQuantity,
          row.commitment.deliveredQuantity,
          row.commitment.unit,
          row.fillRate,
          row.commitment.orderValueUsd ?? '',
          pi?.originalPromiseSlippage ?? row.delayDaysVsOriginal ?? (row.isOverdue ? row.overdueDays : ''),
          pi?.finalRevisedPromiseVariance ?? row.delayDaysVsRevised ?? '',
          pi?.wasRevised ? (pi.revisedDateMissed ? 'Yes' : 'No') : '',
          row.effectiveDelayDays ?? '',
          row.status,
          row.hasPartialHistory ? 'Yes' : 'No',
          row.commitment.closedShort ? 'Yes' : 'No',
          row.commitment.evidenceRef,
          row.commitment.notes,
        ];
      });
      downloadCsvFile(`commitcheck-delivery-history-${stamp}.csv`, headers, rows);
      onExportSuccess(`Exported delivery history ledger (${rows.length} rows).`);
      return;
    }

    const headers = ['Delay Bucket', 'Completed Orders', 'Share (%)'];
    const rows = reportDashboard.delayBuckets.map((b) => [
      b.bucket,
      b.count,
      b.percentage,
    ]);
    downloadCsvFile(`commitcheck-delay-analysis-${stamp}.csv`, headers, rows);
    onExportSuccess('Exported delay distribution analysis CSV.');
  };

  const hasFilters = supplierFilter !== 'all' || Boolean(dateFrom) || Boolean(dateTo);

  const reportDateRange = useMemo(
    () => computeCommitmentDateRange(filteredCommitments),
    [filteredCommitments]
  );

  const showOlistDisclosure = useMemo(
    () =>
      shouldShowOlistReportDisclosure({
        mode: workspaceMode,
        dataSource,
        importHistory,
        commitments,
      }),
    [workspaceMode, dataSource, importHistory, commitments]
  );

  const olistMatched = useMemo(
    () => detectOlistProvenance({ importHistory, commitments }),
    [importHistory, commitments]
  );

  const latestImport = importHistory?.[0] ?? null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Reports</h1>
          <p className="text-sm text-slate-500 mt-1">
            Audit-ready supplier performance scorecards, delivery history, delay breakdowns, and CSV exports
          </p>
        </div>

        <div className="flex items-center gap-2 no-print shrink-0">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            Print view
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={suppliers.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 disabled:text-slate-500 rounded transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
        <div
          className="flex items-center gap-1 p-1 bg-slate-100 rounded overflow-x-auto"
          role="tablist"
          aria-label="Report type"
        >
          {[
            { id: 'performance' as const, label: 'Supplier Performance' },
            { id: 'history' as const, label: 'Delivery History' },
            { id: 'delays' as const, label: 'Delay Analysis' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <select
            value={supplierFilter}
            onChange={(e) => setSupplierFilter(e.target.value)}
            aria-label="Filter report by supplier"
            className="px-2.5 py-1.5 border border-slate-300 rounded bg-white text-slate-700"
          >
            <option value="all">All suppliers</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 text-slate-500">
            From
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="px-2 py-1.5 font-mono border border-slate-300 rounded bg-white text-slate-800"
            />
          </label>

          <label className="inline-flex items-center gap-1.5 text-slate-500">
            To
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="px-2 py-1.5 font-mono border border-slate-300 rounded bg-white text-slate-800"
            />
          </label>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSupplierFilter('all');
                setDateFrom('');
                setDateTo('');
              }}
              className="text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] px-1"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Visible provenance & methodology disclosure on imported-data reports (included in print) */}
      {showOlistDisclosure && (
        <OlistProvenanceNotice
          compact
          matchedActiveDataset={olistMatched}
          sourceLabel={formatWorkspaceSourceLabel(workspaceMode, dataSource)}
          fileName={latestImport?.fileName ?? null}
          dateRangeStart={reportDateRange?.start ?? latestImport?.dateRangeStart ?? null}
          dateRangeEnd={reportDateRange?.end ?? latestImport?.dateRangeEnd ?? null}
        />
      )}

      {/* Report summary metrics line */}
      <div className="bg-white border border-slate-200 rounded-md px-5 py-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 tabular-nums">
        <span>
          Scope: <strong className="text-slate-900">{reportSupplierMetrics.length}</strong> suppliers
        </span>
        <span aria-hidden="true">·</span>
        <span>
          Commitments: <strong className="text-slate-900">{computedCommitments.length}</strong> (
          {reportDashboard.evaluatedCommitments} completed)
        </span>
        <span aria-hidden="true">·</span>
        <span>
          Date range:{' '}
          {reportDateRange ? (
            <strong className="font-mono text-slate-900">
              {formatDatasetDateRange(reportDateRange.start, reportDateRange.end)}
            </strong>
          ) : (
            <UnavailableSignal label="Unavailable" reason="No valid dates in current selection" />
          )}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          On-time rate:{' '}
          {reportDashboard.onTimeDeliveryRate !== null ? (
            <strong className="font-mono text-slate-900">
              {formatPercent(reportDashboard.onTimeDeliveryRate, 1)}
            </strong>
          ) : (
            <UnavailableSignal
              label="Unavailable"
              reason="No completed deliveries to calculate on-time rate"
            />
          )}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          Avg delay:{' '}
          {reportDashboard.averageDelay !== null ? (
            <strong className="font-mono text-slate-900">
              {formatSignedDays(reportDashboard.averageDelay, 1)}
            </strong>
          ) : (
            <UnavailableSignal
              label="Unavailable"
              reason="No completed deliveries to calculate average delay"
            />
          )}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          Median delay:{' '}
          {reportDashboard.medianDelay !== null ? (
            <strong className="font-mono text-slate-900">
              {formatSignedDays(reportDashboard.medianDelay, 1)}
            </strong>
          ) : (
            <UnavailableSignal
              label="Unavailable"
              reason="No completed deliveries to calculate median delay"
            />
          )}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          Revisions:{' '}
          <strong className="font-mono text-slate-900">
            {reportPromiseIntegrity.totalRevisions} (+{reportPromiseIntegrity.totalDaysExtended}d)
          </strong>
        </span>
        <span aria-hidden="true">·</span>
        <span>
          Avg integrity:{' '}
          {reportPromiseIntegrity.averageIntegrityScore !== null ? (
            <strong className="font-mono text-slate-900">
              {`${reportPromiseIntegrity.averageIntegrityScore.toFixed(1)}/100`}
            </strong>
          ) : (
            <UnavailableSignal
              label="Withheld"
              reason={`Requires at least ${promiseIntegrityConfig.minSampleSize} completed orders per supplier`}
            />
          )}
        </span>
      </div>

      {/* Signal interpretation legend: clearly separates risk findings from missing/insufficient evidence */}
      <SignalDistinctionLegend minSampleSize={scoringConfig.minSampleSize} />

      {/* Tab 1: Supplier Performance Report */}
      {activeTab === 'performance' && (
        reportSupplierMetrics.length === 0 ? (
          <EmptyState
            title="No supplier performance data"
            description="Add suppliers or broaden your report filters to generate the performance scorecard."
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-600">
                    <th className="py-3 pl-5 pr-3">Supplier</th>
                    <th className="py-3 px-3 text-right">Completed</th>
                    <th className="py-3 px-3 text-right">OTD %</th>
                    <th className="py-3 px-3 text-right">Avg / Med</th>
                    <th className="py-3 px-3 text-right">Std dev</th>
                    <th className="py-3 px-3 text-right">Partial %</th>
                    <th className="py-3 px-3 text-right">OTD pts</th>
                    <th className="py-3 px-3 text-right">Delay pts</th>
                    <th className="py-3 px-3 text-right">Partial pts</th>
                    <th className="py-3 px-3 text-right">Reliability</th>
                    <th className="py-3 px-3 text-right">Orig % / Rev %</th>
                    <th className="py-3 px-3 text-right">Revs (+d)</th>
                    <th className="py-3 px-3 text-right">Integrity</th>
                    <th className="py-3 px-3">Trend</th>
                    <th className="py-3 pl-3 pr-5">Risk / Integrity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reportSupplierMetrics.map((sm) => {
                    const pi = integrityBySupplier.get(sm.supplier.id);
                    return (
                    <tr key={sm.supplier.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pl-5 pr-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenSupplier(sm.supplier.id)}
                          className="font-semibold text-slate-900 hover:text-[#2563EB]"
                        >
                          {sm.supplier.name}
                        </button>
                        <p className="text-[11px] text-slate-500">
                          {sm.supplier.code} · {sm.supplier.category}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700">
                        {sm.evaluatedCount}/{sm.totalCommitments}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-800">
                        {formatPercent(sm.onTimeRate, 1)}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                        {formatSignedDays(sm.averageDelay, 1)} /{' '}
                        {formatSignedDays(sm.medianDelay, 1)}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-600">
                        {sm.delayStdDev !== null ? (
                          `±${sm.delayStdDev.toFixed(1)}d`
                        ) : (
                          <UnavailableSignal
                            label="N/A"
                            reason="Requires at least 2 completed deliveries for dispersion"
                          />
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700">
                        {sm.partialDeliveryFrequency !== null ? (
                          formatPercent(sm.partialDeliveryFrequency, 0)
                        ) : (
                          <UnavailableSignal label="N/A" reason="No completed deliveries yet" />
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-600">
                        {sm.scoreBreakdown ? (
                          sm.scoreBreakdown.onTimeWeightedPoints.toFixed(1)
                        ) : (
                          <UnavailableSignal label="—" reason="Withheld until min sample reached" />
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-600">
                        {sm.scoreBreakdown ? (
                          sm.scoreBreakdown.delaySeverityWeightedPoints.toFixed(1)
                        ) : (
                          <UnavailableSignal label="—" reason="Withheld until min sample reached" />
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-600">
                        {sm.scoreBreakdown ? (
                          sm.scoreBreakdown.partialWeightedPoints.toFixed(1)
                        ) : (
                          <UnavailableSignal label="—" reason="Withheld until min sample reached" />
                        )}
                      </td>
                      <td
                        className={`py-2.5 px-3 font-mono tabular-nums text-right font-bold ${getScoreTextClass(
                          sm.reliabilityScore,
                          scoringConfig.highRiskThreshold,
                          scoringConfig.moderateRiskThreshold
                        )}`}
                      >
                        {sm.reliabilityScore !== null ? (
                          sm.reliabilityScore.toFixed(1)
                        ) : (
                          <UnavailableSignal
                            label="Withheld"
                            reason={`Requires ${scoringConfig.minSampleSize} completed orders (${sm.evaluatedCount} logged) — not a zero score or risk alert`}
                          />
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                        {pi?.originalPromiseAdherenceRate !== null &&
                        pi?.originalPromiseAdherenceRate !== undefined
                          ? formatPercent(pi.originalPromiseAdherenceRate, 0)
                          : 'N/A'}{' '}
                        /{' '}
                        {pi && pi.evaluatedRevisedCount > 0 ? (
                          formatPercent(pi.revisedPromiseAdherenceRate, 0)
                        ) : (
                          <UnavailableSignal
                            label="None"
                            reason="No evaluated revised deliveries for this supplier"
                          />
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                        {pi && pi.totalRevisions > 0
                          ? `${pi.totalRevisions} (+${pi.totalDaysExtended}d)`
                          : '0'}
                      </td>
                      <td
                        className={`py-2.5 px-3 font-mono tabular-nums text-right font-bold ${getScoreTextClass(
                          pi?.integrityScore ?? null,
                          promiseIntegrityConfig.moderateIntegrityThreshold,
                          promiseIntegrityConfig.highIntegrityThreshold
                        )}`}
                      >
                        {pi?.integrityScore !== null && pi?.integrityScore !== undefined ? (
                          pi.integrityScore.toFixed(1)
                        ) : (
                          <UnavailableSignal
                            label="Withheld"
                            reason={`Requires ${promiseIntegrityConfig.minSampleSize} completed orders — not a low-integrity penalty`}
                          />
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <TrendLabel direction={sm.trend.direction} />
                      </td>
                      <td className="py-2.5 pl-3 pr-5 whitespace-nowrap">
                        <div className="flex flex-col leading-tight">
                          <RiskLabel level={sm.riskLevel} />
                          {pi && <IntegrityTierLabel tier={pi.integrityTier} />}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {/* Tab 2: Delivery History Ledger */}
      {activeTab === 'history' && (
        computedCommitments.length === 0 ? (
          <EmptyState
            title="No delivery history in selected range"
            description="Adjust the date range or supplier filter to view commitment history."
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-600">
                    <th className="py-3 pl-5 pr-3">PO number</th>
                    <th className="py-3 px-3">Supplier</th>
                    <th className="py-3 px-3">Promised</th>
                    <th className="py-3 px-3">Revised</th>
                    <th className="py-3 px-3">Actual</th>
                    <th className="py-3 px-3 text-right">Fill rate</th>
                    <th className="py-3 px-3 text-right">Value</th>
                    <th className="py-3 px-3 text-right">vs Orig</th>
                    <th className="py-3 px-3 text-right">vs Rev</th>
                    <th className="py-3 px-3">Evidence</th>
                    <th className="py-3 pl-3 pr-5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {computedCommitments.map((row) => (
                    <tr key={row.commitment.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pl-5 pr-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {row.commitment.poNumber}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                        {row.supplierName}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {row.commitment.promisedDate ? (
                          formatCompactDate(row.commitment.promisedDate)
                        ) : (
                          <UnavailableSignal
                            label="Missing date"
                            reason="No original promised deadline recorded"
                            showIcon
                          />
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {row.commitment.revisedDate ? (
                          formatCompactDate(row.commitment.revisedDate)
                        ) : (
                          <UnavailableSignal label="Unrevised" reason="No schedule revision recorded" />
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {row.commitment.actualDeliveryDate ? (
                          formatCompactDate(row.commitment.actualDeliveryDate)
                        ) : (
                          <UnavailableSignal
                            label="Not recorded"
                            reason="No actual completion date recorded yet — never fabricated"
                          />
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                        {row.fillRate.toFixed(0)}%
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                        {row.commitment.orderValueUsd !== undefined ? (
                          formatCurrency(row.commitment.orderValueUsd)
                        ) : (
                          <UnavailableSignal label="Unavailable" reason="Order value not provided" />
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-800 whitespace-nowrap">
                        {row.delayDaysVsOriginal !== null ? (
                          formatSignedDays(row.delayDaysVsOriginal)
                        ) : row.isOverdue ? (
                          <span className="text-red-700 font-semibold">+{row.overdueDays}d</span>
                        ) : (
                          <UnavailableSignal label="Pending" reason="Commitment not yet closed" />
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-500 whitespace-nowrap">
                        {row.delayDaysVsRevised !== null ? (
                          formatSignedDays(row.delayDaysVsRevised)
                        ) : (
                          <UnavailableSignal label="N/A" reason="No completed variance vs revised date" />
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-500 whitespace-nowrap">
                        {row.commitment.evidenceRef || (
                          <UnavailableSignal label="None" reason="No reference ID provided" />
                        )}
                      </td>
                      <td className="py-2.5 pl-3 pr-5 whitespace-nowrap">
                        <CommitmentStatusLabel
                          status={row.status}
                          isOverduePartial={row.isCurrentlyPartial && row.isOverdue}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {/* Tab 3: Delay Analysis */}
      {activeTab === 'delays' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            <section className="bg-white border border-slate-200 rounded-md flex flex-col">
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="text-sm font-bold text-slate-900">
                  Delivery variance distribution
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Completed commitments grouped by days relative to baseline
                </p>
              </div>
              <div className="p-6 flex-1 min-h-[260px]">
                {reportDashboard.evaluatedCommitments === 0 ? (
                  <p className="text-xs text-slate-500 py-10 text-center">
                    No completed deliveries inside this filter window.
                  </p>
                ) : (
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart
                      data={reportDashboard.delayBuckets}
                      margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="bucket"
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        axisLine={{ stroke: '#CBD5E1' }}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#FFFFFF',
                          border: '1px solid #CBD5E1',
                          borderRadius: '4px',
                          fontSize: '12px',
                        }}
                        formatter={(val, _name, item) => {
                          const pct = (item?.payload as { percentage?: number })?.percentage ?? 0;
                          return [`${val} orders (${pct}%)`, 'Count'];
                        }}
                      />
                      <Bar dataKey="count" barSize={32} radius={[2, 2, 0, 0]}>
                        {reportDashboard.delayBuckets.map((b, i) => (
                          <Cell
                            key={i}
                            fill={
                              b.tone === 'positive'
                                ? '#15803D'
                                : b.tone === 'warning'
                                  ? '#D97706'
                                  : '#B91C1C'
                            }
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </section>

            <section className="bg-white border border-slate-200 rounded-md flex flex-col">
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="text-sm font-bold text-slate-900">
                  On-time performance by category
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Highlights industrial spend categories driving the most delay
                </p>
              </div>
              <div className="p-6 flex-1 min-h-[260px]">
                {reportDashboard.categoryPerformance.length === 0 ? (
                  <p className="text-xs text-slate-500 py-10 text-center">
                    No category data available for this selection.
                  </p>
                ) : (
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart
                      data={reportDashboard.categoryPerformance}
                      layout="vertical"
                      margin={{ top: 4, right: 20, left: 4, bottom: 0 }}
                    >
                      <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" horizontal={false} />
                      <XAxis
                        type="number"
                        domain={[0, 100]}
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        axisLine={{ stroke: '#CBD5E1' }}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="category"
                        width={145}
                        tick={{ fontSize: 11, fill: '#334155' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#FFFFFF',
                          border: '1px solid #CBD5E1',
                          borderRadius: '4px',
                          fontSize: '12px',
                        }}
                        formatter={(val) => [`${Number(val).toFixed(1)}%`, 'On-time rate']}
                      />
                      <Bar dataKey="onTimeRate" fill="#2563EB" barSize={18} radius={[0, 2, 2, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </section>
          </div>

          {/* Schedule Revision Slippage Table */}
          <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="text-sm font-bold text-slate-900">
                Schedule revisions & promise slippage ({revisedOrders.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Orders where the supplier pushed the original promised delivery date
              </p>
            </div>
            {revisedOrders.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs text-slate-500">
                No revised delivery dates in this report selection.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-600">
                      <th className="py-2.5 pl-6 pr-3">PO number</th>
                      <th className="py-2.5 px-3">Supplier</th>
                      <th className="py-2.5 px-3">Original</th>
                      <th className="py-2.5 px-3">Final revised</th>
                      <th className="py-2.5 px-3 text-right">Revs / Ext.</th>
                      <th className="py-2.5 px-3 text-right">vs Orig</th>
                      <th className="py-2.5 px-3 text-right">vs Rev</th>
                      <th className="py-2.5 pl-3 pr-6">Latest stated reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {revisedOrders.map((row) => {
                      const pi = reportPromiseIntegrity.byCommitmentId[row.commitment.id];
                      const lastStep = pi?.revisionSteps[pi.revisionSteps.length - 1];
                      const latestReason = lastStep?.reason || '—';
                      const isExpanded = expandedRevPoId === row.commitment.id;
                      return (
                        <Fragment key={row.commitment.id}>
                          <tr className="hover:bg-slate-50">
                            <td className="py-2.5 pl-6 pr-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedRevPoId(isExpanded ? null : row.commitment.id)
                                }
                                aria-expanded={isExpanded}
                                className="inline-flex items-center gap-1.5 hover:text-[#2563EB] transition-colors"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                                )}
                                {row.commitment.poNumber}
                              </button>
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                              {row.supplierName}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              {formatCompactDate(pi?.originalPromisedDate ?? row.commitment.promisedDate)}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {formatCompactDate(pi?.finalRevisedDate ?? row.commitment.revisedDate)}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-right text-amber-700 font-semibold whitespace-nowrap">
                              {pi ? `${pi.totalRevisions} (+${pi.totalDaysExtended}d)` : formatSignedDays(row.revisionSlipDays)}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-800 whitespace-nowrap">
                              {pi?.originalPromiseSlippage !== null && pi?.originalPromiseSlippage !== undefined
                                ? formatSignedDays(pi.originalPromiseSlippage)
                                : 'Open'}
                            </td>
                            <td
                              className={`py-2.5 px-3 font-mono tabular-nums text-right whitespace-nowrap font-semibold ${
                                pi?.revisedDateMissed
                                  ? 'text-red-700'
                                  : pi?.finalRevisedPromiseVariance !== null && pi?.finalRevisedPromiseVariance !== undefined
                                    ? 'text-emerald-700'
                                    : 'text-slate-400 font-normal'
                              }`}
                            >
                              {pi?.finalRevisedPromiseVariance !== null && pi?.finalRevisedPromiseVariance !== undefined
                                ? formatSignedDays(pi.finalRevisedPromiseVariance)
                                : pi?.liveVarianceVsRevised !== null && pi?.liveVarianceVsRevised !== undefined
                                  ? `+${pi.liveVarianceVsRevised}d`
                                  : 'Pending'}
                            </td>
                            <td className="py-2.5 pl-3 pr-6 text-slate-600 max-w-[300px] truncate">
                              {latestReason}
                              {lastStep?.recordedBy ? ` (${lastStep.recordedBy})` : ''}
                            </td>
                          </tr>
                          {isExpanded && pi && (
                            <tr>
                              <td colSpan={8} className="px-6 py-4 pl-12 bg-slate-50/60 border-t border-slate-100">
                                <PromiseRevisionTimeline integrity={pi} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
