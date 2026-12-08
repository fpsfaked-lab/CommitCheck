import { useEffect, useState, type FormEvent } from 'react';
import type { ComputedCommitment, ScoringConfig } from '../../types/domain';
import {
  diffCalendarDays,
  formatShortDate,
  formatSignedDays,
  getTodayISO,
  isValidISODate,
} from '../../utils/date';
import { Modal } from '../ui/Modal';

export interface RecordDeliveryInput {
  receivedDate: string;
  receivedQuantity: number;
  closeShort: boolean;
  evidenceRef: string;
  notes: string;
}

interface RecordDeliveryModalProps {
  open: boolean;
  target: ComputedCommitment | null;
  scoringConfig: ScoringConfig;
  onClose: () => void;
  onSubmit: (commitmentId: string, input: RecordDeliveryInput) => void;
}

export function RecordDeliveryModal({
  open,
  target,
  scoringConfig,
  onClose,
  onSubmit,
}: RecordDeliveryModalProps) {
  const [receivedDate, setReceivedDate] = useState(getTodayISO());
  const [receivedQuantity, setReceivedQuantity] = useState('');
  const [closeShort, setCloseShort] = useState(false);
  const [evidenceRef, setEvidenceRef] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const remainingQty = target
    ? Math.max(0, target.commitment.orderedQuantity - target.commitment.deliveredQuantity)
    : 0;

  useEffect(() => {
    if (!open || !target) return;
    setReceivedDate(getTodayISO());
    setReceivedQuantity(String(remainingQty > 0 ? remainingQty : target.commitment.orderedQuantity));
    setCloseShort(false);
    setEvidenceRef('');
    setNotes('');
    setError(null);
  }, [open, target, remainingQty]);

  if (!target) return null;

  const { commitment } = target;
  const qtyNum = Number(receivedQuantity);
  const newCumulative =
    Number.isFinite(qtyNum) && qtyNum >= 0
      ? commitment.deliveredQuantity + qtyNum
      : commitment.deliveredQuantity;
  const willComplete = newCumulative >= commitment.orderedQuantity || closeShort;
  const isPartialReceipt =
    Number.isFinite(qtyNum) &&
    qtyNum > 0 &&
    newCumulative < commitment.orderedQuantity &&
    !closeShort;

  const previewVsOriginal = isValidISODate(receivedDate)
    ? diffCalendarDays(commitment.promisedDate, receivedDate)
    : null;
  const previewVsBaseline = isValidISODate(receivedDate)
    ? diffCalendarDays(target.baselineDate, receivedDate)
    : null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isValidISODate(receivedDate)) {
      setError('Enter a valid delivery date.');
      return;
    }
    if (!Number.isFinite(qtyNum) || qtyNum < 0) {
      setError('Received quantity must be zero or positive.');
      return;
    }
    if (qtyNum === 0 && !closeShort) {
      setError('Enter a received quantity greater than 0, or check "Close short".');
      return;
    }
    if (newCumulative > commitment.orderedQuantity * 1.5) {
      setError('Total delivered quantity exceeds ordered quantity by more than 50%.');
      return;
    }
    onSubmit(commitment.id, {
      receivedDate,
      receivedQuantity: qtyNum,
      closeShort,
      evidenceRef: evidenceRef.trim(),
      notes: notes.trim(),
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Record delivery · ${commitment.poNumber}`}
      subtitle={`${target.supplierName} · ${commitment.itemDescription}`}
      maxWidthClass="max-w-lg"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="record-delivery-form"
            className="px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded transition-colors"
          >
            {isPartialReceipt ? 'Log partial receipt' : 'Save delivery & update score'}
          </button>
        </>
      }
    >
      <form id="record-delivery-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
        {/* Existing commitment context */}
        <div className="bg-slate-50 border border-slate-200 rounded px-4 py-3 grid grid-cols-3 gap-3 text-xs">
          <div>
            <p className="text-slate-500">Original promise</p>
            <p className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
              {formatShortDate(commitment.promisedDate)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Already received</p>
            <p className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
              {commitment.deliveredQuantity.toLocaleString()} /{' '}
              {commitment.orderedQuantity.toLocaleString()} {commitment.unit}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Remaining balance</p>
            <p className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
              {remainingQty.toLocaleString()} {commitment.unit}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="rd-date" className="block text-xs font-semibold text-slate-700 mb-1">
              Actual delivery date <span className="text-red-600">*</span>
            </label>
            <input
              id="rd-date"
              type="date"
              value={receivedDate}
              onChange={(e) => {
                setReceivedDate(e.target.value);
                setError(null);
              }}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded bg-white text-slate-900"
              required
            />
          </div>

          <div>
            <label htmlFor="rd-qty" className="block text-xs font-semibold text-slate-700 mb-1">
              Quantity received now ({commitment.unit}) <span className="text-red-600">*</span>
            </label>
            <input
              id="rd-qty"
              type="number"
              min={0}
              step="any"
              value={receivedQuantity}
              onChange={(e) => {
                setReceivedQuantity(e.target.value);
                setError(null);
              }}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded bg-white text-slate-900"
              required
            />
          </div>
        </div>

        {newCumulative < commitment.orderedQuantity && (
          <label className="flex items-start gap-2.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded px-3.5 py-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={closeShort}
              onChange={(e) => setCloseShort(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-[#2563EB]"
            />
            <span>
              <strong className="font-semibold text-slate-900">Close commitment short</strong> —
              finalize this PO at {newCumulative.toLocaleString()} {commitment.unit} (short{' '}
              {(commitment.orderedQuantity - newCumulative).toLocaleString()} {commitment.unit}).
              Leave unchecked to keep the remaining balance open as a partial shipment.
            </span>
          </label>
        )}

        <div>
          <label htmlFor="rd-ev" className="block text-xs font-semibold text-slate-700 mb-1">
            Bill of lading / receiving slip reference
          </label>
          <input
            id="rd-ev"
            type="text"
            value={evidenceRef}
            onChange={(e) => setEvidenceRef(e.target.value)}
            maxLength={120}
            placeholder="e.g. BOL-2026-8841"
            className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded bg-white text-slate-900"
          />
        </div>

        <div>
          <label htmlFor="rd-notes" className="block text-xs font-semibold text-slate-700 mb-1">
            Receiving notes / delay explanation
          </label>
          <textarea
            id="rd-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={500}
            placeholder="Condition on arrival, cause of variance, QA hold notes..."
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white text-slate-900 resize-y"
          />
        </div>

        {/* Live deterministic variance preview */}
        {previewVsOriginal !== null && previewVsBaseline !== null && (
          <div className="border-t border-slate-200 pt-3 text-xs space-y-1">
            <p className="font-semibold text-slate-700">Calculated impact preview</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 tabular-nums">
              <span>
                Variance vs. original promise:{' '}
                <strong
                  className={`font-mono ${
                    previewVsOriginal > scoringConfig.graceWindowDays
                      ? 'text-red-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {formatSignedDays(previewVsOriginal)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Resulting status:{' '}
                <strong className="text-slate-900">
                  {willComplete
                    ? previewVsBaseline > scoringConfig.graceWindowDays
                      ? closeShort
                        ? 'Delayed (Closed short)'
                        : 'Delayed (Evaluated)'
                      : closeShort
                        ? 'On Time (Closed short)'
                        : 'On Time (Evaluated)'
                    : 'Partially Delivered (Open)'}
                </strong>
              </span>
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="text-xs text-red-700 font-medium">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
