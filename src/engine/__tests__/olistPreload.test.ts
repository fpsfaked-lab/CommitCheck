import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  PRELOADED_OLIST_CSV_URL,
  PRELOADED_OLIST_FILE_NAME,
  buildInitialOlistWorkspaceFromCsv,
  resolveInitialPublicWorkspaceSession,
} from '../initialPublicDataset.ts';
import {
  OLIST_PROVENANCE_DISCLOSURE,
  detectOlistProvenance,
  resolveAuditImportedRecordCount,
  resolveAuditSupplierCount,
  shouldShowOlistReportDisclosure,
} from '../dataSourceState.ts';
import {
  computeCommitmentMetrics,
  computeDashboardMetrics,
  computeSupplierMetrics,
} from '../intelligence.ts';
import { computePortfolioPromiseIntegrity } from '../promiseIntegrity.ts';
import { computeCommitmentRiskRadar } from '../commitmentRiskRadar.ts';
import { computePortfolioProcurementDecisions } from '../procurementDecision.ts';
import {
  ACTIVE_MODE_KEY,
  REAL_WORKSPACE_KEY,
  STORAGE_KEY,
  commitRealWorkspaceSession,
  createEmptyWorkspace,
  hasExistingSavedWorkspace,
  loadWorkspaceSession,
  returnToRealSession,
  saveActiveWorkspaceMode,
  saveWorkspaceState,
  saveWorkspaceStatePair,
  switchToDemoSession,
} from '../../utils/storage.ts';
import type { ComputedCommitment, WorkspaceState } from '../../types/domain.ts';

const OLIST_CSV_DISK_PATH = path.resolve(
  process.cwd(),
  'public',
  PRELOADED_OLIST_CSV_URL.replace(/^\/+/, '')
);
const OLIST_CSV_TEXT = fs.readFileSync(OLIST_CSV_DISK_PATH, 'utf8');

async function withMockLocalStorage(
  run: (store: Map<string, string>) => Promise<void> | void,
  options?: { maxTotalChars?: number }
): Promise<void> {
  const store = new Map<string, string>();
  const totalChars = () => {
    let sum = 0;
    for (const [k, v] of store.entries()) sum += k.length + v.length;
    return sum;
  };
  const mockStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      const str = String(value);
      if (options?.maxTotalChars !== undefined) {
        const prevLen = store.has(key) ? key.length + store.get(key)!.length : 0;
        const nextTotal = totalChars() - prevLen + key.length + str.length;
        if (nextTotal > options.maxTotalChars) {
          throw new DOMException('QuotaExceededError', 'QuotaExceededError');
        }
      }
      store.set(key, str);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  };

  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { localStorage: mockStorage };
  try {
    await run(store);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
}

