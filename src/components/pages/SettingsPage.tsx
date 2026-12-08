import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Download, RotateCcw, Trash2, Upload } from 'lucide-react';
import {
  DEFAULT_PROMISE_INTEGRITY_CONFIG,
  DEFAULT_SCORING_CONFIG,
  type Commitment,
  type ComputedSupplierMetrics,
  type PortfolioPromiseIntegritySummary,
  type PromiseIntegrityConfig,
  type ScoringConfig,
  type Supplier,
} from '../../types/domain';
import {
  computeCommitmentMetrics,
  computeSupplierMetrics,
} from '../../engine/intelligence';
import { computePortfolioPromiseIntegrity } from '../../engine/promiseIntegrity';
import { getTodayISO } from '../../utils/date';
import { IntegrityTierLabel, RiskLabel } from '../ui/StatusText';

interface SettingsPageProps {
  scoringConfig: ScoringConfig;
  promiseIntegrityConfig: PromiseIntegrityConfig;
  suppliers: Supplier[];
  commitments: Commitment[];
  currentSupplierMetrics: ComputedSupplierMetrics[];
  currentPromiseIntegrity: PortfolioPromiseIntegritySummary;
  onSaveConfig: (next: ScoringConfig) => void;
  onSavePromiseIntegrityConfig: (next: PromiseIntegrityConfig) => void;
  onExportBackup: () => void;
  onImportBackup: (fileText: string) => void;
  onResetDemoData: () => void;
  onClearAllData: () => void;
}

