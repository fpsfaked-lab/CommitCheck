import { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, CalendarClock, CheckSquare, ChevronLeft, ChevronRight, Pencil, Search, Trash2 } from 'lucide-react';
import type {
  ComputedCommitment,
  DerivedCommitmentStatus,
  ScoringConfig,
  Supplier,
} from '../../types/domain';
import { formatCompactDate, formatSignedDays } from '../../utils/date';
import { EmptyState } from '../ui/EmptyState';
import { CommitmentStatusLabel } from '../ui/StatusText';

type StatusFilter = 'all' | DerivedCommitmentStatus;
type SortKey = 'promised_desc' | 'promised_asc' | 'variance_desc' | 'po_desc';
const COMMITMENTS_PAGE_SIZE = 100;

interface CommitmentsPageProps {
  commitments: ComputedCommitment[];
  suppliers: Supplier[];
  scoringConfig: ScoringConfig;
  onAddCommitment: () => void;
  onAddSupplier: () => void;
  onOpenSupplier: (supplierId: string) => void;
  onRecordDelivery: (target: ComputedCommitment) => void;
  onReviseDate: (target: ComputedCommitment) => void;
  onEditCommitment: (target: ComputedCommitment) => void;
  onViewCommitment: (target: ComputedCommitment) => void;
  onDeleteCommitment: (target: ComputedCommitment) => void;
}