function makeCustomUserWorkspace(label: string): WorkspaceState {
  const now = '2026-11-15T10:00:00.000Z';
  return {
    ...createEmptyWorkspace(),
    dataSource: 'real_csv',
    suppliers: [
      {
        id: 'sup-custom-1',
        code: 'CUST-01',
        name: label,
        category: 'CNC & Metalwork',
        contactName: 'Ada Buyer',
        contactEmail: 'ada@example.com',
        contactPhone: '',
        location: 'Austin, TX',
        targetLeadTimeDays: 10,
        notes: 'Existing user-imported supplier',
        createdAt: now,
        updatedAt: now,
      },
    ],
    commitments: [
      {
        id: 'cmt-custom-1',
        supplierId: 'sup-custom-1',
        poNumber: 'PO-USER-9001',
        itemDescription: 'Custom machined bracket',
        orderedQuantity: 50,
        deliveredQuantity: 50,
        unit: 'pcs',
        orderDate: '2026-10-01',
        promisedDate: '2026-10-12',
        originalPromisedDate: '2026-10-12',
        originalPromiseCreatedAt: now,
        actualDeliveryDate: '2026-10-11',
        hadPartialDelivery: false,
        closedShort: false,
        notes: 'Delivered 1 day early',
        evidenceRef: 'ASN-9001',
        revisions: [],
        receipts: [
          {
            id: 'rcpt-custom-1',
            receivedDate: '2026-10-11',
            quantity: 50,
            evidenceRef: 'ASN-9001',
            notes: 'Verified',
            recordedAt: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

describe('Preloaded public Olist dataset & first-time initialization', () => {
  it('preloads exact 2,000 Olist commitments and 40 suppliers without PO truncation collision', async () => {
    await withMockLocalStorage(async () => {
      assert.equal(hasExistingSavedWorkspace(), false);

      let loaderCalls = 0;
      const result = await resolveInitialPublicWorkspaceSession(async () => {
        loaderCalls += 1;
        return buildInitialOlistWorkspaceFromCsv(OLIST_CSV_TEXT, '2026-12-08T00:00:00.000Z');
      });

      assert.equal(loaderCalls, 1);
      assert.equal(result.preloaded, true);
      assert.equal(result.session.mode, 'real');
      assert.equal(result.session.workspace.dataSource, 'real_csv');
      assert.equal(result.session.workspace.suppliers.length, 40);
      assert.equal(result.session.workspace.commitments.length, 2000);

      // Verify full 47-char PO numbers are preserved including same-order multi-seller pair
      const poSet = new Set(result.session.workspace.commitments.map((c) => c.poNumber));
      assert.equal(poSet.size, 2000);
      assert.ok(poSet.has('OLIST-e6fd9f0475405c18cd73f21ec473814a-ba143b05'));
      assert.ok(poSet.has('OLIST-e6fd9f0475405c18cd73f21ec473814a-beadbee3'));

      // Verify all 5 import-history audit fields & Olist provenance metadata
      const latestAudit = result.session.workspace.importHistory?.[0];
      assert.ok(latestAudit, 'Expected an import audit entry for the preloaded Olist dataset');
      assert.equal(latestAudit.fileName, PRELOADED_OLIST_FILE_NAME);
      assert.equal(resolveAuditImportedRecordCount(latestAudit), 2000);
      assert.equal(resolveAuditSupplierCount(latestAudit), 40);
      assert.equal(latestAudit.duplicateCount, 0);
      assert.equal(latestAudit.rejectedCount, 0);
      assert.equal(latestAudit.needsCorrectionCount, 0);
      assert.equal(latestAudit.dateRangeStart, '2016-10-04');
      assert.equal(latestAudit.dateRangeEnd, '2018-09-06');
      assert.equal(latestAudit.importedAt, '2026-12-08T00:00:00.000Z');
      assert.match(latestAudit.summaryMessage, /operational proxies/i);

      assert.equal(
        detectOlistProvenance({
          importHistory: result.session.workspace.importHistory,
          commitments: result.session.workspace.commitments,
        }),
        true
      );
      assert.equal(
        shouldShowOlistReportDisclosure({
          mode: result.session.mode,
          dataSource: result.session.workspace.dataSource,
          importHistory: result.session.workspace.importHistory,
          commitments: result.session.workspace.commitments,
        }),
        true
      );
      assert.match(OLIST_PROVENANCE_DISCLOSURE, /shipping deadline.*dispatch deadline proxy/i);
      assert.match(OLIST_PROVENANCE_DISCLOSURE, /carrier handoff date.*dispatch completion/i);

      // Verify persistence survives localStorage reload without truncating PO numbers
      assert.equal(hasExistingSavedWorkspace(), true);
      const reloaded = loadWorkspaceSession();
      assert.equal(reloaded.mode, 'real');
      assert.equal(reloaded.workspace.suppliers.length, 40);
      assert.equal(reloaded.workspace.commitments.length, 2000);
      const reloadedPoSet = new Set(reloaded.workspace.commitments.map((c) => c.poNumber));
      assert.equal(reloadedPoSet.size, 2000);
    });
  });

  it('does not overwrite an existing user-imported workspace in localStorage', async () => {
    await withMockLocalStorage(async () => {
      const userWs = makeCustomUserWorkspace('Precision Aero Works');
      commitRealWorkspaceSession(userWs);
      assert.equal(hasExistingSavedWorkspace(), true);

      let loaderCalled = false;
      const result = await resolveInitialPublicWorkspaceSession(async () => {
        loaderCalled = true;
        return buildInitialOlistWorkspaceFromCsv(OLIST_CSV_TEXT);
      });

      assert.equal(loaderCalled, false);
      assert.equal(result.preloaded, false);
      assert.equal(result.session.mode, 'real');
      assert.equal(result.session.workspace.suppliers.length, 1);
      assert.equal(result.session.workspace.suppliers[0].name, 'Precision Aero Works');
      assert.equal(result.session.workspace.commitments[0].poNumber, 'PO-USER-9001');
    });
  });

  it('preserves intentionally cleared empty workspaces and active Demo Mode sessions', async () => {
    // 1. Cleared empty workspace
    await withMockLocalStorage(async () => {
      commitRealWorkspaceSession(createEmptyWorkspace());
      let loaderCalled = false;
      const result = await resolveInitialPublicWorkspaceSession(async () => {
        loaderCalled = true;
        return buildInitialOlistWorkspaceFromCsv(OLIST_CSV_TEXT);
      });
      assert.equal(loaderCalled, false);
      assert.equal(result.preloaded, false);
      assert.equal(result.session.workspace.suppliers.length, 0);
      assert.equal(result.session.workspace.commitments.length, 0);
      assert.equal(result.session.workspace.dataSource, 'empty');
    });

    // 2. Explicit Demo Mode with saved custom real workspace underneath
    await withMockLocalStorage(async () => {
      const userWs = makeCustomUserWorkspace('Harbor Forge Co.');
      commitRealWorkspaceSession(userWs);
      switchToDemoSession('real', userWs);

      let loaderCalled = false;
      const result = await resolveInitialPublicWorkspaceSession(async () => {
        loaderCalled = true;
        return buildInitialOlistWorkspaceFromCsv(OLIST_CSV_TEXT);
      });
      assert.equal(loaderCalled, false);
      assert.equal(result.preloaded, false);
      assert.equal(result.session.mode, 'demo');
      assert.equal(result.session.savedRealWorkspace?.suppliers[0].name, 'Harbor Forge Co.');
    });

    // 3. Multi-tab race: another tab writes while first-time preload is in flight
    await withMockLocalStorage(async () => {
      const otherTabWs = makeCustomUserWorkspace('Other Tab Suppliers');
      const result = await resolveInitialPublicWorkspaceSession(async () => {
        saveWorkspaceState(otherTabWs);
        saveActiveWorkspaceMode('real');
        return buildInitialOlistWorkspaceFromCsv(OLIST_CSV_TEXT);
      });
      assert.equal(result.preloaded, false);
      assert.equal(result.session.workspace.suppliers[0].name, 'Other Tab Suppliers');
    });
  });

  it('preserves Demo Workspace switching and restores preloaded Olist data cleanly', async () => {
    await withMockLocalStorage(async () => {
      const olistWs = buildInitialOlistWorkspaceFromCsv(OLIST_CSV_TEXT, '2026-12-08T00:00:00.000Z');
      commitRealWorkspaceSession(olistWs);

      const demoSession = switchToDemoSession('real', olistWs);
      assert.equal(demoSession.mode, 'demo');
      assert.equal(demoSession.workspace.dataSource, 'demo');
      assert.equal(demoSession.workspace.suppliers.length, 7);
      assert.equal(demoSession.savedRealWorkspace?.commitments.length, 2000);

      // Olist disclosure must not show while viewing pure synthetic Demo Mode
      assert.equal(
        shouldShowOlistReportDisclosure({
          mode: demoSession.mode,
          dataSource: demoSession.workspace.dataSource,
          importHistory: demoSession.workspace.importHistory,
          commitments: demoSession.workspace.commitments,
        }),
        false
      );

      const restored = returnToRealSession();
      assert.equal(restored.mode, 'real');
      assert.equal(restored.workspace.suppliers.length, 40);
      assert.equal(restored.workspace.commitments.length, 2000);
    });
  });

  it('recovers single-copy Olist snapshot under tight localStorage quota without falling back to demo data', async () => {
    const olistWs = buildInitialOlistWorkspaceFromCsv(OLIST_CSV_TEXT, '2026-12-08T00:00:00.000Z');
    const serializedSize = JSON.stringify(olistWs).length;
    // Allow 1 full copy + mode key (~1.25x), reject 2 full copies (~2.0x)
    const tightQuota = Math.floor(serializedSize * 1.25);

    await withMockLocalStorage(
      async (store) => {
        const saved = saveWorkspaceStatePair(olistWs);
        saveActiveWorkspaceMode('real');
        assert.equal(saved, true);
        assert.ok(store.has(REAL_WORKSPACE_KEY));
        assert.equal(store.has(STORAGE_KEY), false);
        assert.equal(store.get(ACTIVE_MODE_KEY), 'real');
        assert.equal(hasExistingSavedWorkspace(), true);

        const reloaded = loadWorkspaceSession();
        assert.equal(reloaded.mode, 'real');
        assert.equal(reloaded.workspace.suppliers.length, 40);
        assert.equal(reloaded.workspace.commitments.length, 2000);
      },
      { maxTotalChars: tightQuota }
    );
  });

  it('computes all three intelligence engines and reliability metrics from all 2,000 Olist records', () => {
    const olistWs = buildInitialOlistWorkspaceFromCsv(OLIST_CSV_TEXT, '2026-12-08T00:00:00.000Z');
    const todayISO = '2026-12-08';

    const supplierMap = new Map(olistWs.suppliers.map((s) => [s.id, s]));
    const computedCommitments = olistWs.commitments.map((c) =>
      computeCommitmentMetrics(c, supplierMap.get(c.supplierId), olistWs.scoringConfig, todayISO)
    );

    const bySupplierId = new Map<string, ComputedCommitment[]>();
    for (const cc of computedCommitments) {
      const list = bySupplierId.get(cc.commitment.supplierId);
      if (list) list.push(cc);
      else bySupplierId.set(cc.commitment.supplierId, [cc]);
    }
    const supplierMetrics = olistWs.suppliers.map((s) =>
      computeSupplierMetrics(s, bySupplierId.get(s.id) ?? [], olistWs.scoringConfig)
    );
    const dashboard = computeDashboardMetrics(supplierMetrics, computedCommitments);

    // Core reliability
    assert.equal(dashboard.totalSuppliers, 40);
    assert.equal(dashboard.evaluatedSuppliers, 40);
    assert.equal(dashboard.insufficientDataSuppliers, 0);
    assert.equal(dashboard.totalCommitments, 2000);
    assert.equal(dashboard.evaluatedCommitments, 2000);
    assert.equal(dashboard.activeCommitments, 0);
    assert.ok(dashboard.onTimeDeliveryRate !== null && dashboard.onTimeDeliveryRate > 0);
    assert.ok(dashboard.averageDelay !== null);

    // Every Olist seller has exactly 50 evaluated dispatch records in the prepared dataset
    for (const sm of supplierMetrics) {
      assert.equal(sm.totalCommitments, 50);
      assert.equal(sm.evaluatedCount, 50);
      assert.equal(sm.hasSufficientData, true);
      assert.ok(sm.reliabilityScore !== null);
    }

    // Feature 2: Promise Integrity Engine
    const integrity = computePortfolioPromiseIntegrity(
      olistWs.suppliers,
      olistWs.commitments,
      olistWs.promiseIntegrityConfig,
      todayISO
    );
    assert.equal(integrity.scoredSuppliersCount, 40);
    assert.equal(integrity.evaluatedCount, 2000);
    assert.equal(integrity.revisedCommitmentCount, 0);
    assert.ok(
      integrity.averageIntegrityScore !== null &&
        integrity.averageIntegrityScore >= 0 &&
        integrity.averageIntegrityScore <= 100
    );

    // Feature 1: Commitment Risk Radar (historical completed dispatch records => 0 fabricated open orders)
    const radar = computeCommitmentRiskRadar(
      computedCommitments,
      supplierMetrics,
      olistWs.scoringConfig,
      todayISO,
      integrity
    );
    assert.equal(radar.totalOpen, 0);
    assert.equal(radar.assessments.length, 0);
    assert.equal(radar.overdueCount, 0);

    // Feature 3: Procurement Decision Intelligence
    const decisions = computePortfolioProcurementDecisions(
      supplierMetrics,
      integrity,
      radar,
      olistWs.scoringConfig,
      olistWs.promiseIntegrityConfig
    );
    assert.equal(decisions.totalSuppliers, 40);
    assert.equal(decisions.insufficientEvidenceCount, 0);
    const categorySum =
      decisions.proceedCount +
      decisions.proceedWithMonitoringCount +
      decisions.requestConfirmationCount +
      decisions.limitExposureCount +
      decisions.considerAlternativeCount +
      decisions.insufficientEvidenceCount;
    assert.equal(categorySum, 40);

    // Every decision is backed by traceable evidence and deterministic scores
    assert.equal(decisions.bySupplier.length, 40);
    for (const d of decisions.bySupplier) {
      assert.ok(
        d.positiveEvidence.length + d.negativeEvidence.length > 0,
        `Expected traceable evidence for ${d.supplierName}`
      );
      assert.equal(d.metricsSnapshot.evaluatedCount, 50);
    }
  });

  it('throws on empty or malformed CSV rather than silently fabricating synthetic data', () => {
    assert.throws(() => buildInitialOlistWorkspaceFromCsv(''), /empty/i);
    assert.throws(() => buildInitialOlistWorkspaceFromCsv('bad,header\n1,2'), /zero|missing|no valid|import/i);
  });
});
