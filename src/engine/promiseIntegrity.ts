import {
  DEFAULT_PROMISE_INTEGRITY_CONFIG,
  type Commitment,
  type ComputedCommitmentPromiseIntegrity,
  type ComputedSupplierPromiseIntegrity,
  type ConfidenceLevel,
  type DateRevision,
  type OriginalPromiseSource,
  type PortfolioPromiseIntegritySummary,
  type PromiseDataWarning,
  type PromiseDeliveryTiming,
  type PromiseIntegrityConfig,
  type PromiseIntegrityScoreBreakdown,
  type PromiseIntegrityTier,
  type PromiseRevisionStep,
  type PromiseSlippageBasis,
  type PromiseTimelineNode,
  type Supplier,
} from '../types/domain';
import {
  diffCalendarDays,
  formatShortDate,
  formatSignedDays,
  getTodayISO,
  isValidISODate,
} from '../utils/date';

/**
 * CALENDAR-DAY CONVENTION (Promise Integrity Engine)
 * --------------------------------------------------
 * All date arithmetic uses midnight-UTC whole calendar days via `diffCalendarDays(startISO, endISO)`:
 *   delta = Math.round((Date.UTC(end) - Date.UTC(start)) / 86_400_000)
 *
 * Sign convention:
 *   +Nd  -> end is N calendar days AFTER start  (extension, slippage, or late delivery)
 *    0d  -> same calendar day                   (exact adherence)
 *   -Nd  -> end is N calendar days BEFORE start (pull-in revision or early delivery)
 *
 * Midnight UTC prevents local timezone and daylight-saving-time off-by-one discrepancies.
 * All functions in this module are pure, deterministic, and independent of React or AI APIs.
 */

const RECENT_REVISION_WINDOW_DAYS = 60;

function roundTo(value: number, decimals = 1): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isValidTimestamp(value: string | undefined | null): value is string {
  if (!value || typeof value !== 'string') return false;
  return !Number.isNaN(new Date(value).getTime());
}

function sortRevisionsChronologically(revisions: DateRevision[]): DateRevision[] {
  return revisions
    .map((rev, index) => ({
      rev,
      index,
      ts: isValidTimestamp(rev.recordedAt) ? new Date(rev.recordedAt).getTime() : Number.POSITIVE_INFINITY,
    }))
    .sort((a, b) => {
      if (a.ts !== b.ts) return a.ts - b.ts;
      return a.index - b.index;
    })
    .map((entry) => entry.rev);
}

/**
 * Safely resolves the immutable original promised date for any commitment,
 * including legacy records lacking explicit `originalPromisedDate`.
 *
 * Precedence:
 *  1. `commitment.originalPromisedDate` if valid YYYY-MM-DD
 *  2. Earliest chronological revision `previousDate` ONLY when strictly earlier than
 *     `commitment.promisedDate` (protects legacy records where `promisedDate` was overwritten)
 *  3. `commitment.promisedDate` if valid YYYY-MM-DD
 *  4. Earliest valid revision `previousDate` if `promisedDate` is missing/invalid
 *  5. `commitment.revisedDate` if valid YYYY-MM-DD (last-resort historical anchor)
 *  6. `null` when no valid date exists
 *
 * Never invents revisions or alters the caller's object.
 */
export function resolveOriginalPromise(commitment: Commitment): {
  originalPromisedDate: string | null;
  source: OriginalPromiseSource;
  originalPromiseCreatedAt: string | null;
  inferredFromRevision: boolean;
} {
  const orderedRevs = sortRevisionsChronologically(
    Array.isArray(commitment.revisions) ? commitment.revisions : []
  );
  const firstValidRevPrev =
    orderedRevs.find((r) => isValidISODate(r.previousDate))?.previousDate ?? null;

  const createdAt = isValidTimestamp(commitment.originalPromiseCreatedAt)
    ? commitment.originalPromiseCreatedAt
    : isValidTimestamp(commitment.createdAt)
      ? commitment.createdAt
      : isValidISODate(commitment.orderDate)
        ? `${commitment.orderDate}T00:00:00.000Z`
        : null;

  if (isValidISODate(commitment.originalPromisedDate)) {
    return {
      originalPromisedDate: commitment.originalPromisedDate,
      source: 'explicit',
      originalPromiseCreatedAt: createdAt,
      inferredFromRevision: false,
    };
  }

  if (isValidISODate(commitment.promisedDate)) {
    if (
      firstValidRevPrev &&
      diffCalendarDays(firstValidRevPrev, commitment.promisedDate) > 0
    ) {
      return {
        originalPromisedDate: firstValidRevPrev,
        source: 'earliest_revision',
        originalPromiseCreatedAt: createdAt,
        inferredFromRevision: true,
      };
    }
    return {
      originalPromisedDate: commitment.promisedDate,
      source: 'promised_date',
      originalPromiseCreatedAt: createdAt,
      inferredFromRevision: false,
    };
  }

  if (firstValidRevPrev) {
    return {
      originalPromisedDate: firstValidRevPrev,
      source: 'earliest_revision',
      originalPromiseCreatedAt: createdAt,
      inferredFromRevision: true,
    };
  }

  if (isValidISODate(commitment.revisedDate)) {
    return {
      originalPromisedDate: commitment.revisedDate,
      source: 'revised_date',
      originalPromiseCreatedAt: createdAt,
      inferredFromRevision: false,
    };
  }

  return {
    originalPromisedDate: null,
    source: 'missing',
    originalPromiseCreatedAt: createdAt,
    inferredFromRevision: false,
  };
}

/**
 * Computes complete deterministic Promise Integrity metrics and an ordered visual
 * revision timeline for a single purchase commitment.
 */
