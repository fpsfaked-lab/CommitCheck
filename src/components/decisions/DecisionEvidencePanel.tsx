import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  HelpCircle,
} from 'lucide-react';
import type {
  ComputedSupplierProcurementDecision,
  DecisionEvidenceItem,
} from '../../types/domain';
import { RECOMMENDATION_LABELS } from '../ui/StatusText';

interface DecisionEvidencePanelProps {
  decision: ComputedSupplierProcurementDecision;
  defaultOpen?: boolean;
  onInspectCommitmentId?: (commitmentId: string) => void;
}

function EvidenceColumn({
  title,
  emptyText,
  items,
  tone,
  onInspectCommitmentId,
}: {
  title: string;
  emptyText: string;
  items: DecisionEvidenceItem[];
  tone: 'positive' | 'negative' | 'missing';
  onInspectCommitmentId?: (commitmentId: string) => void;
}) {
  const Icon =
    tone === 'positive'
      ? CheckCircle2
      : tone === 'negative'
        ? AlertCircle
        : HelpCircle;
  const iconCls =
    tone === 'positive'
      ? 'text-emerald-700'
      : tone === 'negative'
        ? 'text-red-700'
        : 'text-slate-500';
  const headingCls =
    tone === 'positive'
      ? 'text-emerald-800'
      : tone === 'negative'
        ? 'text-red-800'
        : 'text-slate-700';

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200">
        <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${headingCls}`}>
          <Icon className={`w-3.5 h-3.5 ${iconCls}`} aria-hidden="true" />
          {title}
        </span>
        <span className="font-mono text-[11px] text-slate-500 tabular-nums">{items.length}</span>
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-slate-500 leading-relaxed">{emptyText}</p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => (
            <li key={item.id} className="text-xs leading-relaxed">
              <div className="flex items-baseline justify-between gap-2">
                <p
                  className={`font-semibold ${
                    tone === 'negative' && item.severity === 'high'
                      ? 'text-red-800'
                      : tone === 'negative' && item.severity === 'moderate'
                        ? 'text-amber-800'
                        : 'text-slate-900'
                  }`}
                >
                  {item.label}
                </p>
                <span className="font-mono text-[11px] font-medium text-slate-700 tabular-nums whitespace-nowrap shrink-0">
                  {item.metricValue}
                </span>
              </div>
              <p className="text-slate-600 mt-0.5">{item.detail}</p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[11px] text-slate-400">
                <span>Source: {item.source}</span>
                {item.commitmentId && item.poNumber && onInspectCommitmentId && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => onInspectCommitmentId(item.commitmentId!)}
                      className="font-mono font-medium text-[#2563EB] hover:text-[#1D4ED8] transition-colors"
                    >
                      Inspect {item.poNumber}
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DecisionEvidencePanel({
  decision,
  defaultOpen = false,
  onInspectCommitmentId,
}: DecisionEvidencePanelProps) {
  const [open, setOpen] = useState(defaultOpen);
  const { transparency, positiveEvidence, negativeEvidence, missingEvidence } = decision;
  const comp = transparency.evidenceCompleteness;

  return (
    <div className="border-t border-slate-200">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="w-full px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-left bg-slate-50/70 hover:bg-slate-100/70 transition-colors"
      >
        <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900">
          {open ? (
            <ChevronDown className="w-4 h-4 text-slate-500" aria-hidden="true" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-500" aria-hidden="true" />
          )}
          Why this recommendation?
        </span>
        <span className="text-[11px] text-slate-500 tabular-nums">
          <span className="text-emerald-700 font-medium">{positiveEvidence.length} positive</span>
          {' · '}
          <span className={negativeEvidence.length > 0 ? 'text-red-700 font-medium' : ''}>
            {negativeEvidence.length} negative
          </span>
          {' · '}
          <span>{missingEvidence.length} unavailable/missing</span>
        </span>
      </button>

      {open && (
        <div className="px-6 py-5 bg-slate-50/40 border-t border-slate-200/80 space-y-5">
          {/* Deciding signals */}
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-slate-800">
              Key signals influencing this recommendation
            </p>
            <p className="text-xs text-slate-600 leading-relaxed">{transparency.whySelected}</p>
            {transparency.influencingSignals.length > 0 && (
              <ul className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1 text-xs text-slate-700 list-disc pl-4">
                {transparency.influencingSignals.map((sig, i) => (
                  <li key={i}>{sig}</li>
                ))}
              </ul>
            )}
          </div>

          {/* 3-Column Positive / Negative / Unavailable Evidence */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 pt-3 border-t border-slate-200/80">
            <EvidenceColumn
              title="Positive evidence"
              emptyText="No qualifying positive delivery or promise-integrity signals recorded yet."
              items={positiveEvidence}
              tone="positive"
              onInspectCommitmentId={onInspectCommitmentId}
            />
            <EvidenceColumn
              title="Negative evidence"
              emptyText="No negative delivery, revision, or active risk signals detected."
              items={negativeEvidence}
              tone="negative"
              onInspectCommitmentId={onInspectCommitmentId}
            />
            <EvidenceColumn
              title="Unavailable / missing signals"
              emptyText="All primary Reliability, Promise Integrity, trend, and open-order signals are present."
              items={missingEvidence}
              tone="missing"
              onInspectCommitmentId={onInspectCommitmentId}
            />
          </div>

          {/* Stronger vs. Weaker Recommendation Calibration */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-200/80 text-xs">
            <div className="bg-white border border-slate-200 rounded p-3.5">
              <p className="font-semibold text-slate-800">
                {transparency.strongerCategory
                  ? `Why not ${RECOMMENDATION_LABELS[transparency.strongerCategory]}?`
                  : 'Stronger caution level'}
              </p>
              <p className="text-slate-600 mt-1 leading-relaxed">
                {transparency.whyNotStronger ?? 'Not applicable for this tier.'}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded p-3.5">
              <p className="font-semibold text-slate-800">
                {transparency.weakerCategory
                  ? `Why not ${RECOMMENDATION_LABELS[transparency.weakerCategory]}?`
                  : 'Lighter tier'}
              </p>
              <p className="text-slate-600 mt-1 leading-relaxed">
                {transparency.whyNotWeaker ?? 'Not applicable for this tier.'}
              </p>
            </div>
          </div>

          {/* Evidence Completeness Audit Bar */}
          <div className="pt-2 border-t border-slate-200/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
            <span>
              Evidence coverage: Reliability{' '}
              <strong className="text-slate-700">
                {comp.reliabilityAvailable ? 'Available' : 'Insufficient'}
              </strong>
              {' · '}Promise Integrity{' '}
              <strong className="text-slate-700">
                {comp.promiseIntegrityAvailable
                  ? 'Available'
                  : comp.promiseIntegrityPresent
                    ? 'Withheld (sample)'
                    : 'Unavailable'}
              </strong>
              {' · '}Open Risk Radar{' '}
              <strong className="text-slate-700">{comp.riskRadarOpenCount} open POs</strong>
              {' · '}Sample{' '}
              <strong className="text-slate-700">
                n = {comp.completedOrders} (min {comp.minRequiredOrders})
              </strong>
              {comp.dataQualityWarnings > 0 && (
                <>
                  {' · '}
                  <strong className="text-amber-700">
                    {comp.dataQualityWarnings} date audit{' '}
                    {comp.dataQualityWarnings === 1 ? 'notice' : 'notices'}
                  </strong>
                </>
              )}
            </span>
            <span className="font-mono text-slate-400">
              Deterministic · No probability estimates
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
