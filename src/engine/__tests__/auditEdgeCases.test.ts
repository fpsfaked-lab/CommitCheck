import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CSV_CELL_LENGTH,
  MAX_CSV_FILE_BYTES,
  MAX_CSV_ROWS,
  applyCsvImportToWorkspace,
  autoMapCsvColumns,
  parseCsvText,
  sanitizeFileName,
  validateAndPreviewCsvImport,
  validateCsvFileMeta,
} from '../csvPipeline.ts';
import {
  OLIST_PROVENANCE_DISCLOSURE,
  classifySignalKind,
  detectOlistProvenance,
  formatDatasetDateRange,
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
import { buildCsvContent, escapeCsvCell } from '../../utils/csv.ts';
import {
  ACTIVE_MODE_KEY,
  REAL_WORKSPACE_KEY,
  STORAGE_KEY,
  commitRealWorkspaceSession,
  createEmptyWorkspace,
  loadSavedRealWorkspace,
  loadWorkspaceSession,
  loadWorkspaceState,
  returnToRealSession,
  sanitizeAiCache,
  saveWorkspaceStatePair,
  switchToDemoSession,
  validateWorkspaceImport,
} from '../../utils/storage.ts';
import { requestDecisionBrief } from '../../services/aiService.ts';
import type { ComputedCommitment, WorkspaceState } from '../../types/domain.ts';

function withMockLocalStorage(run: (store: Map<string, string>) => void): void {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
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

  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = { localStorage: mockStorage };
  try {
    run(store);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
  }
}

describe('Quality, Security & End-to-End Audit Tests', () => {
  it('1. executes full end-to-end Olist CSV import -> storage -> all 3 intelligence engines -> JSON round-trip', () => {
    const olistCsv = [
      'supplier_name,supplier_code,po_number,order_date,original_promised_date,revised_promised_date,actual_delivery_date,ordered_qty,delivered_qty,item_description',
      // Reliable supplier (5 completed on-time orders + 1 open upcoming)
      'Paulista Components,OL-101,PO-OL-1001,2018-01-02,2018-01-10,,2018-01-09,50,50,Industrial valve',
      'Paulista Components,OL-101,PO-OL-1002,2018-01-12,2018-01-20,,2018-01-20,40,40,Industrial valve',
      'Paulista Components,OL-101,PO-OL-1003,2018-02-01,2018-02-10,,2018-02-08,60,60,Industrial valve',
      'Paulista Components,OL-101,PO-OL-1004,2018-02-14,2018-02-22,,2018-02-22,30,30,Industrial valve',
      'Paulista Components,OL-101,PO-OL-1005,2018-03-01,2018-03-10,,2018-03-09,25,25,Industrial valve',
      'Paulista Components,OL-101,PO-OL-1006,2018-03-15,2018-03-28,,,20,0,Open dispatch order',
      // Repeatedly late supplier with revisions (5 completed late + 1 overdue open)
      'Sul Express Parts,OL-202,PO-OL-2001,2018-01-03,2018-01-10,2018-01-14,2018-01-19,100,100,Steel fastener lot',
      'Sul Express Parts,OL-202,PO-OL-2002,2018-01-15,2018-01-22,2018-01-28,2018-02-04,100,80,Steel fastener lot',
      'Sul Express Parts,OL-202,PO-OL-2003,2018-02-02,2018-02-10,2018-02-16,2018-02-23,100,100,Steel fastener lot',
      'Sul Express Parts,OL-202,PO-OL-2004,2018-02-16,2018-02-24,2018-03-02,2018-03-09,100,70,Steel fastener lot',
      'Sul Express Parts,OL-202,PO-OL-2005,2018-03-02,2018-03-10,2018-03-15,2018-03-21,100,100,Steel fastener lot',
      'Sul Express Parts,OL-202,PO-OL-2006,2018-03-05,2018-03-12,,,50,0,Overdue open order',
      // Low-sample supplier (n = 1 -> Insufficient Data, NOT a risk finding)
      'Minas Micro Supply,OL-303,PO-OL-3001,2018-03-01,2018-03-08,,2018-03-08,10,10,Trial batch',
      // Duplicate PO inside the same file
      'Paulista Components,OL-101,PO-OL-1001,2018-01-02,2018-01-10,,2018-01-09,50,50,Duplicate row',
      // Invalid date row (must be rejected cleanly, never silently dropped)
      'Paulista Components,OL-101,PO-OL-9999,2018-03-01,not-a-date,,,10,0,Bad date row',
    ].join('\n');

    const parsed = parseCsvText(olistCsv);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;

    const mapping = autoMapCsvColumns(parsed.table.headers);
    const base = createEmptyWorkspace();
    const report = validateAndPreviewCsvImport({
      fileName: 'olist_seller_dispatch_2018.csv',
      table: parsed.table,
      mapping,
      existingSuppliers: base.suppliers,
      existingCommitments: base.commitments,
      duplicatePolicy: 'skip',
      unknownSupplierPolicy: 'create_automatically',
      targetMode: 'replace_my_workspace',
    });

    assert.equal(report.totalRows, 15);
    assert.equal(report.validCreateCount, 13);
    assert.equal(report.duplicateCount, 1);
    assert.equal(report.rejectedCount + report.needsCorrectionCount, 1);

    const applied = applyCsvImportToWorkspace({
      baseWorkspace: base,
      table: parsed.table,
      report,
      targetMode: 'replace_my_workspace',
      nowISO: '2026-12-08T10:00:00.000Z',
    });

    const ws = applied.nextWorkspace;
    assert.equal(ws.suppliers.length, 3);
    assert.equal(ws.commitments.length, 13);
    assert.equal(ws.dataSource, 'real_csv');

    // Audit entry carries all 5 required provenance metadata fields
    const latestAudit = ws.importHistory?.[0];
    assert.ok(latestAudit);
    assert.equal(latestAudit.fileName, 'olist_seller_dispatch_2018.csv');
    assert.equal(resolveAuditImportedRecordCount(latestAudit), 13);
    assert.equal(resolveAuditSupplierCount(latestAudit), 3);
    assert.equal(latestAudit.dateRangeStart, '2018-01-02');
    assert.equal(latestAudit.dateRangeEnd, '2018-03-28');
    assert.ok(formatDatasetDateRange(latestAudit.dateRangeStart, latestAudit.dateRangeEnd).includes('2018'));
    assert.equal(latestAudit.importedAt, '2026-12-08T10:00:00.000Z');

    // Olist provenance & report disclosure flags
    assert.equal(
      detectOlistProvenance({ importHistory: ws.importHistory, commitments: ws.commitments }),
      true
    );
    assert.equal(
      shouldShowOlistReportDisclosure({
        mode: 'real',
        dataSource: ws.dataSource,
        importHistory: ws.importHistory,
        commitments: ws.commitments,
      }),
      true
    );
    assert.equal(
      shouldShowOlistReportDisclosure({
        mode: 'demo',
        dataSource: 'demo',
        importHistory: ws.importHistory,
        commitments: ws.commitments,
      }),
      false
    );
    assert.ok(OLIST_PROVENANCE_DISCLOSURE.includes('Olist Brazilian E-Commerce Dataset (2016–2018)'));

    // Open orders keep actualDeliveryDate undefined (never fabricated)
    const openUpcoming = ws.commitments.find((c) => c.poNumber === 'PO-OL-1006');
    assert.equal(openUpcoming?.actualDeliveryDate, undefined);

    // Persist in isolated real storage, switch to demo & back without data mixing
    withMockLocalStorage(() => {
      commitRealWorkspaceSession(ws);
      const demoSession = switchToDemoSession('real', ws);
      assert.equal(demoSession.mode, 'demo');
      assert.equal(demoSession.workspace.dataSource, 'demo');
      assert.notEqual(demoSession.workspace.suppliers[0]?.name, 'Paulista Components');

      const restoredSession = returnToRealSession();
      assert.equal(restoredSession.mode, 'real');
      assert.equal(restoredSession.workspace.suppliers.length, 3);
      assert.equal(restoredSession.workspace.commitments.length, 13);

      const reloaded = loadWorkspaceSession();
      assert.equal(reloaded.mode, 'real');
      assert.equal(reloaded.workspace.commitments.length, 13);
    });

    // Execute all 3 intelligence engines deterministically against imported dataset
    const today = '2018-03-22';
    const supMap = new Map(ws.suppliers.map((s) => [s.id, s]));
    const computedCommitments = ws.commitments.map((c) =>
      computeCommitmentMetrics(c, supMap.get(c.supplierId), ws.scoringConfig, today)
    );
    const bySup = new Map<string, ComputedCommitment[]>();
    for (const cc of computedCommitments) {
      const list = bySup.get(cc.commitment.supplierId);
      if (list) list.push(cc);
      else bySup.set(cc.commitment.supplierId, [cc]);
    }
    const supplierMetrics = ws.suppliers.map((s) =>
      computeSupplierMetrics(s, bySup.get(s.id) ?? [], ws.scoringConfig)
    );
    const dashboard = computeDashboardMetrics(supplierMetrics, computedCommitments);
    const integrity = computePortfolioPromiseIntegrity(
      ws.suppliers,
      ws.commitments,
      ws.promiseIntegrityConfig,
      today
    );
    const radar = computeCommitmentRiskRadar(
      computedCommitments,
      supplierMetrics,
      ws.scoringConfig,
      today,
      integrity
    );
    const decisions = computePortfolioProcurementDecisions(
      supplierMetrics,
      integrity,
      radar,
      ws.scoringConfig,
      ws.promiseIntegrityConfig
    );

    assert.equal(dashboard.totalSuppliers, 3);
    assert.equal(dashboard.evaluatedSuppliers, 2);
    assert.equal(dashboard.insufficientDataSuppliers, 1);
    // 2 undelivered open (PO-OL-1006, PO-OL-2006) + 2 partial unclosed (PO-OL-2002, PO-OL-2004)
    assert.equal(radar.totalOpen, 4);
    assert.equal(radar.overdueCount, 3);

    const paulista = ws.suppliers.find((s) => s.code === 'OL-101')!;
    const sul = ws.suppliers.find((s) => s.code === 'OL-202')!;
    const minas = ws.suppliers.find((s) => s.code === 'OL-303')!;

    assert.equal(decisions.bySupplierId[paulista.id].category, 'PROCEED');
    assert.ok(
      decisions.bySupplierId[sul.id].category === 'CONSIDER_ALTERNATIVE' ||
        decisions.bySupplierId[sul.id].category === 'LIMIT_EXPOSURE'
    );
    assert.equal(decisions.bySupplierId[minas.id].category, 'INSUFFICIENT_EVIDENCE');
    assert.equal(classifySignalKind('INSUFFICIENT_EVIDENCE'), 'insufficient_evidence');
    assert.equal(classifySignalKind('High Risk'), 'risk_finding');

    // JSON backup export/import round-trip preserves everything cleanly
    const roundTrip = validateWorkspaceImport(JSON.parse(JSON.stringify(ws)));
    assert.equal(roundTrip.ok, true);
    if (!roundTrip.ok) return;
    assert.equal(roundTrip.state.suppliers.length, 3);
    assert.equal(roundTrip.state.commitments.length, 13);
    assert.equal(roundTrip.state.importHistory?.[0]?.supplierCount, 3);
    assert.equal(
      roundTrip.state.commitments.find((c) => c.poNumber === 'PO-OL-2001')?.originalPromisedDate,
      '2018-01-10'
    );
  });

  it('2. neutralizes CSV formula injection including leading whitespace/control characters while preserving numeric primitives', () => {
    assert.equal(escapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
    assert.equal(escapeCsvCell('+SUM(1,2)'), `"'` + `+SUM(1,2)"`);
    assert.equal(escapeCsvCell('-2+3'), `'-2+3`);
    assert.equal(escapeCsvCell('@IMPORTXML()'), `'@IMPORTXML()`);
    assert.equal(escapeCsvCell(' =CMD()'), `' =CMD()`);
    assert.equal(escapeCsvCell('   +1+1'), `'   +1+1`);
    assert.equal(escapeCsvCell('\t=HYPERLINK()'), `'\t=HYPERLINK()`);
    assert.equal(escapeCsvCell('\n=SUM(A1)'), `"\n=SUM(A1)"`.replace('\n', `'\n`));
    assert.equal(escapeCsvCell('\u0001@evil'), `'\u0001@evil`);

    // Numeric primitives remain genuine unquoted numbers
    assert.equal(escapeCsvCell(-5), '-5');
    assert.equal(escapeCsvCell(0), '0');
    assert.equal(escapeCsvCell(98.4), '98.4');
    assert.equal(escapeCsvCell(null), '');
    assert.equal(escapeCsvCell(undefined), '');

    const csv = buildCsvContent(['po', 'notes', 'variance'], [['PO-1', ' =1+1, "hi"', -3]]);
    assert.ok(csv.includes(`"' =1+1, ""hi"""`));
    assert.ok(csv.endsWith(',-3'));
  });

  it('3. enforces CSV file validation limits, row limits, cell truncation, and filename sanitization', () => {
    assert.equal(
      validateCsvFileMeta({ name: 'payload.exe', size: 120 }).ok,
      false
    );
    assert.equal(
      validateCsvFileMeta({ name: 'empty.csv', size: 0 }).ok,
      false
    );
    assert.equal(
      validateCsvFileMeta({ name: 'huge.csv', size: MAX_CSV_FILE_BYTES + 1 }).ok,
      false
    );
    assert.equal(
      validateCsvFileMeta({ name: 'valid.csv', size: 1024 }).ok,
      true
    );

    // Filename path traversal & control characters stripped
    const safe = sanitizeFileName('../../etc/passwd\u0000\r\n.csv');
    assert.equal(safe.includes('..'), false);
    assert.equal(safe.includes('/'), false);
    assert.equal(safe.includes('\u0000'), false);

    // Oversized row count rejected cleanly
    const overLimitLines = ['supplier_name,po_number,promised_date'];
    for (let i = 0; i <= MAX_CSV_ROWS; i += 1) {
      overLimitLines.push(`Sup,PO-${i},2026-01-10`);
    }
    const overLimitParsed = parseCsvText(overLimitLines.join('\n'));
    assert.equal(overLimitParsed.ok, false);

    // Oversized cell is cleanly bounded to MAX_CSV_CELL_LENGTH
    const longNote = 'A'.repeat(MAX_CSV_CELL_LENGTH + 250);
    const longParsed = parseCsvText(`supplier_name,po_number,promised_date,notes\nAcme,PO-1,2026-01-10,${longNote}`);
    assert.equal(longParsed.ok, true);
    if (longParsed.ok) {
      assert.ok(longParsed.table.rows[0][3].length <= MAX_CSV_CELL_LENGTH);
    }
  });

  it('4. blocks prototype-polluting IDs in workspace imports and sanitizes corrupted aiCache entries', () => {
    for (const forbidden of ['__proto__', 'constructor', 'prototype', '   ']) {
      const badSupplier = validateWorkspaceImport({
        suppliers: [{ id: forbidden, name: 'Test Supplier' }],
        commitments: [],
      });
      assert.equal(badSupplier.ok, false, `Expected supplier id "${forbidden}" to be rejected`);

      const badCommitment = validateWorkspaceImport({
        suppliers: [{ id: 'sup-1', name: 'Test Supplier' }],
        commitments: [
          {
            id: forbidden,
            supplierId: 'sup-1',
            poNumber: 'PO-1',
            promisedDate: '2026-05-01',
          },
        ],
      });
      assert.equal(badCommitment.ok, false, `Expected commitment id "${forbidden}" to be rejected`);
    }

    // Unknown activity.type normalizes cleanly to 'commitment_updated'
    const normalized = validateWorkspaceImport({
      suppliers: [{ id: 'sup-1', name: 'Safe Supplier' }],
      commitments: [],
      activities: [{ id: 'a1', type: 'injected_event_type', title: 'Hello' }],
    });
    assert.equal(normalized.ok, true);
    if (normalized.ok) {
      assert.equal(normalized.state.activities[0].type, 'commitment_updated');
    }

    // aiCache sanitization strips forbidden keys, drops broken entries, fixes non-array fields
    const hostileJson = JSON.parse(
      `{
        "__proto__": { "scope": "portfolio", "fingerprint": "x", "executiveSummary": "polluted" },
        "constructor": { "scope": "portfolio", "fingerprint": "x", "executiveSummary": "polluted" },
        "broken-entry": { "scope": "invalid", "executiveSummary": 123 },
        "sup-1": {
          "scope": "supplier",
          "targetId": "sup-1",
          "fingerprint": "fp-1",
          "generatedAt": "2026-12-08T00:00:00.000Z",
          "model": "gemini-4-hydrogen",
          "executiveSummary": "Valid summary",
          "keyFindings": "not-an-array",
          "riskInterpretation": "Low",
          "recommendations": [
            { "action": "Keep ordering", "rationale": "Consistent", "priority": "InvalidPriority" },
            "bad-rec"
          ],
          "caveats": "None"
        }
      }`
    );
    const cleaned = sanitizeAiCache(hostileJson);
    assert.equal(Object.prototype.hasOwnProperty.call(cleaned, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(cleaned, 'constructor'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(cleaned, 'broken-entry'), false);
    assert.equal(cleaned['sup-1'].executiveSummary, 'Valid summary');
    assert.deepEqual(cleaned['sup-1'].keyFindings, []);
    assert.equal(cleaned['sup-1'].recommendations.length, 1);
    assert.equal(cleaned['sup-1'].recommendations[0].priority, 'Monitor');

    // Also verifies entry cap (max 100 entries)
    const oversizedCache: Record<string, unknown> = {};
    for (let i = 0; i < 130; i += 1) {
      oversizedCache[`sup-${i}`] = {
        scope: 'supplier',
        fingerprint: `fp-${i}`,
        executiveSummary: `Summary ${i}`,
      };
    }
    assert.equal(Object.keys(sanitizeAiCache(oversizedCache)).length, 100);

    // Loading workspace from localStorage runs sanitizeAiCache and saveWorkspaceStatePair mirrors identically
    withMockLocalStorage((store) => {
      const ws: WorkspaceState = {
        ...createEmptyWorkspace(),
        dataSource: 'real_manual',
        suppliers: [
          {
            id: 'sup-1',
            code: 'S-1',
            name: 'Safe Supplier',
            category: 'Other',
            contactName: '',
            contactEmail: '',
            contactPhone: '',
            location: '',
            targetLeadTimeDays: 14,
            notes: '',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      };
      assert.equal(saveWorkspaceStatePair(ws), true);
      assert.equal(store.get(STORAGE_KEY), store.get(REAL_WORKSPACE_KEY));

      // Inject a malformed aiCache into stored JSON
      const raw = JSON.parse(store.get(STORAGE_KEY)!);
      raw.aiCache = hostileJson;
      store.set(STORAGE_KEY, JSON.stringify(raw));
      store.set(REAL_WORKSPACE_KEY, JSON.stringify(raw));
      store.set(ACTIVE_MODE_KEY, 'real');

      const loadedActive = loadWorkspaceState();
      const loadedReal = loadSavedRealWorkspace();
      assert.deepEqual(loadedActive.aiCache['sup-1'].keyFindings, []);
      assert.equal(loadedActive.aiCache['broken-entry'], undefined);
      assert.deepEqual(loadedReal?.aiCache['sup-1'].keyFindings, []);
      assert.equal(loadedReal?.aiCache['broken-entry'], undefined);
    });
  });

  it('5. handles maximum 2,000-row / 200-supplier batch deterministically across all 3 engines including empty suppliers', () => {
    const lines = [
      'supplier_name,supplier_code,po_number,order_date,original_promised_date,actual_delivery_date,ordered_qty,delivered_qty,item_description',
    ];
    for (let i = 0; i < MAX_CSV_ROWS; i += 1) {
      const s = (i % 200) + 1;
      const month = String((i % 10) + 1).padStart(2, '0');
      const day = String((i % 20) + 1).padStart(2, '0');
      const delivered =
        i % 5 === 0
          ? ''
          : `2026-${month}-${String((i % 20) + 1 + (i % 4)).padStart(2, '0')}`;
      lines.push(
        `Supplier ${s},SUP-${s},PO-2026-${10000 + i},2026-${month}-01,2026-${month}-${day},${delivered},100,${delivered ? 100 : 0},Part ${i}`
      );
    }

    const parsed = parseCsvText(lines.join('\n'));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;

    const base = createEmptyWorkspace();
    const mapping = autoMapCsvColumns(parsed.table.headers);
    const preview = validateAndPreviewCsvImport({
      fileName: 'batch_2000.csv',
      table: parsed.table,
      mapping,
      existingSuppliers: [],
      existingCommitments: [],
      duplicatePolicy: 'update_safe',
      unknownSupplierPolicy: 'create_automatically',
      targetMode: 'replace_my_workspace',
    });
    assert.equal(preview.validCreateCount, MAX_CSV_ROWS);

    const applied = applyCsvImportToWorkspace({
      baseWorkspace: base,
      table: parsed.table,
      report: preview,
      targetMode: 'replace_my_workspace',
      nowISO: '2026-12-08T00:00:00.000Z',
    });
    const ws = applied.nextWorkspace;
    assert.equal(ws.suppliers.length, 200);
    assert.equal(ws.commitments.length, MAX_CSV_ROWS);

    // Add a supplier with zero commitments to verify pre-grouping handles empty slices
    const suppliersWithEmpty = [
      ...ws.suppliers,
      {
        ...ws.suppliers[0],
        id: 'sup-empty',
        code: 'EMPTY-01',
        name: 'Zero Commitment Supplier',
      },
    ];

    const today = '2026-12-08';
    const supMap = new Map(suppliersWithEmpty.map((s) => [s.id, s]));
    const cc = ws.commitments.map((c) =>
      computeCommitmentMetrics(c, supMap.get(c.supplierId), ws.scoringConfig, today)
    );
    const bySup = new Map<string, ComputedCommitment[]>();
    for (const item of cc) {
      const list = bySup.get(item.commitment.supplierId);
      if (list) list.push(item);
      else bySup.set(item.commitment.supplierId, [item]);
    }
    const sm = suppliersWithEmpty.map((s) =>
      computeSupplierMetrics(s, bySup.get(s.id) ?? [], ws.scoringConfig)
    );
    const pi = computePortfolioPromiseIntegrity(
      suppliersWithEmpty,
      ws.commitments,
      ws.promiseIntegrityConfig,
      today
    );
    const rr = computeCommitmentRiskRadar(cc, sm, ws.scoringConfig, today, pi);
    const pd = computePortfolioProcurementDecisions(
      sm,
      pi,
      rr,
      ws.scoringConfig,
      ws.promiseIntegrityConfig
    );

    assert.equal(pi.bySupplier.length, 201);
    assert.equal(pi.bySupplier[200].supplierId, 'sup-empty');
    assert.equal(pi.bySupplier[200].hasSufficientData, false);
    assert.equal(rr.totalOpen, 400);
    assert.equal(pd.totalSuppliers, 201);
    assert.equal(pd.bySupplierId['sup-empty'].category, 'INSUFFICIENT_EVIDENCE');
  });

  it('6. aborts AI proxy request immediately when given an already-cancelled AbortSignal', async () => {
    const controller = new AbortController();
    controller.abort();

    const ws = createEmptyWorkspace();
    const emptyDecision = computePortfolioProcurementDecisions(
      [],
      computePortfolioPromiseIntegrity([], [], ws.promiseIntegrityConfig, '2026-12-08'),
      computeCommitmentRiskRadar([], [], ws.scoringConfig, '2026-12-08')
    );
    assert.equal(emptyDecision.totalSuppliers, 0);

    // Construct minimal real decision from one empty supplier
    const sup = {
      id: 'sup-abort',
      code: 'AB-1',
      name: 'Abort Test Co',
      category: 'Other' as const,
      contactName: '',
      contactEmail: '',
      contactPhone: '',
      location: '',
      targetLeadTimeDays: 14,
      notes: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const sm = [computeSupplierMetrics(sup, [], ws.scoringConfig)];
    const pi = computePortfolioPromiseIntegrity([sup], [], ws.promiseIntegrityConfig, '2026-12-08');
    const rr = computeCommitmentRiskRadar([], sm, ws.scoringConfig, '2026-12-08', pi);
    const pd = computePortfolioProcurementDecisions(sm, pi, rr, ws.scoringConfig, ws.promiseIntegrityConfig);

    await assert.rejects(
      () => requestDecisionBrief(pd.bySupplierId['sup-abort'], controller.signal),
      /Request was cancelled\./
    );
  });
});
