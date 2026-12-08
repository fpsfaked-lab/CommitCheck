import { Lock } from 'lucide-react';
import type {
  ComputedCommitment,
  ComputedCommitmentPromiseIntegrity,
} from '../../types/domain';
import { computeCommitmentPromiseIntegrity } from '../../engine/promiseIntegrity';
import {
  formatCurrency,
  formatShortDate,
  formatSignedDays,
  formatTimestamp,
} from '../../utils/date';
import { Modal } from '../ui/Modal';
import { CommitmentStatusLabel } from '../ui/StatusText';
import { PromiseRevisionTimeline } from '../promise/PromiseRevisionTimeline';

interface CommitmentDetailModalProps {
  open: boolean;
  target: ComputedCommitment | null;
  promiseIntegrity?: ComputedCommitmentPromiseIntegrity | null;
  onClose: () => void;
  onOpenSupplier: (supplierId: string) => void;
  onRecordDelivery: (target: ComputedCommitment) => void;
  onReviseDate: (target: ComputedCommitment) => void;
  onEdit: (target: ComputedCommitment) => void;
}

export function CommitmentDetailModal({
  open,
  target,
  promiseIntegrity,
  onClose,
  onOpenSupplier,
  onRecordDelivery,
  onReviseDate,
  onEdit,
}: CommitmentDetailModalProps) {
  if (!target) return null;
  const { commitment } = target;
  const integrity =
    promiseIntegrity ?? computeCommitmentPromiseIntegrity(commitment);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${commitment.poNumber} · ${commitment.itemDescription}`}
      subtitle={`${target.supplierName} · ${target.supplierCategory}`}
      maxWidthClass="max-w-3xl"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenSupplier(commitment.supplierId);
            }}
            className="text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8]"
          >
            Open supplier profile
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit(target);
              }}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
            >
              Edit
            </button>
            {target.isActive && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onReviseDate(target);
                  }}
                  className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                >
                  Revise date
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRecordDelivery(target);
                  }}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded"
                >
                  Log delivery
                </button>
              </>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-5 text-sm">
        {/* Core Status & Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-4 border-b border-slate-200">
          <div>
            <p className="text-xs text-slate-500">Status</p>
            <div className="mt-1">
              <CommitmentStatusLabel
                status={target.status}
                isOverduePartial={target.isCurrentlyPartial && target.isOverdue}
              />
            </div>
          </div>
          <div>
            <p className="text-xs text-slate-500">Fulfillment</p>
            <p className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5 text-xs">
              {commitment.deliveredQuantity.toLocaleString()} /{' '}
              {commitment.orderedQuantity.toLocaleString()} {commitment.unit} ({target.fillRate}%)
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Original slippage</p>
            <p
              className={`font-mono font-semibold tabular-nums mt-0.5 text-xs ${
                target.isOverdue
                  ? 'text-red-700'
                  : (integrity.originalPromiseSlippage ?? 0) > 0
                    ? 'text-amber-700'
                    : integrity.originalPromiseSlippage !== null
                      ? 'text-emerald-700'
                      : 'text-slate-500'
              }`}
            >
              {integrity.originalPromiseSlippage !== null
                ? `${formatSignedDays(integrity.originalPromiseSlippage)}${
                    integrity.slippageBasis === 'open_overdue'
                      ? ' overdue'
                      : integrity.slippageBasis === 'open_revised'
                        ? ' revised'
                        : ''
                  }`
                : 'Open'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Order value</p>
            <p className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5 text-xs">
              {formatCurrency(commitment.orderValueUsd)}
            </p>
          </div>
        </div>

        {/* Immutable Promise & Variance Breakdown */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          <div>
            <p className="text-slate-500">Order date</p>
            <p className="font-mono text-slate-900 mt-0.5">{formatShortDate(integrity.orderDate)}</p>
          </div>
          <div>
            <p className="text-slate-500 inline-flex items-center gap-1">
              <Lock className="w-3 h-3 text-[#2563EB]" aria-hidden="true" />
              Original promised
            </p>
            <p className="font-mono font-semibold text-slate-900 mt-0.5">
              {formatShortDate(integrity.originalPromisedDate)}
            </p>
            {integrity.originalPromiseCreatedAt && (
              <p className="text-[10px] font-mono text-slate-400 mt-0.5">
                Locked {formatTimestamp(integrity.originalPromiseCreatedAt)}
              </p>
            )}
          </div>
          <div>
            <p className="text-slate-500">Final revised</p>
            <p className="font-mono text-slate-900 mt-0.5">
              {integrity.finalRevisedDate
                ? `${formatShortDate(integrity.finalRevisedDate)} (${formatSignedDays(integrity.netRevisionShiftDays)})`
                : 'Unrevised'}
            </p>
            {integrity.totalRevisions > 0 && (
              <p className="text-[10px] font-mono text-slate-500 mt-0.5 tabular-nums">
                {integrity.totalRevisions} rev{integrity.totalRevisions === 1 ? '' : 's'} · +
                {integrity.totalDaysExtended}d ext.
              </p>
            )}
          </div>
          <div>
            <p className="text-slate-500">Actual delivery</p>
            <p className="font-mono text-slate-900 mt-0.5">
              {formatShortDate(integrity.actualDeliveryDate)}
            </p>
            {integrity.finalRevisedPromiseVariance !== null && (
              <p
                className={`text-[10px] font-mono mt-0.5 tabular-nums font-medium ${
                  integrity.revisedDateMissed ? 'text-red-700' : 'text-emerald-700'
                }`}
              >
                {formatSignedDays(integrity.finalRevisedPromiseVariance)} vs revised
              </p>
            )}
            {integrity.liveVarianceVsRevised !== null && (
              <p className="text-[10px] font-mono mt-0.5 tabular-nums font-medium text-red-700">
                +{integrity.liveVarianceVsRevised}d past revised
              </p>
            )}
          </div>
        </div>

        {/* Compact Promise Integrity Metric Strip (when revised or delivered) */}
        <div className="bg-slate-50 border border-slate-200 rounded px-4 py-2.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
          <div>
            <p className="text-[11px] text-slate-500">Revisions logged</p>
            <p className="font-mono font-semibold text-slate-900 mt-0.5">
              {integrity.totalRevisions}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Total days extended</p>
            <p className="font-mono font-semibold text-slate-900 mt-0.5">
              {integrity.totalDaysExtended > 0 ? `+${integrity.totalDaysExtended}d` : '0d'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Avg / largest ext.</p>
            <p className="font-mono font-semibold text-slate-900 mt-0.5">
              {integrity.averageExtensionPerRevision !== null
                ? `+${integrity.averageExtensionPerRevision.toFixed(1)}d / +${integrity.largestSingleExtension ?? 0}d`
                : '—'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">vs Final revised</p>
            <p
              className={`font-mono font-semibold mt-0.5 ${
                integrity.revisedDateMissed
                  ? 'text-red-700'
                  : integrity.finalRevisedPromiseVariance !== null
                    ? 'text-emerald-700'
                    : 'text-slate-500'
              }`}
            >
              {integrity.finalRevisedPromiseVariance !== null
                ? formatSignedDays(integrity.finalRevisedPromiseVariance)
                : integrity.liveVarianceVsRevised !== null
                  ? `+${integrity.liveVarianceVsRevised}d open`
                  : integrity.wasRevised
                    ? 'Pending'
                    : 'Unrevised'}
            </p>
          </div>
        </div>

        {/* Visual Promise Revision Timeline */}
        <div className="pt-4 border-t border-slate-200">
          <div className="flex items-baseline justify-between gap-2 mb-3">
            <h3 className="text-xs font-bold text-slate-800">
              Promise history &amp; revision timeline
            </h3>
            <span className="text-[11px] text-slate-400">
              Immutable audit trail · UTC calendar days
            </span>
          </div>
          <PromiseRevisionTimeline integrity={integrity} />
        </div>

        {/* Notes & Evidence */}
        <div className="pt-4 border-t border-slate-200 space-y-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-600">
            <span className="font-semibold text-slate-700">Evidence reference:</span>
            <span className="font-mono text-slate-900">
              {commitment.evidenceRef || 'None recorded'}
            </span>
            {target.hasPartialHistory && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 font-medium">
                  {commitment.closedShort ? 'Closed short' : 'Partial delivery history'}
                </span>
              </>
            )}
          </div>
          <div>
            <p className="font-semibold text-slate-700">Notes</p>
            <p className="text-slate-600 mt-1 leading-relaxed">
              {commitment.notes || 'No notes logged for this commitment.'}
            </p>
          </div>
        </div>

        {/* Receipt Audit Log */}
        {commitment.receipts.length > 0 && (
          <div className="pt-4 border-t border-slate-200">
            <h3 className="text-xs font-bold text-slate-800 mb-2">
              Delivery receipts ({commitment.receipts.length})
            </h3>
            <ul className="divide-y divide-slate-100 text-xs">
              {commitment.receipts.map((rcpt) => (
                <li key={rcpt.id} className="py-2 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-slate-900 font-medium tabular-nums">
                      <span className="font-mono">{formatShortDate(rcpt.receivedDate)}</span>
                      {' · '}
                      <span className="font-mono font-semibold">
                        {rcpt.quantity.toLocaleString()} {commitment.unit}
                      </span>
                      {rcpt.evidenceRef && (
                        <>
                          {' · '}
                          <span className="font-mono text-slate-500">{rcpt.evidenceRef}</span>
                        </>
                      )}
                    </p>
                    {rcpt.notes && <p className="text-slate-600 mt-0.5">{rcpt.notes}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
