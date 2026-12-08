import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  PackageCheck,
} from 'lucide-react';
import type {
  ComputedCommitmentPromiseIntegrity,
  PromiseTimelineNode,
} from '../../types/domain';
import {
  diffCalendarDays,
  formatCompactDate,
  formatShortDate,
  formatSignedDays,
  formatTimestamp,
  isValidISODate,
} from '../../utils/date';

interface PromiseRevisionTimelineProps {
  integrity: ComputedCommitmentPromiseIntegrity;
  compact?: boolean;
}

function getToneMarkerClasses(tone: PromiseTimelineNode['tone']): string {
  switch (tone) {
    case 'primary':
      return 'bg-[#2563EB] text-white border-[#2563EB]';
    case 'positive':
      return 'bg-emerald-700 text-white border-emerald-700';
    case 'warning':
      return 'bg-amber-600 text-white border-amber-600';
    case 'danger':
      return 'bg-red-700 text-white border-red-700';
    default:
      return 'bg-slate-600 text-white border-slate-600';
  }
}

function getToneDeltaClasses(tone: PromiseTimelineNode['tone']): string {
  switch (tone) {
    case 'primary':
      return 'text-[#2563EB]';
    case 'positive':
      return 'text-emerald-700';
    case 'warning':
      return 'text-amber-700';
    case 'danger':
      return 'text-red-700';
    default:
      return 'text-slate-600';
  }
}

function renderNodeIcon(kind: PromiseTimelineNode['kind']) {
  const cls = 'w-3 h-3';
  switch (kind) {
    case 'order':
      return <FileText className={cls} aria-hidden="true" />;
    case 'original_promise':
      return <Lock className={cls} aria-hidden="true" />;
    case 'revision':
      return <CalendarClock className={cls} aria-hidden="true" />;
    case 'partial_receipt':
      return <PackageCheck className={cls} aria-hidden="true" />;
    case 'actual_delivery':
      return <CheckCircle2 className={cls} aria-hidden="true" />;
    case 'open_status':
      return <Clock className={cls} aria-hidden="true" />;
  }
}

/**
 * Proportional visual schedule bar mapping Order -> Original Promise -> Revision(s) -> Actual/Due
 * on a unified UTC calendar-day scale so slippage vs. the locked original baseline is immediately scannable.
 */
function ScheduleSpanBar({
  integrity,
}: {
  integrity: ComputedCommitmentPromiseIntegrity;
}) {
  const anchorDates: Array<{
    key: string;
    date: string;
    label: string;
    color: string;
  }> = [];

  if (integrity.orderDate && isValidISODate(integrity.orderDate)) {
    anchorDates.push({
      key: 'order',
      date: integrity.orderDate,
      label: 'Order',
      color: '#475569',
    });
  }
  if (integrity.originalPromisedDate && isValidISODate(integrity.originalPromisedDate)) {
    anchorDates.push({
      key: 'orig',
      date: integrity.originalPromisedDate,
      label: 'Orig',
      color: '#2563EB',
    });
  }
  for (const step of integrity.revisionSteps) {
    if (step.hasValidDates && isValidISODate(step.newDate)) {
      anchorDates.push({
        key: `rev-${step.id}`,
        date: step.newDate,
        label: `R${step.sequenceNumber}`,
        color: step.isExtension ? '#D97706' : '#15803D',
      });
    }
  }
  if (integrity.hasUnloggedRevision && integrity.finalRevisedDate) {
    anchorDates.push({
      key: 'legacy-rev',
      date: integrity.finalRevisedDate,
      label: 'Rev',
      color: '#D97706',
    });
  }
  if (integrity.actualDeliveryDate && isValidISODate(integrity.actualDeliveryDate)) {
    anchorDates.push({
      key: 'actual',
      date: integrity.actualDeliveryDate,
      label: 'Actual',
      color:
        (integrity.actualVarianceVsOriginal ?? 0) <= 0
          ? '#15803D'
          : (integrity.actualVarianceVsOriginal ?? 0) >= 7
            ? '#B91C1C'
            : '#D97706',
    });
  }

  if (anchorDates.length < 2) return null;

  const sortedDates = [...anchorDates].sort((a, b) => a.date.localeCompare(b.date));
  const minDate = sortedDates[0].date;
  const maxDate = sortedDates[sortedDates.length - 1].date;
  const totalSpan = diffCalendarDays(minDate, maxDate);
  if (totalSpan <= 0) return null;

  const pct = (iso: string) =>
    Math.min(100, Math.max(0, (diffCalendarDays(minDate, iso) / totalSpan) * 100));

  const origPct = integrity.originalPromisedDate ? pct(integrity.originalPromisedDate) : null;
  const revPct = integrity.finalRevisedDate ? pct(integrity.finalRevisedDate) : null;
  const actualPct = integrity.actualDeliveryDate ? pct(integrity.actualDeliveryDate) : null;

  return (
    <div className="bg-slate-50 border border-slate-200 rounded px-4 py-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 tabular-nums">
        <span className="font-semibold text-slate-700">
          Calendar-day schedule span ({totalSpan}d total)
        </span>
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#2563EB] inline-block" aria-hidden="true" />
            Original locked
          </span>
          {integrity.wasRevised && (
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-amber-600 inline-block" aria-hidden="true" />
              Revised ({formatSignedDays(integrity.netRevisionShiftDays)})
            </span>
          )}
          {integrity.actualDeliveryDate && (
            <span className="inline-flex items-center gap-1">
              <span
                className={`w-2 h-2 rounded-full inline-block ${
                  (integrity.actualVarianceVsOriginal ?? 0) <= 0
                    ? 'bg-emerald-700'
                    : (integrity.actualVarianceVsOriginal ?? 0) >= 7
                      ? 'bg-red-700'
                      : 'bg-amber-600'
                }`}
                aria-hidden="true"
              />
              Actual ({formatSignedDays(integrity.actualVarianceVsOriginal)})
            </span>
          )}
        </div>
      </div>

      <div className="relative h-6 flex items-center">
        {/* Base rail */}
        <div className="w-full h-1.5 bg-slate-200 rounded-full relative overflow-hidden">
          {/* Planned original lead segment */}
          {origPct !== null && (
            <div
              className="absolute top-0 bottom-0 left-0 bg-[#2563EB]/25"
              style={{ width: `${origPct}%` }}
            />
          )}
          {/* Revision extension segment */}
          {origPct !== null && revPct !== null && revPct > origPct && (
            <div
              className="absolute top-0 bottom-0 bg-amber-500/60"
              style={{ left: `${origPct}%`, width: `${revPct - origPct}%` }}
            />
          )}
          {/* Post-revision overrun (or unrevised late delivery) segment */}
          {actualPct !== null && origPct !== null && actualPct > (revPct !== null && revPct > origPct ? revPct : origPct) && (
            <div
              className="absolute top-0 bottom-0 bg-red-600/70"
              style={{
                left: `${revPct !== null && revPct > origPct ? revPct : origPct}%`,
                width: `${actualPct - (revPct !== null && revPct > origPct ? revPct : origPct)}%`,
              }}
            />
          )}
        </div>

        {/* Date pins */}
        {anchorDates.map((pin) => {
          const left = pct(pin.date);
          return (
            <div
              key={pin.key}
              title={`${pin.label}: ${formatShortDate(pin.date)}`}
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full border-2 border-white shadow-xs"
              style={{ left: `${left}%`, backgroundColor: pin.color }}
            />
          );
        })}
      </div>

      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 tabular-nums">
        <span>{formatCompactDate(minDate)}</span>
        {integrity.originalPromisedDate &&
          integrity.originalPromisedDate !== minDate &&
          integrity.originalPromisedDate !== maxDate && (
            <span className="text-[#2563EB] font-semibold">
              Orig {formatCompactDate(integrity.originalPromisedDate)}
            </span>
          )}
        <span>{formatCompactDate(maxDate)}</span>
      </div>
    </div>
  );
}