export function CommitmentsPage({
  commitments,
  suppliers,
  scoringConfig,
  onAddCommitment,
  onAddSupplier,
  onOpenSupplier,
  onRecordDelivery,
  onReviseDate,
  onEditCommitment,
  onViewCommitment,
  onDeleteCommitment,
}: CommitmentsPageProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [supplierFilter, setSupplierFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortKey>('promised_desc');
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, supplierFilter, sortBy]);

  const counts = useMemo(() => {
    return {
      all: commitments.length,
      overdue: commitments.filter((c) => c.isOverdue).length,
      pending: commitments.filter((c) => c.status === 'pending').length,
      partial: commitments.filter((c) => c.status === 'partial').length,
      delayed: commitments.filter((c) => c.status === 'delayed').length,
      completed: commitments.filter((c) => c.status === 'completed').length,
    };
  }, [commitments]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = commitments.filter((row) => {
      if (statusFilter === 'overdue') {
        if (!row.isOverdue) return false;
      } else if (statusFilter !== 'all' && row.status !== statusFilter) {
        return false;
      }
      if (supplierFilter !== 'all' && row.commitment.supplierId !== supplierFilter) {
        return false;
      }
      if (!q) return true;
      return (
        row.commitment.poNumber.toLowerCase().includes(q) ||
        row.commitment.itemDescription.toLowerCase().includes(q) ||
        row.supplierName.toLowerCase().includes(q) ||
        row.commitment.evidenceRef.toLowerCase().includes(q) ||
        row.commitment.notes.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'promised_desc':
          return b.commitment.promisedDate.localeCompare(a.commitment.promisedDate);
        case 'promised_asc':
          return a.commitment.promisedDate.localeCompare(b.commitment.promisedDate);
        case 'variance_desc': {
          const valA = a.isOverdue ? a.overdueDays : (a.effectiveDelayDays ?? -999);
          const valB = b.isOverdue ? b.overdueDays : (b.effectiveDelayDays ?? -999);
          return valB - valA;
        }
        case 'po_desc':
          return b.commitment.poNumber.localeCompare(a.commitment.poNumber);
      }
    });
  }, [commitments, search, statusFilter, supplierFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / COMMITMENTS_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * COMMITMENTS_PAGE_SIZE;
  const visibleRows = useMemo(
    () => filtered.slice(pageStart, pageStart + COMMITMENTS_PAGE_SIZE),
    [filtered, pageStart]
  );

  const tabs: Array<{ id: StatusFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'overdue', label: 'Overdue', count: counts.overdue },
    { id: 'pending', label: 'Pending', count: counts.pending },
    { id: 'partial', label: 'Partial', count: counts.partial },
    { id: 'delayed', label: 'Delayed', count: counts.delayed },
    { id: 'completed', label: 'On Time', count: counts.completed },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Commitments</h1>
        <p className="text-sm text-slate-500 mt-1">
          Track promised, revised, and actual delivery dates · Variance baseline:{' '}
          {scoringConfig.varianceBaseline === 'original'
            ? 'original promised date'
            : 'latest revised date'}
        </p>
      </div>

      {suppliers.length === 0 ? (
        <EmptyState
          title="Add a supplier first"
          description="Purchase commitments must be linked to a supplier profile so delivery variance rolls up into supplier reliability scores."
          actionLabel="Add first supplier"
          onAction={onAddSupplier}
        />
      ) : commitments.length === 0 ? (
        <EmptyState
          title="No purchase commitments yet"
          description="Record a purchase commitment with its promised delivery date and ordered quantity. Once delivered, log the actual date to calculate delay variance."
          actionLabel="Create commitment"
          onAction={onAddCommitment}
        />
      ) : (
        <>
          <div className="bg-white border border-slate-200 rounded-md p-4">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              <div
                className="flex items-center gap-1 p-1 bg-slate-100 rounded overflow-x-auto"
                role="group"
                aria-label="Filter commitments by status"
              >
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={statusFilter === tab.id}
                    onClick={() => setStatusFilter(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      statusFilter === tab.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 sm:flex-initial min-w-[210px]">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search PO, item, BOL, notes..."
                    aria-label="Search commitments"
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded bg-white text-slate-900"
                  />
                </div>

                <select
                  value={supplierFilter}
                  onChange={(e) => setSupplierFilter(e.target.value)}
                  aria-label="Filter by supplier"
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white text-slate-700 max-w-[210px]"
                >
                  <option value="all">All suppliers</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>

                <div className="inline-flex items-center gap-1.5">
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortKey)}
                    aria-label="Sort commitments"
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white text-slate-700"
                  >
                    <option value="promised_desc">Promised date: Newest</option>
                    <option value="promised_asc">Promised date: Oldest</option>
                    <option value="variance_desc">Delay variance: Highest</option>
                    <option value="po_desc">PO number: Descending</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title="No commitments match your filters"
              description="Clear search criteria or adjust the status and supplier filters to view other commitments."
              actionLabel="Reset filters"
              onAction={() => {
                setSearch('');
                setStatusFilter('all');
                setSupplierFilter('all');
              }}
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                      <th className="py-3 pl-5 pr-3">PO / Item</th>
                      <th className="py-3 px-3">Supplier</th>
                      <th className="py-3 px-3">Promised</th>
                      <th className="py-3 px-3">Actual</th>
                      <th className="py-3 px-3 text-right">Delivered / Ordered</th>
                      <th className="py-3 px-3 text-right">Variance</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 pl-3 pr-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {visibleRows.map((row) => (
                      <tr key={row.commitment.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-2.5 pl-5 pr-3 min-w-[200px]">
                          <button
                            type="button"
                            onClick={() => onViewCommitment(row)}
                            className="font-mono font-semibold text-slate-900 hover:text-[#2563EB] transition-colors"
                          >
                            {row.commitment.poNumber}
                          </button>
                          <p className="text-slate-500 truncate max-w-[240px] mt-0.5">
                            {row.commitment.itemDescription}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onOpenSupplier(row.commitment.supplierId)}
                            className="hover:text-[#2563EB] transition-colors"
                          >
                            {row.supplierName}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          <span>{formatCompactDate(row.commitment.promisedDate)}</span>
                          {row.commitment.revisedDate && (
                            <p className="text-[11px] text-amber-700">
                              Rev {formatCompactDate(row.commitment.revisedDate)}
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {formatCompactDate(row.commitment.actualDeliveryDate)}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                          <span className="font-medium text-slate-900">
                            {row.commitment.deliveredQuantity.toLocaleString()}
                          </span>
                          <span className="text-slate-400">
                            {' '}
                            / {row.commitment.orderedQuantity.toLocaleString()} {row.commitment.unit}
                          </span>
                          {row.commitment.closedShort && (
                            <p className="text-[11px] text-amber-700 font-sans">Closed short</p>
                          )}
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
                        <td className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {row.isActive && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onRecordDelivery(row)}
                                  title="Record delivery"
                                  aria-label={`Record delivery for ${row.commitment.poNumber}`}
                                  className="p-1.5 text-[#2563EB] hover:bg-blue-50 rounded transition-colors"
                                >
                                  <CheckSquare className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onReviseDate(row)}
                                  title="Revise promised date"
                                  aria-label={`Revise date for ${row.commitment.poNumber}`}
                                  className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors"
                                >
                                  <CalendarClock className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => onEditCommitment(row)}
                              title="Edit commitment"
                              aria-label={`Edit ${row.commitment.poNumber}`}
                              className="p-1.5 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteCommitment(row)}
                              title="Delete commitment"
                              aria-label={`Delete ${row.commitment.poNumber}`}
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
                    ? `Showing ${pageStart + 1}–${Math.min(pageStart + visibleRows.length, filtered.length)} of ${filtered.length} matching commitments (${commitments.length} total)`
                    : `Showing ${filtered.length} of ${commitments.length} commitments`}
                </span>
                {totalPages > 1 ? (
                  <nav aria-label="Commitments pagination" className="inline-flex items-center gap-1.5">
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
                  <span>Click any PO number to inspect revision &amp; receipt audit history</span>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