export function computeCommitmentPromiseIntegrity(
  commitment: Commitment,
  config: PromiseIntegrityConfig = DEFAULT_PROMISE_INTEGRITY_CONFIG,
  todayISO: string = getTodayISO()
): ComputedCommitmentPromiseIntegrity {
  const warnings: PromiseDataWarning[] = [];
  const orderDate = isValidISODate(commitment.orderDate) ? commitment.orderDate : null;
  if (!orderDate) {
    warnings.push({
      code: 'invalid_order_date',
      message: 'Order date is missing or not a valid YYYY-MM-DD calendar date.',
    });
  }

  const resolved = resolveOriginalPromise(commitment);
  const { originalPromisedDate, originalPromiseCreatedAt } = resolved;

  if (!originalPromisedDate) {
    warnings.push({
      code: 'missing_original_date',
      message: 'Original promised delivery date is missing or invalid; slippage cannot be computed.',
    });
  } else {
    if (resolved.inferredFromRevision) {
      warnings.push({
        code: 'legacy_original_inferred',
        message: `Original promised date (${originalPromisedDate}) was safely initialized from the earliest revision's previous date because promisedDate appeared later.`,
      });
    }
    if (orderDate && diffCalendarDays(orderDate, originalPromisedDate) < 0) {
      warnings.push({
        code: 'date_before_order',
        message: `Original promised date (${originalPromisedDate}) precedes order date (${orderDate}).`,
      });
    }
  }

  const rawRevisions = Array.isArray(commitment.revisions) ? commitment.revisions : [];
  const sortedRevs = sortRevisionsChronologically(rawRevisions);

  let expectedPrev: string | null = originalPromisedDate;
  let validRevisionCount = 0;
  let extensionRevisionCount = 0;
  let pullInRevisionCount = 0;
  let totalDaysExtended = 0;
  let largestSingleExtension: number | null = null;
  let lastValidRevisionNewDate: string | null = null;

  const revisionSteps: PromiseRevisionStep[] = sortedRevs.map((rev, idx) => {
    const prevValid = isValidISODate(rev.previousDate);
    const newValid = isValidISODate(rev.newDate);
    const hasValidDates = prevValid && newValid;

    if (!hasValidDates) {
      warnings.push({
        code: 'invalid_revision_date',
        message: `Revision #${idx + 1} contains a missing or malformed date and is excluded from day arithmetic.`,
      });
    }

    const deltaDays = hasValidDates ? diffCalendarDays(rev.previousDate, rev.newDate) : null;
    const isExtension = deltaDays !== null && deltaDays > 0;
    const isPullIn = deltaDays !== null && deltaDays < 0;
    const cumulativeSlipVsOriginalDays =
      originalPromisedDate && newValid
        ? diffCalendarDays(originalPromisedDate, rev.newDate)
        : null;

    const sequenceValid =
      !hasValidDates || expectedPrev === null ? hasValidDates : rev.previousDate === expectedPrev;

    if (hasValidDates && !sequenceValid) {
      warnings.push({
        code: 'revision_chain_gap',
        message: `Revision #${idx + 1} starts from ${rev.previousDate} instead of the prior committed date ${expectedPrev}.`,
      });
    }

    if (newValid && orderDate && diffCalendarDays(orderDate, rev.newDate) < 0) {
      warnings.push({
        code: 'date_before_order',
        message: `Revision #${idx + 1} new date (${rev.newDate}) precedes order date (${orderDate}).`,
      });
    }

    if (deltaDays !== null) {
      validRevisionCount += 1;
      if (deltaDays > 0) {
        extensionRevisionCount += 1;
        totalDaysExtended += deltaDays;
        largestSingleExtension =
          largestSingleExtension === null
            ? deltaDays
            : Math.max(largestSingleExtension, deltaDays);
      } else {
        if (deltaDays < 0) pullInRevisionCount += 1;
        if (largestSingleExtension === null) {
          largestSingleExtension = 0;
        }
      }
    }

    if (newValid) {
      expectedPrev = rev.newDate;
      lastValidRevisionNewDate = rev.newDate;
    }

    return {
      id: rev.id,
      sequenceNumber: idx + 1,
      previousDate: rev.previousDate,
      newDate: rev.newDate,
      reason: rev.reason ?? '',
      recordedAt: rev.recordedAt,
      recordedBy: rev.recordedBy,
      deltaDays,
      isExtension,
      isPullIn,
      cumulativeSlipVsOriginalDays,
      sequenceValid,
      hasValidDates,
    };
  });

  const explicitRevisedDate = isValidISODate(commitment.revisedDate)
    ? commitment.revisedDate
    : null;

  const finalRevisedDate =
    lastValidRevisionNewDate ??
    (explicitRevisedDate && explicitRevisedDate !== originalPromisedDate
      ? explicitRevisedDate
      : null);

  const hasUnloggedRevision = Boolean(
    explicitRevisedDate &&
      originalPromisedDate &&
      explicitRevisedDate !== originalPromisedDate &&
      rawRevisions.length === 0
  );

  if (hasUnloggedRevision) {
    warnings.push({
      code: 'unlogged_revision_date',
      message: `Revised date (${explicitRevisedDate}) differs from original promise (${originalPromisedDate}) with no recorded revision entry (legacy record; no synthetic revision was fabricated).`,
    });
  }

  const totalRevisions = rawRevisions.length;
  const wasRevised = totalRevisions > 0 || finalRevisedDate !== null;
  const currentCommittedDate = finalRevisedDate ?? originalPromisedDate;

  const netRevisionShiftDays =
    originalPromisedDate && finalRevisedDate
      ? diffCalendarDays(originalPromisedDate, finalRevisedDate)
      : 0;

  const averageExtensionPerRevision =
    validRevisionCount > 0 ? roundTo(totalDaysExtended / validRevisionCount, 1) : null;

  const actualDeliveryDate = isValidISODate(commitment.actualDeliveryDate)
    ? commitment.actualDeliveryDate
    : null;

  if (actualDeliveryDate && orderDate && diffCalendarDays(orderDate, actualDeliveryDate) < 0) {
    warnings.push({
      code: 'actual_before_order',
      message: `Actual delivery date (${actualDeliveryDate}) precedes order date (${orderDate}).`,
    });
  }

  const ordered = Math.max(0, commitment.orderedQuantity);
  const delivered = Math.max(0, commitment.deliveredQuantity);
  const isClosedShort = Boolean(commitment.closedShort);
  const isEvaluated =
    actualDeliveryDate !== null &&
    ((ordered > 0 && delivered >= ordered) || isClosedShort);
  const isActive = !isEvaluated;
  const isPartial =
    Boolean(commitment.hadPartialDelivery) ||
    isClosedShort ||
    (delivered > 0 && ordered > 0 && delivered < ordered);

  if (!actualDeliveryDate && ((ordered > 0 && delivered >= ordered) || isClosedShort)) {
    warnings.push({
      code: 'missing_actual_date_for_delivery',
      message:
        'Full quantity delivered or closed short, but actual delivery date is missing; excluded from adherence rates.',
    });
  }

  const validToday = isValidISODate(todayISO) ? todayISO : getTodayISO();

  const isOverdueVsOriginal =
    isActive &&
    originalPromisedDate !== null &&
    diffCalendarDays(originalPromisedDate, validToday) > 0;
  const isOverdueVsCurrent =
    isActive &&
    currentCommittedDate !== null &&
    diffCalendarDays(currentCommittedDate, validToday) > 0;

  const overdueDaysVsOriginal =
    isOverdueVsOriginal && originalPromisedDate
      ? diffCalendarDays(originalPromisedDate, validToday)
      : 0;
  const overdueDaysVsCurrent =
    isOverdueVsCurrent && currentCommittedDate
      ? diffCalendarDays(currentCommittedDate, validToday)
      : 0;

  const actualVarianceVsOriginal =
    actualDeliveryDate && originalPromisedDate
      ? diffCalendarDays(originalPromisedDate, actualDeliveryDate)
      : null;

  const finalRevisedPromiseVariance =
    actualDeliveryDate && finalRevisedDate
      ? diffCalendarDays(finalRevisedDate, actualDeliveryDate)
      : null;

  const liveVarianceVsRevised =
    isActive &&
    finalRevisedDate !== null &&
    diffCalendarDays(finalRevisedDate, validToday) > 0
      ? diffCalendarDays(finalRevisedDate, validToday)
      : null;

  let originalPromiseSlippage: number | null = null;
  let slippageBasis: PromiseSlippageBasis = 'missing_date';

  if (!originalPromisedDate) {
    originalPromiseSlippage = null;
    slippageBasis = 'missing_date';
  } else if (actualVarianceVsOriginal !== null) {
    originalPromiseSlippage = actualVarianceVsOriginal;
    slippageBasis = 'actual_delivery';
  } else if (isOverdueVsCurrent) {
    originalPromiseSlippage = diffCalendarDays(originalPromisedDate, validToday);
    slippageBasis = 'open_overdue';
  } else if (finalRevisedDate) {
    originalPromiseSlippage = diffCalendarDays(originalPromisedDate, finalRevisedDate);
    slippageBasis = 'open_revised';
  } else {
    originalPromiseSlippage = null;
    slippageBasis = 'open_on_track';
  }

  const metOriginalPromise =
    isEvaluated && actualVarianceVsOriginal !== null
      ? actualVarianceVsOriginal <= config.graceWindowDays
      : null;

  const metRevisedPromise =
    isEvaluated && finalRevisedPromiseVariance !== null
      ? finalRevisedPromiseVariance <= config.graceWindowDays
      : null;

  const revisedDateMissed = Boolean(
    (isEvaluated &&
      finalRevisedPromiseVariance !== null &&
      finalRevisedPromiseVariance > config.graceWindowDays) ||
      (isActive && liveVarianceVsRevised !== null && liveVarianceVsRevised > 0)
  );

  let deliveryTiming: PromiseDeliveryTiming;
  if (!originalPromisedDate) {
    deliveryTiming = 'missing_date';
  } else if (actualVarianceVsOriginal !== null) {
    if (actualVarianceVsOriginal < 0) deliveryTiming = 'early';
    else if (actualVarianceVsOriginal === 0) deliveryTiming = 'same_day';
    else if (actualVarianceVsOriginal <= config.graceWindowDays)
      deliveryTiming = 'late_within_grace';
    else deliveryTiming = 'late';
  } else if (isOverdueVsCurrent) {
    deliveryTiming = 'overdue';
  } else if (wasRevised) {
    deliveryTiming = 'open_revised';
  } else {
    deliveryTiming = 'open_on_track';
  }

  const timelineNodes = buildTimelineNodes({
    commitment,
    orderDate,
    originalPromisedDate,
    originalPromiseCreatedAt,
    finalRevisedDate,
    hasUnloggedRevision,
    revisionSteps,
    actualDeliveryDate,
    actualVarianceVsOriginal,
    finalRevisedPromiseVariance,
    isEvaluated,
    isOverdueVsCurrent,
    overdueDaysVsCurrent,
    currentCommittedDate,
    validToday,
    graceWindowDays: config.graceWindowDays,
  });

  return {
    commitmentId: commitment.id,
    supplierId: commitment.supplierId,
    poNumber: commitment.poNumber,
    itemDescription: commitment.itemDescription,
    orderDate,
    originalPromisedDate,
    originalPromiseSource: resolved.source,
    originalPromiseCreatedAt,
    finalRevisedDate,
    currentCommittedDate,
    actualDeliveryDate,
    revisionSteps,
    totalRevisions,
    validRevisionCount,
    extensionRevisionCount,
    pullInRevisionCount,
    wasRevised,
    hasUnloggedRevision,
    totalDaysExtended,
    netRevisionShiftDays,
    averageExtensionPerRevision,
    largestSingleExtension,
    originalPromiseSlippage,
    slippageBasis,
    actualVarianceVsOriginal,
    finalRevisedPromiseVariance,
    liveVarianceVsRevised,
    isEvaluated,
    isActive,
    isPartial,
    isClosedShort,
    isOverdueVsOriginal,
    isOverdueVsCurrent,
    overdueDaysVsOriginal,
    overdueDaysVsCurrent,
    metOriginalPromise,
    metRevisedPromise,
    revisedDateMissed,
    deliveryTiming,
    dataQualityWarnings: warnings,
    timelineNodes,
  };
}

