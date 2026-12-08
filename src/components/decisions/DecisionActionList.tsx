import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import type {
  DecisionActionItem,
  DecisionChangeCondition,
} from '../../types/domain';
import { PriorityLabel, RECOMMENDATION_LABELS } from '../ui/StatusText';

interface DecisionActionListProps {
  actions: DecisionActionItem[];
  conditionsToChange: DecisionChangeCondition[];
  compact?: boolean;
}

export function DecisionActionList({
  actions,
  conditionsToChange,
  compact = false,
}: DecisionActionListProps) {
  return (
    <div
      className={`grid grid-cols-1 ${
        compact ? 'gap-4' : 'lg:grid-cols-12 gap-6'
      }`}
    >
      {/* Recommended Next Actions */}
      <div className={compact ? '' : 'lg:col-span-7'}>
        <h3 className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
          Recommended next actions
        </h3>
        <ol className="divide-y divide-slate-100 mt-2.5">
          {actions.map((item, idx) => (
            <li key={item.id} className="py-2.5 first:pt-0 last:pb-0 flex items-start gap-3">
              <span className="font-mono text-[11px] font-semibold text-slate-400 tabular-nums mt-0.5 shrink-0 w-4">
                {idx + 1}.
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900 leading-snug">
                    {item.action}
                  </p>
                  <PriorityLabel priority={item.priority} />
                </div>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{item.rationale}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>

      {/* Conditions That Could Change This Recommendation */}
      <div
        className={
          compact
            ? 'pt-3 border-t border-slate-100'
            : 'lg:col-span-5 lg:border-l lg:border-slate-100 lg:pl-6'
        }
      >
        <h3 className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
          What could change this recommendation
        </h3>
        <ul className="space-y-2.5 mt-2.5 text-xs">
          {conditionsToChange.map((cond) => {
            const isImprove = cond.direction === 'improve';
            return (
              <li key={cond.id} className="flex items-start gap-2 leading-relaxed">
                {isImprove ? (
                  <ArrowUpRight
                    className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                ) : (
                  <ArrowDownRight
                    className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                )}
                <div className="min-w-0">
                  <p className="font-semibold text-slate-800">
                    {isImprove ? 'Move toward ' : 'Escalate to '}
                    <span className={isImprove ? 'text-emerald-700' : 'text-amber-700'}>
                      {RECOMMENDATION_LABELS[cond.targetCategory]}
                    </span>
                  </p>
                  <p className="text-slate-600 mt-0.5">{cond.condition}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
