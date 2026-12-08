import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Database, FlaskConical, Plus, Upload } from 'lucide-react';
import type {
  ActivityEvent,
  CommitmentRadarSummary,
  ComputedCommitment,
  ComputedSupplierMetrics,
  DashboardMetrics,
  ImportAuditEntry,
  NavigationPage,
  PortfolioProcurementDecisionSummary,
  PortfolioPromiseIntegritySummary,
  PromiseIntegrityConfig,
  ScoringConfig,
  WorkspaceDataSource,
  WorkspaceMode,
} from '../../types/domain';
import { formatWorkspaceSourceLabel } from '../../engine/dataSourceState';
import {
  formatCompactDate,
  formatPercent,
  formatSignedDays,
  formatTimestamp,
} from '../../utils/date';
import {
  CommitmentStatusLabel,
  ConfidenceLabel,
  getScoreTextClass,
  IntegrityTierLabel,
  RadarRiskLabel,
  RecommendationLabel,
} from '../ui/StatusText';
import { OlistProvenanceNotice } from '../pipeline/OlistProvenanceNotice';

interface DashboardPageProps {
  dashboard: DashboardMetrics;
  radarSummary: CommitmentRadarSummary;
  promiseIntegrity: PortfolioPromiseIntegritySummary;
  promiseIntegrityConfig: PromiseIntegrityConfig;
  decisionSummary: PortfolioProcurementDecisionSummary;
  supplierMetrics: ComputedSupplierMetrics[];
  activities: ActivityEvent[];
  scoringConfig: ScoringConfig;
  onNavigate: (page: NavigationPage) => void;
  onOpenSupplier: (supplierId: string) => void;
  onOpenNewSupplier: () => void;
  onOpenNewCommitment: () => void;
  onRecordDelivery: (commitment: ComputedCommitment) => void;
  onViewCommitment: (commitment: ComputedCommitment) => void;
  workspaceMode: WorkspaceMode;
  dataSource?: WorkspaceDataSource;
  lastImportEntry?: ImportAuditEntry | null;
  showOlistAttribution?: boolean;
  onLoadDemo: () => void;
}