interface TimelineBuildArgs {
  commitment: Commitment;
  orderDate: string | null;
  originalPromisedDate: string | null;
  originalPromiseCreatedAt: string | null;
  finalRevisedDate: string | null;
  hasUnloggedRevision: boolean;
  revisionSteps: PromiseRevisionStep[];
  actualDeliveryDate: string | null;
  actualVarianceVsOriginal: number | null;
  finalRevisedPromiseVariance: number | null;
  isEvaluated: boolean;
  isOverdueVsCurrent: boolean;
  overdueDaysVsCurrent: number;
  currentCommittedDate: string | null;
  validToday: string;
  graceWindowDays: number;
}

function buildTimelineNodes(args: TimelineBuildArgs): PromiseTimelineNode[] {
  const nodes: PromiseTimelineNode[] = [];

  if (args.orderDate) {
    nodes.push({
      id: `${args.commitment.id}-order`,
      kind: 'order',
      date: args.orderDate,
      label: 'Order issued',
      sublabel: `${args.commitment.orderedQuantity.toLocaleString()} ${args.commitment.unit} ordered`,
      tone: 'neutral',
      recordedAt: args.commitment.createdAt,
    });
  }

  nodes.push({
    id: `${args.commitment.id}-orig`,
    kind: 'original_promise',
    date: args.originalPromisedDate,
    label: 'Original promise (locked)',
    sublabel: args.originalPromisedDate
      ? args.orderDate
        ? `Committed lead ${diffCalendarDays(args.orderDate, args.originalPromisedDate)}d`
        : 'Baseline commitment date'
      : 'Original promised date missing',
    deltaLabel: 'Baseline',
    tone: args.originalPromisedDate ? 'primary' : 'warning',
    recordedAt: args.originalPromiseCreatedAt,
  });

  for (const step of args.revisionSteps) {
    const tone: PromiseTimelineNode['tone'] = !step.hasValidDates
      ? 'warning'
      : step.isExtension
        ? (step.deltaDays ?? 0) >= 7
          ? 'danger'
          : 'warning'
        : step.isPullIn
          ? 'positive'
          : 'neutral';

    nodes.push({
      id: `${args.commitment.id}-rev-${step.id}`,
      kind: 'revision',
      date: isValidISODate(step.newDate) ? step.newDate : null,
      label: `Revision #${step.sequenceNumber}`,
      sublabel: step.hasValidDates
        ? `${formatShortDate(step.previousDate)} → ${formatShortDate(step.newDate)}${
            step.cumulativeSlipVsOriginalDays !== null
              ? ` (${formatSignedDays(step.cumulativeSlipVsOriginalDays)} vs orig)`
              : ''
          }`
        : 'Invalid date sequence in revision log',
      deltaLabel: step.deltaDays !== null ? formatSignedDays(step.deltaDays) : 'Invalid',
      tone,
      recordedAt: step.recordedAt,
      recordedBy: step.recordedBy,
      reason: step.reason || 'No revision reason recorded',
      sequenceValid: step.sequenceValid,
    });
  }

  if (args.hasUnloggedRevision && args.finalRevisedDate) {
    const net =
      args.originalPromisedDate
        ? diffCalendarDays(args.originalPromisedDate, args.finalRevisedDate)
        : null;
    nodes.push({
      id: `${args.commitment.id}-legacy-rev`,
      kind: 'revision',
      date: args.finalRevisedDate,
      label: 'Legacy revised date',
      sublabel: 'Present on imported record without individual revision log entry',
      deltaLabel: net !== null ? formatSignedDays(net) : undefined,
      tone: (net ?? 0) > 0 ? 'warning' : 'neutral',
    });
  }

  // Intermediate partial receipts (exclude the final receipt on the actualDeliveryDate if evaluated)
  const receipts = Array.isArray(args.commitment.receipts) ? args.commitment.receipts : [];
  for (let i = 0; i < receipts.length; i += 1) {
    const rcpt = receipts[i];
    if (!isValidISODate(rcpt.receivedDate)) continue;
    const isFinalReceipt =
      args.isEvaluated &&
      rcpt.receivedDate === args.actualDeliveryDate &&
      i === receipts.length - 1;
    if (isFinalReceipt) continue;

    nodes.push({
      id: `${args.commitment.id}-rcpt-${rcpt.id}`,
      kind: 'partial_receipt',
      date: rcpt.receivedDate,
      label: 'Partial receipt',
      sublabel: `${rcpt.quantity.toLocaleString()} ${args.commitment.unit} received${
        rcpt.evidenceRef ? ` · ${rcpt.evidenceRef}` : ''
      }`,
      tone: 'primary',
      recordedAt: rcpt.recordedAt,
      reason: rcpt.notes || undefined,
    });
  }

  if (args.actualDeliveryDate) {
    const origVar = args.actualVarianceVsOriginal;
    const revVar = args.finalRevisedPromiseVariance;
    const metOrig = origVar !== null && origVar <= args.graceWindowDays;
    const metRev = revVar !== null && revVar <= args.graceWindowDays;

    const parts: string[] = [];
    if (origVar !== null) {
      parts.push(
        origVar === 0
          ? 'Exact match vs original promise'
          : origVar < 0
            ? `${Math.abs(origVar)}d early vs original`
            : `${formatSignedDays(origVar)} vs original`
      );
    }
    if (revVar !== null) {
      parts.push(
        revVar === 0
          ? 'Met final revised date'
          : revVar < 0
            ? `${Math.abs(revVar)}d early vs revised`
            : `Missed revised by ${formatSignedDays(revVar)}`
      );
    }
    if (args.commitment.closedShort) {
      parts.push(
        `Closed short (${args.commitment.deliveredQuantity.toLocaleString()}/${args.commitment.orderedQuantity.toLocaleString()} ${args.commitment.unit})`
      );
    }

    const tone: PromiseTimelineNode['tone'] =
      origVar === null
        ? 'neutral'
        : metOrig
          ? 'positive'
          : revVar !== null && metRev
            ? 'warning'
            : origVar >= 7
              ? 'danger'
              : 'warning';

    nodes.push({
      id: `${args.commitment.id}-actual`,
      kind: 'actual_delivery',
      date: args.actualDeliveryDate,
      label: args.commitment.closedShort ? 'Delivered (closed short)' : 'Actual delivery',
      sublabel: parts.join(' · ') || 'Delivery completed',
      deltaLabel: origVar !== null ? formatSignedDays(origVar) : undefined,
      tone,
    });
  } else if (args.isOverdueVsCurrent) {
    const origOverdue = args.originalPromisedDate
      ? diffCalendarDays(args.originalPromisedDate, args.validToday)
      : null;
    nodes.push({
      id: `${args.commitment.id}-open-overdue`,
      kind: 'open_status',
      date: args.validToday,
      label: 'Currently overdue (open)',
      sublabel:
        args.finalRevisedDate && origOverdue !== null
          ? `+${args.overdueDaysVsCurrent}d past revised date · +${origOverdue}d past original promise`
          : `+${args.overdueDaysVsCurrent}d past committed date with delivery still pending`,
      deltaLabel: `+${args.overdueDaysVsCurrent}d`,
      tone: 'danger',
    });
  } else if (args.currentCommittedDate) {
    const daysRemaining = diffCalendarDays(args.validToday, args.currentCommittedDate);
    nodes.push({
      id: `${args.commitment.id}-open`,
      kind: 'open_status',
      date: args.currentCommittedDate,
      label: daysRemaining === 0 ? 'Due today (open)' : `Open — due in ${daysRemaining}d`,
      sublabel: args.finalRevisedDate
        ? 'Monitoring against latest revised promise; original remains locked'
        : 'Awaiting delivery against original promise',
      deltaLabel: daysRemaining === 0 ? 'Today' : `${daysRemaining}d left`,
      tone: args.finalRevisedDate ? 'warning' : 'neutral',
    });
  }

  return nodes;
}

