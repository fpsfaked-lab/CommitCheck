import { AlertCircle, RefreshCw } from 'lucide-react';
import type { AIInsightResult } from '../../types/domain';
import { formatTimestamp } from '../../utils/date';
import { PriorityLabel } from '../ui/StatusText';

interface AIInsightPanelProps {
  title: string;
  subtitle: string;
  insight: AIInsightResult | undefined;
  currentFingerprint: string;
  loading: boolean;
  error: string | null;
  disabled?: boolean;
  disabledReason?: string;
  onGenerate: () => void;
}

export function AIInsightPanel({
  title,
  subtitle,
  insight,
  currentFingerprint,
  loading,
  error,
  disabled = false,
  disabledReason,
  onGenerate,
}: AIInsightPanelProps) {
  const isStale = Boolean(insight && insight.fingerprint !== currentFingerprint);

  return (
    <section className="bg-white border border-slate-200 rounded-md">
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-slate-900">{title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={onGenerate}
          disabled={loading || disabled}
          title={disabled ? disabledReason : undefined}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed rounded transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          {loading
            ? 'Interpreting metrics...'
            : insight
              ? 'Refresh AI explanation'
              : 'Generate AI explanation'}
        </button>
      </div>

      <div className="px-6 py-5">
        {error && (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2.5 bg-red-50 border border-red-200 rounded px-4 py-3 text-xs text-red-800"
          >
            <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="leading-relaxed">
              <p className="font-semibold">Unable to generate explanation</p>
              <p className="mt-0.5">{error}</p>
            </div>
          </div>
        )}

        {isStale && !loading && (
          <div className="mb-4 bg-amber-50 border border-amber-200 rounded px-4 py-2.5 text-xs text-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>
              Underlying commitment records or scoring weights changed since this explanation
              was generated.
            </span>
            <button
              type="button"
              onClick={onGenerate}
              className="font-semibold text-amber-900 underline hover:no-underline whitespace-nowrap text-left"
            >
              Re-run with latest data
            </button>
          </div>
        )}

        {loading && (
          <div className="space-y-3 animate-pulse" aria-busy="true" aria-label="Loading AI explanation">
            <div className="h-4 bg-slate-100 rounded w-11/12" />
            <div className="h-4 bg-slate-100 rounded w-9/12" />
            <div className="pt-3 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="h-20 bg-slate-100 rounded" />
              <div className="h-20 bg-slate-100 rounded" />
            </div>
          </div>
        )}

        {!loading && !insight && !error && (
          <div className="text-sm text-slate-600 leading-relaxed">
            <p>
              Run Gemini to generate a concise, narrative interpretation of the already-calculated
              statistics above.
            </p>
            <p className="text-xs text-slate-500 mt-1.5">
              Guardrail: AI receives only verified summary metrics and delivery records. It never
              invents missing transactions or alters deterministic reliability scores.
            </p>
          </div>
        )}

        {!loading && insight && (
          <div className="space-y-5">
            <div>
              <p className="text-xs font-semibold text-slate-500 mb-1">Executive summary</p>
              <p className="text-sm text-slate-800 leading-relaxed">
                {insight.executiveSummary}
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4 border-t border-slate-100">
              <div>
                <p className="text-xs font-semibold text-slate-500 mb-2">
                  Evidence-backed findings
                </p>
                <ul className="space-y-2 text-sm text-slate-700 leading-relaxed list-disc pl-4">
                  {insight.keyFindings.map((finding, idx) => (
                    <li key={idx}>{finding}</li>
                  ))}
                </ul>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-500 mb-2">
                  Risk & trend interpretation
                </p>
                <p className="text-sm text-slate-700 leading-relaxed">
                  {insight.riskInterpretation}
                </p>
                {insight.caveats && (
                  <p className="text-xs text-slate-500 mt-3 leading-relaxed">
                    Note: {insight.caveats}
                  </p>
                )}
              </div>
            </div>

            {insight.recommendations.length > 0 && (
              <div className="pt-4 border-t border-slate-100">
                <p className="text-xs font-semibold text-slate-500 mb-2.5">
                  Recommended procurement actions
                </p>
                <div className="divide-y divide-slate-100">
                  {insight.recommendations.map((rec, idx) => (
                    <div
                      key={idx}
                      className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900">{rec.action}</p>
                        <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                          {rec.rationale}
                        </p>
                      </div>
                      <div className="shrink-0">
                        <PriorityLabel priority={rec.priority} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span>Generated {formatTimestamp(insight.generatedAt)}</span>
              <span aria-hidden="true">·</span>
              <span>Interpreted strictly from deterministic records</span>
              <span aria-hidden="true">·</span>
              <span>Scores unaltered</span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
