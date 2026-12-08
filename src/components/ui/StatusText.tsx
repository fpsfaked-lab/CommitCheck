import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  CircleDashed,
  Eye,
  Minus,
} from 'lucide-react';
import type {
  CommitmentRadarRiskLevel,
  ConfidenceLevel,
  DerivedCommitmentStatus,
  ProcurementRecommendationCategory,
  PromiseIntegrityTier,
  RiskLevel,
  TrendDirection,
} from '../../types/domain';

const INSUFFICIENT_CLASS =
  'inline-flex items-center gap-1 text-xs font-medium text-slate-600 whitespace-nowrap border-b border-dashed border-slate-400/80 pb-[1px]';

export function getRiskTextClass(level: RiskLevel): string {
  switch (level) {
    case 'Low Risk':
      return 'text-emerald-700';
    case 'Moderate Risk':
      return 'text-amber-700';
    case 'High Risk':
      return 'text-red-700';
    case 'Insufficient Data':
      return 'text-slate-600';
  }
}

export function getScoreTextClass(score: number | null, high: number, mod: number): string {
  if (score === null) return 'text-slate-500 font-normal';
  if (score < high) return 'text-red-700';
  if (score < mod) return 'text-amber-700';
  return 'text-emerald-700';
}

export function RiskLabel({ level }: { level: RiskLevel }) {
  if (level === 'Insufficient Data') {
    return (
      <span
        className={INSUFFICIENT_CLASS}
        title="Insufficient completed delivery history — withheld, not a risk finding"
        aria-label="Insufficient Data (not a risk finding)"
      >
        <CircleDashed className="w-3 h-3 text-slate-500 shrink-0" aria-hidden="true" />
        Insufficient Data
      </span>
    );
  }
  if (level === 'High Risk' || level === 'Moderate Risk') {
    return (
      <span
        className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap ${getRiskTextClass(
          level
        )}`}
      >
        <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
        {level}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap ${getRiskTextClass(
        level
      )}`}
    >
      <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
      {level}
    </span>
  );
}

const COMMITMENT_STATUS_META: Record<
  DerivedCommitmentStatus,
  { label: string; className: string }
> = {
  completed: { label: 'On Time', className: 'text-emerald-700' },
  delayed: { label: 'Delayed', className: 'text-amber-700' },
  partial: { label: 'Partial', className: 'text-blue-700' },
  overdue: { label: 'Overdue', className: 'text-red-700' },
  pending: { label: 'Pending', className: 'text-slate-600' },
};