function getIntegrityConfidence(
  evaluatedCount: number,
  minSampleSize: number
): { confidence: ConfidenceLevel; rationale: string } {
  if (evaluatedCount < minSampleSize) {
    const needed = Math.max(1, minSampleSize - evaluatedCount);
    return {
      confidence: 'Insufficient',
      rationale: `${evaluatedCount} completed ${
        evaluatedCount === 1 ? 'delivery' : 'deliveries'
      } recorded (${needed} more required to reach the ${minSampleSize}-order minimum threshold).`,
    };
  }
  if (evaluatedCount >= 8) {
    return {
      confidence: 'High',
      rationale: `High confidence backed by ${evaluatedCount} completed deliveries with locked promise baselines.`,
    };
  }
  if (evaluatedCount >= 5) {
    return {
      confidence: 'Moderate',
      rationale: `Moderate confidence across ${evaluatedCount} completed deliveries (8+ raises to High).`,
    };
  }
  return {
    confidence: 'Low',
    rationale: `Low confidence with only ${evaluatedCount} completed deliveries; additional closures will stabilize the score.`,
  };
}

/**
 * Computes the separate Promise Integrity Score (0–100) and detailed promise-keeping metrics
 * for one supplier. Never merges into or alters the Supplier Reliability Score.
 */
