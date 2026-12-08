import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_PROMISE_INTEGRITY_CONFIG,
  DEFAULT_SCORING_CONFIG,
  type Commitment,
  type CommitmentRadarAssessment,
  type ComputedSupplierMetrics,
  type ComputedSupplierPromiseIntegrity,
  type ComputedSupplierProcurementDecision,
  type PromiseIntegrityConfig,
  type ScoringConfig,
  type Supplier,
} from '../../types/domain';
import {
  computeCommitmentMetrics,
  computeSupplierMetrics,
} from '../intelligence';
import { computePortfolioPromiseIntegrity } from '../promiseIntegrity';
import { computeCommitmentRiskRadar } from '../commitmentRiskRadar';
import {
  DECISION_SUPPORT_DISCLAIMER,
  buildDecisionFingerprint,
  computePortfolioProcurementDecisions,
  evaluateSupplierProcurementDecision,
} from '../procurementDecision';
import { createDemoWorkspace } from '../../data/demoData';
import { validateWorkspaceImport } from '../../utils/storage';

const ANCHOR_TODAY = '2026-12-07';

function makeSupplier(overrides: Partial<Supplier> = {}): Supplier {
  return {
    id: overrides.id ?? 'sup-dec',
    code: overrides.code ?? 'DEC-01',
    name: overrides.name ?? 'Apex Precision Components',
    category: overrides.category ?? 'CNC & Metalwork',
    contactName: 'Alex Morgan',
    contactEmail: 'alex@apex.example',
    contactPhone: '+1-555-0142',
    location: 'Cleveland, OH',
    targetLeadTimeDays: 14,
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeCommitment(overrides: Partial<Commitment> = {}): Commitment {
  const id = overrides.id ?? 'cmt-dec';
  const orderDate = overrides.orderDate ?? '2026-09-01';
  const promisedDate = overrides.promisedDate ?? '2026-09-15';
  return {
    id,
    supplierId: overrides.supplierId ?? 'sup-dec',
    poNumber: overrides.poNumber ?? `PO-${id.toUpperCase()}`,
    itemDescription: overrides.itemDescription ?? 'Precision machined housing',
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

function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function runPipeline(
  suppliers: Supplier[],
  commitments: Commitment[],
  options: {
    scoringConfig?: ScoringConfig;
    promiseIntegrityConfig?: PromiseIntegrityConfig;
    todayISO?: string;
    omitPromiseIntegrity?: boolean;
  } = {}
) {
  const scoringConfig = options.scoringConfig ?? DEFAULT_SCORING_CONFIG;
  const promiseIntegrityConfig = options.promiseIntegrityConfig ?? DEFAULT_PROMISE_INTEGRITY_CONFIG;
  const todayISO = options.todayISO ?? ANCHOR_TODAY;
  const supplierMap = new Map(suppliers.map((s) => [s.id, s]));

  const computedCommitments = commitments.map((c) =>
    computeCommitmentMetrics(c, supplierMap.get(c.supplierId), scoringConfig, todayISO)
  );
  const supplierMetrics = suppliers.map((s) =>
    computeSupplierMetrics(s, computedCommitments, scoringConfig)
  );
  const promiseIntegrity = options.omitPromiseIntegrity
    ? null
    : computePortfolioPromiseIntegrity(suppliers, commitments, promiseIntegrityConfig, todayISO);
  const radarSummary = computeCommitmentRiskRadar(
    computedCommitments,
    supplierMetrics,
    scoringConfig,
    todayISO,
    promiseIntegrity ?? undefined
  );
  const decisionSummary = computePortfolioProcurementDecisions(
    supplierMetrics,
    promiseIntegrity,
    radarSummary,
    scoringConfig,
    promiseIntegrityConfig
  );

  return {
    computedCommitments,
    supplierMetrics,
    promiseIntegrity,
    radarSummary,
    decisionSummary,
  };
}

function collectDecisionTexts(d: ComputedSupplierProcurementDecision): string[] {
  return [
    d.title,
    d.explanation,
    d.confidenceRationale,
    d.recommendedNextAction,
    d.decisionSupportDisclaimer,
    d.transparency.whySelected,
    d.transparency.whyNotStronger ?? '',
    d.transparency.whyNotWeaker ?? '',
    d.transparency.historicalSummary,
    d.transparency.currentRiskSummary,
    ...d.transparency.influencingSignals,
    ...d.positiveEvidence.flatMap((e) => [e.label, e.detail, e.metricValue]),
    ...d.negativeEvidence.flatMap((e) => [e.label, e.detail, e.metricValue]),
    ...d.missingEvidence.flatMap((e) => [e.label, e.detail, e.metricValue]),
    ...d.actions.flatMap((a) => [a.action, a.rationale]),
    ...d.conditionsToChange.map((c) => c.condition),
  ];
}

describe('Procurement Decision Intelligence Engine (Feature 3)', () => {
  it('1. recommends PROCEED for strong reliability, high promise integrity, adequate sample, and clean open POs', () => {
    const supplier = makeSupplier({ id: 'sup-strong', name: 'Reliable Forge Corp.' });
    const commitments: Commitment[] = [];
    for (let i = 0; i < 6; i += 1) {
      const orderDate = addDaysISO('2026-06-01', i * 25);
      const promisedDate = addDaysISO(orderDate, 14);
      commitments.push(
        makeCommitment({
          id: `c-strong-${i + 1}`,
          supplierId: supplier.id,
          poNumber: `PO-STR-00${i + 1}`,
          orderDate,
          promisedDate,
          deliveredQuantity: 100,
          actualDeliveryDate: promisedDate,
        })
      );
    }
    commitments.push(
      makeCommitment({
        id: 'c-strong-open',
        supplierId: supplier.id,
        poNumber: 'PO-STR-OPEN',
        orderDate: '2026-12-01',
        promisedDate: '2026-12-22',
        deliveredQuantity: 0,
      })
    );

    const { decisionSummary } = runPipeline([supplier], commitments);
    const dec = decisionSummary.bySupplierId[supplier.id];

    assert.equal(dec.category, 'PROCEED');
    assert.equal(dec.transparency.ruleId, 'RULE_PROCEED_ALL_CHECKS_PASSED');
    assert.equal(dec.severity, 'low');
    assert.ok(dec.confidence === 'Moderate' || dec.confidence === 'High');
    assert.ok(dec.positiveEvidence.length >= 4);
    assert.equal(dec.negativeEvidence.length, 0);
    assert.equal(dec.transparency.historicalPosture, 'strong');
    assert.equal(dec.transparency.currentRiskPosture, 'clear');
    assert.equal(dec.decisionSupportDisclaimer, DECISION_SUPPORT_DISCLAIMER);
  });

  it('2. never lets strong reliability (revised baseline) hide poor promise integrity', () => {
    const supplier = makeSupplier({ id: 'sup-masked', name: 'Shifting Dates Ltd.' });
    const commitments: Commitment[] = [];
    for (let i = 0; i < 6; i += 1) {
      const orderDate = addDaysISO('2026-05-01', i * 30);
      const orig = addDaysISO(orderDate, 10);
      const rev1 = addDaysISO(orig, 6);
      const rev2 = addDaysISO(rev1, 8);
      commitments.push(
        makeCommitment({
          id: `c-mask-${i + 1}`,
          supplierId: supplier.id,
          poNumber: `PO-MSK-00${i + 1}`,
          orderDate,
          promisedDate: orig,
          originalPromisedDate: orig,
          revisedDate: rev2,
          actualDeliveryDate: rev2, // hits every final revised date
          deliveredQuantity: 100,
          revisions: [
            {
              id: `r-mask-${i}-1`,
              previousDate: orig,
              newDate: rev1,
              reason: 'Mill queue extension',
              recordedAt: `${addDaysISO(orig, -2)}T10:00:00.000Z`,
            },
            {
              id: `r-mask-${i}-2`,
              previousDate: rev1,
              newDate: rev2,
              reason: 'Secondary schedule adjustment',
              recordedAt: `${addDaysISO(rev1, -1)}T10:00:00.000Z`,
            },
          ],
        })
      );
    }

    const revisedConfig: ScoringConfig = {
      ...DEFAULT_SCORING_CONFIG,
      varianceBaseline: 'revised',
    };

    const { supplierMetrics, promiseIntegrity, decisionSummary } = runPipeline(
      [supplier],
      commitments,
      { scoringConfig: revisedConfig }
    );
    const sm = supplierMetrics[0];
    const pi = promiseIntegrity!.bySupplier[0];
    const dec = decisionSummary.bySupplierId[supplier.id];

    assert.ok((sm.reliabilityScore ?? 0) >= revisedConfig.moderateRiskThreshold);
    assert.equal(pi.integrityTier, 'Low Integrity');
    assert.notEqual(dec.category, 'PROCEED');
    assert.equal(dec.category, 'LIMIT_EXPOSURE');
    assert.equal(dec.transparency.ruleId, 'RULE_LIMIT_EXPOSURE_WEAK_INTEGRITY_MASKED');
    assert.equal(dec.transparency.historicalPosture, 'mixed');
    assert.ok(dec.negativeEvidence.some((e) => e.id === 'neg-promise-integrity-weak'));

    // Without heavy/repeated extensions, low integrity + strong reliability yields REQUEST_CONFIRMATION
    const mildWeakPi: ComputedSupplierPromiseIntegrity = {
      ...pi,
      totalRevisions: 1,
      revisedCommitmentCount: 1,
      revisionFrequency: 16.7,
      totalDaysExtended: 4,
      averageOriginalSlippage: 3,
      revisedDatesMissedCount: 0,
      commitments: [],
      integrityScore: 48,
      integrityTier: 'Low Integrity',
    };
    const decConfirm = evaluateSupplierProcurementDecision({
      supplierMetrics: sm,
      promiseIntegrity: mildWeakPi,
      openRadarAssessments: [],
      scoringConfig: revisedConfig,
    });
    assert.equal(decConfirm.category, 'REQUEST_CONFIRMATION');
    assert.equal(decConfirm.transparency.ruleId, 'RULE_CONFIRM_CONFLICT_INTEGRITY');
  });

  it('3. surfaces conflicting signals transparently when reliability is weak but promise integrity is high', () => {
    const supplier = makeSupplier({ id: 'sup-conflict', name: 'Split Signal Co.' });
    const cleanOrders: Commitment[] = Array.from({ length: 5 }, (_, i) => {
      const orderDate = addDaysISO('2026-06-01', i * 25);
      const promisedDate = addDaysISO(orderDate, 14);
      return makeCommitment({
        id: `c-conf-${i + 1}`,
        supplierId: supplier.id,
        poNumber: `PO-CNF-00${i + 1}`,
        orderDate,
        promisedDate,
        actualDeliveryDate: promisedDate,
        deliveredQuantity: 100,
      });
    });

    const { supplierMetrics, promiseIntegrity } = runPipeline([supplier], cleanOrders);
    const strongPi = promiseIntegrity!.bySupplier[0];
    assert.equal(strongPi.integrityTier, 'High Integrity');

    const weakRelMetrics: ComputedSupplierMetrics = {
      ...supplierMetrics[0],
      reliabilityScore: 52,
      riskLevel: 'High Risk',
      onTimeRate: 60,
      averageDelay: 3.5,
      currentConsecutiveDelays: 1,
      partialDeliveryFrequency: 20,
      trend: {
        direction: 'stable',
        recentAvgDelay: 3.5,
        earlierAvgDelay: 3.5,
        delayDelta: 0,
        recentOnTimeRate: 60,
        earlierOnTimeRate: 60,
        earlierCount: 2,
        recentCount: 3,
        summary: 'Stable recent variance.',
      },
    };

    const dec = evaluateSupplierProcurementDecision({
      supplierMetrics: weakRelMetrics,
      promiseIntegrity: strongPi,
      openRadarAssessments: [],
    });

    assert.equal(dec.category, 'REQUEST_CONFIRMATION');
    assert.equal(dec.transparency.ruleId, 'RULE_CONFIRM_CONFLICT_RELIABILITY');
    assert.equal(dec.transparency.historicalPosture, 'mixed');
    assert.ok(dec.positiveEvidence.some((e) => e.id === 'pos-promise-integrity-score'));
    assert.ok(dec.negativeEvidence.some((e) => e.id === 'neg-reliability-weak'));
    assert.match(dec.explanation, /conflict/i);
  });

  it('4. escalates otherwise strong suppliers when active open commitments carry high Risk Radar risk', () => {
    const supplier = makeSupplier({ id: 'sup-open-risk', name: 'Active Risk Machining' });
    const baseOrders: Commitment[] = Array.from({ length: 6 }, (_, i) => {
      const orderDate = addDaysISO('2026-05-15', i * 25);
      const promisedDate = addDaysISO(orderDate, 14);
      return makeCommitment({
        id: `c-or-${i + 1}`,
        supplierId: supplier.id,
        poNumber: `PO-OR-00${i + 1}`,
        orderDate,
        promisedDate,
        actualDeliveryDate: promisedDate,
        deliveredQuantity: 100,
      });
    });

    // Variant A: open overdue PO (+6d past due -> Critical/Elevated)
    const overdueOpen = makeCommitment({
      id: 'c-or-overdue',
      supplierId: supplier.id,
      poNumber: 'PO-OR-LATE-99',
      orderDate: '2026-11-15',
      promisedDate: '2026-12-01', // 6 days overdue vs 2026-12-07
      deliveredQuantity: 0,
    });
    const resOverdue = runPipeline([supplier], [...baseOrders, overdueOpen]);
    const decOverdue = resOverdue.decisionSummary.bySupplierId[supplier.id];

    assert.ok(
      decOverdue.category === 'REQUEST_CONFIRMATION' || decOverdue.category === 'LIMIT_EXPOSURE',
      `expected REQUEST_CONFIRMATION or LIMIT_EXPOSURE, got ${decOverdue.category}`
    );
    const overdueItem = decOverdue.negativeEvidence.find((e) => e.commitmentId === overdueOpen.id);
    assert.ok(overdueItem);
    assert.equal(overdueItem.poNumber, 'PO-OR-LATE-99');

    // Variant B: non-overdue Elevated Risk Radar assessment
    const resClean = runPipeline([supplier], [
      ...baseOrders,
      makeCommitment({
        id: 'c-or-elev',
        supplierId: supplier.id,
        poNumber: 'PO-OR-ELEV-77',
        orderDate: '2026-12-01',
        promisedDate: '2026-12-12',
        deliveredQuantity: 0,
      }),
    ]);
    const syntheticElevated: CommitmentRadarAssessment = {
      ...resClean.radarSummary.assessments[0],
      riskLevel: 'Elevated',
      isOverdue: false,
      overdueDays: 0,
      daysUntilDue: 5,
      headline: 'Material transit buffer compressed.',
    };
    const decElev = evaluateSupplierProcurementDecision({
      supplierMetrics: resClean.supplierMetrics[0],
      promiseIntegrity: resClean.promiseIntegrity!.bySupplier[0],
      openRadarAssessments: [syntheticElevated],
    });
    assert.equal(decElev.category, 'REQUEST_CONFIRMATION');
    assert.equal(decElev.transparency.ruleId, 'RULE_CONFIRM_ACTIVE_RISK');
    const radarItem = decElev.negativeEvidence.find((e) => e.commitmentId === 'c-or-elev');
    assert.ok(radarItem);
    assert.equal(radarItem.poNumber, 'PO-OR-ELEV-77');
  });

  it('5. traces repeated original-promise extensions to the specific PO with neutral operational language', () => {
    const supplier = makeSupplier({ id: 'sup-ext', name: 'Extended Lead Works' });
    const multiRevPo = makeCommitment({
      id: 'c-ext-multi',
      supplierId: supplier.id,
      poNumber: 'PO-EXT-303',
      orderDate: '2026-09-01',
      promisedDate: '2026-09-15',
      originalPromisedDate: '2026-09-15',
      revisedDate: '2026-09-30',
      actualDeliveryDate: '2026-10-02',
      deliveredQuantity: 100,
      revisions: [
        {
          id: 'r1',
          previousDate: '2026-09-15',
          newDate: '2026-09-20',
          reason: 'Sub-tier heat treatment backlog',
          recordedAt: '2026-09-12T08:00:00.000Z',
        },
        {
          id: 'r2',
          previousDate: '2026-09-20',
          newDate: '2026-09-25',
          reason: 'Fixture recalibration',
          recordedAt: '2026-09-19T08:00:00.000Z',
        },
        {
          id: 'r3',
          previousDate: '2026-09-25',
          newDate: '2026-09-30',
          reason: 'Carrier dispatch window delay',
          recordedAt: '2026-09-24T08:00:00.000Z',
        },
      ],
    });
    const otherOrders: Commitment[] = Array.from({ length: 4 }, (_, i) => {
      const orderDate = addDaysISO('2026-06-01', i * 20);
      const promisedDate = addDaysISO(orderDate, 14);
      return makeCommitment({
        id: `c-ext-ok-${i + 1}`,
        supplierId: supplier.id,
        poNumber: `PO-EXT-10${i + 1}`,
        orderDate,
        promisedDate,
        actualDeliveryDate: promisedDate,
        deliveredQuantity: 100,
      });
    });

    const { decisionSummary } = runPipeline([supplier], [...otherOrders, multiRevPo]);
    const dec = decisionSummary.bySupplierId[supplier.id];

    const multiItem = dec.negativeEvidence.find((e) => e.id === `neg-multi-rev-${multiRevPo.id}`);
    assert.ok(multiItem);
    assert.equal(multiItem.commitmentId, multiRevPo.id);
    assert.equal(multiItem.poNumber, 'PO-EXT-303');
    assert.match(multiItem.metricValue, /3 revs \(\+15d\)/);
    assert.ok(
      dec.category === 'REQUEST_CONFIRMATION' || dec.category === 'LIMIT_EXPOSURE',
      `expected REQUEST_CONFIRMATION or LIMIT_EXPOSURE, got ${dec.category}`
    );
    // Neutral wording — never accuses supplier of lying/fraud
    assert.doesNotMatch(multiItem.detail, /\b(dishonest|lying|deceptive|fraud|cheat)\b/i);
  });

  it('6. tracks overdue POs on both adequate-history and insufficient-history suppliers without misclassifying sparse samples', () => {
    const newSupplier = makeSupplier({ id: 'sup-new-ov', name: 'New Trial Plastics' });
    const sparseCommitments: Commitment[] = [
      makeCommitment({
        id: 'c-nov-1',
        supplierId: newSupplier.id,
        poNumber: 'PO-NOV-001',
        orderDate: '2026-10-01',
        promisedDate: '2026-10-15',
        actualDeliveryDate: '2026-10-15',
        deliveredQuantity: 100,
      }),
      makeCommitment({
        id: 'c-nov-open',
        supplierId: newSupplier.id,
        poNumber: 'PO-NOV-OVD',
        orderDate: '2026-11-10',
        promisedDate: '2026-12-03', // +4d overdue vs 2026-12-07
        deliveredQuantity: 0,
      }),
    ];

    const { decisionSummary } = runPipeline([newSupplier], sparseCommitments);
    const dec = decisionSummary.bySupplierId[newSupplier.id];

    assert.equal(dec.category, 'INSUFFICIENT_EVIDENCE');
    assert.equal(dec.confidence, 'Insufficient');
    assert.equal(dec.metricsSnapshot.overdueCount, 1);
    const ovEvidence = dec.negativeEvidence.find((e) => e.commitmentId === 'c-nov-open');
    assert.ok(ovEvidence);
    assert.equal(ovEvidence.poNumber, 'PO-NOV-OVD');
    assert.equal(dec.actions[0].id, 'act-insuff-overdue');
    assert.equal(dec.actions[0].priority, 'Immediate');
    assert.match(dec.explanation, /not labelled reliable or unreliable/i);
  });

  it('7. returns INSUFFICIENT_EVIDENCE with exact remaining order count when sample size is below threshold', () => {
    const supTwo = makeSupplier({ id: 'sup-two', name: 'Two Orders Co.' });
    const twoOrders: Commitment[] = [
      makeCommitment({
        id: 'c-two-1',
        supplierId: supTwo.id,
        poNumber: 'PO-TWO-1',
        orderDate: '2026-09-01',
        promisedDate: '2026-09-15',
        actualDeliveryDate: '2026-09-15',
        deliveredQuantity: 100,
      }),
      makeCommitment({
        id: 'c-two-2',
        supplierId: supTwo.id,
        poNumber: 'PO-TWO-2',
        orderDate: '2026-10-01',
        promisedDate: '2026-10-15',
        actualDeliveryDate: '2026-10-16',
        deliveredQuantity: 100,
      }),
    ];

    const supZero = makeSupplier({ id: 'sup-zero', name: 'Brand New Vendor' });
    const { decisionSummary } = runPipeline([supTwo, supZero], twoOrders);

    const decTwo = decisionSummary.bySupplierId[supTwo.id];
    const needed = DEFAULT_SCORING_CONFIG.minSampleSize - 2;
    assert.equal(decTwo.category, 'INSUFFICIENT_EVIDENCE');
    assert.equal(decTwo.confidence, 'Insufficient');
    const sampleMiss = decTwo.missingEvidence.find((e) => e.id === 'missing-reliability-sample');
    assert.ok(sampleMiss);
    assert.match(sampleMiss.detail, new RegExp(`${needed} more`));
    assert.ok(decTwo.missingEvidence.some((e) => e.id === 'missing-preliminary-context'));

    const decZero = decisionSummary.bySupplierId[supZero.id];
    assert.equal(decZero.category, 'INSUFFICIENT_EVIDENCE');
    assert.equal(decZero.confidence, 'Insufficient');
    assert.ok(!decZero.missingEvidence.some((e) => e.id === 'missing-preliminary-context'));
  });

  it('8. handles missing or withheld Promise Integrity transparently without inventing scores', () => {
    const supplier = makeSupplier({ id: 'sup-nopi', name: 'Clean No-PI Corp.' });
    const strongOrders: Commitment[] = Array.from({ length: 6 }, (_, i) => {
      const orderDate = addDaysISO('2026-05-01', i * 28);
      const promisedDate = addDaysISO(orderDate, 14);
      return makeCommitment({
        id: `c-np-${i + 1}`,
        supplierId: supplier.id,
        poNumber: `PO-NP-00${i + 1}`,
        orderDate,
        promisedDate,
        actualDeliveryDate: promisedDate,
        deliveredQuantity: 100,
      });
    });

    // Subcase A: omitted promiseIntegritySummary -> null
    const resOmitted = runPipeline([supplier], strongOrders, { omitPromiseIntegrity: true });
    const smStrong = resOmitted.supplierMetrics[0];
    const decStrongNoPi = resOmitted.decisionSummary.bySupplierId[supplier.id];

    assert.equal(decStrongNoPi.metricsSnapshot.promiseIntegrityScore, null);
    assert.equal(decStrongNoPi.metricsSnapshot.promiseIntegrityTier, null);
    assert.equal(decStrongNoPi.category, 'PROCEED_WITH_MONITORING');
    assert.equal(decStrongNoPi.transparency.ruleId, 'RULE_MONITOR_MISSING_INTEGRITY');
    assert.ok(
      decStrongNoPi.missingEvidence.some((e) => e.id === 'missing-promise-integrity-module')
    );
    // Confidence downgraded 1 tier (e.g., Moderate -> Low or High -> Moderate)
    assert.notEqual(decStrongNoPi.confidence, smStrong.confidence);

    // Subcase B: missing Promise Integrity alongside moderate reliability -> REQUEST_CONFIRMATION
    const modMetrics: ComputedSupplierMetrics = {
      ...smStrong,
      reliabilityScore: DEFAULT_SCORING_CONFIG.highRiskThreshold + 6,
      riskLevel: 'Moderate Risk',
    };
    const decModNoPi = evaluateSupplierProcurementDecision({
      supplierMetrics: modMetrics,
      promiseIntegrity: null,
      openRadarAssessments: [],
    });
    assert.equal(decModNoPi.category, 'REQUEST_CONFIRMATION');
    assert.equal(decModNoPi.transparency.ruleId, 'RULE_CONFIRM_MISSING_INTEGRITY_WITH_WARNINGS');

    // Subcase C: Promise Integrity object provided but hasSufficientData === false
    const highMinPiConfig: PromiseIntegrityConfig = {
      ...DEFAULT_PROMISE_INTEGRITY_CONFIG,
      minSampleSize: 10,
    };
    const resWithheld = runPipeline([supplier], strongOrders, {
      promiseIntegrityConfig: highMinPiConfig,
    });
    const decWithheld = resWithheld.decisionSummary.bySupplierId[supplier.id];
    assert.equal(decWithheld.metricsSnapshot.promiseIntegrityScore, null);
    assert.equal(decWithheld.metricsSnapshot.promiseIntegrityTier, 'Insufficient Data');
    assert.equal(decWithheld.category, 'PROCEED_WITH_MONITORING');
    assert.ok(decWithheld.missingEvidence.some((e) => e.id === 'missing-promise-integrity-score'));
    assert.notEqual(decWithheld.confidence, smStrong.confidence);
  });

  it('9. populates counterfactual explanations when positive and negative signals both exist', () => {
    const supplier = makeSupplier({ id: 'sup-mixed', name: 'Mixed Track Metals' });
    const orders: Commitment[] = [
      // 4 exact on-time orders, 2 late orders
      ...Array.from({ length: 4 }, (_, i) => {
        const orderDate = addDaysISO('2026-05-01', i * 25);
        const promisedDate = addDaysISO(orderDate, 14);
        return makeCommitment({
          id: `c-mx-ok-${i + 1}`,
          supplierId: supplier.id,
          poNumber: `PO-MX-00${i + 1}`,
          orderDate,
          promisedDate,
          actualDeliveryDate: promisedDate,
          deliveredQuantity: 100,
        });
      }),
      makeCommitment({
        id: 'c-mx-late-1',
        supplierId: supplier.id,
        poNumber: 'PO-MX-005',
        orderDate: '2026-09-10',
        promisedDate: '2026-09-24',
        actualDeliveryDate: '2026-09-29',
        deliveredQuantity: 100,
      }),
      makeCommitment({
        id: 'c-mx-late-2',
        supplierId: supplier.id,
        poNumber: 'PO-MX-006',
        orderDate: '2026-10-15',
        promisedDate: '2026-10-29',
        actualDeliveryDate: '2026-11-04',
        deliveredQuantity: 100,
      }),
    ];

    const { decisionSummary } = runPipeline([supplier], orders);
    const dec = decisionSummary.bySupplierId[supplier.id];

    assert.ok(dec.positiveEvidence.length > 0);
    assert.ok(dec.negativeEvidence.length > 0);
    assert.ok(dec.transparency.whyNotStronger && dec.transparency.whyNotStronger.length > 15);
    assert.ok(dec.transparency.whyNotWeaker && dec.transparency.whyNotWeaker.length > 15);
    assert.ok(dec.transparency.influencingSignals.length > 0);
  });

  it('10. clearly separates historical posture from zero active open commitments', () => {
    const supplier = makeSupplier({ id: 'sup-noopen', name: 'Dormant Precision' });
    const orders: Commitment[] = Array.from({ length: 5 }, (_, i) => {
      const orderDate = addDaysISO('2026-04-01', i * 25);
      const promisedDate = addDaysISO(orderDate, 14);
      return makeCommitment({
        id: `c-no-${i + 1}`,
        supplierId: supplier.id,
        poNumber: `PO-NO-00${i + 1}`,
        orderDate,
        promisedDate,
        actualDeliveryDate: promisedDate,
        deliveredQuantity: 100,
      });
    });

    const { decisionSummary } = runPipeline([supplier], orders);
    const dec = decisionSummary.bySupplierId[supplier.id];

    assert.equal(dec.transparency.currentRiskPosture, 'none_open');
    assert.equal(dec.metricsSnapshot.openCommitmentsCount, 0);
    assert.equal(dec.metricsSnapshot.highestOpenRisk, null);
    assert.deepEqual(dec.linkedOpenCommitmentIds, []);
    assert.ok(dec.missingEvidence.some((e) => e.id === 'missing-open-commitments'));
    assert.match(dec.transparency.currentRiskSummary, /zero active open commitments/i);
  });

  it('11. recognizes improving historical delivery trajectory and tempers escalation when no overdue orders exist', () => {
    const supplier = makeSupplier({ id: 'sup-imp', name: 'Turnaround Assemblies' });
    // Early 3 orders severely late (+10, +11, +9), recent 3 orders on-time (+0, +0, -1)
    const delays = [10, 11, 9, 0, 0, -1];
    const orders: Commitment[] = delays.map((delay, i) => {
      const orderDate = addDaysISO('2026-05-01', i * 28);
      const promisedDate = addDaysISO(orderDate, 14);
      return makeCommitment({
        id: `c-imp-${i + 1}`,
        supplierId: supplier.id,
        poNumber: `PO-IMP-00${i + 1}`,
        orderDate,
        promisedDate,
        actualDeliveryDate: addDaysISO(promisedDate, delay),
        deliveredQuantity: 100,
      });
    });

    const { supplierMetrics, promiseIntegrity, decisionSummary } = runPipeline([supplier], orders);
    assert.equal(supplierMetrics[0].trend.direction, 'improving');
    const dec = decisionSummary.bySupplierId[supplier.id];
    assert.ok(dec.positiveEvidence.some((e) => e.id === 'pos-trend-improving'));
    assert.notEqual(dec.category, 'CONSIDER_ALTERNATIVE');

    // Explicit weak-reliability improving supplier with zero overdue POs -> REQUEST_CONFIRMATION (recovery)
    const weakImproving: ComputedSupplierMetrics = {
      ...supplierMetrics[0],
      reliabilityScore: 49,
      riskLevel: 'High Risk',
      overdueCount: 0,
    };
    const decRecovery = evaluateSupplierProcurementDecision({
      supplierMetrics: weakImproving,
      promiseIntegrity: {
        ...promiseIntegrity!.bySupplier[0],
        integrityScore: 70,
        integrityTier: 'Moderate Integrity',
        totalRevisions: 0,
        totalDaysExtended: 0,
        revisedDatesMissedCount: 0,
        averageOriginalSlippage: 4.5,
      },
      openRadarAssessments: [],
    });
    assert.equal(decRecovery.category, 'REQUEST_CONFIRMATION');
    assert.equal(decRecovery.transparency.ruleId, 'RULE_CONFIRM_IMPROVING_RECOVERY');
  });

  it('12. credits justified revised delivery dates that were honored without treating revisions as dishonesty', () => {
    const supplier = makeSupplier({ id: 'sup-revok', name: 'Transparent Tooling' });
    const orders: Commitment[] = Array.from({ length: 5 }, (_, i) => {
      const orderDate = addDaysISO('2026-05-01', i * 28);
      const promisedDate = addDaysISO(orderDate, 14);
      return makeCommitment({
        id: `c-ro-${i + 1}`,
        supplierId: supplier.id,
        poNumber: `PO-RO-00${i + 1}`,
        orderDate,
        promisedDate,
        actualDeliveryDate: promisedDate,
        deliveredQuantity: 100,
      });
    });
    orders.push(
      makeCommitment({
        id: 'c-ro-rev',
        supplierId: supplier.id,
        poNumber: 'PO-RO-006',
        orderDate: '2026-10-20',
        promisedDate: '2026-11-03',
        originalPromisedDate: '2026-11-03',
        revisedDate: '2026-11-06',
        actualDeliveryDate: '2026-11-06',
        deliveredQuantity: 100,
        revisions: [
          {
            id: 'r-ro-1',
            previousDate: '2026-11-03',
            newDate: '2026-11-06',
            reason: 'Customer drawing clarification updated finish spec',
            recordedAt: '2026-10-28T11:00:00.000Z',
          },
        ],
      })
    );

    const { decisionSummary } = runPipeline([supplier], orders);
    const dec = decisionSummary.bySupplierId[supplier.id];
    const revHonored = dec.positiveEvidence.find((e) => e.id === 'pos-revised-dates-honored');
    assert.ok(revHonored);
    assert.match(revHonored.detail, /schedule updates rather than dishonesty/i);
    assert.ok(
      dec.category === 'PROCEED' || dec.category === 'PROCEED_WITH_MONITORING',
      `expected PROCEED or PROCEED_WITH_MONITORING, got ${dec.category}`
    );
  });

  it('13. triggers CONSIDER_ALTERNATIVE on severe multi-signal evidence (n >= 5) and caps n = 4 at LIMIT_EXPOSURE', () => {
    function buildSevereCommitments(supplierId: string, count: number): Commitment[] {
      const list: Commitment[] = [];
      for (let i = 0; i < count; i += 1) {
        const orderDate = addDaysISO('2026-04-01', i * 32);
        const orig = addDaysISO(orderDate, 10);
        const rev1 = addDaysISO(orig, 5);
        const rev2 = addDaysISO(rev1, 5);
        // Worsening late delivery past revised date + partial shipments
        const actual = addDaysISO(rev2, 2 + i * 2);
        list.push(
          makeCommitment({
            id: `c-sev-${supplierId}-${i + 1}`,
            supplierId,
            poNumber: `PO-SEV-${i + 1}`,
            orderDate,
            promisedDate: orig,
            originalPromisedDate: orig,
            revisedDate: rev2,
            actualDeliveryDate: actual,
            orderedQuantity: 100,
            deliveredQuantity: i % 2 === 0 ? 80 : 100,
            hadPartialDelivery: true,
            closedShort: i % 2 === 0,
            revisions: [
              {
                id: `r-s-${supplierId}-${i}-1`,
                previousDate: orig,
                newDate: rev1,
                reason: 'Capacity shortfall',
                recordedAt: `${addDaysISO(orig, -1)}T09:00:00.000Z`,
              },
              {
                id: `r-s-${supplierId}-${i}-2`,
                previousDate: rev1,
                newDate: rev2,
                reason: 'Additional queue slippage',
                recordedAt: `${addDaysISO(rev1, -1)}T09:00:00.000Z`,
              },
            ],
          })
        );
      }
      // Active overdue PO (+8d overdue)
      list.push(
        makeCommitment({
          id: `c-sev-${supplierId}-open`,
          supplierId,
          poNumber: 'PO-SEV-OPEN',
          orderDate: '2026-11-15',
          promisedDate: '2026-11-29',
          deliveredQuantity: 0,
        })
      );
      return list;
    }

    const supSix = makeSupplier({ id: 'sup-sev-6', name: 'Chronic Delay Inc.' });
    const resSix = runPipeline([supSix], buildSevereCommitments(supSix.id, 6));
    const decSix = resSix.decisionSummary.bySupplierId[supSix.id];
    assert.equal(decSix.category, 'CONSIDER_ALTERNATIVE');
    assert.equal(decSix.transparency.ruleId, 'RULE_CONSIDER_ALTERNATIVE_MULTI_SIGNAL');
    assert.equal(decSix.severity, 'critical');

    const supFour = makeSupplier({ id: 'sup-sev-4', name: 'Short Sample Severe Inc.' });
    const resFour = runPipeline([supFour], buildSevereCommitments(supFour.id, 4));
    const decFour = resFour.decisionSummary.bySupplierId[supFour.id];
    assert.equal(decFour.category, 'LIMIT_EXPOSURE');
    assert.match(decFour.transparency.whyNotStronger ?? '', /below 5 completed deliveries/i);
  });

  it('14. ensures full evidence traceability and zero fabricated probability forecasts across all decisions', () => {
    const demo = createDemoWorkspace(ANCHOR_TODAY);
    const commitmentMap = new Map(demo.commitments.map((c) => [c.id, c]));
    const { decisionSummary } = runPipeline(demo.suppliers, demo.commitments, {
      scoringConfig: demo.scoringConfig,
      promiseIntegrityConfig: demo.promiseIntegrityConfig,
    });

    const probabilityPatterns = [
      /\d+\s*%\s*(chance|probability|likelihood|odds)/i,
      /\bprobability\s+(of|is|=)\s*\d/i,
      /\bp\s*=\s*0\.\d+/i,
      /\bguaranteed to\b/i,
    ];

    for (const dec of decisionSummary.bySupplier) {
      const allEvidence = [
        ...dec.positiveEvidence,
        ...dec.negativeEvidence,
        ...dec.missingEvidence,
      ];
      assert.ok(allEvidence.length > 0, `expected evidence for ${dec.supplierName}`);
      for (const item of allEvidence) {
        assert.ok(item.id.trim().length > 0);
        assert.ok(item.label.trim().length > 0);
        assert.ok(item.detail.trim().length > 0);
        assert.ok(item.metricKey.trim().length > 0);
        assert.ok(item.metricValue.trim().length > 0);
        assert.ok(item.source.trim().length > 0);
        if (item.commitmentId) {
          const matched = commitmentMap.get(item.commitmentId);
          assert.ok(matched, `unknown commitmentId ${item.commitmentId}`);
          assert.equal(item.poNumber, matched.poNumber);
        }
      }

      for (const text of collectDecisionTexts(dec)) {
        for (const pattern of probabilityPatterns) {
          assert.doesNotMatch(text, pattern, `fabricated probability in "${text}"`);
        }
      }
    }
  });

  it('15. produces deterministically identical outputs and fingerprints, and filters foreign radar assessments', () => {
    const demo = createDemoWorkspace(ANCHOR_TODAY);
    const runA = runPipeline(demo.suppliers, demo.commitments, {
      scoringConfig: demo.scoringConfig,
      promiseIntegrityConfig: demo.promiseIntegrityConfig,
    });
    const runB = runPipeline(demo.suppliers, demo.commitments, {
      scoringConfig: demo.scoringConfig,
      promiseIntegrityConfig: demo.promiseIntegrityConfig,
    });

    assert.deepEqual(runA.decisionSummary, runB.decisionSummary);
    for (const dec of runA.decisionSummary.bySupplier) {
      assert.equal(
        buildDecisionFingerprint(dec),
        buildDecisionFingerprint(runB.decisionSummary.bySupplierId[dec.supplierId])
      );
    }

    // Foreign open radar assessments passed into single-supplier evaluator are safely ignored
    const kestrelMetrics = runA.supplierMetrics.find((m) => m.supplier.id === 'sup-kestrel')!;
    const kestrelPi = runA.promiseIntegrity!.bySupplier.find((p) => p.supplierId === 'sup-kestrel')!;
    const foreignOnly = runA.radarSummary.assessments.filter((a) => a.supplierId !== 'sup-kestrel');
    const kestrelWithForeign = evaluateSupplierProcurementDecision({
      supplierMetrics: kestrelMetrics,
      promiseIntegrity: kestrelPi,
      openRadarAssessments: foreignOnly,
    });
    assert.equal(kestrelWithForeign.metricsSnapshot.openCommitmentsCount, 0);
    assert.deepEqual(kestrelWithForeign.linkedOpenCommitmentIds, []);

    // Mutating a commitment updates the fingerprint
    const mutated = demo.commitments.map((c) =>
      c.poNumber === 'PO-2026-1136' ? { ...c, actualDeliveryDate: '2026-11-30' } : c
    );
    const runC = runPipeline(demo.suppliers, mutated, {
      scoringConfig: demo.scoringConfig,
      promiseIntegrityConfig: demo.promiseIntegrityConfig,
    });
    assert.notEqual(
      buildDecisionFingerprint(runA.decisionSummary.bySupplierId['sup-atlas']),
      buildDecisionFingerprint(runC.decisionSummary.bySupplierId['sup-atlas'])
    );
  });

  it('16. evaluates all 7 demo suppliers accurately while preserving Feature 1 & Feature 2 source scores', () => {
    const demo = createDemoWorkspace(ANCHOR_TODAY);
    const { supplierMetrics, promiseIntegrity, decisionSummary } = runPipeline(
      demo.suppliers,
      demo.commitments,
      {
        scoringConfig: demo.scoringConfig,
        promiseIntegrityConfig: demo.promiseIntegrityConfig,
      }
    );

    assert.equal(decisionSummary.totalSuppliers, 7);
    const sumCounts =
      decisionSummary.proceedCount +
      decisionSummary.proceedWithMonitoringCount +
      decisionSummary.requestConfirmationCount +
      decisionSummary.limitExposureCount +
      decisionSummary.considerAlternativeCount +
      decisionSummary.insufficientEvidenceCount;
    assert.equal(sumCounts, 7);
    assert.equal(
      decisionSummary.attentionRequiredCount,
      decisionSummary.considerAlternativeCount +
        decisionSummary.limitExposureCount +
        decisionSummary.requestConfirmationCount
    );

    assert.equal(decisionSummary.bySupplierId['sup-kestrel'].category, 'PROCEED');
    assert.equal(decisionSummary.bySupplierId['sup-vanguard'].category, 'PROCEED');
    assert.equal(decisionSummary.bySupplierId['sup-solstice'].category, 'INSUFFICIENT_EVIDENCE');

    const atlas = decisionSummary.bySupplierId['sup-atlas'];
    assert.ok(
      atlas.category === 'LIMIT_EXPOSURE' || atlas.category === 'CONSIDER_ALTERNATIVE',
      `expected Atlas to be LIMIT_EXPOSURE or CONSIDER_ALTERNATIVE, got ${atlas.category}`
    );
    assert.ok(atlas.negativeEvidence.some((e) => e.poNumber === 'PO-2026-1136'));

    const northstar = decisionSummary.bySupplierId['sup-northstar'];
    assert.ok(
      northstar.category === 'CONSIDER_ALTERNATIVE' || northstar.category === 'LIMIT_EXPOSURE',
      `expected Northstar to be CONSIDER_ALTERNATIVE or LIMIT_EXPOSURE, got ${northstar.category}`
    );

    const redwood = decisionSummary.bySupplierId['sup-redwood'];
    assert.ok(redwood.positiveEvidence.some((e) => e.id === 'pos-trend-improving'));

    // Exact source-of-truth score reuse (zero divergence from underlying engines)
    for (const sm of supplierMetrics) {
      const pi = promiseIntegrity!.bySupplier.find((p) => p.supplierId === sm.supplier.id)!;
      const dec = decisionSummary.bySupplierId[sm.supplier.id];
      assert.equal(dec.metricsSnapshot.reliabilityScore, sm.reliabilityScore);
      assert.equal(
        dec.metricsSnapshot.promiseIntegrityScore,
        pi.hasSufficientData ? pi.integrityScore : null
      );
      assert.equal(dec.metricsSnapshot.promiseIntegrityTier, pi.integrityTier);
    }
  });

  it('17. remains 100% compatible with legacy v1 JSON workspace backups without altering WorkspaceState', () => {
    const legacyBackup = {
      version: 1,
      suppliers: [
        {
          id: 'sup-leg-dec',
          name: 'Heritage Stamping Co.',
          category: 'CNC & Metalwork',
        },
      ],
      commitments: [
        {
          id: 'c-ld-1',
          supplierId: 'sup-leg-dec',
          poNumber: 'PO-LD-01',
          itemDescription: 'Stamped housing',
          orderedQuantity: 100,
          deliveredQuantity: 100,
          orderDate: '2026-08-01',
          promisedDate: '2026-08-15',
          actualDeliveryDate: '2026-08-15',
        },
        {
          id: 'c-ld-2',
          supplierId: 'sup-leg-dec',
          poNumber: 'PO-LD-02',
          itemDescription: 'Stamped bracket',
          orderedQuantity: 100,
          deliveredQuantity: 100,
          orderDate: '2026-09-01',
          promisedDate: '2026-09-15',
          actualDeliveryDate: '2026-09-16',
        },
        {
          id: 'c-ld-3',
          supplierId: 'sup-leg-dec',
          poNumber: 'PO-LD-03',
          itemDescription: 'Stamped flange',
          orderedQuantity: 100,
          deliveredQuantity: 100,
          orderDate: '2026-10-01',
          promisedDate: '2026-10-15',
          revisedDate: '2026-10-20',
          actualDeliveryDate: '2026-10-19',
          revisions: [],
        },
      ],
    };

    const imported = validateWorkspaceImport(legacyBackup);
    assert.equal(imported.ok, true);
    if (!imported.ok) return;

    const { decisionSummary } = runPipeline(imported.state.suppliers, imported.state.commitments, {
      scoringConfig: imported.state.scoringConfig,
      promiseIntegrityConfig: imported.state.promiseIntegrityConfig,
    });
    const dec = decisionSummary.bySupplierId['sup-leg-dec'];
    assert.ok(dec);
    assert.equal(dec.supplierName, 'Heritage Stamping Co.');
    assert.ok(dec.actions.length > 0);
    assert.equal('decisionBriefs' in imported.state, false);
  });
});