export function CommitmentStatusLabel({
  status,
  isOverduePartial = false,
}: {
  status: DerivedCommitmentStatus;
  isOverduePartial?: boolean;
}) {
  if (status === 'partial' && isOverduePartial) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap text-red-700">
        <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
        Partial · Overdue
      </span>
    );
  }
  const meta = COMMITMENT_STATUS_META[status];
  if (status === 'overdue' || status === 'delayed') {
    return (
      <span className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap ${meta.className}`}>
        <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
        {meta.label}
      </span>
    );
  }
  return (
    <span className={`text-xs font-semibold whitespace-nowrap ${meta.className}`}>
      {meta.label}
    </span>
  );
}

export function ConfidenceLabel({ level }: { level: ConfidenceLevel }) {
  if (level === 'Insufficient') {
    return (
      <span
        className="inline-flex items-center gap-1 text-xs font-normal italic text-slate-600 whitespace-nowrap"
        title="Not enough evaluated deliveries to establish confidence — not a risk penalty"
      >
        <CircleDashed className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
        Insufficient confidence
      </span>
    );
  }
  const cls =
    level === 'High'
      ? 'text-slate-900'
      : level === 'Moderate'
        ? 'text-slate-700'
        : 'text-amber-700';
  return <span className={`text-xs font-medium whitespace-nowrap ${cls}`}>{level} confidence</span>;
}

export function TrendLabel({ direction }: { direction: TrendDirection }) {
  if (direction === 'worsening') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 whitespace-nowrap">
        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
        Worsening
      </span>
    );
  }
  if (direction === 'improving') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 whitespace-nowrap">
        <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
        Improving
      </span>
    );
  }
  if (direction === 'stable') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 whitespace-nowrap">
        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        Stable
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1 text-xs italic text-slate-500 whitespace-nowrap"
      title="Trend signal unavailable until at least 4 completed deliveries exist — not a negative trend"
    >
      <Minus className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
      Need 4+ orders
    </span>
  );
}

export function PriorityLabel({
  priority,
}: {
  priority: 'Immediate' | 'Near-Term' | 'Monitor';
}) {
  const cls =
    priority === 'Immediate'
      ? 'text-red-700'
      : priority === 'Near-Term'
        ? 'text-amber-700'
        : 'text-slate-600';
  return <span className={`text-xs font-semibold whitespace-nowrap ${cls}`}>{priority}</span>;
}

export function getRadarRiskTextClass(level: CommitmentRadarRiskLevel): string {
  switch (level) {
    case 'Critical':
      return 'text-red-700';
    case 'Elevated':
      return 'text-amber-700';
    case 'Watch':
      return 'text-blue-700';
    case 'Low':
      return 'text-emerald-700';
    case 'Insufficient Data':
      return 'text-slate-600';
  }
}

export function RadarRiskLabel({ level }: { level: CommitmentRadarRiskLevel }) {
  if (level === 'Insufficient Data') {
    return (
      <span
        className={INSUFFICIENT_CLASS}
        title="Insufficient supplier history for qualitative risk classification — not a risk finding"
        aria-label="Insufficient Data (not a risk finding)"
      >
        <CircleDashed className="w-3 h-3 text-slate-500 shrink-0" aria-hidden="true" />
        Insufficient Data
      </span>
    );
  }
  if (level === 'Critical' || level === 'Elevated') {
    return (
      <span
        className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap ${getRadarRiskTextClass(
          level
        )}`}
      >
        <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
        {level}
      </span>
    );
  }
  if (level === 'Watch') {
    return (
      <span
        className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap ${getRadarRiskTextClass(
          level
        )}`}
      >
        <Eye className="w-3 h-3 shrink-0" aria-hidden="true" />
        {level}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap ${getRadarRiskTextClass(
        level
      )}`}
    >
      <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
      {level}
    </span>
  );
}

export function getIntegrityTierTextClass(tier: PromiseIntegrityTier): string {
  switch (tier) {
    case 'High Integrity':
      return 'text-emerald-700';
    case 'Moderate Integrity':
      return 'text-amber-700';
    case 'Low Integrity':
      return 'text-red-700';
    case 'Insufficient Data':
      return 'text-slate-600';
  }
}

export function IntegrityTierLabel({ tier }: { tier: PromiseIntegrityTier }) {
  if (tier === 'Insufficient Data') {
    return (
      <span
        className={INSUFFICIENT_CLASS}
        title="Insufficient completed deliveries to calculate Promise Integrity — not a low-integrity finding"
        aria-label="Insufficient Data (integrity score withheld)"
      >
        <CircleDashed className="w-3 h-3 text-slate-500 shrink-0" aria-hidden="true" />
        Insufficient Data
      </span>
    );
  }
  return (
    <span className={`text-xs font-semibold whitespace-nowrap ${getIntegrityTierTextClass(tier)}`}>
      {tier}
    </span>
  );
}

export const RECOMMENDATION_LABELS: Record<ProcurementRecommendationCategory, string> = {
  PROCEED: 'Proceed',
  PROCEED_WITH_MONITORING: 'Proceed with Monitoring',
  REQUEST_CONFIRMATION: 'Request Confirmation',
  LIMIT_EXPOSURE: 'Limit Exposure',
  CONSIDER_ALTERNATIVE: 'Consider Alternative',
  INSUFFICIENT_EVIDENCE: 'Insufficient Evidence',
};

export function getRecommendationTextClass(
  category: ProcurementRecommendationCategory
): string {
  switch (category) {
    case 'PROCEED':
      return 'text-emerald-700';
    case 'PROCEED_WITH_MONITORING':
      return 'text-blue-700';
    case 'REQUEST_CONFIRMATION':
      return 'text-amber-700';
    case 'LIMIT_EXPOSURE':
      return 'text-orange-700';
    case 'CONSIDER_ALTERNATIVE':
      return 'text-red-700';
    case 'INSUFFICIENT_EVIDENCE':
      return 'text-slate-600';
  }
}