export function computeSupplierPromiseIntegrity(
  supplier: Supplier,
  commitmentIntegrities: ComputedCommitmentPromiseIntegrity[],
  config: PromiseIntegrityConfig = DEFAULT_PROMISE_INTEGRITY_CONFIG,
  todayISO: string = getTodayISO()
): ComputedSupplierPromiseIntegrity {
  const validToday = isValidISODate(todayISO) ? todayISO : getTodayISO();
  const mine = commitmentIntegrities
    .filter((c) => c.supplierId === supplier.id)
    .sort((a, b) =>
      (b.originalPromisedDate ?? '').localeCompare(a.originalPromisedDate ?? '')
    );

  const totalCommitments = mine.length;
  const evaluated = mine.filter((c) => c.isEvaluated && c.originalPromisedDate !== null);
  const evaluatedCount = evaluated.length;
  const activeCount = mine.filter((c) => c.isActive).length;

  const revisedCommitments = mine.filter((c) => c.wasRevised);
  const revisedCommitmentCount = revisedCommitments.length;

  const evaluatedRevised = evaluated.filter((c) => c.finalRevisedDate !== null);
  const evaluatedRevisedCount = evaluatedRevised.length;

  const openRevised = mine.filter((c) => c.isActive && c.wasRevised);
  const openRevisedCount = openRevised.length;
  const openOverdueRevisedCount = openRevised.filter(
    (c) => c.liveVarianceVsRevised !== null && c.liveVarianceVsRevised > 0
  ).length;

  const totalRevisions = mine.reduce((sum, c) => sum + c.totalRevisions, 0);
  const validRevisionCount = mine.reduce((sum, c) => sum + c.validRevisionCount, 0);
  const totalDaysExtended = mine.reduce((sum, c) => sum + c.totalDaysExtended, 0);

  let recentRevisionCount = 0;
  let recentRevisedCommitmentCount = 0;
  for (const item of mine) {
    let hadRecent = false;
    for (const step of item.revisionSteps) {
      if (!isValidTimestamp(step.recordedAt)) continue;
      const revDateISO = step.recordedAt.slice(0, 10);
      if (isValidISODate(revDateISO)) {
        const ageDays = diffCalendarDays(revDateISO, validToday);
        if (ageDays >= 0 && ageDays <= RECENT_REVISION_WINDOW_DAYS) {
          recentRevisionCount += 1;
          hadRecent = true;
        }
      }
    }
    if (hadRecent) recentRevisedCommitmentCount += 1;
  }

  let largestSingleExtension: number | null = null;
  for (const c of mine) {
    if (c.largestSingleExtension !== null) {
      largestSingleExtension =
        largestSingleExtension === null
          ? c.largestSingleExtension
          : Math.max(largestSingleExtension, c.largestSingleExtension);
    }
  }

  const averageExtensionPerRevision =
    validRevisionCount > 0 ? roundTo(totalDaysExtended / validRevisionCount, 1) : null;
  const averageExtensionPerCommitment =
    totalCommitments > 0 ? roundTo(totalDaysExtended / totalCommitments, 1) : null;

  const origVariances = evaluated
    .map((c) => c.actualVarianceVsOriginal)
    .filter((v): v is number => v !== null);
  const averageOriginalSlippage =
    origVariances.length > 0
      ? roundTo(origVariances.reduce((s, v) => s + v, 0) / origVariances.length, 1)
      : null;

  const revVariances = evaluatedRevised
    .map((c) => c.finalRevisedPromiseVariance)
    .filter((v): v is number => v !== null);
  const averageRevisedVariance =
    revVariances.length > 0
      ? roundTo(revVariances.reduce((s, v) => s + v, 0) / revVariances.length, 1)
      : null;

  const revisionFrequency =
    totalCommitments > 0
      ? roundTo((revisedCommitmentCount / totalCommitments) * 100, 1)
      : null;
  const evaluatedRevisionFrequency =
    evaluatedCount > 0
      ? roundTo((evaluatedRevisedCount / evaluatedCount) * 100, 1)
      : null;

  const originalPromiseMetCount = evaluated.filter((c) => c.metOriginalPromise === true).length;
  const originalPromiseAdherenceRate =
    evaluatedCount > 0
      ? roundTo((originalPromiseMetCount / evaluatedCount) * 100, 1)
      : null;

  const revisedPromiseMetCount = evaluatedRevised.filter(
    (c) => c.metRevisedPromise === true
  ).length;
  const revisedPromiseAdherenceRate =
    evaluatedRevisedCount > 0
      ? roundTo((revisedPromiseMetCount / evaluatedRevisedCount) * 100, 1)
      : null;

  const revisedDatesMissedCount = mine.filter((c) => c.revisedDateMissed).length;
  const dataQualityWarningCount = mine.filter(
    (c) => c.dataQualityWarnings.length > 0
  ).length;

  const minSample = Math.max(1, config.minSampleSize);
  const hasSufficientData = evaluatedCount >= minSample;
  const recordsNeededForScore = Math.max(0, minSample - evaluatedCount);
  const { confidence, rationale: confidenceRationale } = getIntegrityConfidence(
    evaluatedCount,
    minSample
  );

  let integrityScore: number | null = null;
  let scoreBreakdown: PromiseIntegrityScoreBreakdown | null = null;
  let integrityTier: PromiseIntegrityTier = 'Insufficient Data';

  if (hasSufficientData && originalPromiseAdherenceRate !== null && revisionFrequency !== null) {
    const wSum =
      config.originalAdherenceWeight +
      config.revisionFrequencyWeight +
      config.extensionSeverityWeight +
      config.revisedConsistencyWeight;
    const normOrig = wSum > 0 ? config.originalAdherenceWeight / wSum : 0.35;
    const normFreq = wSum > 0 ? config.revisionFrequencyWeight / wSum : 0.25;
    const normExt = wSum > 0 ? config.extensionSeverityWeight / wSum : 0.2;
    const normCons = wSum > 0 ? config.revisedConsistencyWeight / wSum : 0.2;

    const origComp = roundTo(clamp(originalPromiseAdherenceRate, 0, 100), 1);
    const freqComp = roundTo(clamp(100 - revisionFrequency, 0, 100), 1);

    const extCap = Math.max(1, config.maxAvgExtensionCapDays);
    const avgExt = totalCommitments > 0 ? totalDaysExtended / totalCommitments : 0;
    const extComp = roundTo(clamp(100 * (1 - avgExt / extCap), 0, 100), 1);

    // Consistency of revised commitments includes evaluated revised POs + any open revised POs already overdue
    const testedRevisedCount = evaluatedRevisedCount + openOverdueRevisedCount;
    const consComp =
      testedRevisedCount > 0
        ? roundTo(clamp((revisedPromiseMetCount / testedRevisedCount) * 100, 0, 100), 1)
        : 100;

    const origPts = roundTo(origComp * normOrig, 1);
    const freqPts = roundTo(freqComp * normFreq, 1);
    const extPts = roundTo(extComp * normExt, 1);
    const consPts = roundTo(consComp * normCons, 1);
    const total = roundTo(clamp(origPts + freqPts + extPts + consPts, 0, 100), 1);

    integrityScore = total;
    scoreBreakdown = {
      originalAdherenceComponentScore: origComp,
      originalAdherenceWeightedPoints: origPts,
      revisionFrequencyComponentScore: freqComp,
      revisionFrequencyWeightedPoints: freqPts,
      extensionSeverityComponentScore: extComp,
      extensionSeverityWeightedPoints: extPts,
      revisedConsistencyComponentScore: consComp,
      revisedConsistencyWeightedPoints: consPts,
      revisedConsistencyTestedCount: testedRevisedCount,
      totalScore: total,
    };

    if (total >= config.highIntegrityThreshold) {
      integrityTier = 'High Integrity';
    } else if (total >= config.moderateIntegrityThreshold) {
      integrityTier = 'Moderate Integrity';
    } else {
      integrityTier = 'Low Integrity';
    }
  }

  const explanations = buildSupplierIntegrityExplanations({
    supplierName: supplier.name,
    hasSufficientData,
    evaluatedCount,
    minSample,
    totalCommitments,
    originalPromiseMetCount,
    originalPromiseAdherenceRate,
    revisedCommitmentCount,
    revisionFrequency,
    totalRevisions,
    totalDaysExtended,
    averageExtensionPerRevision,
    largestSingleExtension,
    evaluatedRevisedCount,
    revisedPromiseMetCount,
    revisedPromiseAdherenceRate,
    openOverdueRevisedCount,
    recentRevisionCount,
    averageOriginalSlippage,
    graceWindowDays: config.graceWindowDays,
  });

  return {
    supplierId: supplier.id,
    supplierName: supplier.name,
    supplierCode: supplier.code,
    supplierCategory: supplier.category,
    totalCommitments,
    evaluatedCount,
    activeCount,
    revisedCommitmentCount,
    evaluatedRevisedCount,
    openRevisedCount,
    openOverdueRevisedCount,
    totalRevisions,
    validRevisionCount,
    recentRevisionCount,
    recentRevisedCommitmentCount,
    totalDaysExtended,
    averageExtensionPerRevision,
    averageExtensionPerCommitment,
    largestSingleExtension,
    averageOriginalSlippage,
    averageRevisedVariance,
    revisionFrequency,
    evaluatedRevisionFrequency,
    originalPromiseAdherenceRate,
    originalPromiseMetCount,
    revisedPromiseAdherenceRate,
    revisedPromiseMetCount,
    revisedDatesMissedCount,
    dataQualityWarningCount,
    hasSufficientData,
    recordsNeededForScore,
    confidence,
    confidenceRationale,
    integrityScore,
    scoreBreakdown,
    integrityTier,
    explanations,
    commitments: mine,
  };
}

