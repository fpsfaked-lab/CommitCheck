import { useEffect, useState, type FormEvent } from 'react';
import {
  ORDER_UNITS,
  type Commitment,
  type Supplier,
} from '../../types/domain';
import { addCalendarDays, getTodayISO, isValidISODate } from '../../utils/date';
import { Modal } from '../ui/Modal';

export interface CommitmentFormInput {
  supplierId: string;
  poNumber: string;
  itemDescription: string;
  orderedQuantity: number;
  deliveredQuantity: number;
  unit: string;
  orderValueUsd?: number;
  orderDate: string;
  promisedDate: string;
  revisedDate?: string;
  revisionReason?: string;
  revisionRecordedBy?: string;
  actualDeliveryDate?: string;
  hadPartialDelivery: boolean;
  closedShort: boolean;
  evidenceRef: string;
  notes: string;
}

interface CommitmentFormModalProps {
  open: boolean;
  editingCommitment: Commitment | null;
  defaultSupplierId?: string;
  suppliers: Supplier[];
  existingCommitments: Commitment[];
  onClose: () => void;
  onSave: (data: CommitmentFormInput) => void;
}

function suggestNextPo(commitments: Commitment[]): string {
  const year = new Date().getFullYear();
  let maxSeq = 1162;
  for (const c of commitments) {
    const match = c.poNumber.match(/(\d{4,})$/);
    if (match) {
      const num = Number(match[1]);
      if (Number.isFinite(num) && num > maxSeq) maxSeq = num;
    }
  }
  return `PO-${year}-${maxSeq + 1}`;
}

