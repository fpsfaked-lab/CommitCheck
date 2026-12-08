import { Info } from 'lucide-react';
import {
  OLIST_PROVENANCE_DISCLOSURE,
  formatDatasetDateRange,
} from '../../engine/dataSourceState';

interface OlistProvenanceNoticeProps {
  /** Whether the currently displayed workspace matches Olist filenames/date window/tags */
  matchedActiveDataset?: boolean;
  sourceLabel?: string;
  fileName?: string | null;
  dateRangeStart?: string | null;
  dateRangeEnd?: string | null;
  compact?: boolean;
}

/**
 * Visible dataset provenance and methodology disclosure for Olist Brazilian E-Commerce Dataset
 * operational proxy imports. Intentionally omits `no-print` so printed reports retain provenance.
 */
export function OlistProvenanceNotice({
  matchedActiveDataset = false,
  sourceLabel,
  fileName,
  dateRangeStart,
  dateRangeEnd,
  compact = false,
}: OlistProvenanceNoticeProps) {
  const formattedRange = formatDatasetDateRange(dateRangeStart, dateRangeEnd);
  const hasRange = formattedRange !== 'Unavailable';

  return (
    <aside
      aria-label="Dataset provenance and methodology disclosure"
      className={`bg-slate-50 border border-slate-200 border-l-[3px] border-l-[#0B1728] rounded-sm ${
        compact ? 'px-4 py-3' : 'px-5 py-3.5'
      }`}
    >
      <div className="flex items-start gap-2.5 text-xs leading-relaxed">
        <Info className="w-4 h-4 text-[#0B1728] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#0B1728]">
              Provenance &amp; methodology disclosure
            </span>
            {matchedActiveDataset && (
              <>
                <span className="text-slate-300 select-none" aria-hidden="true">
                  ·
                </span>
                <span className="text-[11px] font-medium text-slate-700">
                  Applies to active imported dataset
                </span>
              </>
            )}
          </div>
          <p className="text-slate-700">{OLIST_PROVENANCE_DISCLOSURE}</p>
          {(sourceLabel || fileName || hasRange) && (
            <p className="text-[11px] text-slate-500 font-mono tabular-nums pt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
              {sourceLabel && <span>Source: {sourceLabel}</span>}
              {fileName && <span>Latest file: {fileName}</span>}
              <span>Date range: {formattedRange}</span>
            </p>
          )}
        </div>
      </div>
    </aside>
  );
}