function buildSupplierIntegrityExplanations(params: {
  supplierName: string;
  hasSufficientData: boolean;
  evaluatedCount: number;
  minSample: number;
  totalCommitments: number;
  originalPromiseMetCount: number;
  originalPromiseAdherenceRate: number | null;
  revisedCommitmentCount: number;
  revisionFrequency: number | null;
  totalRevisions: number;
  totalDaysExtended: number;
  averageExtensionPerRevision: number | null;
  largestSingleExtension: number | null;
  evaluatedRevisedCount: number;
  revisedPromiseMetCount: number;
  revisedPromiseAdherenceRate: number | null;
  openOverdueRevisedCount: number;
  recentRevisionCount: number;
  averageOriginalSlippage: number | null;
  graceWindowDays: number;
}): string[] {
  const lines: string[] = [];

  if (!params.hasSufficientData) {
    lines.push(
      `Only ${params.evaluatedCount} of the minimum ${params.minSample} completed deliveries are on record; Promise Integrity Score is withheld to avoid misleading ratings from sparse evidence.`
    );
    if (params.revisedCommitmentCount > 0) {
      lines.push(
        `Preliminary observation: ${params.revisedCommitmentCount} of ${params.totalCommitments} commitments involved schedule revisions (+${params.totalDaysExtended}d extended).`
      );
    }
    return lines;
  }

  lines.push(
    `Met its original locked promised date on ${params.originalPromiseMetCount} of ${params.evaluatedCount} completed deliveries (${params.originalPromiseAdherenceRate?.toFixed(1)}% within ${params.graceWindowDays}d grace; avg slippage ${formatSignedDays(params.averageOriginalSlippage, 1)}).`
  );

  if (params.revisedCommitmentCount === 0) {
    lines.push(
      `No delivery date revisions recorded across all ${params.totalCommitments} commitments.`
    );
  } else {
    const extDetail =
      params.averageExtensionPerRevision !== null
        ? ` averaging +${params.averageExtensionPerRevision.toFixed(1)}d per revision (largest +${params.largestSingleExtension ?? 0}d)`
        : '';
    lines.push(
      `Revised ${params.revisedCommitmentCount} of ${params.totalCommitments} commitments (${params.revisionFrequency?.toFixed(1)}% revision frequency, ${params.totalRevisions} total revision ${
        params.totalRevisions === 1 ? 'event' : 'events'
      }, +${params.totalDaysExtended}d total extended${extDetail}).`
    );

    if (params.evaluatedRevisedCount > 0 || params.openOverdueRevisedCount > 0) {
      const tested = params.evaluatedRevisedCount + params.openOverdueRevisedCount;
      const pct = roundTo((params.revisedPromiseMetCount / tested) * 100, 1);
      lines.push(
        `Honored revised delivery dates on ${params.revisedPromiseMetCount} of ${tested} tested revised commitments (${pct}%)${
          params.openOverdueRevisedCount > 0
            ? `, including ${params.openOverdueRevisedCount} currently overdue past its revised date`
            : ''
        }.`
      );
    } else {
      lines.push(
        'Revised commitments are still open and within their revised due window; revised-date adherence is not yet tested.'
      );
    }
  }

  if (params.recentRevisionCount >= 2) {
    lines.push(
      `${params.recentRevisionCount} schedule revisions were logged in the trailing ${RECENT_REVISION_WINDOW_DAYS} calendar days.`
    );
  }

  return lines;
}

