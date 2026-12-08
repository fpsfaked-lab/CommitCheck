import { useEffect, useState, type FormEvent } from 'react';
import {
  SUPPLIER_CATEGORIES,
  type Supplier,
  type SupplierCategory,
} from '../../types/domain';
import { Modal } from '../ui/Modal';

export interface SupplierFormInput {
  code: string;
  name: string;
  category: SupplierCategory;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  location: string;
  targetLeadTimeDays: number;
  notes: string;
}

interface SupplierFormModalProps {
  open: boolean;
  editingSupplier: Supplier | null;
  existingSuppliers: Supplier[];
  onClose: () => void;
  onSave: (data: SupplierFormInput) => void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function suggestNextCode(suppliers: Supplier[]): string {
  let maxNum = 100;
  for (const s of suppliers) {
    const match = s.code.match(/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `SUP-${maxNum + 1}`;
}

export function SupplierFormModal({
  open,
  editingSupplier,
  existingSuppliers,
  onClose,
  onSave,
}: SupplierFormModalProps) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<SupplierCategory>('CNC & Metalwork');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [location, setLocation] = useState('');
  const [targetLeadTimeDays, setTargetLeadTimeDays] = useState('14');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    if (editingSupplier) {
      setCode(editingSupplier.code);
      setName(editingSupplier.name);
      setCategory(editingSupplier.category);
      setContactName(editingSupplier.contactName);
      setContactEmail(editingSupplier.contactEmail);
      setContactPhone(editingSupplier.contactPhone);
      setLocation(editingSupplier.location);
      setTargetLeadTimeDays(String(editingSupplier.targetLeadTimeDays));
      setNotes(editingSupplier.notes);
    } else {
      setCode(suggestNextCode(existingSuppliers));
      setName('');
      setCategory('CNC & Metalwork');
      setContactName('');
      setContactEmail('');
      setContactPhone('');
      setLocation('');
      setTargetLeadTimeDays('14');
      setNotes('');
    }
    setErrors({});
  }, [open, editingSupplier, existingSuppliers]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    const trimmedName = name.trim();
    const trimmedCode = code.trim();
    const trimmedEmail = contactEmail.trim();
    const leadDays = Number(targetLeadTimeDays);

    if (!trimmedName) {
      nextErrors.name = 'Supplier name is required.';
    } else if (trimmedName.length < 2) {
      nextErrors.name = 'Supplier name must be at least 2 characters.';
    }

    if (!trimmedCode) {
      nextErrors.code = 'Supplier code is required.';
    } else {
      const duplicate = existingSuppliers.some(
        (s) =>
          s.id !== editingSupplier?.id &&
          s.code.toLowerCase() === trimmedCode.toLowerCase()
      );
      if (duplicate) {
        nextErrors.code = `Supplier code "${trimmedCode}" is already in use.`;
      }
    }

    if (trimmedEmail && !EMAIL_RE.test(trimmedEmail)) {
      nextErrors.contactEmail = 'Enter a valid email address.';
    }

    if (!Number.isInteger(leadDays) || leadDays < 1 || leadDays > 365) {
      nextErrors.targetLeadTimeDays = 'Enter a whole number between 1 and 365 days.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    onSave({
      code: trimmedCode,
      name: trimmedName,
      category,
      contactName: contactName.trim(),
      contactEmail: trimmedEmail,
      contactPhone: contactPhone.trim(),
      location: location.trim(),
      targetLeadTimeDays: leadDays,
      notes: notes.trim(),
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingSupplier ? 'Edit supplier profile' : 'Add new supplier'}
      subtitle={
        editingSupplier
          ? `Updating ${editingSupplier.code} · Historical commitments remain intact.`
          : 'New suppliers are marked "Insufficient Data" until minimum completed deliveries are logged.'
      }
      maxWidthClass="max-w-xl"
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
            form="supplier-form"
            className="px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded transition-colors"
          >
            {editingSupplier ? 'Save changes' : 'Create supplier'}
          </button>
        </>
      }
    >
      <form id="supplier-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="sup-name" className="block text-xs font-semibold text-slate-700 mb-1">
              Supplier name <span className="text-red-600">*</span>
            </label>
            <input
              id="sup-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              placeholder="e.g. Cascade Valve Works"
              className={`w-full px-3 py-2 text-sm border rounded bg-white text-slate-900 ${
                errors.name ? 'border-red-500' : 'border-slate-300'
              }`}
              required
            />
            {errors.name && <p className="text-xs text-red-700 mt-1">{errors.name}</p>}
          </div>