export function PromiseRevisionTimeline({
  integrity,
  compact = false,
}: PromiseRevisionTimelineProps) {
  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      {!compact && <ScheduleSpanBar integrity={integrity} />}

      {integrity.dataQualityWarnings.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded px-3.5 py-2.5 space-y-1">
          <p className="text-[11px] font-semibold text-amber-800 inline-flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Date audit notice ({integrity.dataQualityWarnings.length})
          </p>
          <ul className="space-y-0.5 text-[11px] text-amber-800/90 leading-relaxed pl-5 list-disc">
            {integrity.dataQualityWarnings.map((w, idx) => (
              <li key={`${w.code}-${idx}`}>{w.message}</li>
            ))}
          </ul>
        </div>
      )}

      <ol className="relative space-y-0" aria-label={`Promise revision timeline for ${integrity.poNumber}`}>
        {integrity.timelineNodes.map((node, idx) => {
          const isLast = idx === integrity.timelineNodes.length - 1;
          return (
            <li key={node.id} className="relative flex items-start gap-3 pb-3.5 last:pb-0">
              {/* Vertical rail */}
              {!isLast && (
                <span
                  aria-hidden="true"
                  className="absolute left-[11px] top-6 bottom-0 w-px bg-slate-200"
                />
              )}

              {/* Icon dot */}
              <span
                className={`relative z-10 mt-0.5 w-6 h-6 rounded-full border flex items-center justify-center shrink-0 ${getToneMarkerClasses(
                  node.tone
                )}`}
              >
                {renderNodeIcon(node.kind)}
              </span>

              {/* Content */}
              <div className="min-w-0 flex-1 text-xs pt-0.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="font-semibold text-slate-900">{node.label}</span>
                    <span className="font-mono text-slate-700 tabular-nums">
                      {formatShortDate(node.date)}
                    </span>
                    {node.deltaLabel && (
                      <span
                        className={`font-mono text-[11px] font-semibold tabular-nums ${getToneDeltaClasses(
                          node.tone
                        )}`}
                      >
                        {node.deltaLabel}
                      </span>
                    )}
                    {node.sequenceValid === false && (
                      <span className="text-[11px] font-medium text-amber-700">
                        · Sequence gap
                      </span>
                    )}
                  </div>
                  {node.recordedAt && (
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                      Logged {formatTimestamp(node.recordedAt)}
                    </span>
                  )}
                </div>

                <p className="text-slate-600 mt-0.5 leading-relaxed">{node.sublabel}</p>

                {node.reason && (
                  <p className="text-slate-700 mt-1 bg-slate-50 border border-slate-200/80 rounded px-2.5 py-1.5 leading-relaxed">
                    <span className="font-medium text-slate-500">Reason:</span> {node.reason}
                    {node.recordedBy && (
                      <span className="text-slate-500"> · Recorded by {node.recordedBy}</span>
                    )}
                  </p>
                )}

                {!node.reason && node.recordedBy && (
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Recorded by {node.recordedBy}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