export function CommitmentFormModal({
  open,
  editingCommitment,
  defaultSupplierId,
  suppliers,
  existingCommitments,
  onClose,
  onSave,
}: CommitmentFormModalProps) {
  const [supplierId, setSupplierId] = useState('');
  const [poNumber, setPoNumber] = useState('');
  const [itemDescription, setItemDescription] = useState('');
  const [orderedQuantity, setOrderedQuantity] = useState('');
  const [unit, setUnit] = useState('pcs');
  const [orderValueUsd, setOrderValueUsd] = useState('');
  const [orderDate, setOrderDate] = useState(getTodayISO());
  const [promisedDate, setPromisedDate] = useState(addCalendarDays(getTodayISO(), 14));
  const [revisedDate, setRevisedDate] = useState('');
  const [revisionReason, setRevisionReason] = useState('');
  const [revisionRecordedBy, setRevisionRecordedBy] = useState('');
  const [actualDeliveryDate, setActualDeliveryDate] = useState('');
  const [deliveredQuantity, setDeliveredQuantity] = useState('0');
  const [hadPartialDelivery, setHadPartialDelivery] = useState(false);
  const [closedShort, setClosedShort] = useState(false);
  const [evidenceRef, setEvidenceRef] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    if (editingCommitment) {
      setSupplierId(editingCommitment.supplierId);
      setPoNumber(editingCommitment.poNumber);
      setItemDescription(editingCommitment.itemDescription);
      setOrderedQuantity(String(editingCommitment.orderedQuantity));
      setUnit(editingCommitment.unit);
      setOrderValueUsd(
        editingCommitment.orderValueUsd !== undefined
          ? String(editingCommitment.orderValueUsd)
          : ''
      );
      setOrderDate(editingCommitment.orderDate);
      setPromisedDate(editingCommitment.originalPromisedDate ?? editingCommitment.promisedDate);
      setRevisedDate(editingCommitment.revisedDate ?? '');
      setRevisionReason('');
      setRevisionRecordedBy('');
      setActualDeliveryDate(editingCommitment.actualDeliveryDate ?? '');
      setDeliveredQuantity(String(editingCommitment.deliveredQuantity));
      setHadPartialDelivery(editingCommitment.hadPartialDelivery);
      setClosedShort(editingCommitment.closedShort);
      setEvidenceRef(editingCommitment.evidenceRef);
      setNotes(editingCommitment.notes);
    } else {
      const today = getTodayISO();
      const initialSup =
        suppliers.find((s) => s.id === defaultSupplierId) ?? suppliers[0];
      const lead = initialSup?.targetLeadTimeDays ?? 14;
      setSupplierId(initialSup?.id ?? '');
      setPoNumber(suggestNextPo(existingCommitments));
      setItemDescription('');
      setOrderedQuantity('');
      setUnit('pcs');
      setOrderValueUsd('');
      setOrderDate(today);
      setPromisedDate(addCalendarDays(today, lead));
      setRevisedDate('');
      setRevisionReason('');
      setRevisionRecordedBy('');
      setActualDeliveryDate('');
      setDeliveredQuantity('0');
      setHadPartialDelivery(false);
      setClosedShort(false);
      setEvidenceRef('');
      setNotes('');
    }
    setErrors({});
  }, [open, editingCommitment, defaultSupplierId, suppliers, existingCommitments]);

  const handleSupplierChange = (nextId: string) => {
    setSupplierId(nextId);
    if (!editingCommitment && isValidISODate(orderDate)) {
      const sup = suppliers.find((s) => s.id === nextId);
      if (sup) {
        setPromisedDate(addCalendarDays(orderDate, sup.targetLeadTimeDays));
      }
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};

    if (!supplierId || !suppliers.some((s) => s.id === supplierId)) {
      nextErrors.supplierId = 'Select a supplier.';
    }

    const trimmedPo = poNumber.trim();
    if (!trimmedPo) {
      nextErrors.poNumber = 'PO number is required.';
    } else {
      const dup = existingCommitments.some(
        (c) =>
          c.id !== editingCommitment?.id &&
          c.poNumber.toLowerCase() === trimmedPo.toLowerCase()
      );
      if (dup) {
        nextErrors.poNumber = `PO "${trimmedPo}" already exists.`;
      }
    }

    const trimmedItem = itemDescription.trim();
    if (!trimmedItem) {
      nextErrors.itemDescription = 'Order item description is required.';
    }

    const ordQty = Number(orderedQuantity);
    if (!orderedQuantity || !Number.isFinite(ordQty) || ordQty <= 0) {
      nextErrors.orderedQuantity = 'Ordered quantity must be greater than 0.';
    }

    const delQty = deliveredQuantity === '' ? 0 : Number(deliveredQuantity);
    if (!Number.isFinite(delQty) || delQty < 0) {
      nextErrors.deliveredQuantity = 'Delivered quantity cannot be negative.';
    } else if (Number.isFinite(ordQty) && ordQty > 0 && delQty > ordQty * 1.5) {
      nextErrors.deliveredQuantity = 'Delivered quantity exceeds ordered quantity by more than 50%.';
    }

    if (orderValueUsd.trim() !== '') {
      const val = Number(orderValueUsd);
      if (!Number.isFinite(val) || val < 0) {
        nextErrors.orderValueUsd = 'Order value must be a non-negative amount.';
      }
    }

    if (!isValidISODate(orderDate)) {
      nextErrors.orderDate = 'Enter a valid order date.';
    }
    if (!isValidISODate(promisedDate)) {
      nextErrors.promisedDate = 'Enter a valid promised delivery date.';
    } else if (isValidISODate(orderDate) && promisedDate < orderDate) {
      nextErrors.promisedDate = 'Promised date cannot be earlier than order date.';
    }

    if (revisedDate && !isValidISODate(revisedDate)) {
      nextErrors.revisedDate = 'Enter a valid revised date.';
    }

    if (actualDeliveryDate && !isValidISODate(actualDeliveryDate)) {
      nextErrors.actualDeliveryDate = 'Enter a valid actual delivery date.';
    }

    if (actualDeliveryDate && delQty === 0 && !closedShort) {
      nextErrors.deliveredQuantity =
        'Enter delivered quantity when logging an actual delivery date (or mark closed short).';
    }

    if (closedShort && !actualDeliveryDate) {
      nextErrors.actualDeliveryDate = 'Provide the final delivery/close date to close short.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    onSave({
      supplierId,
      poNumber: trimmedPo,
      itemDescription: trimmedItem,
      orderedQuantity: ordQty,
      deliveredQuantity: delQty,
      unit: unit.trim() || 'pcs',
      orderValueUsd: orderValueUsd.trim() ? Number(orderValueUsd) : undefined,
      orderDate,
      promisedDate: editingCommitment
        ? editingCommitment.originalPromisedDate ?? editingCommitment.promisedDate
        : promisedDate,
      revisedDate: revisedDate || undefined,
      revisionReason: revisionReason.trim() || undefined,
      revisionRecordedBy: revisionRecordedBy.trim() || undefined,
      actualDeliveryDate: actualDeliveryDate || undefined,
      hadPartialDelivery:
        hadPartialDelivery || closedShort || (delQty > 0 && delQty < ordQty),
      closedShort,
      evidenceRef: evidenceRef.trim(),
      notes: notes.trim(),
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingCommitment ? `Edit ${editingCommitment.poNumber}` : 'New purchase commitment'}
      subtitle="Original promised date is preserved permanently for unbiased delivery variance tracking."
      maxWidthClass="max-w-2xl"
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
            form="commitment-form"
            className="px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded transition-colors"
          >
            {editingCommitment ? 'Save changes' : 'Create commitment'}
          </button>
        </>
      }
    >
      <form id="commitment-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="cmt-sup" className="block text-xs font-semibold text-slate-700 mb-1">
              Supplier <span className="text-red-600">*</span>
            </label>
            <select
              id="cmt-sup"
              value={supplierId}
              onChange={(e) => handleSupplierChange(e.target.value)}
              className={`w-full px-3 py-2 text-sm border rounded bg-white text-slate-900 ${
                errors.supplierId ? 'border-red-500' : 'border-slate-300'
              }`}
              required
            >
              {suppliers.length === 0 && <option value="">No suppliers available</option>}
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
            {errors.supplierId && (
              <p className="text-xs text-red-700 mt-1">{errors.supplierId}</p>
            )}
          </div>

          <div>
            <label htmlFor="cmt-po" className="block text-xs font-semibold text-slate-700 mb-1">
              PO number <span className="text-red-600">*</span>
            </label>
            <input
              id="cmt-po"
              type="text"
              value={poNumber}
              onChange={(e) => setPoNumber(e.target.value)}
              maxLength={40}
              className={`w-full px-3 py-2 text-sm font-mono border rounded bg-white text-slate-900 ${
                errors.poNumber ? 'border-red-500' : 'border-slate-300'
              }`}
              required
            />
            {errors.poNumber && <p className="text-xs text-red-700 mt-1">{errors.poNumber}</p>}
          </div>
        </div>

        <div>
          <label htmlFor="cmt-item" className="block text-xs font-semibold text-slate-700 mb-1">
            Order / item description <span className="text-red-600">*</span>
          </label>
          <input
            id="cmt-item"
            type="text"
            value={itemDescription}
            onChange={(e) => setItemDescription(e.target.value)}
            maxLength={200}
            placeholder="e.g. 6061-T6 Bearing Housings (Rev C)"
            className={`w-full px-3 py-2 text-sm border rounded bg-white text-slate-900 ${
              errors.itemDescription ? 'border-red-500' : 'border-slate-300'
            }`}
            required
          />
          {errors.itemDescription && (
            <p className="text-xs text-red-700 mt-1">{errors.itemDescription}</p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="cmt-qty" className="block text-xs font-semibold text-slate-700 mb-1">
              Ordered quantity <span className="text-red-600">*</span>
            </label>
            <input
              id="cmt-qty"
              type="number"
              min={0.01}
              step="any"
              value={orderedQuantity}
              onChange={(e) => setOrderedQuantity(e.target.value)}
              placeholder="120"
              className={`w-full px-3 py-2 text-sm font-mono tabular-nums border rounded bg-white text-slate-900 ${
                errors.orderedQuantity ? 'border-red-500' : 'border-slate-300'
              }`}
              required
            />
            {errors.orderedQuantity && (
              <p className="text-xs text-red-700 mt-1">{errors.orderedQuantity}</p>
            )}
          </div>

          <div>
            <label htmlFor="cmt-unit" className="block text-xs font-semibold text-slate-700 mb-1">
              Unit
            </label>
            <select
              id="cmt-unit"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white text-slate-900"
            >
              {ORDER_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="cmt-val" className="block text-xs font-semibold text-slate-700 mb-1">
              Order value (USD, optional)
            </label>
            <input
              id="cmt-val"
              type="number"
              min={0}
              step="any"
              value={orderValueUsd}
              onChange={(e) => setOrderValueUsd(e.target.value)}
              placeholder="12500"
              className={`w-full px-3 py-2 text-sm font-mono tabular-nums border rounded bg-white text-slate-900 ${
                errors.orderValueUsd ? 'border-red-500' : 'border-slate-300'
              }`}
            />
            {errors.orderValueUsd && (
              <p className="text-xs text-red-700 mt-1">{errors.orderValueUsd}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-100">
          <div>
            <label htmlFor="cmt-odate" className="block text-xs font-semibold text-slate-700 mb-1">
              Order date <span className="text-red-600">*</span>
            </label>
            <input
              id="cmt-odate"
              type="date"
              value={orderDate}
              onChange={(e) => setOrderDate(e.target.value)}
              className={`w-full px-3 py-2 text-sm font-mono border rounded bg-white text-slate-900 ${
                errors.orderDate ? 'border-red-500' : 'border-slate-300'
              }`}
              required
            />
            {errors.orderDate && (
              <p className="text-xs text-red-700 mt-1">{errors.orderDate}</p>
            )}
          </div>

          <div>
            <label htmlFor="cmt-pdate" className="block text-xs font-semibold text-slate-700 mb-1">
              Original promised date <span className="text-red-600">*</span>
              {editingCommitment && (
                <span className="ml-1.5 text-[10px] font-medium text-slate-500">(locked)</span>
              )}
            </label>
            <input
              id="cmt-pdate"
              type="date"
              value={promisedDate}
              disabled={Boolean(editingCommitment)}
              onChange={(e) => {
                if (!editingCommitment) setPromisedDate(e.target.value);
              }}
              className={`w-full px-3 py-2 text-sm font-mono border rounded ${
                editingCommitment
                  ? 'bg-slate-100 text-slate-600 border-slate-200 cursor-not-allowed'
                  : errors.promisedDate
                    ? 'bg-white text-slate-900 border-red-500'
                    : 'bg-white text-slate-900 border-slate-300'
              }`}
              required
            />
            {editingCommitment && (
              <p className="text-[11px] text-slate-500 mt-1">
                Immutable baseline. Enter a revised date to log schedule changes.
              </p>
            )}
            {errors.promisedDate && (
              <p className="text-xs text-red-700 mt-1">{errors.promisedDate}</p>
            )}
          </div>

          <div>
            <label htmlFor="cmt-rdate" className="block text-xs font-semibold text-slate-700 mb-1">
              Revised date (optional)
            </label>
            <input
              id="cmt-rdate"
              type="date"
              value={revisedDate}
              onChange={(e) => setRevisedDate(e.target.value)}
              className={`w-full px-3 py-2 text-sm font-mono border rounded bg-white text-slate-900 ${
                errors.revisedDate ? 'border-red-500' : 'border-slate-300'
              }`}
            />
            {errors.revisedDate && (
              <p className="text-xs text-red-700 mt-1">{errors.revisedDate}</p>
            )}
          </div>
        </div>

        {revisedDate && revisedDate !== (editingCommitment?.revisedDate ?? '') && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="cmt-rreason" className="block text-xs font-semibold text-slate-700 mb-1">
                Revision reason
              </label>
              <input
                id="cmt-rreason"
                type="text"
                value={revisionReason}
                onChange={(e) => setRevisionReason(e.target.value)}
                maxLength={300}
                placeholder="e.g. Sub-tier casting backlog confirmed via supplier email"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="cmt-rby" className="block text-xs font-semibold text-slate-700 mb-1">
                Recorded by (optional)
              </label>
              <input
                id="cmt-rby"
                type="text"
                value={revisionRecordedBy}
                onChange={(e) => setRevisionRecordedBy(e.target.value)}
                maxLength={80}
                placeholder="e.g. S. Patel"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white text-slate-900"
              />
            </div>
          </div>
        )}

        <div className="pt-3 border-t border-slate-100">
          <p className="text-xs font-semibold text-slate-600 mb-3">
            Delivery recording (leave blank if order is still open)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cmt-adate" className="block text-xs font-semibold text-slate-700 mb-1">
                Actual delivery date
              </label>
              <input
                id="cmt-adate"
                type="date"
                value={actualDeliveryDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setActualDeliveryDate(val);
                  if (val && (deliveredQuantity === '0' || deliveredQuantity === '') && orderedQuantity) {
                    setDeliveredQuantity(orderedQuantity);
                  }
                }}
                className={`w-full px-3 py-2 text-sm font-mono border rounded bg-white text-slate-900 ${
                  errors.actualDeliveryDate ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {errors.actualDeliveryDate && (
                <p className="text-xs text-red-700 mt-1">{errors.actualDeliveryDate}</p>
              )}
            </div>

            <div>
              <label htmlFor="cmt-dqty" className="block text-xs font-semibold text-slate-700 mb-1">
                Delivered quantity ({unit})
              </label>
              <input
                id="cmt-dqty"
                type="number"
                min={0}
                step="any"
                value={deliveredQuantity}
                onChange={(e) => setDeliveredQuantity(e.target.value)}
                className={`w-full px-3 py-2 text-sm font-mono tabular-nums border rounded bg-white text-slate-900 ${
                  errors.deliveredQuantity ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {errors.deliveredQuantity && (
                <p className="text-xs text-red-700 mt-1">{errors.deliveredQuantity}</p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 mt-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={hadPartialDelivery}
                onChange={(e) => setHadPartialDelivery(e.target.checked)}
                className="rounded border-slate-300 text-[#2563EB]"
              />
              Experienced split / partial shipment
            </label>

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={closedShort}
                onChange={(e) => setClosedShort(e.target.checked)}
                className="rounded border-slate-300 text-[#2563EB]"
              />
              Closed short (no further quantity expected)
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
          <div>
            <label htmlFor="cmt-ev" className="block text-xs font-semibold text-slate-700 mb-1">
              Evidence / reference (BOL, ASN, Email ID)
            </label>
            <input
              id="cmt-ev"
              type="text"
              value={evidenceRef}
              onChange={(e) => setEvidenceRef(e.target.value)}
              maxLength={120}
              placeholder="e.g. BOL-KES-5104"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded bg-white text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="cmt-notes" className="block text-xs font-semibold text-slate-700 mb-1">
              Notes & delivery context
            </label>
            <input
              id="cmt-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={1500}
              placeholder="Receiving remarks, delay cause, QA notes..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white text-slate-900"
            />
          </div>
        </div>
      </form>
    </Modal>
  );
}