export function DashboardPage({
  dashboard,
  radarSummary,
  promiseIntegrity,
  promiseIntegrityConfig,
  decisionSummary,
  supplierMetrics,
  activities,
  scoringConfig,
  onNavigate,
  onOpenSupplier,
  onOpenNewSupplier,
  onOpenNewCommitment,
  onRecordDelivery,
  onViewCommitment,
  workspaceMode,
  dataSource,
  lastImportEntry,
  showOlistAttribution = false,
  onLoadDemo,
}: DashboardPageProps) {
  const MAX_CHART_SUPPLIERS = 12;

  const rankedSuppliers = useMemo(
    () =>
      supplierMetrics
        .filter((s) => s.hasSufficientData && s.reliabilityScore !== null)
        .sort((a, b) => (a.reliabilityScore ?? 0) - (b.reliabilityScore ?? 0))
        .map((s) => ({
          id: s.supplier.id,
          name: s.supplier.name.length > 22 ? `${s.supplier.name.slice(0, 20)}…` : s.supplier.name,
          fullName: s.supplier.name,
          score: s.reliabilityScore ?? 0,
          riskLevel: s.riskLevel,
          evaluatedCount: s.evaluatedCount,
          onTimeRate: s.onTimeRate ?? 0,
        })),
    [supplierMetrics]
  );

  const visibleChartSuppliers = useMemo(
    () => rankedSuppliers.slice(0, MAX_CHART_SUPPLIERS),
    [rankedSuppliers]
  );

  const getBarColor = (score: number): string => {
    if (score < scoringConfig.highRiskThreshold) return '#B91C1C';
    if (score < scoringConfig.moderateRiskThreshold) return '#D97706';
    return '#15803D';
  };

  if (dashboard.totalSuppliers === 0 && dashboard.totalCommitments === 0) {
    return (
      <div className="space-y-6">
        <div>
          <p className="text-[11px] font-mono font-semibold tracking-[0.12em] text-slate-500 uppercase">
            Promise → Evidence → Risk → Decision
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-1">
            Commitment Overview
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Monitor promised delivery dates, variance, and supplier reliability from one workspace.
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-md px-6 py-12 text-center">
          <Database className="w-7 h-7 text-slate-400 mx-auto" aria-hidden="true" />
          <h2 className="mt-3 text-base font-bold text-slate-900">
            No suppliers or purchase commitments in My Workspace yet
          </h2>
          <p className="mt-1.5 text-sm text-slate-500 max-w-xl mx-auto leading-relaxed">
            Import a procurement CSV file, create your first supplier manually, or open the
            isolated Demo Workspace to explore CommitCheck with illustrative industrial data.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('pipeline')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded transition-colors"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Import procurement CSV
            </button>
            <button
              type="button"
              onClick={onOpenNewSupplier}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add first supplier
            </button>
            <button
              type="button"
              onClick={onLoadDemo}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors"
            >
              <FlaskConical className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
              Load Demo Workspace
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Title */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Commitment Overview
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Live portfolio metrics across {dashboard.evaluatedCommitments} completed deliveries
            {' · '}Variance measured vs.{' '}
            {scoringConfig.varianceBaseline === 'original'
              ? 'original promised date'
              : 'latest revised date'}
          </p>
        </div>
      </div>

      {showOlistAttribution && (
        <OlistProvenanceNotice
          matchedActiveDataset
          compact
          sourceLabel={formatWorkspaceSourceLabel(workspaceMode, dataSource)}
          fileName={lastImportEntry?.fileName ?? null}
          dateRangeStart={lastImportEntry?.dateRangeStart ?? null}
          dateRangeEnd={lastImportEntry?.dateRangeEnd ?? null}
        />
      )}

      {/* 6-Column Unified Hairline KPI Strip */}
      <section
        aria-label="Key supplier commitment metrics"
        className="bg-white border border-slate-200 rounded-md grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-y md:divide-y-0 divide-slate-200"
      >
        <button
          type="button"
          onClick={() => onNavigate('suppliers')}
          className="text-left px-5 py-4 hover:bg-slate-50 transition-colors border-r border-slate-200"
        >
          <p className="text-xs font-medium text-slate-500">Total suppliers</p>
          <p className="text-2xl font-mono font-semibold text-slate-900 tabular-nums mt-1.5">
            {dashboard.totalSuppliers}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {dashboard.evaluatedSuppliers} scored · {dashboard.insufficientDataSuppliers} pending
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('commitments')}
          className="text-left px-5 py-4 hover:bg-slate-50 transition-colors md:border-r border-slate-200"
        >
          <p className="text-xs font-medium text-slate-500">Active commitments</p>
          <p className="text-2xl font-mono font-semibold text-slate-900 tabular-nums mt-1.5">
            {dashboard.activeCommitments}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            of {dashboard.totalCommitments} total POs
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('commitments')}
          className="text-left px-5 py-4 hover:bg-slate-50 transition-colors border-r md:border-r-0 xl:border-r border-slate-200"
        >
          <p className="text-xs font-medium text-slate-500">Overdue commitments</p>
          <p
            className={`text-2xl font-mono font-semibold tabular-nums mt-1.5 ${
              dashboard.overdueCommitments > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {dashboard.overdueCommitments}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {dashboard.overdueCommitments > 0
              ? `Up to ${dashboard.maxOverdueDays}d past due`
              : 'All open orders on track'}
          </p>
        </button>

        <div className="px-5 py-4 md:border-t xl:border-t-0 md:border-r border-slate-200">
          <p className="text-xs font-medium text-slate-500">On-time delivery</p>
          <p
            className={`text-2xl font-mono font-semibold tabular-nums mt-1.5 ${
              dashboard.onTimeDeliveryRate === null
                ? 'text-slate-400'
                : dashboard.onTimeDeliveryRate >= 85
                  ? 'text-emerald-700'
                  : dashboard.onTimeDeliveryRate >= 70
                    ? 'text-amber-700'
                    : 'text-red-700'
            }`}
          >
            {formatPercent(dashboard.onTimeDeliveryRate, 1)}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {dashboard.onTimeCommitments} of {dashboard.evaluatedCommitments} completed
          </p>
        </div>

        <div className="px-5 py-4 border-r md:border-t xl:border-t-0 border-slate-200">
          <p className="text-xs font-medium text-slate-500">Average delay</p>
          <p
            className={`text-2xl font-mono font-semibold tabular-nums mt-1.5 ${
              dashboard.averageDelay === null
                ? 'text-slate-400'
                : dashboard.averageDelay <= 0
                  ? 'text-emerald-700'
                  : dashboard.averageDelay <= 3
                    ? 'text-amber-700'
                    : 'text-red-700'
            }`}
          >
            {formatSignedDays(dashboard.averageDelay, 1)}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            Median {formatSignedDays(dashboard.medianDelay, 1)}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('risk')}
          className="text-left px-5 py-4 hover:bg-slate-50 transition-colors md:border-t xl:border-t-0 border-slate-200"
        >
          <p className="text-xs font-medium text-slate-500">High-risk suppliers</p>
          <p
            className={`text-2xl font-mono font-semibold tabular-nums mt-1.5 ${
              dashboard.highRiskSuppliersCount > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {dashboard.highRiskSuppliersCount}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {dashboard.worseningSuppliersCount} worsening · score &lt;{' '}
            {scoringConfig.highRiskThreshold}
          </p>
        </button>
      </section>

      {/* Primary Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Monthly On-Time Trend & Average Delay */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-md flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200 flex items-baseline justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Delivery performance over time
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Monthly on-time delivery rate (%) and average signed delay (days)
              </p>
            </div>
            <div className="hidden sm:flex items-center gap-4 text-xs text-slate-500 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-0.5 bg-[#2563EB] inline-block" aria-hidden="true" />
                On-time %
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-slate-200 border border-slate-300 inline-block rounded-[1px]" aria-hidden="true" />
                Avg delay (d)
              </span>
            </div>
          </div>

          <div className="p-6 flex-1 min-h-[280px]">
            {dashboard.monthlyPerformance.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-8">
                <p className="text-sm font-medium text-slate-700">
                  No completed deliveries to plot yet
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Record actual delivery dates on open purchase commitments to populate trends.
                </p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <ComposedChart
                  data={dashboard.monthlyPerformance}
                  margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                >
                  <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 12, fill: '#64748B' }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="left"
                    domain={[0, 100]}
                    tickFormatter={(v) => `${v}%`}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    tickFormatter={(v) => `${v}d`}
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
                      boxShadow: '0 4px 12px rgba(15,23,42,0.08)',
                    }}
                    formatter={(value, name) => {
                      const num = Number(value);
                      if (name === 'On-time rate') return [`${num.toFixed(1)}%`, name];
                      return [formatSignedDays(num, 1), name];
                    }}
                  />
                  <Bar
                    yAxisId="right"
                    dataKey="averageDelay"
                    name="Average delay"
                    fill="#CBD5E1"
                    radius={[2, 2, 0, 0]}
                    barSize={26}
                  />
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="onTimeRate"
                    name="On-time rate"
                    stroke="#2563EB"
                    strokeWidth={2.25}
                    dot={{ r: 3.5, fill: '#2563EB', strokeWidth: 0 }}
                    activeDot={{ r: 5, fill: '#1D4ED8' }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        {/* Supplier Reliability Comparison */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-md flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200 flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Supplier reliability scores
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {rankedSuppliers.length > MAX_CHART_SUPPLIERS
                  ? `Lowest ${MAX_CHART_SUPPLIERS} of ${rankedSuppliers.length} scored suppliers (≥ ${scoringConfig.minSampleSize} orders) · Click bar for detail`
                  : `Scored suppliers (≥ ${scoringConfig.minSampleSize} completed orders) · Click bar for detail`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('suppliers')}
              className="text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap shrink-0"
            >
              View all
            </button>
          </div>

          <div className="p-6 flex-1 min-h-[280px]">
            {rankedSuppliers.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-8">
                <p className="text-sm font-medium text-slate-700">
                  No suppliers meet the scoring threshold yet
                </p>
                <p className="text-xs text-slate-500 mt-1 max-w-xs">
                  At least {scoringConfig.minSampleSize} completed deliveries are required per
                  supplier before displaying a reliability score.
                </p>
              </div>
            ) : (
              <ResponsiveContainer
                width="100%"
                height={Math.max(260, visibleChartSuppliers.length * 28)}
              >
                <BarChart
                  data={visibleChartSuppliers}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 4, bottom: 0 }}
                >
                  <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" horizontal={false} />
                  <XAxis
                    type="number"
                    domain={[0, 100]}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={142}
                    tick={{ fontSize: 11, fill: '#334155' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <ReferenceLine
                    x={scoringConfig.highRiskThreshold}
                    stroke="#B91C1C"
                    strokeDasharray="3 3"
                  />
                  <ReferenceLine
                    x={scoringConfig.moderateRiskThreshold}
                    stroke="#15803D"
                    strokeDasharray="3 3"
                  />
                  <Tooltip
                    cursor={{ fill: '#F1F5F9' }}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #CBD5E1',
                      borderRadius: '4px',
                      fontSize: '12px',
                    }}
                    formatter={(value) => [`${Number(value).toFixed(1)} / 100`, 'Reliability score']}
                    labelFormatter={(_label, payload) => {
                      const row = payload?.[0]?.payload as (typeof rankedSuppliers)[number] | undefined;
                      return row
                        ? `${row.fullName} (${row.evaluatedCount} orders · ${row.onTimeRate}% OTD)`
                        : '';
                    }}
                  />
                  <Bar
                    dataKey="score"
                    barSize={18}
                    radius={[0, 2, 2, 0]}
                    className="cursor-pointer"
                    onClick={(entry) => {
                      if (entry && typeof entry.id === 'string') {
                        onOpenSupplier(entry.id);
                      }
                    }}
                  >
                    {visibleChartSuppliers.map((item) => (
                      <Cell key={item.id} fill={getBarColor(item.score)} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>
      </div>

      {/* Feature 3: Compact Procurement Decisions section */}
      {decisionSummary.totalSuppliers > 0 && (
        <section
          aria-label="Procurement Decisions"
          className="bg-white border border-slate-200 rounded-md overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-baseline justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Procurement Decisions</h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {decisionSummary.considerAlternativeCount > 0 && (
                  <>
                    <span className="text-red-700 font-semibold">
                      {decisionSummary.considerAlternativeCount} consider alternative
                    </span>
                    {' · '}
                  </>
                )}
                {decisionSummary.limitExposureCount > 0 && (
                  <>
                    <span className="text-orange-700 font-semibold">
                      {decisionSummary.limitExposureCount} limit exposure
                    </span>
                    {' · '}
                  </>
                )}
                {decisionSummary.requestConfirmationCount > 0 && (
                  <>
                    <span className="text-amber-700 font-semibold">
                      {decisionSummary.requestConfirmationCount} request confirmation
                    </span>
                    {' · '}
                  </>
                )}
                <span className="text-blue-700 font-medium">
                  {decisionSummary.proceedWithMonitoringCount} monitor
                </span>
                {' · '}
                <span className="text-emerald-700 font-medium">
                  {decisionSummary.proceedCount} proceed
                </span>
                {decisionSummary.insufficientEvidenceCount > 0 && (
                  <>
                    {' · '}
                    <span>{decisionSummary.insufficientEvidenceCount} insufficient evidence</span>
                  </>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('risk')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap shrink-0"
            >
              Compare all decisions
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {(() => {
            const attentionRows = decisionSummary.bySupplier.filter(
              (d) =>
                d.category === 'CONSIDER_ALTERNATIVE' ||
                d.category === 'LIMIT_EXPOSURE' ||
                d.category === 'REQUEST_CONFIRMATION' ||
                d.category === 'INSUFFICIENT_EVIDENCE'
            );
            const rowsToShow =
              attentionRows.length > 0
                ? attentionRows.slice(0, 5)
                : decisionSummary.bySupplier.slice(0, 4);

            return (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-600">
                      <th className="py-2.5 pl-6 pr-3">Supplier</th>
                      <th className="py-2.5 px-3">Recommendation</th>
                      <th className="py-2.5 px-3 text-right">Rel. / Int.</th>
                      <th className="py-2.5 px-3">Open PO risk</th>
                      <th className="py-2.5 px-3">Confidence</th>
                      <th className="py-2.5 px-3">Recommended next action</th>
                      <th className="py-2.5 pl-3 pr-6 text-right">Why?</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rowsToShow.map((dec) => {
                      const m = dec.metricsSnapshot;
                      return (
                        <tr key={dec.supplierId} className="hover:bg-slate-50 transition-colors">
                          <td className="py-2.5 pl-6 pr-3 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onOpenSupplier(dec.supplierId)}
                              className="font-semibold text-slate-900 hover:text-[#2563EB] transition-colors"
                            >
                              {dec.supplierName}
                            </button>
                            <p className="text-[11px] text-slate-500">{dec.supplierCategory}</p>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <RecommendationLabel category={dec.category} />
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <span
                              className={`font-semibold ${getScoreTextClass(
                                m.reliabilityScore,
                                scoringConfig.highRiskThreshold,
                                scoringConfig.moderateRiskThreshold
                              )}`}
                            >
                              {m.reliabilityScore !== null ? m.reliabilityScore.toFixed(1) : '—'}
                            </span>
                            <span className="text-slate-300 mx-1">/</span>
                            <span
                              className={`font-semibold ${getScoreTextClass(
                                m.promiseIntegrityScore,
                                promiseIntegrityConfig.moderateIntegrityThreshold,
                                promiseIntegrityConfig.highIntegrityThreshold
                              )}`}
                            >
                              {m.promiseIntegrityScore !== null
                                ? m.promiseIntegrityScore.toFixed(1)
                                : '—'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {m.highestOpenRisk ? (
                              <RadarRiskLabel level={m.highestOpenRisk} />
                            ) : (
                              <span className="text-slate-500">None open</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap tabular-nums text-slate-500">
                            <ConfidenceLabel level={dec.confidence} />{' '}
                            <span className="font-mono text-[11px]">(n={m.evaluatedCount})</span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 max-w-[300px] truncate" title={dec.recommendedNextAction}>
                            {dec.recommendedNextAction}
                          </td>
                          <td className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onOpenSupplier(dec.supplierId)}
                              className="font-semibold text-[#2563EB] hover:text-[#1D4ED8] transition-colors"
                            >
                              Inspect
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })()}
        </section>
      )}

      {/* Live Promise Integrity Summary (separate from Reliability Score) */}
      {promiseIntegrity.totalCommitments > 0 && (
        <section
          aria-label="Promise Integrity summary"
          className="bg-white border border-slate-200 rounded-md overflow-hidden"
        >
          <div className="px-6 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Promise Integrity summary{' '}
                <span className="font-normal text-slate-500">
                  (separate from Reliability Score)
                </span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                Immutable original promise adherence and schedule revision audit across{' '}
                {promiseIntegrity.totalCommitments} commitments ({promiseIntegrity.scoredSuppliersCount}{' '}
                scored · {promiseIntegrity.insufficientDataSuppliersCount} insufficient data)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap shrink-0"
            >
              View integrity report
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-y md:divide-y-0 divide-slate-200 text-xs">
            <div className="px-5 py-3.5 border-r border-slate-200">
              <p className="text-slate-500">Avg integrity score</p>
              <p
                className={`text-xl font-mono font-semibold tabular-nums mt-1 ${getScoreTextClass(
                  promiseIntegrity.averageIntegrityScore,
                  promiseIntegrityConfig.moderateIntegrityThreshold,
                  promiseIntegrityConfig.highIntegrityThreshold
                )}`}
              >
                {promiseIntegrity.averageIntegrityScore !== null
                  ? promiseIntegrity.averageIntegrityScore.toFixed(1)
                  : '—'}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                {promiseIntegrity.lowIntegrityCount} low · {promiseIntegrity.moderateIntegrityCount}{' '}
                mod · {promiseIntegrity.highIntegrityCount} high
              </p>
            </div>

            <div className="px-5 py-3.5 md:border-r border-slate-200">
              <p className="text-slate-500">Original adherence</p>
              <p className="text-xl font-mono font-semibold text-slate-900 tabular-nums mt-1">
                {formatPercent(promiseIntegrity.originalPromiseAdherenceRate, 1)}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                {promiseIntegrity.originalPromiseMetCount} of {promiseIntegrity.evaluatedCount}{' '}
                completed
              </p>
            </div>

            <div className="px-5 py-3.5 border-r md:border-r-0 xl:border-r border-slate-200">
              <p className="text-slate-500">Revised adherence</p>
              <p
                className={`text-xl font-mono font-semibold tabular-nums mt-1 ${
                  promiseIntegrity.revisedPromiseAdherenceRate === null
                    ? 'text-slate-400'
                    : promiseIntegrity.revisedPromiseAdherenceRate >= 80
                      ? 'text-emerald-700'
                      : promiseIntegrity.revisedPromiseAdherenceRate >= 50
                        ? 'text-amber-700'
                        : 'text-red-700'
                }`}
              >
                {formatPercent(promiseIntegrity.revisedPromiseAdherenceRate, 1)}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                {promiseIntegrity.revisedPromiseMetCount} of{' '}
                {promiseIntegrity.evaluatedRevisedCount} revised POs
              </p>
            </div>

            <div className="px-5 py-3.5 md:border-t xl:border-t-0 md:border-r border-slate-200">
              <p className="text-slate-500">Revision frequency</p>
              <p className="text-xl font-mono font-semibold text-slate-900 tabular-nums mt-1">
                {formatPercent(promiseIntegrity.revisionFrequency, 1)}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                {promiseIntegrity.revisedCommitmentCount} POs · {promiseIntegrity.totalRevisions}{' '}
                events
              </p>
            </div>

            <div className="px-5 py-3.5 border-r md:border-t xl:border-t-0 border-slate-200">
              <p className="text-slate-500">Total days extended</p>
              <p
                className={`text-xl font-mono font-semibold tabular-nums mt-1 ${
                  promiseIntegrity.totalDaysExtended > 0 ? 'text-amber-700' : 'text-slate-900'
                }`}
              >
                {promiseIntegrity.totalDaysExtended > 0
                  ? `+${promiseIntegrity.totalDaysExtended}d`
                  : '0d'}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                {promiseIntegrity.averageExtensionPerRevision !== null
                  ? `Avg +${promiseIntegrity.averageExtensionPerRevision.toFixed(1)}d / rev`
                  : 'No extensions logged'}
              </p>
            </div>

            <div className="px-5 py-3.5 md:border-t xl:border-t-0 border-slate-200">
              <p className="text-slate-500">Revised dates missed</p>
              <p
                className={`text-xl font-mono font-semibold tabular-nums mt-1 ${
                  promiseIntegrity.revisedDatesMissedCount > 0 ? 'text-red-700' : 'text-emerald-700'
                }`}
              >
                {promiseIntegrity.revisedDatesMissedCount}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                {promiseIntegrity.recentRevisionCount} rev
                {promiseIntegrity.recentRevisionCount === 1 ? '' : 's'} in last 60d
              </p>
            </div>
          </div>

          {promiseIntegrity.bySupplier.some(
            (s) => s.hasSufficientData && s.integrityScore !== null
          ) && (
            <div className="px-6 py-2.5 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span className="text-slate-500 font-medium">Lowest integrity:</span>
              {promiseIntegrity.bySupplier
                .filter((s) => s.hasSufficientData && s.integrityScore !== null)
                .sort((a, b) => (a.integrityScore ?? 100) - (b.integrityScore ?? 100))
                .slice(0, 3)
                .map((sup) => (
                  <button
                    key={sup.supplierId}
                    type="button"
                    onClick={() => onOpenSupplier(sup.supplierId)}
                    className="inline-flex items-center gap-1.5 text-slate-700 hover:text-[#2563EB] transition-colors tabular-nums"
                  >
                    <span className="font-medium">{sup.supplierName}</span>
                    <span className="font-mono font-semibold">
                      {sup.integrityScore?.toFixed(1)}
                    </span>
                    <IntegrityTierLabel tier={sup.integrityTier} />
                  </button>
                ))}
            </div>
          )}
        </section>
      )}

      {/* Live Commitment Risk Radar Preview */}
      {radarSummary.totalOpen > 0 && (
        <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Commitment Risk Radar
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {radarSummary.criticalCount} critical · {radarSummary.elevatedCount} elevated ·{' '}
                {radarSummary.watchCount} watch · {radarSummary.lowCount} low
                {radarSummary.insufficientDataCount > 0
                  ? ` · ${radarSummary.insufficientDataCount} insufficient data`
                  : ''}{' '}
                across {radarSummary.totalOpen} open commitments (qualitative triage)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('risk')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap shrink-0"
            >
              Open full Risk Radar
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-600">
                  <th className="py-2.5 pl-6 pr-3">PO / Item</th>
                  <th className="py-2.5 px-3">Supplier</th>
                  <th className="py-2.5 px-3">Due window</th>
                  <th className="py-2.5 px-3">Risk tier</th>
                  <th className="py-2.5 px-3">Confidence</th>
                  <th className="py-2.5 px-3">Recommended action</th>
                  <th className="py-2.5 pl-3 pr-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {radarSummary.assessments.slice(0, 5).map((item) => (
                  <tr key={item.commitmentId} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 pl-6 pr-3 min-w-[160px]">
                      <button
                        type="button"
                        onClick={() => onViewCommitment(item.computedCommitment)}
                        className="font-mono font-semibold text-slate-900 hover:text-[#2563EB] transition-colors"
                      >
                        {item.poNumber}
                      </button>
                      <p className="text-slate-500 truncate max-w-[190px]">
                        {item.itemDescription}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenSupplier(item.supplierId)}
                        className="hover:text-[#2563EB] transition-colors"
                      >
                        {item.supplierName}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                      <span className="text-slate-700">{formatCompactDate(item.dueDate)}</span>{' '}
                      <span
                        className={
                          item.isOverdue
                            ? 'text-red-700 font-semibold'
                            : item.daysUntilDue <= 7
                              ? 'text-amber-700 font-medium'
                              : 'text-slate-500'
                        }
                      >
                        {item.isOverdue
                          ? `(+${item.overdueDays}d)`
                          : item.daysUntilDue === 0
                            ? '(today)'
                            : `(${item.daysUntilDue}d)`}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <RadarRiskLabel level={item.riskLevel} />
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap tabular-nums text-slate-500">
                      <ConfidenceLabel level={item.confidence} />{' '}
                      <span className="font-mono text-[11px]">(n={item.sampleSize})</span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 max-w-[280px] truncate">
                      {item.recommendedAction}
                    </td>
                    <td className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onRecordDelivery(item.computedCommitment)}
                        className="font-semibold text-[#2563EB] hover:text-[#1D4ED8] transition-colors"
                      >
                        Log delivery
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Attention Queue & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Attention Queue */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-md flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Attention queue</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Overdue open commitments, partial shipments, and latest recorded delays
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('commitments')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap shrink-0"
            >
              All commitments
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {dashboard.attentionQueue.length === 0 ? (
            <div className="px-6 py-10 text-center flex-1 flex flex-col items-center justify-center">
              <p className="text-sm font-medium text-slate-700">No overdue or delayed items</p>
              <p className="text-xs text-slate-500 mt-1">
                All recorded commitments are currently on schedule.
              </p>
              <button
                type="button"
                onClick={onOpenNewCommitment}
                className="mt-4 px-3.5 py-1.5 text-xs font-medium text-[#2563EB] border border-blue-200 rounded hover:bg-blue-50 transition-colors"
              >
                Create commitment
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-2.5 pl-6 pr-3">PO / Item</th>
                    <th className="py-2.5 px-3">Supplier</th>
                    <th className="py-2.5 px-3">Due / Actual</th>
                    <th className="py-2.5 px-3 text-right">Variance</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 pl-3 pr-6 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {dashboard.attentionQueue.map((row) => (
                    <tr key={row.commitment.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-2.5 pl-6 pr-3 min-w-[160px]">
                        <button
                          type="button"
                          onClick={() => onViewCommitment(row)}
                          className="font-mono text-xs font-semibold text-slate-900 hover:text-[#2563EB] transition-colors"
                        >
                          {row.commitment.poNumber}
                        </button>
                        <p className="text-xs text-slate-500 truncate max-w-[190px]">
                          {row.commitment.itemDescription}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-700 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenSupplier(row.commitment.supplierId)}
                          className="hover:text-[#2563EB] transition-colors"
                        >
                          {row.supplierName}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {row.isEvaluated
                          ? formatCompactDate(row.commitment.actualDeliveryDate)
                          : formatCompactDate(row.currentDueDate)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-xs font-mono font-semibold tabular-nums text-right whitespace-nowrap ${
                          row.isOverdue
                            ? 'text-red-700'
                            : (row.effectiveDelayDays ?? 0) > 0
                              ? 'text-amber-700'
                              : 'text-slate-600'
                        }`}
                      >
                        {row.isOverdue
                          ? `+${row.overdueDays}d open`
                          : row.effectiveDelayDays !== null
                            ? formatSignedDays(row.effectiveDelayDays)
                            : '—'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <CommitmentStatusLabel
                          status={row.status}
                          isOverduePartial={row.isCurrentlyPartial && row.isOverdue}
                        />
                      </td>
                      <td className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap">
                        {row.isActive ? (
                          <button
                            type="button"
                            onClick={() => onRecordDelivery(row)}
                            className="text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] transition-colors"
                          >
                            Log delivery
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onViewCommitment(row)}
                            className="text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
                          >
                            Inspect
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Recent Activity */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-md flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">Recent activity</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Latest supplier updates, schedule revisions, and logged receipts
            </p>
          </div>

          {activities.length === 0 ? (
            <div className="px-6 py-10 text-center flex-1 flex items-center justify-center">
              <p className="text-xs text-slate-500">
                Activity entries will appear as you add suppliers and record deliveries.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 flex-1">
              {activities.slice(0, 8).map((act) => (
                <li
                  key={act.id}
                  className="px-6 py-3 flex items-start justify-between gap-3 hover:bg-slate-50 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800 leading-snug">
                      {act.title}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 truncate">{act.detail}</p>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap shrink-0 mt-0.5">
                    {formatTimestamp(act.timestamp)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Compact Data Sources & Pipeline Entry Card */}
      <section
        aria-label="Data pipeline and source transparency"
        className="bg-white border border-slate-200 rounded-md px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
      >
        <div className="min-w-0 text-xs">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="font-bold text-slate-900">Data pipeline &amp; source</span>
            <span className="text-slate-300 select-none" aria-hidden="true">
              ·
            </span>
            <span className="font-medium text-slate-700">
              {formatWorkspaceSourceLabel(workspaceMode, dataSource)}
            </span>
          </div>
          <p className="text-slate-500 mt-0.5 tabular-nums">
            {lastImportEntry
              ? `Last import: ${lastImportEntry.fileName} (${formatTimestamp(
                  lastImportEntry.importedAt
                )}) — ${lastImportEntry.importedCommitmentsCount} added${
                  lastImportEntry.updatedCommitmentsCount > 0
                    ? `, ${lastImportEntry.updatedCommitmentsCount} updated`
                    : ''
                }${
                  lastImportEntry.needsCorrectionCount + lastImportEntry.rejectedCount > 0
                    ? `, ${
                        lastImportEntry.needsCorrectionCount + lastImportEntry.rejectedCount
                      } flagged`
                    : ''
                }.`
              : 'Upload a purchase order CSV, enter records manually, or restore a JSON backup to feed all three intelligence engines.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('pipeline')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap shrink-0"
        >
          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
          Open Data Pipeline
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </section>
    </div>
  );
}
