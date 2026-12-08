import { useEffect, useState, type FormEvent } from 'react';
import type { ComputedCommitment } from '../../types/domain';
import {
  diffCalendarDays,
  formatShortDate,
  formatSignedDays,
  isValidISODate,
} from '../../utils/date';
import { Modal } from '../ui/Modal';

interface ReviseDateModalProps {
  open: boolean;
  target: ComputedCommitment | null;
  onClose: () => void;
  onSubmit: (
    commitmentId: string,
    newDate: string,
    reason: string,
    recordedBy?: string
  ) => void;
}

export function ReviseDateModal({
  open,
  target,
  onClose,
  onSubmit,
}: ReviseDateModalProps) {
  const [newDate, setNewDate] = useState('');
  const [reason, setReason] = useState('');
  const [recordedBy, setRecordedBy] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !target) return;
    setNewDate(target.currentDueDate);
    setReason('');
    setRecordedBy('');
    setError(null);
  }, [open, target]);

  if (!target) return null;

  const { commitment } = target;
  const slipVsCurrent = isValidISODate(newDate)
    ? diffCalendarDays(target.currentDueDate, newDate)
    : null;
  const slipVsOriginal = isValidISODate(newDate)
    ? diffCalendarDays(commitment.promisedDate, newDate)
    : null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isValidISODate(newDate)) {
      setError('Enter a valid revised delivery date.');
      return;
    }
    if (newDate === target.currentDueDate) {
      setError('Revised date must differ from the current committed date.');
      return;
    }
    if (newDate < commitment.orderDate) {
      setError('Revised date cannot be earlier than the order date.');
      return;
    }
    if (!reason.trim()) {
      setError('Provide a short reason for the schedule revision so the audit trail stays clear.');
      return;
    }
    onSubmit(
      commitment.id,
      newDate,
      reason.trim(),
      recordedBy.trim() || undefined
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Revise delivery date · ${commitment.poNumber}`}
      subtitle="Original promised date remains locked for unbiased schedule-slippage tracking."
      maxWidthClass="max-w-md"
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
            form="revise-date-form"
            className="px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded transition-colors"
          >
            Log date revision
          </button>
        </>
      }
    >
      <form id="revise-date-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="bg-slate-50 border border-slate-200 rounded px-4 py-3 grid grid-cols-3 gap-3 text-xs">
          <div>
            <p className="text-slate-500">Original (locked)</p>
            <p className="font-mono font-semibold text-slate-900 mt-0.5">
              {formatShortDate(commitment.originalPromisedDate ?? commitment.promisedDate)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Current due date</p>
            <p className="font-mono font-semibold text-slate-900 mt-0.5">
              {formatShortDate(target.currentDueDate)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Revision #</p>
            <p className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
              #{commitment.revisions.length + 1}
            </p>
          </div>
        </div>

        <div>
          <label htmlFor="rev-date" className="block text-xs font-semibold text-slate-700 mb-1">
            New revised delivery date <span className="text-red-600">*</span>
          </label>
          <input
            id="rev-date"
            type="date"
            value={newDate}
            onChange={(e) => {
              setNewDate(e.target.value);
              setError(null);
            }}
            className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded bg-white text-slate-900"
            required
          />
          {slipVsCurrent !== null && slipVsOriginal !== null && slipVsCurrent !== 0 && (
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              Change: <span className="font-mono font-medium">{formatSignedDays(slipVsCurrent)}</span> vs. current
              {' · '}
              <span className="font-mono font-medium">{formatSignedDays(slipVsOriginal)}</span> vs. original promise
            </p>
          )}
        </div>

        <div>
          <label htmlFor="rev-reason" className="block text-xs font-semibold text-slate-700 mb-1">
            Reason & evidence reference <span className="text-red-600">*</span>
          </label>
          <textarea
            id="rev-reason"
            rows={3}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setError(null);
            }}
            maxLength={300}
            placeholder="e.g. Sub-tier steel alloy delayed at mill; confirmed via supplier email 04 Dec."
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white text-slate-900 resize-y"
            required
          />
        </div>

        <div>
          <label htmlFor="rev-by" className="block text-xs font-semibold text-slate-700 mb-1">
            Recorded by <span className="text-slate-400 font-normal">(optional)</span>
          </label>
          <input
            id="rev-by"
            type="text"
            value={recordedBy}
            onChange={(e) => setRecordedBy(e.target.value)}
            maxLength={80}
            placeholder="e.g. S. Patel (Buyer)"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white text-slate-900"
          />
        </div>

        {error && (
          <p role="alert" className="text-xs text-red-700 font-medium">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
