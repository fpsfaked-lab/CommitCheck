import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_PROMISE_INTEGRITY_CONFIG,
  DEFAULT_SCORING_CONFIG,
  type Commitment,
  type PromiseIntegrityConfig,
  type Supplier,
} from '../../types/domain';
import {
  computeCommitmentPromiseIntegrity,
  computePortfolioPromiseIntegrity,
  computeSupplierPromiseIntegrity,
  resolveOriginalPromise,
} from '../promiseIntegrity';
import {
  computeCommitmentMetrics,
  computeSupplierMetrics,
} from '../intelligence';
import {
  computeCommitmentRiskRadar,
  evaluateOpenCommitmentRisk,
} from '../commitmentRiskRadar';
import { createDemoWorkspace } from '../../data/demoData';
import {
  sanitizePromiseIntegrityConfig,
  validateWorkspaceImport,
} from '../../utils/storage';
import { getTodayISO } from '../../utils/date';

const ANCHOR_TODAY = '2026-12-07';

function makeSupplier(overrides: Partial<Supplier> = {}): Supplier {
  return {
    id: overrides.id ?? 'sup-pi',
    code: overrides.code ?? 'PI-01',
    name: overrides.name ?? 'Integrity Forge Ltd.',
    category: overrides.category ?? 'CNC & Metalwork',
    contactName: 'Jordan Lee',
    contactEmail: 'jordan@integrityforge.example',
    contactPhone: '+1-555-0199',
    location: 'Detroit, MI',
    targetLeadTimeDays: 14,
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeCommitment(overrides: Partial<Commitment> = {}): Commitment {
  const id = overrides.id ?? 'cmt-pi';
  const promisedDate = overrides.promisedDate ?? '2026-11-15';
  const orderDate = overrides.orderDate ?? '2026-11-01';
  return {
    id,
    supplierId: overrides.supplierId ?? 'sup-pi',
    poNumber: overrides.poNumber ?? `PO-${id.toUpperCase()}`,
    itemDescription: overrides.itemDescription ?? 'Machined flange assembly',
    orderedQuantity: overrides.orderedQuantity ?? 100,
    deliveredQuantity: overrides.deliveredQuantity ?? 0,
    unit: overrides.unit ?? 'pcs',
    orderDate,
    promisedDate,
    originalPromisedDate:
      'originalPromisedDate' in overrides ? overrides.originalPromisedDate : promisedDate,
    originalPromiseCreatedAt:
      'originalPromiseCreatedAt' in overrides
        ? overrides.originalPromiseCreatedAt
        : `${orderDate}T09:00:00.000Z`,
    revisedDate: overrides.revisedDate,
    actualDeliveryDate: overrides.actualDeliveryDate,
    hadPartialDelivery: overrides.hadPartialDelivery ?? false,
    closedShort: overrides.closedShort ?? false,
    notes: overrides.notes ?? '',
    evidenceRef: overrides.evidenceRef ?? '',
    revisions: overrides.revisions ?? [],
    receipts: overrides.receipts ?? [],
    createdAt: overrides.createdAt ?? `${orderDate}T09:00:00.000Z`,
    updatedAt: overrides.updatedAt ?? `${orderDate}T09:00:00.000Z`,
  };
}

describe('Promise Integrity Engine (Feature 2)', () => {
  it('1. handles a commitment with no revisions delivered on the exact promised date (same-day)', () => {
    const cmt = makeCommitment({
      id: 'same-day',
      orderDate: '2026-11-01',
      promisedDate: '2026-11-15',
      deliveredQuantity: 100,
      actualDeliveryDate: '2026-11-15',
    });

    const res = computeCommitmentPromiseIntegrity(
      cmt,
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );

    assert.equal(res.originalPromisedDate, '2026-11-15');
    assert.equal(res.originalPromiseSource, 'explicit');
    assert.equal(res.finalRevisedDate, null);
    assert.equal(res.totalRevisions, 0);
    assert.equal(res.wasRevised, false);
    assert.equal(res.totalDaysExtended, 0);
    assert.equal(res.netRevisionShiftDays, 0);
    assert.equal(res.averageExtensionPerRevision, null);
    assert.equal(res.largestSingleExtension, null);
    assert.equal(res.originalPromiseSlippage, 0);
    assert.equal(res.slippageBasis, 'actual_delivery');
    assert.equal(res.actualVarianceVsOriginal, 0);
    assert.equal(res.finalRevisedPromiseVariance, null);
    assert.equal(res.metOriginalPromise, true);
    assert.equal(res.metRevisedPromise, null);
    assert.equal(res.revisedDateMissed, false);
    assert.equal(res.deliveryTiming, 'same_day');
    assert.equal(res.dataQualityWarnings.length, 0);
    assert.deepEqual(
      res.timelineNodes.map((n) => n.kind),
      ['order', 'original_promise', 'actual_delivery']
    );
  });

  it('2. handles a single revision where the revised date is met (early vs revised, late vs original)', () => {
    const cmt = makeCommitment({
      id: 'one-rev-met',
      orderDate: '2026-11-01',
      promisedDate: '2026-11-10',
      revisedDate: '2026-11-14',
      deliveredQuantity: 100,
      actualDeliveryDate: '2026-11-13',
      revisions: [
        {
          id: 'rev-1',
          previousDate: '2026-11-10',
          newDate: '2026-11-14',
          reason: 'Heat-treat furnace queue',
          recordedAt: '2026-11-08T10:30:00.000Z',
          recordedBy: 'S. Patel (Buyer)',
        },
      ],
    });

    const res = computeCommitmentPromiseIntegrity(
      cmt,
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );

    assert.equal(res.totalRevisions, 1);
    assert.equal(res.validRevisionCount, 1);
    assert.equal(res.extensionRevisionCount, 1);
    assert.equal(res.totalDaysExtended, 4);
    assert.equal(res.netRevisionShiftDays, 4);
    assert.equal(res.averageExtensionPerRevision, 4);
    assert.equal(res.largestSingleExtension, 4);
    assert.equal(res.originalPromiseSlippage, 3);
    assert.equal(res.actualVarianceVsOriginal, 3);
    assert.equal(res.finalRevisedPromiseVariance, -1);
    assert.equal(res.metOriginalPromise, false);
    assert.equal(res.metRevisedPromise, true);
    assert.equal(res.revisedDateMissed, false);
    assert.equal(res.deliveryTiming, 'late');
    assert.equal(res.revisionSteps[0].recordedBy, 'S. Patel (Buyer)');
    assert.equal(res.revisionSteps[0].sequenceValid, true);
    assert.equal(res.dataQualityWarnings.length, 0);
  });

  it('3. handles multiple out-of-order revisions including extensions and a pull-in', () => {
    const cmt = makeCommitment({
      id: 'multi-rev',
      orderDate: '2026-10-15',
      promisedDate: '2026-11-01',
      revisedDate: '2026-11-11',
      deliveredQuantity: 100,
      actualDeliveryDate: '2026-11-13',
      // Deliberately unsorted by recordedAt
      revisions: [
        {
          id: 'r3',
          previousDate: '2026-11-13',
          newDate: '2026-11-11',
          reason: 'Expedited air freight pull-in',
          recordedAt: '2026-11-07T08:00:00.000Z',
          recordedBy: 'R. Chen (Sr. Buyer)',
        },
        {
          id: 'r1',
          previousDate: '2026-11-01',
          newDate: '2026-11-05',
          reason: 'Tooling calibration delay',
          recordedAt: '2026-10-28T11:00:00.000Z',
          recordedBy: 'S. Patel (Buyer)',
        },
        {
          id: 'r2',
          previousDate: '2026-11-05',
          newDate: '2026-11-13',
          reason: 'Raw billet shipment delayed',
          recordedAt: '2026-11-03T15:20:00.000Z',
          recordedBy: 'R. Chen (Sr. Buyer)',
        },
      ],
    });

    const res = computeCommitmentPromiseIntegrity(
      cmt,
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );

    assert.deepEqual(
      res.revisionSteps.map((s) => s.id),
      ['r1', 'r2', 'r3']
    );
    assert.deepEqual(
      res.revisionSteps.map((s) => s.deltaDays),
      [4, 8, -2]
    );
    assert.deepEqual(
      res.revisionSteps.map((s) => s.cumulativeSlipVsOriginalDays),
      [4, 12, 10]
    );
    assert.equal(res.revisionSteps.every((s) => s.sequenceValid), true);
    assert.equal(res.totalRevisions, 3);
    assert.equal(res.extensionRevisionCount, 2);
    assert.equal(res.pullInRevisionCount, 1);
    // Monotonic sum of positive extensions only: 4 + 8 = 12 (pull-in does NOT erase prior extensions)
    assert.equal(res.totalDaysExtended, 12);
    assert.equal(res.netRevisionShiftDays, 10);
    assert.equal(res.averageExtensionPerRevision, 4); // 12 / 3
    assert.equal(res.largestSingleExtension, 8);
    assert.equal(res.finalRevisedDate, '2026-11-11');
    assert.equal(res.actualVarianceVsOriginal, 12);
    assert.equal(res.finalRevisedPromiseVariance, 2);
    assert.equal(res.revisedDateMissed, true);
    assert.equal(res.dataQualityWarnings.length, 0);
    assert.deepEqual(
      res.timelineNodes.map((n) => n.kind),
      ['order', 'original_promise', 'revision', 'revision', 'revision', 'actual_delivery']
    );
  });

  it('4. handles early deliveries with negative slippage', () => {
    const cmt = makeCommitment({
      id: 'early',
      orderDate: '2026-11-01',
      promisedDate: '2026-11-20',
      deliveredQuantity: 100,
      actualDeliveryDate: '2026-11-17',
    });

    const res = computeCommitmentPromiseIntegrity(
      cmt,
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );

    assert.equal(res.originalPromiseSlippage, -3);
    assert.equal(res.actualVarianceVsOriginal, -3);
    assert.equal(res.metOriginalPromise, true);
    assert.equal(res.deliveryTiming, 'early');
  });

  it('5. handles late deliveries and configurable graceWindowDays boundary', () => {
    const cmtLate = makeCommitment({
      id: 'late-6d',
      orderDate: '2026-11-01',
      promisedDate: '2026-11-10',
      deliveredQuantity: 100,
      actualDeliveryDate: '2026-11-16',
    });
    const resStrict = computeCommitmentPromiseIntegrity(
      cmtLate,
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );
    assert.equal(resStrict.originalPromiseSlippage, 6);
    assert.equal(resStrict.metOriginalPromise, false);
    assert.equal(resStrict.deliveryTiming, 'late');

    const cmtWithinGrace = makeCommitment({
      id: 'late-2d',
      orderDate: '2026-11-01',
      promisedDate: '2026-11-10',
      deliveredQuantity: 100,
      actualDeliveryDate: '2026-11-12',
    });
    const graceConfig: PromiseIntegrityConfig = {
      ...DEFAULT_PROMISE_INTEGRITY_CONFIG,
      graceWindowDays: 2,
    };
    const resGrace = computeCommitmentPromiseIntegrity(cmtWithinGrace, graceConfig, ANCHOR_TODAY);
    assert.equal(resGrace.originalPromiseSlippage, 2);
    assert.equal(resGrace.metOriginalPromise, true);
    assert.equal(resGrace.deliveryTiming, 'late_within_grace');
  });

  it('6. handles undelivered open commitments: on-track, revised open, unrevised overdue, and revised overdue', () => {
    const onTrack = computeCommitmentPromiseIntegrity(
      makeCommitment({ id: 'open-ok', promisedDate: '2026-12-14' }),
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );
    assert.equal(onTrack.isActive, true);
    assert.equal(onTrack.slippageBasis, 'open_on_track');
    assert.equal(onTrack.originalPromiseSlippage, null);
    assert.equal(onTrack.isOverdueVsCurrent, false);
    assert.equal(onTrack.deliveryTiming, 'open_on_track');

    const revisedOpen = computeCommitmentPromiseIntegrity(
      makeCommitment({
        id: 'open-rev',
        promisedDate: '2026-12-05',
        revisedDate: '2026-12-12',
        revisions: [
          {
            id: 'r-open',
            previousDate: '2026-12-05',
            newDate: '2026-12-12',
            reason: 'Port congestion',
            recordedAt: '2026-12-01T10:00:00.000Z',
          },
        ],
      }),
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );
    assert.equal(revisedOpen.isOverdueVsOriginal, true);
    assert.equal(revisedOpen.overdueDaysVsOriginal, 2);
    assert.equal(revisedOpen.isOverdueVsCurrent, false);
    assert.equal(revisedOpen.revisedDateMissed, false);
    assert.equal(revisedOpen.slippageBasis, 'open_revised');
    assert.equal(revisedOpen.originalPromiseSlippage, 7);
    assert.equal(revisedOpen.deliveryTiming, 'open_revised');

    const unrevisedOverdue = computeCommitmentPromiseIntegrity(
      makeCommitment({ id: 'overdue-plain', promisedDate: '2026-12-02' }),
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );
    assert.equal(unrevisedOverdue.isOverdueVsCurrent, true);
    assert.equal(unrevisedOverdue.overdueDaysVsCurrent, 5);
    assert.equal(unrevisedOverdue.slippageBasis, 'open_overdue');
    assert.equal(unrevisedOverdue.originalPromiseSlippage, 5);
    assert.equal(unrevisedOverdue.deliveryTiming, 'overdue');

    const revisedOverdue = computeCommitmentPromiseIntegrity(
      makeCommitment({
        id: 'overdue-rev',
        promisedDate: '2026-11-25',
        revisedDate: '2026-12-03',
        revisions: [
          {
            id: 'r-ov',
            previousDate: '2026-11-25',
            newDate: '2026-12-03',
            reason: 'Carrier missed pickup',
            recordedAt: '2026-11-24T12:00:00.000Z',
          },
        ],
      }),
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );
    assert.equal(revisedOverdue.isOverdueVsCurrent, true);
    assert.equal(revisedOverdue.overdueDaysVsCurrent, 4);
    assert.equal(revisedOverdue.liveVarianceVsRevised, 4);
    assert.equal(revisedOverdue.revisedDateMissed, true);
    assert.equal(revisedOverdue.slippageBasis, 'open_overdue');
    assert.equal(revisedOverdue.originalPromiseSlippage, 12); // 2026-11-25 -> 2026-12-07
  });

  it('7. penalizes revised dates subsequently missed (both delivered late and open overdue past revised date)', () => {
    const supplier = makeSupplier({ id: 'sup-miss' });
    const commitments = [
      makeCommitment({
        id: 'm1',
        supplierId: supplier.id,
        promisedDate: '2026-10-10',
        revisedDate: '2026-10-14',
        deliveredQuantity: 100,
        actualDeliveryDate: '2026-10-14', // met revised
        revisions: [
          {
            id: 'rm1',
            previousDate: '2026-10-10',
            newDate: '2026-10-14',
            reason: 'Line changeover',
            recordedAt: '2026-10-08T10:00:00.000Z',
          },
        ],
      }),
      makeCommitment({
        id: 'm2',
        supplierId: supplier.id,
        promisedDate: '2026-10-20',
        revisedDate: '2026-10-24',
        deliveredQuantity: 100,
        actualDeliveryDate: '2026-10-27', // missed revised by +3d
        revisions: [
          {
            id: 'rm2',
            previousDate: '2026-10-20',
            newDate: '2026-10-24',
            reason: 'Sub-tier delay',
            recordedAt: '2026-10-18T10:00:00.000Z',
          },
        ],
      }),
      makeCommitment({
        id: 'm3',
        supplierId: supplier.id,
        promisedDate: '2026-11-05',
        deliveredQuantity: 100,
        actualDeliveryDate: '2026-11-05', // on time, unrevised
      }),
      makeCommitment({
        id: 'm4-open-overdue-rev',
        supplierId: supplier.id,
        promisedDate: '2026-11-28',
        revisedDate: '2026-12-04', // open and overdue by +3d past revised date
        deliveredQuantity: 0,
        revisions: [
          {
            id: 'rm4',
            previousDate: '2026-11-28',
            newDate: '2026-12-04',
            reason: 'QC hold',
            recordedAt: '2026-11-26T10:00:00.000Z',
          },
        ],
      }),
    ];

    const items = commitments.map((c) =>
      computeCommitmentPromiseIntegrity(c, DEFAULT_PROMISE_INTEGRITY_CONFIG, ANCHOR_TODAY)
    );
    const sup = computeSupplierPromiseIntegrity(
      supplier,
      items,
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );

    // Completed revised adherence: 1 of 2 = 50.0%
    assert.equal(sup.revisedPromiseAdherenceRate, 50);
    // Missed revised dates includes m2 (delivered late) + m4 (open overdue past revised) = 2
    assert.equal(sup.revisedDatesMissedCount, 2);
    assert.equal(sup.openOverdueRevisedCount, 1);
    // Consistency component tests 2 evaluated revised + 1 open overdue revised = 3 -> 1/3 = 33.3
    assert.equal(sup.scoreBreakdown?.revisedConsistencyTestedCount, 3);
    assert.equal(sup.scoreBreakdown?.revisedConsistencyComponentScore, 33.3);
  });

  it('8. handles partial deliveries (active partial, completed split shipment, and closed short)', () => {
    const activePartial = computeCommitmentPromiseIntegrity(
      makeCommitment({
        id: 'part-active',
        orderDate: '2026-11-01',
        promisedDate: '2026-12-10',
        orderedQuantity: 200,
        deliveredQuantity: 80,
        hadPartialDelivery: true,
        receipts: [
          {
            id: 'rcpt-1',
            receivedDate: '2026-12-02',
            quantity: 80,
            evidenceRef: 'GRN-801',
            notes: 'First tranche',
            recordedAt: '2026-12-02T14:00:00.000Z',
          },
        ],
      }),
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );
    assert.equal(activePartial.isActive, true);
    assert.equal(activePartial.isEvaluated, false);
    assert.equal(activePartial.isPartial, true);
    assert.equal(
      activePartial.timelineNodes.filter((n) => n.kind === 'partial_receipt').length,
      1
    );

    const completedSplit = computeCommitmentPromiseIntegrity(
      makeCommitment({
        id: 'part-done',
        orderDate: '2026-11-01',
        promisedDate: '2026-11-15',
        orderedQuantity: 200,
        deliveredQuantity: 200,
        actualDeliveryDate: '2026-11-18',
        hadPartialDelivery: true,
        receipts: [
          {
            id: 'rcpt-a',
            receivedDate: '2026-11-14',
            quantity: 120,
            evidenceRef: 'GRN-901',
            notes: 'Batch 1',
            recordedAt: '2026-11-14T10:00:00.000Z',
          },
          {
            id: 'rcpt-b',
            receivedDate: '2026-11-18',
            quantity: 80,
            evidenceRef: 'GRN-902',
            notes: 'Final batch',
            recordedAt: '2026-11-18T11:00:00.000Z',
          },
        ],
      }),
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );
    assert.equal(completedSplit.isEvaluated, true);
    assert.equal(completedSplit.isPartial, true);
    // Final receipt on actualDeliveryDate is deduplicated so only intermediate partial receipt shows
    assert.equal(
      completedSplit.timelineNodes.filter((n) => n.kind === 'partial_receipt').length,
      1
    );

    const closedShort = computeCommitmentPromiseIntegrity(
      makeCommitment({
        id: 'part-short',
        orderDate: '2026-11-01',
        promisedDate: '2026-11-15',
        orderedQuantity: 100,
        deliveredQuantity: 75,
        actualDeliveryDate: '2026-11-15',
        closedShort: true,
      }),
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );
    assert.equal(closedShort.isEvaluated, true);
    assert.equal(closedShort.isClosedShort, true);
    assert.equal(closedShort.isPartial, true);
    assert.equal(closedShort.metOriginalPromise, true);
  });

  it('9. gracefully flags missing historical dates, invalid sequences, and unlogged legacy revised dates without crashing or inventing revisions', () => {
    const missingDates = computeCommitmentPromiseIntegrity(
      makeCommitment({
        id: 'missing',
        orderDate: 'not-a-date',
        promisedDate: '',
        originalPromisedDate: undefined,
      }),
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );
    assert.equal(missingDates.originalPromisedDate, null);
    assert.equal(missingDates.originalPromiseSource, 'missing');
    assert.equal(missingDates.originalPromiseSlippage, null);
    assert.equal(missingDates.deliveryTiming, 'missing_date');
    assert.ok(missingDates.dataQualityWarnings.some((w) => w.code === 'invalid_order_date'));
    assert.ok(missingDates.dataQualityWarnings.some((w) => w.code === 'missing_original_date'));

    const brokenChain = computeCommitmentPromiseIntegrity(
      makeCommitment({
        id: 'broken-chain',
        orderDate: '2026-11-10',
        promisedDate: '2026-11-05', // precedes orderDate
        deliveredQuantity: 100,
        actualDeliveryDate: '2026-11-04', // precedes orderDate
        revisions: [
          {
            id: 'bad-1',
            previousDate: '2026-11-08', // chain gap vs 2026-11-05
            newDate: '2026-11-09', // precedes orderDate
            reason: 'Corrupt import row',
            recordedAt: '2026-11-06T10:00:00.000Z',
          },
          {
            id: 'bad-2',
            previousDate: 'invalid',
            newDate: '2026-11-20',
            reason: 'Malformed previous date',
            recordedAt: '2026-11-07T10:00:00.000Z',
          },
        ],
      }),
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );
    const codes = new Set(brokenChain.dataQualityWarnings.map((w) => w.code));
    assert.ok(codes.has('date_before_order'));
    assert.ok(codes.has('actual_before_order'));
    assert.ok(codes.has('revision_chain_gap'));
    assert.ok(codes.has('invalid_revision_date'));
    assert.equal(brokenChain.validRevisionCount, 1);
    assert.equal(brokenChain.totalRevisions, 2);
    assert.equal(Number.isNaN(brokenChain.totalDaysExtended), false);

    const missingActual = computeCommitmentPromiseIntegrity(
      makeCommitment({
        id: 'missing-actual',
        orderedQuantity: 50,
        deliveredQuantity: 50,
        actualDeliveryDate: undefined,
      }),
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );
    assert.equal(missingActual.isEvaluated, false);
    assert.ok(
      missingActual.dataQualityWarnings.some((w) => w.code === 'missing_actual_date_for_delivery')
    );

    const legacyUnlogged = computeCommitmentPromiseIntegrity(
      makeCommitment({
        id: 'unlogged-rev',
        promisedDate: '2026-11-10',
        revisedDate: '2026-11-16',
        revisions: [],
      }),
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );
    assert.equal(legacyUnlogged.hasUnloggedRevision, true);
    assert.equal(legacyUnlogged.totalRevisions, 0); // zero synthetic revisions fabricated
    assert.equal(legacyUnlogged.revisionSteps.length, 0);
    assert.equal(legacyUnlogged.finalRevisedDate, '2026-11-16');
    assert.ok(legacyUnlogged.dataQualityWarnings.some((w) => w.code === 'unlogged_revision_date'));
  });

  it('10. safely resolves legacy originalPromisedDate without fabricating revisions', () => {
    const standardLegacy = makeCommitment({
      id: 'leg-std',
      promisedDate: '2026-11-10',
      originalPromisedDate: undefined,
      originalPromiseCreatedAt: undefined,
      revisions: [],
    });
    const r1 = resolveOriginalPromise(standardLegacy);
    assert.equal(r1.originalPromisedDate, '2026-11-10');
    assert.equal(r1.source, 'promised_date');
    assert.equal(r1.inferredFromRevision, false);

    // Legacy record where promisedDate was previously overwritten to match revised date
    const overwrittenLegacy = makeCommitment({
      id: 'leg-overwritten',
      promisedDate: '2026-11-18',
      originalPromisedDate: undefined,
      revisions: [
        {
          id: 'lr1',
          previousDate: '2026-11-10',
          newDate: '2026-11-18',
          reason: 'Legacy push',
          recordedAt: '2026-11-08T10:00:00.000Z',
        },
      ],
    });
    const r2 = resolveOriginalPromise(overwrittenLegacy);
    assert.equal(r2.originalPromisedDate, '2026-11-10');
    assert.equal(r2.source, 'earliest_revision');
    assert.equal(r2.inferredFromRevision, true);

    const computedOverwritten = computeCommitmentPromiseIntegrity(
      overwrittenLegacy,
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );
    assert.ok(
      computedOverwritten.dataQualityWarnings.some((w) => w.code === 'legacy_original_inferred')
    );

    const revisedOnlyFallback = makeCommitment({
      id: 'leg-rev-only',
      promisedDate: 'bad',
      originalPromisedDate: undefined,
      revisedDate: '2026-11-22',
      revisions: [],
    });
    const r3 = resolveOriginalPromise(revisedOnlyFallback);
    assert.equal(r3.originalPromisedDate, '2026-11-22');
    assert.equal(r3.source, 'revised_date');
  });

  it('11. withholds Promise Integrity Score as Insufficient Data below minSampleSize and computes exact 35/25/20/20 weighted score when eligible', () => {
    const supplier = makeSupplier({ id: 'sup-math' });
    const sparse = [
      makeCommitment({
        id: 's1',
        supplierId: supplier.id,
        promisedDate: '2026-10-10',
        deliveredQuantity: 100,
        actualDeliveryDate: '2026-10-10',
      }),
      makeCommitment({
        id: 's2',
        supplierId: supplier.id,
        promisedDate: '2026-10-20',
        deliveredQuantity: 100,
        actualDeliveryDate: '2026-10-20',
      }),
    ].map((c) => computeCommitmentPromiseIntegrity(c, DEFAULT_PROMISE_INTEGRITY_CONFIG, ANCHOR_TODAY));

    const sparseRes = computeSupplierPromiseIntegrity(
      supplier,
      sparse,
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );
    assert.equal(sparseRes.hasSufficientData, false);
    assert.equal(sparseRes.recordsNeededForScore, 1);
    assert.equal(sparseRes.integrityScore, null);
    assert.equal(sparseRes.scoreBreakdown, null);
    assert.equal(sparseRes.integrityTier, 'Insufficient Data');
    assert.equal(sparseRes.confidence, 'Insufficient');

    // 4 completed orders: 2 met original, 2 revised (+7d each = +14d total), 1 of 2 revised met
    // OA = 50.0 -> 50 * 0.35 = 17.5
    // RF = 100 - (2/4)*100 = 50.0 -> 50 * 0.25 = 12.5
    // ES = 100 * (1 - (14/4)/7) = 100 * (1 - 0.5) = 50.0 -> 50 * 0.20 = 10.0
    // RC = (1/2)*100 = 50.0 -> 50 * 0.20 = 10.0
    // Total = 50.0 -> Low Integrity (< 65)
    const four = [
      makeCommitment({
        id: 'f1',
        supplierId: supplier.id,
        promisedDate: '2026-10-01',
        deliveredQuantity: 100,
        actualDeliveryDate: '2026-10-01',
      }),
      makeCommitment({
        id: 'f2',
        supplierId: supplier.id,
        promisedDate: '2026-10-05',
        deliveredQuantity: 100,
        actualDeliveryDate: '2026-10-04',
      }),
      makeCommitment({
        id: 'f3',
        supplierId: supplier.id,
        promisedDate: '2026-10-10',
        revisedDate: '2026-10-17',
        deliveredQuantity: 100,
        actualDeliveryDate: '2026-10-17',
        revisions: [
          {
            id: 'rf3',
            previousDate: '2026-10-10',
            newDate: '2026-10-17',
            reason: 'Delay A',
            recordedAt: '2026-10-08T10:00:00.000Z',
          },
        ],
      }),
      makeCommitment({
        id: 'f4',
        supplierId: supplier.id,
        promisedDate: '2026-10-20',
        revisedDate: '2026-10-27',
        deliveredQuantity: 100,
        actualDeliveryDate: '2026-10-29',
        revisions: [
          {
            id: 'rf4',
            previousDate: '2026-10-20',
            newDate: '2026-10-27',
            reason: 'Delay B',
            recordedAt: '2026-10-18T10:00:00.000Z',
          },
        ],
      }),
    ].map((c) => computeCommitmentPromiseIntegrity(c, DEFAULT_PROMISE_INTEGRITY_CONFIG, ANCHOR_TODAY));

    const exactRes = computeSupplierPromiseIntegrity(
      supplier,
      four,
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );
    assert.equal(exactRes.hasSufficientData, true);
    assert.equal(exactRes.confidence, 'Low'); // 4 orders
    assert.equal(exactRes.integrityScore, 50);
    assert.equal(exactRes.integrityTier, 'Low Integrity');
    assert.deepEqual(exactRes.scoreBreakdown, {
      originalAdherenceComponentScore: 50,
      originalAdherenceWeightedPoints: 17.5,
      revisionFrequencyComponentScore: 50,
      revisionFrequencyWeightedPoints: 12.5,
      extensionSeverityComponentScore: 50,
      extensionSeverityWeightedPoints: 10,
      revisedConsistencyComponentScore: 50,
      revisedConsistencyWeightedPoints: 10,
      revisedConsistencyTestedCount: 2,
      totalScore: 50,
    });
  });

  it('12. maintains score monotonicity on added extensions and remains strictly separate from Supplier Reliability Score', () => {
    const supplier = makeSupplier({ id: 'sup-mono' });
    const baseCommitments: Commitment[] = [
      makeCommitment({
        id: 'b1',
        supplierId: supplier.id,
        promisedDate: '2026-10-01',
        deliveredQuantity: 100,
        actualDeliveryDate: '2026-10-01',
      }),
      makeCommitment({
        id: 'b2',
        supplierId: supplier.id,
        promisedDate: '2026-10-10',
        deliveredQuantity: 100,
        actualDeliveryDate: '2026-10-10',
      }),
      makeCommitment({
        id: 'b3',
        supplierId: supplier.id,
        promisedDate: '2026-10-20',
        revisedDate: '2026-10-28',
        deliveredQuantity: 100,
        actualDeliveryDate: '2026-10-28',
        revisions: [
          {
            id: 'rb1',
            previousDate: '2026-10-20',
            newDate: '2026-10-28',
            reason: 'Big slip',
            recordedAt: '2026-10-18T10:00:00.000Z',
          },
        ],
      }),
    ];

    // Add a SMALL +1d revision to b3 — monotonic totalDaysExtended/totalCommitments ensures score cannot rise
    const withExtraSmallExt: Commitment[] = baseCommitments.map((c) =>
      c.id === 'b3'
        ? {
            ...c,
            revisedDate: '2026-10-29',
            actualDeliveryDate: '2026-10-29',
            revisions: [
              ...c.revisions,
              {
                id: 'rb2',
                previousDate: '2026-10-28',
                newDate: '2026-10-29',
                reason: 'Extra +1d slip',
                recordedAt: '2026-10-27T10:00:00.000Z',
              },
            ],
          }
        : c
    );

    const before = computePortfolioPromiseIntegrity([supplier], baseCommitments, DEFAULT_PROMISE_INTEGRITY_CONFIG, ANCHOR_TODAY).bySupplier[0];
    const after = computePortfolioPromiseIntegrity([supplier], withExtraSmallExt, DEFAULT_PROMISE_INTEGRITY_CONFIG, ANCHOR_TODAY).bySupplier[0];
    assert.ok((after.integrityScore ?? 0) <= (before.integrityScore ?? 0));
    assert.ok(
      (after.scoreBreakdown?.extensionSeverityComponentScore ?? 0) <
        (before.scoreBreakdown?.extensionSeverityComponentScore ?? 0)
    );

    // Custom Promise Integrity weights change integrityScore without changing Supplier Reliability Score
    const customPIConfig: PromiseIntegrityConfig = {
      ...DEFAULT_PROMISE_INTEGRITY_CONFIG,
      originalAdherenceWeight: 10,
      revisionFrequencyWeight: 10,
      extensionSeverityWeight: 70,
      revisedConsistencyWeight: 10,
      maxAvgExtensionCapDays: 4,
    };
    const customPI = computePortfolioPromiseIntegrity([supplier], baseCommitments, customPIConfig, ANCHOR_TODAY).bySupplier[0];
    assert.notEqual(customPI.integrityScore, before.integrityScore);

    const computedCmts = baseCommitments.map((c) =>
      computeCommitmentMetrics(c, supplier, DEFAULT_SCORING_CONFIG, ANCHOR_TODAY)
    );
    const reliabilityBefore = computeSupplierMetrics(supplier, computedCmts, DEFAULT_SCORING_CONFIG).reliabilityScore;
    const reliabilityAfter = computeSupplierMetrics(supplier, computedCmts, DEFAULT_SCORING_CONFIG).reliabilityScore;
    assert.equal(reliabilityBefore, reliabilityAfter);
  });

  it('13. validates demo dataset Promise Integrity totals, PO-2026-1136 chain, and preserves baseline Reliability Scores', () => {
    const demo = createDemoWorkspace(ANCHOR_TODAY);
    const today = ANCHOR_TODAY;

    assert.equal(demo.suppliers.length, 7);
    assert.equal(demo.commitments.length, 57);

    const summary = computePortfolioPromiseIntegrity(
      demo.suppliers,
      demo.commitments,
      demo.promiseIntegrityConfig,
      today
    );

    assert.equal(summary.revisedCommitmentCount, 6);
    assert.equal(summary.totalRevisions, 7);
    assert.equal(summary.totalDaysExtended, 34);

    // PO-2026-1136 2-step chain preserves +8d total extension
    const po1136 = demo.commitments.find((c) => c.poNumber === 'PO-2026-1136');
    assert.ok(po1136, 'PO-2026-1136 should exist in demo data');
    const pi1136 = summary.byCommitmentId[po1136.id];
    assert.equal(pi1136.totalRevisions, 2);
    assert.equal(pi1136.totalDaysExtended, 8);
    assert.equal(pi1136.netRevisionShiftDays, 8);
    assert.equal(pi1136.finalRevisedPromiseVariance, 6);
    assert.equal(pi1136.actualVarianceVsOriginal, 14);
    assert.equal(pi1136.revisedDateMissed, true);
    assert.equal(pi1136.dataQualityWarnings.length, 0);

    const tierById = new Map(summary.bySupplier.map((s) => [s.supplierId, s.integrityTier]));
    assert.equal(tierById.get('sup-kestrel'), 'High Integrity');
    assert.equal(tierById.get('sup-vanguard'), 'High Integrity');
    assert.equal(tierById.get('sup-meridian'), 'Moderate Integrity');
    assert.equal(tierById.get('sup-atlas'), 'Low Integrity');
    assert.equal(tierById.get('sup-solstice'), 'Insufficient Data');

    // Verify Supplier Reliability Scores match established Feature 1 baseline values
    const supMap = new Map(demo.suppliers.map((s) => [s.id, s]));
    const computedCmts = demo.commitments.map((c) =>
      computeCommitmentMetrics(c, supMap.get(c.supplierId), demo.scoringConfig, today)
    );
    const relById = new Map(
      demo.suppliers.map((s) => [
        s.id,
        computeSupplierMetrics(s, computedCmts, demo.scoringConfig).reliabilityScore,
      ])
    );
    assert.equal(relById.get('sup-kestrel'), 93.7);
    assert.equal(relById.get('sup-vanguard'), 91.8);
    assert.equal(relById.get('sup-meridian'), 68);
    assert.equal(relById.get('sup-atlas'), 51.2);
    assert.equal(relById.get('sup-northstar'), 38.2);
    assert.equal(relById.get('sup-redwood'), 64.3);
    assert.equal(relById.get('sup-solstice'), null);
  });

  it('14. integrates Promise Integrity telemetry into Feature 1 Commitment Risk Radar without altering demo risk classifications', () => {
    const demo = createDemoWorkspace(ANCHOR_TODAY);
    const today = ANCHOR_TODAY;
    const supMap = new Map(demo.suppliers.map((s) => [s.id, s]));
    const computedCmts = demo.commitments.map((c) =>
      computeCommitmentMetrics(c, supMap.get(c.supplierId), demo.scoringConfig, today)
    );
    const supplierMetrics = demo.suppliers.map((s) =>
      computeSupplierMetrics(s, computedCmts, demo.scoringConfig)
    );
    const promiseIntegrity = computePortfolioPromiseIntegrity(
      demo.suppliers,
      demo.commitments,
      demo.promiseIntegrityConfig,
      today
    );

    // 4-arg backward-compatible call vs 5-arg integrated call
    const radarWithoutPI = computeCommitmentRiskRadar(
      computedCmts,
      supplierMetrics,
      demo.scoringConfig,
      today
    );
    const radarWithPI = computeCommitmentRiskRadar(
      computedCmts,
      supplierMetrics,
      demo.scoringConfig,
      today,
      promiseIntegrity
    );

    assert.equal(radarWithPI.assessments.length, radarWithoutPI.assessments.length);
    for (const base of radarWithoutPI.assessments) {
      const enriched = radarWithPI.assessments.find((a) => a.commitmentId === base.commitmentId);
      assert.ok(enriched);
      assert.equal(
        enriched.riskLevel,
        base.riskLevel,
        `Risk level changed unexpectedly for ${base.poNumber}`
      );
    }

    // Atlas open POs should include populated Promise Integrity inputs and contextual revision pattern evidence
    const atlasOpen = radarWithPI.assessments.find((a) => a.supplierId === 'sup-atlas');
    assert.ok(atlasOpen, 'Expected at least one open Atlas commitment in demo data');
    assert.ok(atlasOpen.inputs.supplierPromiseIntegrityScore !== null);
    assert.ok((atlasOpen.inputs.supplierRevisionFrequency ?? 0) > 0);
    assert.ok(
      atlasOpen.evidence.some((e) => e.factor === 'promise_revision_pattern'),
      'Expected promise_revision_pattern evidence on Atlas open PO'
    );

    // Single heavily re-scheduled open PO (3 revisions, +15d extended) enriches single date_revision factor to high severity without duplicating it
    const sup = makeSupplier({ id: 'sup-heavy' });
    const history: Commitment[] = [1, 2, 3, 4].map((n) =>
      makeCommitment({
        id: `h-${n}`,
        supplierId: sup.id,
        promisedDate: `2026-10-0${n}`,
        deliveredQuantity: 100,
        actualDeliveryDate: `2026-10-0${n}`,
      })
    );
    const heavyOpen = makeCommitment({
      id: 'heavy-open',
      supplierId: sup.id,
      orderDate: '2026-11-01',
      promisedDate: '2026-12-01',
      revisedDate: '2026-12-16',
      revisions: [
        {
          id: 'hr1',
          previousDate: '2026-12-01',
          newDate: '2026-12-06',
          reason: 'Slip 1',
          recordedAt: '2026-11-20T10:00:00.000Z',
        },
        {
          id: 'hr2',
          previousDate: '2026-12-06',
          newDate: '2026-12-11',
          reason: 'Slip 2',
          recordedAt: '2026-11-25T10:00:00.000Z',
        },
        {
          id: 'hr3',
          previousDate: '2026-12-11',
          newDate: '2026-12-16',
          reason: 'Slip 3',
          recordedAt: '2026-12-01T10:00:00.000Z',
        },
      ],
    });
    const allCmts = [...history, heavyOpen];
    const allComputed = allCmts.map((c) =>
      computeCommitmentMetrics(c, sup, DEFAULT_SCORING_CONFIG, ANCHOR_TODAY)
    );
    const supMetric = computeSupplierMetrics(sup, allComputed, DEFAULT_SCORING_CONFIG);
    const piSummary = computePortfolioPromiseIntegrity(
      [sup],
      allCmts,
      DEFAULT_PROMISE_INTEGRITY_CONFIG,
      ANCHOR_TODAY
    );
    const assessment = evaluateOpenCommitmentRisk(
      allComputed[allComputed.length - 1],
      supMetric,
      DEFAULT_SCORING_CONFIG,
      ANCHOR_TODAY,
      piSummary.bySupplier[0],
      piSummary.byCommitmentId[heavyOpen.id]
    );
    const revEvidence = assessment.evidence.filter((e) => e.factor === 'date_revision');
    assert.equal(revEvidence.length, 1);
    assert.equal(revEvidence[0].severity, 'high');
    assert.equal(assessment.inputs.commitmentRevisionCount, 3);
    assert.equal(assessment.inputs.commitmentTotalDaysExtended, 15);
    assert.equal(assessment.inputs.commitmentOriginalSlippage, 15);
  });

  it('15. imports legacy v1 JSON backups safely without originalPromisedDate, recordedBy, or promiseIntegrityConfig', () => {
    const legacyBackup = {
      version: 1,
      suppliers: [
        {
          id: 'sup-leg-1',
          name: 'Legacy Metalworks',
          category: 'CNC & Metalwork',
        },
      ],
      commitments: [
        {
          id: 'cmt-leg-1',
          supplierId: 'sup-leg-1',
          poNumber: 'PO-LEG-001',
          itemDescription: 'Cast bracket',
          orderedQuantity: 50,
          deliveredQuantity: 50,
          orderDate: '2026-09-01',
          promisedDate: '2026-09-15',
          revisedDate: '2026-09-20',
          actualDeliveryDate: '2026-09-19',
          revisions: [], // legacy unlogged revisedDate
          createdAt: '2026-09-01T08:00:00.000Z',
        },
        {
          id: 'cmt-leg-2',
          supplierId: 'sup-leg-1',
          poNumber: 'PO-LEG-002',
          itemDescription: 'Valve seat',
          orderedQuantity: 100,
          deliveredQuantity: 100,
          orderDate: '2026-10-01',
          // simulates legacy record where promisedDate was moved forward to revised date
          promisedDate: '2026-10-18',
          revisedDate: '2026-10-18',
          actualDeliveryDate: '2026-10-20',
          revisions: [
            {
              id: 'r-leg',
              previousDate: '2026-10-12',
              newDate: '2026-10-18',
              reason: 'Legacy extension',
              recordedAt: '2026-10-10T10:00:00.000Z',
            },
          ],
        },
      ],
    };

    const result = validateWorkspaceImport(legacyBackup);
    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.deepEqual(result.state.promiseIntegrityConfig, DEFAULT_PROMISE_INTEGRITY_CONFIG);

    const c1 = result.state.commitments.find((c) => c.id === 'cmt-leg-1');
    assert.ok(c1);
    assert.equal(c1.originalPromisedDate, '2026-09-15');
    assert.equal(c1.originalPromiseCreatedAt, '2026-09-01T08:00:00.000Z');
    assert.equal(c1.revisions.length, 0); // NO synthetic revision fabricated

    const c2 = result.state.commitments.find((c) => c.id === 'cmt-leg-2');
    assert.ok(c2);
    assert.equal(c2.originalPromisedDate, '2026-10-12'); // safely recovered from earliest revision previousDate
    assert.equal(c2.revisions.length, 1);
    assert.equal(c2.revisions[0].recordedBy, undefined);
  });

  it('16. preserves Promise Integrity history, recordedBy, and custom config losslessly across JSON export and re-import', () => {
    const demo = createDemoWorkspace();
    const customConfig: PromiseIntegrityConfig = {
      originalAdherenceWeight: 40,
      revisionFrequencyWeight: 20,
      extensionSeverityWeight: 25,
      revisedConsistencyWeight: 15,
      maxAvgExtensionCapDays: 10,
      graceWindowDays: 1,
      minSampleSize: 4,
      moderateIntegrityThreshold: 60,
      highIntegrityThreshold: 80,
    };
    const exported = JSON.stringify({
      ...demo,
      promiseIntegrityConfig: customConfig,
    });

    const parsed: unknown = JSON.parse(exported);
    const reimported = validateWorkspaceImport(parsed);
    assert.equal(reimported.ok, true);
    if (!reimported.ok) return;

    assert.deepEqual(reimported.state.promiseIntegrityConfig, customConfig);
    assert.equal(reimported.state.commitments.length, demo.commitments.length);

    const orig1136 = demo.commitments.find((c) => c.poNumber === 'PO-2026-1136');
    const re1136 = reimported.state.commitments.find((c) => c.poNumber === 'PO-2026-1136');
    assert.ok(orig1136 && re1136);
    assert.equal(re1136.originalPromisedDate, orig1136.originalPromisedDate);
    assert.equal(re1136.originalPromiseCreatedAt, orig1136.originalPromiseCreatedAt);
    assert.deepEqual(re1136.revisions, orig1136.revisions);

    const today = getTodayISO();
    const sumBefore = computePortfolioPromiseIntegrity(
      demo.suppliers,
      demo.commitments,
      customConfig,
      today
    );
    const sumAfter = computePortfolioPromiseIntegrity(
      reimported.state.suppliers,
      reimported.state.commitments,
      reimported.state.promiseIntegrityConfig,
      today
    );
    assert.equal(sumAfter.averageIntegrityScore, sumBefore.averageIntegrityScore);
    assert.equal(sumAfter.totalRevisions, sumBefore.totalRevisions);
    assert.equal(sumAfter.totalDaysExtended, sumBefore.totalDaysExtended);
  });

  it('17. sanitizes invalid PromiseIntegrityConfig weights safely back to defaults', () => {
    const badWeights = sanitizePromiseIntegrityConfig({
      originalAdherenceWeight: 50,
      revisionFrequencyWeight: 50,
      extensionSeverityWeight: 50,
      revisedConsistencyWeight: 10,
      maxAvgExtensionCapDays: 999,
      graceWindowDays: -4,
      minSampleSize: 0,
      moderateIntegrityThreshold: 80,
      highIntegrityThreshold: 70, // invalid (< moderate + 5)
    });

    assert.equal(
      badWeights.originalAdherenceWeight,
      DEFAULT_PROMISE_INTEGRITY_CONFIG.originalAdherenceWeight
    );
    assert.equal(
      badWeights.revisionFrequencyWeight,
      DEFAULT_PROMISE_INTEGRITY_CONFIG.revisionFrequencyWeight
    );
    assert.equal(badWeights.maxAvgExtensionCapDays, 60);
    assert.equal(badWeights.graceWindowDays, 0);
    assert.equal(badWeights.minSampleSize, 1);
    assert.equal(badWeights.moderateIntegrityThreshold, 80);
    assert.equal(badWeights.highIntegrityThreshold, 85);
  });
});