export function getRecommendationAccentBorderClass(
  category: ProcurementRecommendationCategory
): string {
  switch (category) {
    case 'PROCEED':
      return 'border-l-emerald-600';
    case 'PROCEED_WITH_MONITORING':
      return 'border-l-[#2563EB]';
    case 'REQUEST_CONFIRMATION':
      return 'border-l-amber-600';
    case 'LIMIT_EXPOSURE':
      return 'border-l-orange-600';
    case 'CONSIDER_ALTERNATIVE':
      return 'border-l-red-700';
    case 'INSUFFICIENT_EVIDENCE':
      return 'border-l-slate-400';
  }
}

export function RecommendationLabel({
  category,
  compact = false,
}: {
  category: ProcurementRecommendationCategory;
  compact?: boolean;
}) {
  const compactLabels: Record<ProcurementRecommendationCategory, string> = {
    PROCEED: 'Proceed',
    PROCEED_WITH_MONITORING: 'Monitor',
    REQUEST_CONFIRMATION: 'Confirm',
    LIMIT_EXPOSURE: 'Limit Exposure',
    CONSIDER_ALTERNATIVE: 'Consider Alt.',
    INSUFFICIENT_EVIDENCE: 'Insufficient',
  };
  const text = compact ? compactLabels[category] : RECOMMENDATION_LABELS[category];
  if (category === 'INSUFFICIENT_EVIDENCE') {
    return (
      <span
        className={INSUFFICIENT_CLASS}
        title="Not enough historical evidence to issue a risk-based recommendation — not a negative supplier rating"
        aria-label="Insufficient Evidence (not a risk finding)"
      >
        <CircleDashed className="w-3 h-3 text-slate-500 shrink-0" aria-hidden="true" />
        {text}
      </span>
    );
  }
  if (
    category === 'CONSIDER_ALTERNATIVE' ||
    category === 'LIMIT_EXPOSURE' ||
    category === 'REQUEST_CONFIRMATION'
  ) {
    return (
      <span
        className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap ${getRecommendationTextClass(
          category
        )}`}
      >
        <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
        {text}
      </span>
    );
  }
  if (category === 'PROCEED') {
    return (
      <span
        className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap ${getRecommendationTextClass(
          category
        )}`}
      >
        <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
        {text}
      </span>
    );
  }
  return (
    <span
      className={`text-xs font-semibold whitespace-nowrap ${getRecommendationTextClass(category)}`}
    >
      {text}
    </span>
  );
}

/**
 * Neutral visual cue for missing dates, withheld scores, or unavailable signals so they are
 * visibly separated from numeric zeros and actual risk alerts.
 */
export function UnavailableSignal({
  label = 'Unavailable',
  reason,
  showIcon = false,
}: {
  label?: string;
  reason?: string;
  showIcon?: boolean;
}) {
  return (
    <span
      className="inline-flex items-center gap-1 font-sans text-[11px] font-normal italic text-slate-500 whitespace-nowrap"
      title={reason ?? `${label} — signal not available, not treated as a risk penalty`}
    >
      {showIcon && <CircleDashed className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />}
      {label}
    </span>
  );
}

/**
 * Quiet inline legend clarifying that risk findings use solid warning cues while insufficient
 * evidence, missing dates, and unavailable signals use neutral dashed/italic cues.
 */
export function SignalDistinctionLegend({ minSampleSize }: { minSampleSize: number }) {
  return (
    <div
      aria-label="Signal interpretation legend"
      className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-slate-600 px-1"
    >
      <span className="inline-flex items-center gap-1.5">
        <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
        <span>
          <strong className="text-slate-800">Risk finding:</strong> derived from evaluated delays,
          revisions, or overdue balance
        </span>
      </span>
      <span className="inline-flex items-center gap-1.5">
        <CircleDashed className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
        <span>
          <span className="border-b border-dashed border-slate-400 text-slate-700 font-medium">
            Insufficient evidence
          </span>{' '}
          / <em className="text-slate-500">unavailable / not recorded</em>: missing dates or fewer
          than {minSampleSize} completed orders — <strong>not</strong> a risk penalty
        </span>
      </span>
    </div>
  );
}
