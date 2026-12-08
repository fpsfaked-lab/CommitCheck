import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_SCORING_CONFIG,
  type Commitment,
  type CommitmentRadarRiskLevel,
  type ScoringConfig,
  type Supplier,
} from '../../types/domain';
import {
  computeCommitmentMetrics,
  computeSupplierMetrics,
} from '../intelligence';
import {
  computeCommitmentRiskRadar,
  evaluateOpenCommitmentRisk,
} from '../commitmentRiskRadar';
import { createDemoWorkspace } from '../../data/demoData';
import { validateWorkspaceImport } from '../../utils/storage';

const ANCHOR_TODAY = '2026-12-07';

function makeSupplier(overrides: Partial<Supplier> = {}): Supplier {
  return {
    id: overrides.id ?? 'sup-test',
    code: overrides.code ?? 'TST-01',
    name: overrides.name ?? 'Test Precision Co.',
    category: overrides.category ?? 'CNC & Metalwork',
    contactName: 'Alex Morgan',
    contactEmail: 'alex@testprecision.example',
    contactPhone: '+1-555-0100',
    location: 'Cleveland, OH',
    targetLeadTimeDays: 14,
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeCommitment(overrides: Partial<Commitment> = {}): Commitment {
  const id = overrides.id ?? 'cmt-test';
  const promisedDate = overrides.promisedDate ?? '2026-12-15';
  return {
    id,
    supplierId: overrides.supplierId ?? 'sup-test',
    poNumber: overrides.poNumber ?? `PO-${id.toUpperCase()}`,
    itemDescription: overrides.itemDescription ?? 'Precision machined housing',
    orderedQuantity: overrides.orderedQuantity ?? 100,
    deliveredQuantity: overrides.deliveredQuantity ?? 0,
    unit: overrides.unit ?? 'pcs',
    orderDate: overrides.orderDate ?? '2026-11-20',
    promisedDate,
    revisedDate: overrides.revisedDate,
    actualDeliveryDate: overrides.actualDeliveryDate,
    hadPartialDelivery: overrides.hadPartialDelivery ?? false,
    closedShort: overrides.closedShort ?? false,
    notes: overrides.notes ?? '',
    evidenceRef: overrides.evidenceRef ?? '',
    revisions: overrides.revisions ?? [],
    receipts: overrides.receipts ?? [],
    createdAt: '2026-11-20T00:00:00.000Z',
    updatedAt: '2026-11-20T00:00:00.000Z',
  };
}

function makeCompletedHistory(
  supplierId: string,
  records: Array<{
    promised: string;
    actual: string;
    partial?: boolean;
    revised?: string;
  }>
): Commitment[] {
  return records.map((r, idx) =>
    makeCommitment({
      id: `${supplierId}-hist-${idx + 1}`,
      supplierId,
      poNumber: `PO-H-${supplierId}-${idx + 1}`,
      promisedDate: r.promised,
      revisedDate: r.revised,
      actualDeliveryDate: r.actual,
      orderedQuantity: 100,
      deliveredQuantity: 100,
      hadPartialDelivery: Boolean(r.partial),
      revisions: r.revised
        ? [
            {
              id: `rev-${idx}`,
              previousDate: r.promised,
              newDate: r.revised,
              reason: 'Supplier schedule adjustment',
              recordedAt: `${r.promised}T12:00:00.000Z`,
            },
          ]
        : [],
    })
  );
}

function runRadar(
  suppliers: Supplier[],
  commitments: Commitment[],
  config: ScoringConfig = DEFAULT_SCORING_CONFIG,
  todayISO: string = ANCHOR_TODAY
) {
  const supplierById = new Map(suppliers.map((s) => [s.id, s]));
  const computedCommitments = commitments.map((c) =>
    computeCommitmentMetrics(c, supplierById.get(c.supplierId), config, todayISO)
  );
  const supplierMetrics = suppliers.map((s) =>
    computeSupplierMetrics(s, computedCommitments, config)
  );
  return {
    computedCommitments,
    supplierMetrics,
    radar: computeCommitmentRiskRadar(
      computedCommitments,
      supplierMetrics,
      config,
      todayISO
    ),
  };
}

describe('Commitment Risk Radar — demo dataset scenarios', () => {
  it('evaluates exactly the 9 open commitments, excludes all 48 completed records, and preserves tier totals', () => {
    const demo = createDemoWorkspace(ANCHOR_TODAY);
    assert.equal(demo.suppliers.length, 7);
    assert.equal(demo.commitments.length, 57);

    const { computedCommitments, radar } = runRadar(
      demo.suppliers,
      demo.commitments,
      demo.scoringConfig,
      ANCHOR_TODAY
    );

    const completedCount = computedCommitments.filter((c) => c.isEvaluated).length;
    assert.equal(completedCount, 48);
    assert.equal(radar.totalOpen, 9);
    assert.equal(radar.overdueCount, 2);

    const tierSum =
      radar.criticalCount +
      radar.elevatedCount +
      radar.watchCount +
      radar.lowCount +
      radar.insufficientDataCount;
    assert.equal(tierSum, radar.totalOpen);

    // Confirm no completed commitment leaked into the radar
    for (const assessment of radar.assessments) {
      assert.equal(assessment.computedCommitment.isActive, true);
    }
  });

  it('orders assessments strictly by risk tier priority and urgency descending', () => {
    const demo = createDemoWorkspace(ANCHOR_TODAY);
    const { radar } = runRadar(
      demo.suppliers,
      demo.commitments,
      demo.scoringConfig,
      ANCHOR_TODAY
    );

    const tierOrder: Record<CommitmentRadarRiskLevel, number> = {
      Critical: 0,
      Elevated: 1,
      Watch: 2,
      'Insufficient Data': 3,
      Low: 4,
    };

    for (let i = 1; i < radar.assessments.length; i += 1) {
      const prev = radar.assessments[i - 1];
      const curr = radar.assessments[i];
      assert.ok(
        prev.priorityRank >= curr.priorityRank,
        `Expected ${prev.poNumber} (${prev.priorityRank}) >= ${curr.poNumber} (${curr.priorityRank})`
      );
      assert.ok(
        tierOrder[prev.riskLevel] <= tierOrder[curr.riskLevel],
        `Expected tier ${prev.riskLevel} before ${curr.riskLevel}`
      );
    }
  });

  it('classifies Atlas overdue, Northstar overdue partial, and Atlas upcoming POs as Critical', () => {
    const demo = createDemoWorkspace(ANCHOR_TODAY);
    const { radar } = runRadar(
      demo.suppliers,
      demo.commitments,
      demo.scoringConfig,
      ANCHOR_TODAY
    );
    const byPO = new Map(radar.assessments.map((a) => [a.poNumber, a]));

    const atlasOverdue = byPO.get('PO-2026-1149');
    assert.ok(atlasOverdue, 'Expected PO-2026-1149 in radar');
    assert.equal(atlasOverdue.riskLevel, 'Critical');
    assert.equal(atlasOverdue.isOverdue, true);
    assert.equal(atlasOverdue.actionPriority, 'Immediate');
    assert.ok(atlasOverdue.evidence.some((e) => e.factor === 'overdue_self'));

    const northstarOverdue = byPO.get('PO-2026-1152');
    assert.ok(northstarOverdue, 'Expected PO-2026-1152 in radar');
    assert.equal(northstarOverdue.riskLevel, 'Critical');
    assert.equal(northstarOverdue.isOverdue, true);
    assert.equal(northstarOverdue.isCurrentlyPartial, true);
    assert.equal(northstarOverdue.actionPriority, 'Immediate');

    const atlasUpcoming = byPO.get('PO-2026-1163');
    assert.ok(atlasUpcoming, 'Expected PO-2026-1163 in radar');
    assert.equal(atlasUpcoming.isOverdue, false);
    assert.equal(atlasUpcoming.daysUntilDue, 6);
    assert.equal(atlasUpcoming.riskLevel, 'Critical');
    assert.ok(atlasUpcoming.inputs.currentConsecutiveDelays >= 3);
    assert.equal(atlasUpcoming.inputs.trendDirection, 'worsening');
    assert.equal(atlasUpcoming.inputs.otherOverdueCount, 1);
    assert.ok(
      atlasUpcoming.evidence.some((e) => e.factor === 'supplier_overdue_load')
    );

    const northstarUpcoming = byPO.get('PO-2026-1164');
    assert.ok(northstarUpcoming, 'Expected PO-2026-1164 in radar');
    assert.equal(northstarUpcoming.isOverdue, false);
    assert.equal(northstarUpcoming.daysUntilDue, 9);
    assert.ok(
      northstarUpcoming.riskLevel === 'Critical' ||
        northstarUpcoming.riskLevel === 'Elevated'
    );
    assert.ok(
      northstarUpcoming.evidence.some((e) => e.factor === 'partial_frequency')
    );
  });

  it('classifies reliable suppliers as Low, improving Redwood as Watch, and under-sampled Solstice as Insufficient Data', () => {
    const demo = createDemoWorkspace(ANCHOR_TODAY);
    const { radar } = runRadar(
      demo.suppliers,
      demo.commitments,
      demo.scoringConfig,
      ANCHOR_TODAY
    );

    const kestrelOpen = radar.assessments.filter((a) => a.supplierId === 'sup-kestrel');
    assert.ok(kestrelOpen.length >= 1);
    for (const a of kestrelOpen) {
      assert.equal(a.riskLevel, 'Low');
      assert.equal(a.confidence, 'High');
      assert.equal(a.actionPriority, 'Monitor');
    }

    const redwoodOpen = radar.assessments.filter((a) => a.supplierId === 'sup-redwood');
    assert.ok(redwoodOpen.length >= 1);
    for (const a of redwoodOpen) {
      assert.equal(a.inputs.trendDirection, 'improving');
      assert.equal(a.inputs.currentConsecutiveDelays, 0);
      assert.equal(a.riskLevel, 'Watch');
      assert.ok(
        a.evidence.some(
          (e) => e.factor === 'recent_trend' && e.severity === 'low'
        )
      );
    }

    const solsticeOpen = radar.assessments.filter((a) => a.supplierId === 'sup-solstice');
    assert.ok(solsticeOpen.length >= 1);
    for (const a of solsticeOpen) {
      assert.equal(a.riskLevel, 'Insufficient Data');
      assert.equal(a.confidence, 'Insufficient');
      assert.equal(a.sampleSize, 2);
      assert.ok(a.evidence.some((e) => e.factor === 'sample_size'));
    }
  });

  it('never fabricates numeric delay probabilities in headlines, actions, rationales, or evidence', () => {
    const demo = createDemoWorkspace(ANCHOR_TODAY);
    const { radar } = runRadar(
      demo.suppliers,
      demo.commitments,
      demo.scoringConfig,
      ANCHOR_TODAY
    );

    const forbiddenProbabilityPattern =
      /\b\d+(?:\.\d+)?%\s*(?:chance|probability|likelihood|risk of delay|odds)\b/i;

    for (const a of radar.assessments) {
      const texts = [
        a.headline,
        a.recommendedAction,
        a.actionRationale,
        a.confidenceNote,
        ...a.evidence.flatMap((e) => [e.label, e.detail, e.metricValue]),
      ];
      for (const text of texts) {
        assert.equal(
          forbiddenProbabilityPattern.test(text),
          false,
          `Found prohibited probability wording in "${text}"`
        );
      }
    }
  });
});

describe('Commitment Risk Radar — deterministic rule unit tests', () => {
  it('never hides an already-overdue commitment behind Insufficient Data', () => {
    const sup = makeSupplier({ id: 'sup-new', name: 'New Trial Foundry' });
    const history = makeCompletedHistory('sup-new', [
      { promised: '2026-10-10', actual: '2026-10-10' },
    ]);
    const mildOverdue = makeCommitment({
      id: 'cmt-mild',
      supplierId: 'sup-new',
      poNumber: 'PO-MILD',
      promisedDate: '2026-12-05', // 2 days overdue
    });
    const severeOverdue = makeCommitment({
      id: 'cmt-severe',
      supplierId: 'sup-new',
      poNumber: 'PO-SEVERE',
      promisedDate: '2026-12-01', // 6 days overdue
    });
    const upcoming = makeCommitment({
      id: 'cmt-upcoming',
      supplierId: 'sup-new',
      poNumber: 'PO-UP',
      promisedDate: '2026-12-20', // 13 days away
    });

    const { radar } = runRadar(
      [sup],
      [...history, mildOverdue, severeOverdue, upcoming]
    );
    const byPO = new Map(radar.assessments.map((a) => [a.poNumber, a]));

    assert.equal(byPO.get('PO-MILD')?.riskLevel, 'Elevated');
    assert.equal(byPO.get('PO-MILD')?.confidence, 'Insufficient');

    assert.equal(byPO.get('PO-SEVERE')?.riskLevel, 'Critical');
    assert.equal(byPO.get('PO-SEVERE')?.confidence, 'Insufficient');

    assert.equal(byPO.get('PO-UP')?.riskLevel, 'Insufficient Data');
    assert.equal(byPO.get('PO-UP')?.confidence, 'Insufficient');
  });

  it('escalates an overdue partial shipment on an under-sampled supplier directly to Critical', () => {
    const sup = makeSupplier({ id: 'sup-zero', name: 'Zero History Supply' });
    const partialOverdue = makeCommitment({
      id: 'cmt-po',
      supplierId: 'sup-zero',
      poNumber: 'PO-PART-OD',
      promisedDate: '2026-12-06', // 1 day overdue, partial
      orderedQuantity: 500,
      deliveredQuantity: 200,
      hadPartialDelivery: true,
    });

    const { radar } = runRadar([sup], [partialOverdue]);
    assert.equal(radar.assessments[0].riskLevel, 'Critical');
    assert.equal(radar.assessments[0].confidence, 'Insufficient');
    assert.equal(radar.assessments[0].sampleSize, 0);
  });

  it('elevates upcoming commitments when historical partial delivery frequency is high (>= 40%)', () => {
    const sup = makeSupplier({ id: 'sup-part', name: 'SplitShip Industries' });
    // 5 on-time deliveries, 3 with partial shipments (60% partial frequency)
    const history = makeCompletedHistory('sup-part', [
      { promised: '2026-07-10', actual: '2026-07-10', partial: true },
      { promised: '2026-08-10', actual: '2026-08-10', partial: false },
      { promised: '2026-09-10', actual: '2026-09-10', partial: true },
      { promised: '2026-10-10', actual: '2026-10-10', partial: true },
      { promised: '2026-11-10', actual: '2026-11-10', partial: false },
    ]);
    const openFull = makeCommitment({
      id: 'cmt-open-full',
      supplierId: 'sup-part',
      poNumber: 'PO-OPEN-FULL',
      promisedDate: '2026-12-22',
    });
    const openPartial = makeCommitment({
      id: 'cmt-open-part',
      supplierId: 'sup-part',
      poNumber: 'PO-OPEN-PART',
      promisedDate: '2026-12-22',
      orderedQuantity: 200,
      deliveredQuantity: 100,
      hadPartialDelivery: true,
    });

    const { radar } = runRadar([sup], [...history, openFull, openPartial]);
    const byPO = new Map(radar.assessments.map((a) => [a.poNumber, a]));

    const fullAssessment = byPO.get('PO-OPEN-FULL')!;
    assert.equal(fullAssessment.riskLevel, 'Watch');
    assert.ok(
      fullAssessment.evidence.some(
        (e) => e.factor === 'partial_frequency' && e.severity === 'high'
      )
    );

    const partialAssessment = byPO.get('PO-OPEN-PART')!;
    assert.equal(partialAssessment.riskLevel, 'Elevated');
    assert.ok(
      partialAssessment.evidence.some((e) => e.factor === 'partial_open')
    );
  });

  it('elevates an otherwise reliable supplier upcoming PO when concurrent overdue backlog exists', () => {
    const sup = makeSupplier({ id: 'sup-backlog', name: 'CleanButBackedUp Ltd' });
    const history = makeCompletedHistory('sup-backlog', [
      { promised: '2026-08-01', actual: '2026-08-01' },
      { promised: '2026-09-01', actual: '2026-08-31' },
      { promised: '2026-10-01', actual: '2026-10-01' },
      { promised: '2026-11-01', actual: '2026-11-01' },
    ]);
    const overdue1 = makeCommitment({
      id: 'od-1',
      supplierId: 'sup-backlog',
      poNumber: 'PO-OD-1',
      promisedDate: '2026-12-04',
    });
    const overdue2 = makeCommitment({
      id: 'od-2',
      supplierId: 'sup-backlog',
      poNumber: 'PO-OD-2',
      promisedDate: '2026-12-03',
    });
    const upcoming = makeCommitment({
      id: 'up-1',
      supplierId: 'sup-backlog',
      poNumber: 'PO-UP-1',
      promisedDate: '2026-12-20',
    });

    const { radar } = runRadar([sup], [...history, overdue1, overdue2, upcoming]);
    const up = radar.assessments.find((a) => a.poNumber === 'PO-UP-1')!;
    assert.equal(up.inputs.otherOverdueCount, 2);
    assert.equal(up.riskLevel, 'Watch');
    assert.ok(
      up.evidence.some(
        (e) => e.factor === 'supplier_overdue_load' && e.severity === 'high'
      )
    );
  });

  it('places a clean supplier upcoming PO on Watch when its promised date has already slipped via revision', () => {
    const sup = makeSupplier({ id: 'sup-rev', name: 'Steady Parts Inc' });
    const history = makeCompletedHistory('sup-rev', [
      { promised: '2026-08-01', actual: '2026-08-01' },
      { promised: '2026-09-01', actual: '2026-09-01' },
      { promised: '2026-10-01', actual: '2026-10-01' },
      { promised: '2026-11-01', actual: '2026-11-01' },
    ]);
    const revisedOpen = makeCommitment({
      id: 'rev-open',
      supplierId: 'sup-rev',
      poNumber: 'PO-REV-OPEN',
      promisedDate: '2026-12-12',
      revisedDate: '2026-12-21',
      revisions: [
        {
          id: 'r1',
          previousDate: '2026-12-12',
          newDate: '2026-12-21',
          reason: 'Heat-treat queue delay',
          recordedAt: '2026-12-05T10:00:00.000Z',
        },
      ],
    });

    const { radar } = runRadar([sup], [...history, revisedOpen]);
    const item = radar.assessments[0];
    assert.equal(item.riskLevel, 'Watch');
    assert.equal(item.hasRevisedDate, true);
    assert.equal(item.revisionSlipDays, 9);
    assert.ok(
      item.evidence.some(
        (e) => e.factor === 'date_revision' && e.severity === 'moderate'
      )
    );
  });

  it('caps actively improving supplier below Critical (Watch >7d out, Elevated <=7d out with >=2 high signals)', () => {
    const sup = makeSupplier({ id: 'sup-imp', name: 'Turnaround Metals' });
    // Earlier half heavily delayed (+12d, +10d, +8d), recent half on time (0d, 0d, 0d)
    // OTD = 50% (<60% -> high), avg delay = +5.0d (>=5 -> high), streak = 0, trend = improving (-10d shift)
    const history = makeCompletedHistory('sup-imp', [
      { promised: '2026-06-01', actual: '2026-06-13' },
      { promised: '2026-07-01', actual: '2026-07-11' },
      { promised: '2026-08-01', actual: '2026-08-09' },
      { promised: '2026-09-01', actual: '2026-09-01' },
      { promised: '2026-10-01', actual: '2026-10-01' },
      { promised: '2026-11-01', actual: '2026-11-01' },
    ]);
    const farOpen = makeCommitment({
      id: 'far',
      supplierId: 'sup-imp',
      poNumber: 'PO-FAR',
      promisedDate: '2026-12-25', // 18d out
    });
    const nearOpen = makeCommitment({
      id: 'near',
      supplierId: 'sup-imp',
      poNumber: 'PO-NEAR',
      promisedDate: '2026-12-12', // 5d out
    });

    const { radar } = runRadar([sup], [...history, farOpen, nearOpen]);
    const byPO = new Map(radar.assessments.map((a) => [a.poNumber, a]));

    assert.equal(byPO.get('PO-FAR')?.riskLevel, 'Watch');
    assert.equal(byPO.get('PO-NEAR')?.riskLevel, 'Elevated');
    assert.notEqual(byPO.get('PO-NEAR')?.riskLevel, 'Critical');
  });

  it('responds dynamically to ScoringConfig minSampleSize and varianceBaseline changes', () => {
    const sup = makeSupplier({ id: 'sup-cfg', name: 'Configurable Supply' });
    // Delivered late vs original (+6d), on-time vs revised (0d)
    const history = makeCompletedHistory('sup-cfg', [
      { promised: '2026-08-01', revised: '2026-08-07', actual: '2026-08-07' },
      { promised: '2026-09-01', revised: '2026-09-07', actual: '2026-09-07' },
      { promised: '2026-10-01', revised: '2026-10-07', actual: '2026-10-07' },
      { promised: '2026-11-01', revised: '2026-11-07', actual: '2026-11-07' },
    ]);
    const open = makeCommitment({
      id: 'open-cfg',
      supplierId: 'sup-cfg',
      poNumber: 'PO-CFG',
      promisedDate: '2026-12-18',
    });

    const originalRun = runRadar([sup], [...history, open], {
      ...DEFAULT_SCORING_CONFIG,
      varianceBaseline: 'original',
      minSampleSize: 3,
    });
    assert.equal(originalRun.radar.assessments[0].riskLevel, 'Critical');

    const revisedRun = runRadar([sup], [...history, open], {
      ...DEFAULT_SCORING_CONFIG,
      varianceBaseline: 'revised',
      minSampleSize: 3,
    });
    assert.equal(revisedRun.radar.assessments[0].riskLevel, 'Low');

    const highThresholdRun = runRadar([sup], [...history, open], {
      ...DEFAULT_SCORING_CONFIG,
      varianceBaseline: 'original',
      minSampleSize: 6,
    });
    assert.equal(
      highThresholdRun.radar.assessments[0].riskLevel,
      'Insufficient Data'
    );
  });

  it('handles empty workspace, all-completed records, and undefined supplierMetrics gracefully', () => {
    const empty = runRadar([], []);
    assert.equal(empty.radar.totalOpen, 0);
    assert.deepEqual(empty.radar.assessments, []);

    const sup = makeSupplier({ id: 'sup-done' });
    const history = makeCompletedHistory('sup-done', [
      { promised: '2026-10-01', actual: '2026-10-01' },
      { promised: '2026-11-01', actual: '2026-11-01' },
      { promised: '2026-11-15', actual: '2026-11-15' },
    ]);
    const allDone = runRadar([sup], history);
    assert.equal(allDone.radar.totalOpen, 0);

    const orphan = makeCommitment({
      id: 'cmt-orphan',
      supplierId: 'missing-sup',
      promisedDate: '2026-12-20',
    });
    const computedOrphan = computeCommitmentMetrics(
      orphan,
      undefined,
      DEFAULT_SCORING_CONFIG,
      ANCHOR_TODAY
    );
    const evaluated = evaluateOpenCommitmentRisk(
      computedOrphan,
      undefined,
      DEFAULT_SCORING_CONFIG,
      ANCHOR_TODAY
    );
    assert.equal(evaluated.riskLevel, 'Insufficient Data');
    assert.equal(evaluated.confidence, 'Insufficient');
    assert.equal(evaluated.sampleSize, 0);
  });

  it('orders evidence from highest severity to lowest severity', () => {
    const demo = createDemoWorkspace(ANCHOR_TODAY);
    const { radar } = runRadar(
      demo.suppliers,
      demo.commitments,
      demo.scoringConfig,
      ANCHOR_TODAY
    );
    const sevRank = { high: 0, moderate: 1, info: 2, low: 3 } as const;

    for (const assessment of radar.assessments) {
      for (let i = 1; i < assessment.evidence.length; i += 1) {
        assert.ok(
          sevRank[assessment.evidence[i - 1].severity] <=
            sevRank[assessment.evidence[i].severity],
          `Evidence out of severity order on ${assessment.poNumber}`
        );
      }
    }
  });

  it('preserves JSON backup/import compatibility for both legacy v1 and upgraded demo exports', () => {
    const demo = createDemoWorkspace(ANCHOR_TODAY);
    const cloned: unknown = JSON.parse(JSON.stringify(demo));
    const imported = validateWorkspaceImport(cloned);
    assert.equal(imported.ok, true);
    if (imported.ok) {
      assert.equal(imported.state.suppliers.length, 7);
      assert.equal(imported.state.commitments.length, 57);
    }

    // Minimal legacy v1 snapshot without optional fields
    const legacy = {
      version: 1,
      suppliers: [{ id: 's1', name: 'Legacy Foundry' }],
      commitments: [
        {
          id: 'c1',
          supplierId: 's1',
          poNumber: 'PO-LEG-1',
          promisedDate: '2026-12-18',
          orderedQuantity: 50,
        },
      ],
    };
    const legacyResult = validateWorkspaceImport(legacy);
    assert.equal(legacyResult.ok, true);
    if (legacyResult.ok) {
      const { radar } = runRadar(
        legacyResult.state.suppliers,
        legacyResult.state.commitments,
        legacyResult.state.scoringConfig,
        ANCHOR_TODAY
      );
      assert.equal(radar.totalOpen, 1);
      assert.equal(radar.assessments[0].riskLevel, 'Insufficient Data');
    }
  });
});