          <div>
            <label htmlFor="sup-code" className="block text-xs font-semibold text-slate-700 mb-1">
              Supplier code <span className="text-red-600">*</span>
            </label>
            <input
              id="sup-code"
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              maxLength={24}
              placeholder="SUP-108"
              className={`w-full px-3 py-2 text-sm font-mono border rounded bg-white text-slate-900 ${
                errors.code ? 'border-red-500' : 'border-slate-300'
              }`}
              required
            />
            {errors.code && <p className="text-xs text-red-700 mt-1">{errors.code}</p>}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="sup-cat" className="block text-xs font-semibold text-slate-700 mb-1">
              Category
            </label>
            <select
              id="sup-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as SupplierCategory)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white text-slate-900"
            >
              {SUPPLIER_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sup-lead" className="block text-xs font-semibold text-slate-700 mb-1">
              Standard lead time (days) <span className="text-red-600">*</span>
            </label>
            <input
              id="sup-lead"
              type="number"
              min={1}
              max={365}
              value={targetLeadTimeDays}
              onChange={(e) => setTargetLeadTimeDays(e.target.value)}
              className={`w-full px-3 py-2 text-sm font-mono tabular-nums border rounded bg-white text-slate-900 ${
                errors.targetLeadTimeDays ? 'border-red-500' : 'border-slate-300'
              }`}
              required
            />
            {errors.targetLeadTimeDays && (
              <p className="text-xs text-red-700 mt-1">{errors.targetLeadTimeDays}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
          <div>
            <label htmlFor="sup-contact" className="block text-xs font-semibold text-slate-700 mb-1">
              Primary contact
            </label>
            <input
              id="sup-contact"
              type="text"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              maxLength={100}
              placeholder="e.g. Jordan Reyes"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="sup-location" className="block text-xs font-semibold text-slate-700 mb-1">
              Facility location
            </label>
            <input
              id="sup-location"
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              maxLength={100}
              placeholder="e.g. Detroit, MI"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white text-slate-900"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="sup-email" className="block text-xs font-semibold text-slate-700 mb-1">
              Contact email
            </label>
            <input
              id="sup-email"
              type="email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              maxLength={120}
              placeholder="orders@supplier.example"
              className={`w-full px-3 py-2 text-sm border rounded bg-white text-slate-900 ${
                errors.contactEmail ? 'border-red-500' : 'border-slate-300'
              }`}
            />
            {errors.contactEmail && (
              <p className="text-xs text-red-700 mt-1">{errors.contactEmail}</p>
            )}
          </div>

          <div>
            <label htmlFor="sup-phone" className="block text-xs font-semibold text-slate-700 mb-1">
              Contact phone
            </label>
            <input
              id="sup-phone"
              type="tel"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              maxLength={40}
              placeholder="+1 (555) 010-2400"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white text-slate-900"
            />
          </div>
        </div>

        <div>
          <label htmlFor="sup-notes" className="block text-xs font-semibold text-slate-700 mb-1">
            Procurement notes
          </label>
          <textarea
            id="sup-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={1000}
            placeholder="Certifications, sole-source exposure, escalation terms, shipping terms..."
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white text-slate-900 resize-y"
          />
        </div>
      </form>
    </Modal>
  );
}