/**
 * Computes portfolio-wide Promise Integrity metrics across all suppliers and commitments.
 */
export function computePortfolioPromiseIntegrity(
  suppliers: Supplier[],
  commitments: Commitment[],
  config: PromiseIntegrityConfig = DEFAULT_PROMISE_INTEGRITY_CONFIG,
  todayISO: string = getTodayISO()
): PortfolioPromiseIntegritySummary {
  const validToday = isValidISODate(todayISO) ? todayISO : getTodayISO();

  const commitmentIntegrities = commitments.map((c) =>
    computeCommitmentPromiseIntegrity(c, config, validToday)
  );
  const byCommitmentId: Record<string, ComputedCommitmentPromiseIntegrity> = {};
  const bySupplierId = new Map<string, ComputedCommitmentPromiseIntegrity[]>();
  for (const ci of commitmentIntegrities) {
    byCommitmentId[ci.commitmentId] = ci;
    const list = bySupplierId.get(ci.supplierId);
    if (list) {
      list.push(ci);
    } else {
      bySupplierId.set(ci.supplierId, [ci]);
    }
  }

  const bySupplier = suppliers.map((s) =>
    computeSupplierPromiseIntegrity(s, bySupplierId.get(s.id) ?? [], config, validToday)
  );

  const totalCommitments = commitmentIntegrities.length;
  const evaluated = commitmentIntegrities.filter(
    (c) => c.isEvaluated && c.originalPromisedDate !== null
  );
  const evaluatedCount = evaluated.length;
  const revisedCommitmentCount = commitmentIntegrities.filter((c) => c.wasRevised).length;
  const totalRevisions = commitmentIntegrities.reduce((s, c) => s + c.totalRevisions, 0);
  const validRevisionCount = commitmentIntegrities.reduce(
    (s, c) => s + c.validRevisionCount,
    0
  );
  const totalDaysExtended = commitmentIntegrities.reduce(
    (s, c) => s + c.totalDaysExtended,
    0
  );
  const recentRevisionCount = bySupplier.reduce((s, sup) => s + sup.recentRevisionCount, 0);

  let largestSingleExtension: number | null = null;
  for (const c of commitmentIntegrities) {
    if (c.largestSingleExtension !== null) {
      largestSingleExtension =
        largestSingleExtension === null
          ? c.largestSingleExtension
          : Math.max(largestSingleExtension, c.largestSingleExtension);
    }
  }

  const averageExtensionPerRevision =
    validRevisionCount > 0 ? roundTo(totalDaysExtended / validRevisionCount, 1) : null;
  const revisionFrequency =
    totalCommitments > 0
      ? roundTo((revisedCommitmentCount / totalCommitments) * 100, 1)
      : null;

  const originalPromiseMetCount = evaluated.filter((c) => c.metOriginalPromise === true).length;
  const originalPromiseAdherenceRate =
    evaluatedCount > 0
      ? roundTo((originalPromiseMetCount / evaluatedCount) * 100, 1)
      : null;

  const evaluatedRevised = evaluated.filter((c) => c.finalRevisedDate !== null);
  const evaluatedRevisedCount = evaluatedRevised.length;
  const revisedPromiseMetCount = evaluatedRevised.filter(
    (c) => c.metRevisedPromise === true
  ).length;
  const revisedPromiseAdherenceRate =
    evaluatedRevisedCount > 0
      ? roundTo((revisedPromiseMetCount / evaluatedRevisedCount) * 100, 1)
      : null;

  const revisedDatesMissedCount = commitmentIntegrities.filter(
    (c) => c.revisedDateMissed
  ).length;
  const dataQualityWarningCount = commitmentIntegrities.filter(
    (c) => c.dataQualityWarnings.length > 0
  ).length;

  const scored = bySupplier.filter(
    (s) => s.hasSufficientData && s.integrityScore !== null
  );
  const averageIntegrityScore =
    scored.length > 0
      ? roundTo(
          scored.reduce((sum, s) => sum + (s.integrityScore ?? 0), 0) / scored.length,
          1
        )
      : null;

  return {
    totalCommitments,
    evaluatedCount,
    revisedCommitmentCount,
    totalRevisions,
    recentRevisionCount,
    totalDaysExtended,
    averageExtensionPerRevision,
    largestSingleExtension,
    revisionFrequency,
    originalPromiseAdherenceRate,
    originalPromiseMetCount,
    revisedPromiseAdherenceRate,
    revisedPromiseMetCount,
    evaluatedRevisedCount,
    revisedDatesMissedCount,
    scoredSuppliersCount: scored.length,
    insufficientDataSuppliersCount: bySupplier.length - scored.length,
    highIntegrityCount: bySupplier.filter((s) => s.integrityTier === 'High Integrity').length,
    moderateIntegrityCount: bySupplier.filter((s) => s.integrityTier === 'Moderate Integrity')
      .length,
    lowIntegrityCount: bySupplier.filter((s) => s.integrityTier === 'Low Integrity').length,
    averageIntegrityScore,
    dataQualityWarningCount,
    bySupplier,
    byCommitmentId,
  };
}