export function SettingsPage({
  scoringConfig,
  promiseIntegrityConfig,
  suppliers,
  commitments,
  currentSupplierMetrics,
  currentPromiseIntegrity,
  onSaveConfig,
  onSavePromiseIntegrityConfig,
  onExportBackup,
  onImportBackup,
  onResetDemoData,
  onClearAllData,
}: SettingsPageProps) {
  const [draft, setDraft] = useState<ScoringConfig>(scoringConfig);
  const [piDraft, setPiDraft] = useState<PromiseIntegrityConfig>(promiseIntegrityConfig);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraft(scoringConfig);
  }, [scoringConfig]);

  useEffect(() => {
    setPiDraft(promiseIntegrityConfig);
  }, [promiseIntegrityConfig]);

  const weightSum =
    draft.onTimeWeight + draft.delaySeverityWeight + draft.partialDeliveryWeight;
  const weightsValid = weightSum === 100;
  const thresholdsValid = draft.moderateRiskThreshold >= draft.highRiskThreshold + 5;
  const isDirty = JSON.stringify(draft) !== JSON.stringify(scoringConfig);
  const canSave = weightsValid && thresholdsValid && isDirty;

  const handleNormalizeWeights = () => {
    if (weightSum === 0) {
      setDraft((prev) => ({
        ...prev,
        onTimeWeight: 60,
        delaySeverityWeight: 25,
        partialDeliveryWeight: 15,
      }));
      return;
    }
    const otd = Math.round((draft.onTimeWeight / weightSum) * 100);
    const delay = Math.round((draft.delaySeverityWeight / weightSum) * 100);
    const partial = 100 - otd - delay;
    setDraft((prev) => ({
      ...prev,
      onTimeWeight: otd,
      delaySeverityWeight: delay,
      partialDeliveryWeight: Math.max(0, partial),
    }));
  };

  // Live impact preview using unsaved draft configuration
  const previewMetrics = useMemo(() => {
    const today = getTodayISO();
    const map = new Map(suppliers.map((s) => [s.id, s]));
    const computed = commitments.map((c) =>
      computeCommitmentMetrics(c, map.get(c.supplierId), draft, today)
    );
    return suppliers.map((s) => computeSupplierMetrics(s, computed, draft));
  }, [suppliers, commitments, draft]);

  const currentMap = useMemo(
    () => new Map(currentSupplierMetrics.map((m) => [m.supplier.id, m])),
    [currentSupplierMetrics]
  );

  // Separate Promise Integrity config state & live preview
  const piWeightSum =
    piDraft.originalAdherenceWeight +
    piDraft.revisionFrequencyWeight +
    piDraft.extensionSeverityWeight +
    piDraft.revisedConsistencyWeight;
  const piWeightsValid = piWeightSum === 100;
  const piThresholdsValid =
    piDraft.highIntegrityThreshold >= piDraft.moderateIntegrityThreshold + 5;
  const piIsDirty = JSON.stringify(piDraft) !== JSON.stringify(promiseIntegrityConfig);
  const piCanSave = piWeightsValid && piThresholdsValid && piIsDirty;

  const handleNormalizePiWeights = () => {
    if (piWeightSum === 0) {
      setPiDraft((prev) => ({
        ...prev,
        originalAdherenceWeight: 35,
        revisionFrequencyWeight: 25,
        extensionSeverityWeight: 20,
        revisedConsistencyWeight: 20,
      }));
      return;
    }
    const orig = Math.round((piDraft.originalAdherenceWeight / piWeightSum) * 100);
    const freq = Math.round((piDraft.revisionFrequencyWeight / piWeightSum) * 100);
    const ext = Math.round((piDraft.extensionSeverityWeight / piWeightSum) * 100);
    const cons = Math.max(0, 100 - orig - freq - ext);
    setPiDraft((prev) => ({
      ...prev,
      originalAdherenceWeight: orig,
      revisionFrequencyWeight: freq,
      extensionSeverityWeight: ext,
      revisedConsistencyWeight: cons,
    }));
  };

  const piPreview = useMemo(
    () => computePortfolioPromiseIntegrity(suppliers, commitments, piDraft, getTodayISO()),
    [suppliers, commitments, piDraft]
  );

  const currentPiMap = useMemo(
    () => new Map(currentPromiseIntegrity.bySupplier.map((s) => [s.supplierId, s])),
    [currentPromiseIntegrity.bySupplier]
  );

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportBackup(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Settings</h1>
        <p className="text-sm text-slate-500 mt-1">
          Configure the deterministic reliability scoring model, review calculation formulas, and manage workspace data
        </p>
      </div>

      {/* Scoring Configuration + Live Impact Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-md">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Reliability scoring weights & thresholds
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Weights must sum to 100%. Every supplier score updates immediately when saved.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDraft({ ...DEFAULT_SCORING_CONFIG })}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
            >
              Reset defaults
            </button>
          </div>

          <div className="p-6 space-y-6">
            {/* Three Weights */}
            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="w-otd" className="font-semibold text-slate-700">
                    On-time delivery rate weight
                  </label>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {draft.onTimeWeight}%
                  </span>
                </div>
                <input
                  id="w-otd"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={draft.onTimeWeight}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, onTimeWeight: Number(e.target.value) }))
                  }
                  className="w-full accent-[#2563EB]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="w-delay" className="font-semibold text-slate-700">
                    Delay severity weight
                  </label>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {draft.delaySeverityWeight}%
                  </span>
                </div>
                <input
                  id="w-delay"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={draft.delaySeverityWeight}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, delaySeverityWeight: Number(e.target.value) }))
                  }
                  className="w-full accent-[#2563EB]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="w-partial" className="font-semibold text-slate-700">
                    Partial delivery performance weight
                  </label>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {draft.partialDeliveryWeight}%
                  </span>
                </div>
                <input
                  id="w-partial"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={draft.partialDeliveryWeight}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, partialDeliveryWeight: Number(e.target.value) }))
                  }
                  className="w-full accent-[#2563EB]"
                />
              </div>

              <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100">
                <span className="text-slate-600">
                  Total weight:{' '}
                  <strong
                    className={`font-mono tabular-nums ${
                      weightsValid ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {weightSum}%
                  </strong>
                  {!weightsValid && ' (must equal 100%)'}
                </span>
                {!weightsValid && (
                  <button
                    type="button"
                    onClick={handleNormalizeWeights}
                    className="font-semibold text-[#2563EB] hover:text-[#1D4ED8]"
                  >
                    Normalize to 100%
                  </button>
                )}
              </div>
            </div>

            {/* Numeric Parameters */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-200">
              <div>
                <label htmlFor="p-grace" className="block text-xs font-semibold text-slate-700 mb-1">
                  Grace window (days)
                </label>
                <input
                  id="p-grace"
                  type="number"
                  min={0}
                  max={14}
                  value={draft.graceWindowDays}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      graceWindowDays: Math.max(0, Math.min(14, Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded bg-white"
                />
                <p className="text-[11px] text-slate-500 mt-1">≤ days late counts on-time</p>
              </div>

              <div>
                <label htmlFor="p-cap" className="block text-xs font-semibold text-slate-700 mb-1">
                  Delay cap (days)
                </label>
                <input
                  id="p-cap"
                  type="number"
                  min={3}
                  max={90}
                  value={draft.maxDelayCapDays}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      maxDelayCapDays: Math.max(3, Math.min(90, Number(e.target.value) || 14)),
                    }))
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded bg-white"
                />
                <p className="text-[11px] text-slate-500 mt-1">Avg excess delay for 0 pts</p>
              </div>

              <div>
                <label htmlFor="p-min" className="block text-xs font-semibold text-slate-700 mb-1">
                  Min completed orders
                </label>
                <input
                  id="p-min"
                  type="number"
                  min={1}
                  max={20}
                  value={draft.minSampleSize}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      minSampleSize: Math.max(1, Math.min(20, Number(e.target.value) || 3)),
                    }))
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded bg-white"
                />
                <p className="text-[11px] text-slate-500 mt-1">Below = Insufficient Data</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-200">
              <div>
                <label htmlFor="p-high" className="block text-xs font-semibold text-slate-700 mb-1">
                  High-risk threshold (&lt; score)
                </label>
                <input
                  id="p-high"
                  type="number"
                  min={20}
                  max={85}
                  value={draft.highRiskThreshold}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      highRiskThreshold: Math.max(20, Math.min(85, Number(e.target.value) || 65)),
                    }))
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded bg-white"
                />
              </div>

              <div>
                <label htmlFor="p-mod" className="block text-xs font-semibold text-slate-700 mb-1">
                  Low-risk threshold (≥ score)
                </label>
                <input
                  id="p-mod"
                  type="number"
                  min={30}
                  max={99}
                  value={draft.moderateRiskThreshold}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      moderateRiskThreshold: Math.max(
                        30,
                        Math.min(99, Number(e.target.value) || 82)
                      ),
                    }))
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded bg-white"
                />
              </div>
            </div>
            {!thresholdsValid && (
              <p className="text-xs text-red-700">
                Low-risk threshold must be at least 5 points higher than High-risk threshold.
              </p>
            )}

            {/* Baseline Toggle */}
            <div className="pt-4 border-t border-slate-200">
              <p className="text-xs font-semibold text-slate-700 mb-2">
                Delivery variance baseline
              </p>
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded">
                <button
                  type="button"
                  onClick={() => setDraft((p) => ({ ...p, varianceBaseline: 'original' }))}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                    draft.varianceBaseline === 'original'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Original promised date (recommended)
                </button>
                <button
                  type="button"
                  onClick={() => setDraft((p) => ({ ...p, varianceBaseline: 'revised' }))}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                    draft.varianceBaseline === 'revised'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Latest revised date
                </button>
              </div>
              <p className="text-[11px] text-slate-500 mt-1.5 leading-relaxed">
                Measuring against the original promised date prevents suppliers from hiding repeated
                schedule slippage behind mid-order revisions.
              </p>
            </div>
          </div>

          <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 rounded-b-md flex items-center justify-between gap-3">
            <span className="text-xs text-slate-500">
              {isDirty ? 'Unsaved changes shown in preview →' : 'Model matches active workspace'}
            </span>
            <button
              type="button"
              disabled={!canSave}
              onClick={() => onSaveConfig(draft)}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed rounded transition-colors"
            >
              Save scoring model
            </button>
          </div>
        </section>

        {/* Live Impact Preview */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">Live score impact preview</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compares active saved scores against your draft configuration
            </p>
          </div>

          {previewMetrics.length === 0 ? (
            <div className="px-6 py-8 text-xs text-slate-500 text-center">
              Add suppliers and deliveries to preview weight sensitivity.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-600">
                    <th className="py-2.5 pl-5 pr-2">Supplier</th>
                    <th className="py-2.5 px-2 text-right">Current</th>
                    <th className="py-2.5 px-2 text-right">Preview</th>
                    <th className="py-2.5 pl-2 pr-5">Tier</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewMetrics.map((pm) => {
                    const cur = currentMap.get(pm.supplier.id);
                    const delta =
                      pm.reliabilityScore !== null &&
                      cur?.reliabilityScore !== null &&
                      cur?.reliabilityScore !== undefined
                        ? Number((pm.reliabilityScore - cur.reliabilityScore).toFixed(1))
                        : null;
                    return (
                      <tr key={pm.supplier.id}>
                        <td className="py-2.5 pl-5 pr-2 font-medium text-slate-800 truncate max-w-[160px]">
                          {pm.supplier.name}
                        </td>
                        <td className="py-2.5 px-2 font-mono tabular-nums text-right text-slate-500">
                          {cur?.reliabilityScore !== null && cur?.reliabilityScore !== undefined
                            ? cur.reliabilityScore.toFixed(1)
                            : '—'}
                        </td>
                        <td className="py-2.5 px-2 font-mono tabular-nums text-right font-semibold text-slate-900 whitespace-nowrap">
                          {pm.reliabilityScore !== null ? pm.reliabilityScore.toFixed(1) : '—'}
                          {delta !== null && delta !== 0 && (
                            <span
                              className={`ml-1 text-[10px] ${
                                delta > 0 ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              ({delta > 0 ? '+' : ''}
                              {delta})
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pl-2 pr-5 whitespace-nowrap">
                          <RiskLabel level={pm.riskLevel} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Feature 2: Separate Promise Integrity Scoring Configuration + Live Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-md">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Promise Integrity Score weights &amp; thresholds
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Configured separately from Supplier Reliability Score. Weights must sum to 100%.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPiDraft({ ...DEFAULT_PROMISE_INTEGRITY_CONFIG })}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
            >
              Reset defaults
            </button>
          </div>

          <div className="p-6 space-y-5">
            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="pi-orig" className="font-semibold text-slate-700">
                    Original promise adherence weight
                  </label>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {piDraft.originalAdherenceWeight}%
                  </span>
                </div>
                <input
                  id="pi-orig"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={piDraft.originalAdherenceWeight}
                  onChange={(e) =>
                    setPiDraft((p) => ({ ...p, originalAdherenceWeight: Number(e.target.value) }))
                  }
                  className="w-full accent-[#2563EB]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="pi-freq" className="font-semibold text-slate-700">
                    Revision frequency weight
                  </label>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {piDraft.revisionFrequencyWeight}%
                  </span>
                </div>
                <input
                  id="pi-freq"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={piDraft.revisionFrequencyWeight}
                  onChange={(e) =>
                    setPiDraft((p) => ({ ...p, revisionFrequencyWeight: Number(e.target.value) }))
                  }
                  className="w-full accent-[#2563EB]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="pi-ext" className="font-semibold text-slate-700">
                    Total extension severity weight
                  </label>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {piDraft.extensionSeverityWeight}%
                  </span>
                </div>
                <input
                  id="pi-ext"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={piDraft.extensionSeverityWeight}
                  onChange={(e) =>
                    setPiDraft((p) => ({ ...p, extensionSeverityWeight: Number(e.target.value) }))
                  }
                  className="w-full accent-[#2563EB]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="pi-cons" className="font-semibold text-slate-700">
                    Revised commitment consistency weight
                  </label>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {piDraft.revisedConsistencyWeight}%
                  </span>
                </div>
                <input
                  id="pi-cons"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={piDraft.revisedConsistencyWeight}
                  onChange={(e) =>
                    setPiDraft((p) => ({ ...p, revisedConsistencyWeight: Number(e.target.value) }))
                  }
                  className="w-full accent-[#2563EB]"
                />
              </div>

              <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100">
                <span className="text-slate-600">
                  Total weight:{' '}
                  <strong
                    className={`font-mono tabular-nums ${
                      piWeightsValid ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {piWeightSum}%
                  </strong>
                  {!piWeightsValid && ' (must equal 100%)'}
                </span>
                {!piWeightsValid && (
                  <button
                    type="button"
                    onClick={handleNormalizePiWeights}
                    className="font-semibold text-[#2563EB] hover:text-[#1D4ED8]"
                  >
                    Normalize to 100%
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-200">
              <div>
                <label htmlFor="pi-grace" className="block text-xs font-semibold text-slate-700 mb-1">
                  Grace window (days)
                </label>
                <input
                  id="pi-grace"
                  type="number"
                  min={0}
                  max={14}
                  value={piDraft.graceWindowDays}
                  onChange={(e) =>
                    setPiDraft((p) => ({
                      ...p,
                      graceWindowDays: Math.max(0, Math.min(14, Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded bg-white"
                />
              </div>
              <div>
                <label htmlFor="pi-cap" className="block text-xs font-semibold text-slate-700 mb-1">
                  Avg extension cap (d/PO)
                </label>
                <input
                  id="pi-cap"
                  type="number"
                  min={2}
                  max={60}
                  value={piDraft.maxAvgExtensionCapDays}
                  onChange={(e) =>
                    setPiDraft((p) => ({
                      ...p,
                      maxAvgExtensionCapDays: Math.max(
                        2,
                        Math.min(60, Number(e.target.value) || 7)
                      ),
                    }))
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded bg-white"
                />
              </div>
              <div>
                <label htmlFor="pi-min" className="block text-xs font-semibold text-slate-700 mb-1">
                  Min completed orders
                </label>
                <input
                  id="pi-min"
                  type="number"
                  min={1}
                  max={20}
                  value={piDraft.minSampleSize}
                  onChange={(e) =>
                    setPiDraft((p) => ({
                      ...p,
                      minSampleSize: Math.max(1, Math.min(20, Number(e.target.value) || 3)),
                    }))
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-200">
              <div>
                <label htmlFor="pi-mod" className="block text-xs font-semibold text-slate-700 mb-1">
                  Low-integrity threshold (&lt; score)
                </label>
                <input
                  id="pi-mod"
                  type="number"
                  min={20}
                  max={85}
                  value={piDraft.moderateIntegrityThreshold}
                  onChange={(e) =>
                    setPiDraft((p) => ({
                      ...p,
                      moderateIntegrityThreshold: Math.max(
                        20,
                        Math.min(85, Number(e.target.value) || 65)
                      ),
                    }))
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded bg-white"
                />
              </div>
              <div>
                <label htmlFor="pi-high" className="block text-xs font-semibold text-slate-700 mb-1">
                  High-integrity threshold (≥ score)
                </label>
                <input
                  id="pi-high"
                  type="number"
                  min={30}
                  max={99}
                  value={piDraft.highIntegrityThreshold}
                  onChange={(e) =>
                    setPiDraft((p) => ({
                      ...p,
                      highIntegrityThreshold: Math.max(
                        30,
                        Math.min(99, Number(e.target.value) || 82)
                      ),
                    }))
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded bg-white"
                />
              </div>
            </div>
            {!piThresholdsValid && (
              <p className="text-xs text-red-700">
                High-integrity threshold must be at least 5 points above Low-integrity threshold.
              </p>
            )}
          </div>

          <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 rounded-b-md flex items-center justify-between gap-3">
            <span className="text-xs text-slate-500">
              {piIsDirty ? 'Unsaved changes shown in preview →' : 'Matches active workspace'}
            </span>
            <button
              type="button"
              disabled={!piCanSave}
              onClick={() => onSavePromiseIntegrityConfig(piDraft)}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed rounded transition-colors"
            >
              Save integrity model
            </button>
          </div>
        </section>

        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">Promise Integrity live preview</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compares saved Promise Integrity Scores against your draft weights
            </p>
          </div>
          {piPreview.bySupplier.length === 0 ? (
            <div className="px-6 py-8 text-xs text-slate-500 text-center">
              Add suppliers and deliveries to preview integrity weight sensitivity.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-600">
                    <th className="py-2.5 pl-5 pr-2">Supplier</th>
                    <th className="py-2.5 px-2 text-right">Current</th>
                    <th className="py-2.5 px-2 text-right">Preview</th>
                    <th className="py-2.5 pl-2 pr-5">Tier</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {piPreview.bySupplier.map((pm) => {
                    const cur = currentPiMap.get(pm.supplierId);
                    const delta =
                      pm.integrityScore !== null &&
                      cur?.integrityScore !== null &&
                      cur?.integrityScore !== undefined
                        ? Number((pm.integrityScore - cur.integrityScore).toFixed(1))
                        : null;
                    return (
                      <tr key={pm.supplierId}>
                        <td className="py-2.5 pl-5 pr-2 font-medium text-slate-800 truncate max-w-[160px]">
                          {pm.supplierName}
                        </td>
                        <td className="py-2.5 px-2 font-mono tabular-nums text-right text-slate-500">
                          {cur?.integrityScore !== null && cur?.integrityScore !== undefined
                            ? cur.integrityScore.toFixed(1)
                            : '—'}
                        </td>
                        <td className="py-2.5 px-2 font-mono tabular-nums text-right font-semibold text-slate-900 whitespace-nowrap">
                          {pm.integrityScore !== null ? pm.integrityScore.toFixed(1) : '—'}
                          {delta !== null && delta !== 0 && (
                            <span
                              className={`ml-1 text-[10px] ${
                                delta > 0 ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              ({delta > 0 ? '+' : ''}
                              {delta})
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pl-2 pr-5 whitespace-nowrap">
                          <IntegrityTierLabel tier={pm.integrityTier} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Transparent Formula Reference */}
      <section className="bg-white border border-slate-200 rounded-md p-6 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">Scoring methodology reference</h2>
        <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
          CommitCheck calculates every supplier reliability score strictly deterministically from
          completed purchase commitments. AI explanations never modify these formulas or inject
          synthetic records.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-3 border-t border-slate-100 text-xs">
          <div>
            <p className="font-semibold text-slate-900">1. On-time delivery component</p>
            <p className="font-mono text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 mt-1.5">
              OTD = (onTimeOrders / completedOrders) × 100
            </p>
            <p className="text-slate-500 mt-1.5 leading-relaxed">
              An order counts on-time if{' '}
              <span className="font-mono">(actualDate − baselineDate) ≤ graceWindowDays</span>.
            </p>
          </div>
          <div>
            <p className="font-semibold text-slate-900">2. Delay severity component</p>
            <p className="font-mono text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 mt-1.5">
              DS = max(0, 100 × (1 − avgExcessDelay / cap))
            </p>
            <p className="text-slate-500 mt-1.5 leading-relaxed">
              Uses non-negative excess delay beyond grace window so early deliveries never mask
              severe late disruptions.
            </p>
          </div>
          <div>
            <p className="font-semibold text-slate-900">3. Partial delivery component</p>
            <p className="font-mono text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 mt-1.5">
              PD = max(0, 100 − partialFrequencyPct)
            </p>
            <p className="text-slate-500 mt-1.5 leading-relaxed">
              Measures the share of delivered or active-partial commitments that involved split
              shipments or short closes.
            </p>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200 space-y-2 text-xs">
          <p className="font-semibold text-slate-900">
            Separate Promise Integrity Score (default 35 / 25 / 20 / 20) · Calendar-day convention
          </p>
          <p className="text-slate-500 leading-relaxed">
            All date differences use midnight-UTC whole calendar days (
            <span className="font-mono">end − start</span>; positive = extension/late, 0 = same-day,
            negative = pull-in/early). Original promised dates are locked at creation and never
            overwritten by revisions.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <p className="font-mono text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5">
              OA = (metOriginal / evaluated) × 100 · RF = max(0, 100 − revisedPct)
            </p>
            <p className="font-mono text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5">
              ES = max(0, 100 × (1 − avgExtPerPO / cap)) · RC = (metRevised / testedRevised) × 100
            </p>
          </div>
        </div>
      </section>

      {/* Workspace Data Management */}
      <section className="bg-white border border-slate-200 rounded-md p-6">
        <h2 className="text-sm font-bold text-slate-900">Workspace data & backup</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Records persist automatically in this browser&apos;s local storage and are not
          automatically synchronised between devices or users. Export a JSON snapshot for backups
          or transferring to another browser.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onExportBackup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export JSON backup
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            Import JSON backup
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileChange}
            className="hidden"
          />

          <button
            type="button"
            onClick={onResetDemoData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Restore demo dataset
          </button>

          <button
            type="button"
            onClick={onClearAllData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded hover:bg-red-50 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Clear all records
          </button>
        </div>
      </section>
    </div>
  );
}
