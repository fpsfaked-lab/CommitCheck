import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_CSV_FILE_BYTES,
  applyCsvImportToWorkspace,
  autoMapCsvColumns,
  buildRejectedRowsCsv,
  buildSampleCsvTemplate,
  parseCsvDate,
  parseCsvText,
  validateAndPreviewCsvImport,
  validateCsvFileMeta,
} from '../csvPipeline';
import {
  OLIST_PROVENANCE_DISCLOSURE,
  classifySignalKind,
  computeCommitmentDateRange,
  deriveWorkspaceDataState,
  detectOlistProvenance,
  formatDatasetDateRange,
  resolveAuditImportedRecordCount,
  resolveAuditSupplierCount,
  shouldShowOlistReportDisclosure,
} from '../dataSourceState';
import {
  computeCommitmentMetrics,
  computeDashboardMetrics,
  computeSupplierMetrics,
} from '../intelligence';
import {
  computePortfolioPromiseIntegrity,
  resolveOriginalPromise,
} from '../promiseIntegrity';
import { computeCommitmentRiskRadar } from '../commitmentRiskRadar';
import { computePortfolioProcurementDecisions } from '../procurementDecision';
import {
  ACTIVE_MODE_KEY,
  REAL_WORKSPACE_KEY,
  STORAGE_KEY,
  commitRealWorkspaceSession,
  createEmptyWorkspace,
  loadWorkspaceSession,
  returnToRealSession,
  switchToDemoSession,
  validateWorkspaceImport,
} from '../../utils/storage';
import type { WorkspaceState } from '../../types/domain';

const ANCHOR_TODAY = '2026-12-07';

function createMockLocalStorage() {
  const store = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      store.set(key, String(value));
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    clear(): void {
      store.clear();
    },
    get length(): number {
      return store.size;
    },
    key(index: number): string | null {
      return Array.from(store.keys())[index] ?? null;
    },
  };
}

function withMockWindowStorage<T>(fn: () => T): T {
  const originalWindow = (globalThis as Record<string, unknown>).window;
  const mockStorage = createMockLocalStorage();
  (globalThis as Record<string, unknown>).window = {
    localStorage: mockStorage,
  };
  try {
    return fn();
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = originalWindow;
    }
  }
}

function importSampleIntoEmpty(nowISO = '2026-12-07T18:00:00.000Z') {
  const csv = buildSampleCsvTemplate();
  const parsed = parseCsvText(csv);
  assert.equal(parsed.ok, true, 'Sample template must parse cleanly');
  const mapping = autoMapCsvColumns(parsed.table.headers);
  const base = createEmptyWorkspace();
  const report = validateAndPreviewCsvImport({
    fileName: 'commitcheck-sample-procurement.csv',
    table: parsed.table,
    mapping,
    existingSuppliers: base.suppliers,
    existingCommitments: base.commitments,
    duplicatePolicy: 'skip',
    unknownSupplierPolicy: 'create_automatically',
    targetMode: 'merge_into_my_workspace',
  });
  const result = applyCsvImportToWorkspace({
    baseWorkspace: base,
    table: parsed.table,
    report,
    targetMode: 'merge_into_my_workspace',
    nowISO,
  });
  return { csv, table: parsed.table, mapping, report, result };
}

describe('CommitCheck Real Data Pipeline & Demo Fallback', () => {
  it('1. Valid CSV import — ingests representative 14-row sample template cleanly across 3 suppliers', () => {
    const { report, result } = importSampleIntoEmpty();

    assert.equal(report.missingMandatoryColumns.length, 0);
    assert.equal(report.canImport, true);
    assert.equal(report.totalRows, 14);
    assert.equal(report.validCreateCount, 14);
    assert.equal(report.duplicateCount, 0);
    assert.equal(report.needsCorrectionCount, 0);
    assert.equal(report.rejectedCount, 0);
    assert.equal(report.newSuppliersToCreate.length, 3);

    assert.equal(result.ok, true);
    assert.equal(result.rejectedRowsCsv, null);
    assert.equal(result.nextWorkspace.dataSource, 'real_csv');
    assert.equal(result.nextWorkspace.suppliers.length, 3);
    assert.equal(result.nextWorkspace.commitments.length, 14);
    assert.equal(result.nextWorkspace.importHistory?.length, 1);
    assert.equal(result.auditEntry.status, 'success');
    assert.equal(result.auditEntry.importedSuppliersCount, 3);
    assert.equal(result.auditEntry.importedCommitmentsCount, 14);
  });

  it('2. Invalid CSV format — rejects disallowed extensions, empty/oversized files, binary NUL, unclosed quotes, and single-column blobs', () => {
    const badExt = validateCsvFileMeta({ name: 'orders.xlsx', size: 1024, type: 'application/vnd.ms-excel' });
    assert.equal(badExt.ok, false);

    const emptyMeta = validateCsvFileMeta({ name: 'empty.csv', size: 0 });
    assert.equal(emptyMeta.ok, false);

    const hugeMeta = validateCsvFileMeta({ name: 'huge.csv', size: MAX_CSV_FILE_BYTES + 1 });
    assert.equal(hugeMeta.ok, false);

    const binary = parseCsvText('supplier,po\nAcme\u0000Corp,PO-1');
    assert.equal(binary.ok, false);

    const emptyText = parseCsvText('   \r\n  ');
    assert.equal(emptyText.ok, false);

    const headerOnly = parseCsvText('supplier_name,po_number,original_promised_date\n');
    assert.equal(headerOnly.ok, false);

    const unclosedQuote = parseCsvText(
      'supplier_name,po_number,original_promised_date\n"Acme Corp,PO-100,2026-10-15'
    );
    assert.equal(unclosedQuote.ok, false);

    const strayQuote = parseCsvText(
      'supplier_name,po_number,original_promised_date\nAc"me Corp,PO-100,2026-10-15'
    );
    assert.equal(strayQuote.ok, false);

    const singleCol = parseCsvText('just_one_column\nvalue_one\nvalue_two');
    assert.equal(singleCol.ok, false);

    // Semicolon-delimited with UTF-8 BOM and quoted newline MUST succeed (RFC 4180)
    const semicolonBom = parseCsvText(
      '\uFEFFsupplier_name;po_number;original_promised_date;notes\n"Apex; Tooling";PO-901;2026-10-10;"Line 1\nLine 2"'
    );
    assert.equal(semicolonBom.ok, true);
    assert.equal(semicolonBom.table.delimiter, ';');
    assert.equal(semicolonBom.table.rows[0][0], 'Apex; Tooling');
  });

  it('3. Missing mandatory columns — blocks import and reports exact missing column requirements', () => {
    const parsed = parseCsvText('item_description,ordered_quantity,notes\nBolt kit,50,Urgent');
    assert.equal(parsed.ok, true);

    const base = createEmptyWorkspace();
    const report = validateAndPreviewCsvImport({
      fileName: 'incomplete-headers.csv',
      table: parsed.table,
      mapping: autoMapCsvColumns(parsed.table.headers),
      existingSuppliers: base.suppliers,
      existingCommitments: base.commitments,
      duplicatePolicy: 'skip',
      unknownSupplierPolicy: 'create_automatically',
      targetMode: 'merge_into_my_workspace',
    });

    assert.equal(report.canImport, false);
    assert.ok(report.missingMandatoryColumns.length >= 3);
    assert.equal(report.validCreateCount, 0);
  });

  it('4. Invalid date formats — rejects ambiguous, impossible, out-of-range dates, and never fabricates actual delivery dates', () => {
    assert.equal(parseCsvDate('03/04/2026').ok, false, 'Ambiguous slash date must be rejected');
    assert.equal(parseCsvDate('2026-02-30').ok, false, 'Impossible calendar date must be rejected');
    assert.equal(parseCsvDate('1995-01-01').ok, false, 'Out-of-range year must be rejected');
    assert.equal(parseCsvDate('TBD').ok, false, 'Non-date text must be rejected');
    const validIso = parseCsvDate('2026-10-15T14:30:00Z');
    assert.equal(validIso.ok, true);
    if (validIso.ok) assert.equal(validIso.iso, '2026-10-15');

    const csv = [
      'supplier_name,po_number,po_date,original_promised_date,revised_promised_date,actual_delivery_date,delivery_status,ordered_quantity,delivered_quantity',
      'Alpha Machining,PO-D1,2026-10-01,03/04/2026,,,Pending,10,0',
      'Alpha Machining,PO-D2,2026-10-01,2026-02-30,,,Pending,10,0',
      'Alpha Machining,PO-D3,2026-10-20,2026-10-25,,2026-10-10,Delivered,10,10',
      'Alpha Machining,PO-D4,2026-10-01,2026-10-15,2026-10-20,,Delivered,10,10',
    ].join('\n');

    const parsed = parseCsvText(csv);
    assert.equal(parsed.ok, true);
    const report = validateAndPreviewCsvImport({
      fileName: 'dates.csv',
      table: parsed.table,
      mapping: autoMapCsvColumns(parsed.table.headers),
      existingSuppliers: [],
      existingCommitments: [],
      duplicatePolicy: 'skip',
      unknownSupplierPolicy: 'create_automatically',
      targetMode: 'merge_into_my_workspace',
    });

    assert.equal(report.rows[0].status, 'needs_correction');
    assert.equal(report.rows[1].status, 'needs_correction');
    assert.equal(report.rows[2].status, 'needs_correction');
    // PO-D4 marked Delivered with blank actual_delivery_date: must NOT fabricate actualDeliveryDate from revisedPromisedDate
    assert.ok(
      report.rows[3].status === 'needs_correction' ||
        report.rows[3].draft?.actualDeliveryDate === undefined,
      'Must never infer actualDeliveryDate from revisedPromisedDate or Delivered status'
    );
    assert.notEqual(report.rows[3].draft?.actualDeliveryDate, '2026-10-20');
  });

  it('5. Duplicate purchase orders — detects in-file duplicates and workspace duplicates under skip and safe-update policies', () => {
    const firstCsv = [
      'supplier_name,supplier_code,po_number,original_promised_date,ordered_quantity,delivered_quantity',
      'Harbor CNC,HPC-1,PO-700,2026-10-10,100,0',
      'Harbor CNC,HPC-1,PO-700,2026-10-12,100,0',
    ].join('\n');
    const p1 = parseCsvText(firstCsv);
    assert.equal(p1.ok, true);
    const r1 = validateAndPreviewCsvImport({
      fileName: 'batch1.csv',
      table: p1.table,
      mapping: autoMapCsvColumns(p1.table.headers),
      existingSuppliers: [],
      existingCommitments: [],
      duplicatePolicy: 'skip',
      unknownSupplierPolicy: 'create_automatically',
      targetMode: 'merge_into_my_workspace',
    });

    assert.equal(r1.validCreateCount, 1);
    assert.equal(r1.duplicateCount, 1);
    assert.equal(r1.rows[1].status, 'duplicate');

    const applied1 = applyCsvImportToWorkspace({
      baseWorkspace: createEmptyWorkspace(),
      table: p1.table,
      report: r1,
      targetMode: 'merge_into_my_workspace',
    });
    assert.equal(applied1.nextWorkspace.commitments.length, 1);

    // Second file tries to alter original_promised_date on PO-700 and adds a revised date + delivery
    const secondCsv = [
      'supplier_name,supplier_code,po_number,po_date,original_promised_date,revised_promised_date,actual_delivery_date,revision_reason,ordered_quantity,delivered_quantity',
      'Harbor CNC,HPC-1,PO-700,2026-10-01,2026-10-25,2026-10-18,2026-10-18,Supplier rescheduled,100,100',
    ].join('\n');
    const p2 = parseCsvText(secondCsv);
    assert.equal(p2.ok, true);

    const r2Skip = validateAndPreviewCsvImport({
      fileName: 'batch2.csv',
      table: p2.table,
      mapping: autoMapCsvColumns(p2.table.headers),
      existingSuppliers: applied1.nextWorkspace.suppliers,
      existingCommitments: applied1.nextWorkspace.commitments,
      duplicatePolicy: 'skip',
      unknownSupplierPolicy: 'create_automatically',
      targetMode: 'merge_into_my_workspace',
    });
    assert.equal(r2Skip.duplicateCount, 1);
    assert.equal(r2Skip.validUpdateCount, 0);

    const r2Update = validateAndPreviewCsvImport({
      fileName: 'batch2.csv',
      table: p2.table,
      mapping: autoMapCsvColumns(p2.table.headers),
      existingSuppliers: applied1.nextWorkspace.suppliers,
      existingCommitments: applied1.nextWorkspace.commitments,
      duplicatePolicy: 'update_safe',
      unknownSupplierPolicy: 'create_automatically',
      targetMode: 'merge_into_my_workspace',
    });
    assert.equal(r2Update.validUpdateCount, 1);
    const applied2 = applyCsvImportToWorkspace({
      baseWorkspace: applied1.nextWorkspace,
      table: p2.table,
      report: r2Update,
      targetMode: 'merge_into_my_workspace',
    });
    const updatedPo = applied2.nextWorkspace.commitments.find((c) => c.poNumber === 'PO-700')!;
    // Immutable original promised date MUST remain 2026-10-10!
    assert.equal(updatedPo.originalPromisedDate, '2026-10-10');
    assert.equal(updatedPo.promisedDate, '2026-10-10');
    assert.equal(updatedPo.revisedDate, '2026-10-18');
    assert.equal(updatedPo.actualDeliveryDate, '2026-10-18');
    assert.equal(updatedPo.revisions.length, 1);
  });

  it('6. Unknown suppliers — auto-creates deduplicated suppliers vs rejects unknown suppliers under strict policy', () => {
    const csv = [
      'supplier_name,supplier_code,po_number,original_promised_date,ordered_quantity,delivered_quantity',
      'New Foundry Co.,NFC-9,PO-801,2026-11-01,50,0',
      'New Foundry Co.,NFC-9,PO-802,2026-11-10,60,0',
    ].join('\n');
    const parsed = parseCsvText(csv);
    assert.equal(parsed.ok, true);
    const mapping = autoMapCsvColumns(parsed.table.headers);

    const autoReport = validateAndPreviewCsvImport({
      fileName: 'suppliers.csv',
      table: parsed.table,
      mapping,
      existingSuppliers: [],
      existingCommitments: [],
      duplicatePolicy: 'skip',
      unknownSupplierPolicy: 'create_automatically',
      targetMode: 'merge_into_my_workspace',
    });
    assert.equal(autoReport.newSuppliersToCreate.length, 1);
    assert.equal(autoReport.validCreateCount, 2);

    const rejectReport = validateAndPreviewCsvImport({
      fileName: 'suppliers.csv',
      table: parsed.table,
      mapping,
      existingSuppliers: [],
      existingCommitments: [],
      duplicatePolicy: 'skip',
      unknownSupplierPolicy: 'reject_unknown',
      targetMode: 'merge_into_my_workspace',
    });
    assert.equal(rejectReport.canImport, false);
    assert.equal(rejectReport.rejectedCount, 2);
    assert.equal(rejectReport.rows[0].status, 'rejected');
  });

  it('7. Partial delivery records — handles active partial shipment, closed-short order, and invalid partial quantities', () => {
    const csv = [
      'supplier_name,po_number,po_date,original_promised_date,actual_delivery_date,delivery_status,ordered_quantity,delivered_quantity',
      'ValveWorks,PO-P1,2026-10-01,2026-10-15,,Partial,100,40',
      'ValveWorks,PO-P2,2026-10-01,2026-10-15,2026-10-18,Closed Short,100,80',
      'ValveWorks,PO-P3,2026-10-01,2026-10-15,,Partial,100,0',
    ].join('\n');
    const parsed = parseCsvText(csv);
    assert.equal(parsed.ok, true);
    const report = validateAndPreviewCsvImport({
      fileName: 'partials.csv',
      table: parsed.table,
      mapping: autoMapCsvColumns(parsed.table.headers),
      existingSuppliers: [],
      existingCommitments: [],
      duplicatePolicy: 'skip',
      unknownSupplierPolicy: 'create_automatically',
      targetMode: 'merge_into_my_workspace',
    });

    assert.equal(report.rows[0].status, 'valid');
    assert.equal(report.rows[0].draft?.hadPartialDelivery, true);
    assert.equal(report.rows[0].draft?.closedShort, false);
    assert.equal(report.rows[0].draft?.actualDeliveryDate, undefined);

    assert.equal(report.rows[1].status, 'valid');
    assert.equal(report.rows[1].draft?.closedShort, true);
    assert.equal(report.rows[1].draft?.hadPartialDelivery, true);
    assert.equal(report.rows[1].draft?.actualDeliveryDate, '2026-10-18');

    // Partial status with 0 delivered quantity is flagged or warned clearly
    const p3 = report.rows[2];
    assert.ok(
      p3.status === 'needs_correction' || p3.warnings.length > 0,
      'Partial shipment with 0 delivered quantity must be flagged'
    );

    const applied = applyCsvImportToWorkspace({
      baseWorkspace: createEmptyWorkspace(),
      table: parsed.table,
      report,
      targetMode: 'merge_into_my_workspace',
    });
    const sup = applied.nextWorkspace.suppliers[0];
    const p1Cmt = applied.nextWorkspace.commitments.find((c) => c.poNumber === 'PO-P1')!;
    const p2Cmt = applied.nextWorkspace.commitments.find((c) => c.poNumber === 'PO-P2')!;
    const p1Metrics = computeCommitmentMetrics(p1Cmt, sup, applied.nextWorkspace.scoringConfig, ANCHOR_TODAY);
    const p2Metrics = computeCommitmentMetrics(p2Cmt, sup, applied.nextWorkspace.scoringConfig, ANCHOR_TODAY);
    assert.equal(p1Metrics.isCurrentlyPartial, true);
    assert.equal(p1Metrics.isEvaluated, false);
    assert.equal(p2Metrics.isEvaluated, true);
    assert.equal(p2Metrics.hasPartialHistory, true);
  });

  it('8. Revised promise history — records buyer attribution, appends sequential revisions safely, and ignores no-op revisions', () => {
    const csv1 = [
      'supplier_name,po_number,po_date,original_promised_date,revised_promised_date,revision_reason,revision_recorded_date,buyer_attribution,ordered_quantity,delivered_quantity',
      'Apex Metal,PO-R1,2026-10-01,2026-10-10,2026-10-16,Raw stock delay,2026-10-08,R. Chen,50,0',
      'Apex Metal,PO-R2,2026-10-01,2026-10-10,2026-10-10,Same date notice,2026-10-05,R. Chen,50,0',
    ].join('\n');
    const p1 = parseCsvText(csv1);
    assert.equal(p1.ok, true);
    const rep1 = validateAndPreviewCsvImport({
      fileName: 'rev1.csv',
      table: p1.table,
      mapping: autoMapCsvColumns(p1.table.headers),
      existingSuppliers: [],
      existingCommitments: [],
      duplicatePolicy: 'skip',
      unknownSupplierPolicy: 'create_automatically',
      targetMode: 'merge_into_my_workspace',
    });
    const app1 = applyCsvImportToWorkspace({
      baseWorkspace: createEmptyWorkspace(),
      table: p1.table,
      report: rep1,
      targetMode: 'merge_into_my_workspace',
    });

    const poR1 = app1.nextWorkspace.commitments.find((c) => c.poNumber === 'PO-R1')!;
    assert.equal(poR1.revisions.length, 1);
    assert.equal(poR1.revisions[0].previousDate, '2026-10-10');
    assert.equal(poR1.revisions[0].newDate, '2026-10-16');
    assert.equal(poR1.revisions[0].reason, 'Raw stock delay');
    assert.equal(poR1.revisions[0].recordedBy, 'R. Chen');

    // No-op revision where revised === original should NOT fabricate a revision event
    const poR2 = app1.nextWorkspace.commitments.find((c) => c.poNumber === 'PO-R2')!;
    assert.equal(poR2.revisions.length, 0);

    // Safe update adds a 2nd revision without erasing the 1st revision or original date
    const csv2 = [
      'supplier_name,po_number,original_promised_date,revised_promised_date,revision_reason,revision_recorded_date,buyer_attribution,ordered_quantity,delivered_quantity',
      'Apex Metal,PO-R1,2026-10-10,2026-10-24,Machining backlog,2026-10-15,M. Patel,50,0',
    ].join('\n');
    const p2 = parseCsvText(csv2);
    assert.equal(p2.ok, true);
    const rep2 = validateAndPreviewCsvImport({
      fileName: 'rev2.csv',
      table: p2.table,
      mapping: autoMapCsvColumns(p2.table.headers),
      existingSuppliers: app1.nextWorkspace.suppliers,
      existingCommitments: app1.nextWorkspace.commitments,
      duplicatePolicy: 'update_safe',
      unknownSupplierPolicy: 'create_automatically',
      targetMode: 'merge_into_my_workspace',
    });
    const app2 = applyCsvImportToWorkspace({
      baseWorkspace: app1.nextWorkspace,
      table: p2.table,
      report: rep2,
      targetMode: 'merge_into_my_workspace',
    });
    const poR1Updated = app2.nextWorkspace.commitments.find((c) => c.poNumber === 'PO-R1')!;
    assert.equal(poR1Updated.originalPromisedDate, '2026-10-10');
    assert.equal(poR1Updated.revisions.length, 2);
    assert.equal(poR1Updated.revisions[1].previousDate, '2026-10-16');
    assert.equal(poR1Updated.revisions[1].newDate, '2026-10-24');
    assert.equal(poR1Updated.revisions[1].recordedBy, 'M. Patel');
  });

  it('9. Missing original promised dates — rejects rows with no promised date at all, marks inferred fallback when only revised date exists', () => {
    const csv = [
      'supplier_name,po_number,original_promised_date,revised_promised_date,ordered_quantity,delivered_quantity',
      'North Forge,PO-M1,,,25,0',
      'North Forge,PO-M2,,2026-11-20,25,0',
    ].join('\n');
    const parsed = parseCsvText(csv);
    assert.equal(parsed.ok, true);
    const report = validateAndPreviewCsvImport({
      fileName: 'missing-orig.csv',
      table: parsed.table,
      mapping: autoMapCsvColumns(parsed.table.headers),
      existingSuppliers: [],
      existingCommitments: [],
      duplicatePolicy: 'skip',
      unknownSupplierPolicy: 'create_automatically',
      targetMode: 'merge_into_my_workspace',
    });

    assert.ok(
      report.rows[0].status === 'rejected' || report.rows[0].status === 'needs_correction'
    );
    assert.equal(report.rows[1].status, 'valid');
    assert.equal(report.rows[1].draft?.originalPromiseInferred, true);
    assert.ok(report.rows[1].warnings.some((w) => w.code === 'ORIGINAL_DATE_INFERRED'));

    const applied = applyCsvImportToWorkspace({
      baseWorkspace: createEmptyWorkspace(),
      table: parsed.table,
      report,
      targetMode: 'merge_into_my_workspace',
    });
    const poM2 = applied.nextWorkspace.commitments.find((c) => c.poNumber === 'PO-M2')!;
    assert.equal(poM2.originalPromisedDate, undefined);
    assert.equal(poM2.revisions.length, 0);
    const resolved = resolveOriginalPromise(poM2);
    assert.equal(resolved.originalPromisedDate, '2026-11-20');
    assert.notEqual(resolved.source, 'explicit');
  });

  it('10. Failed import preserving existing workspace — 0-valid-row import returns ok=false and leaves existing records untouched', () => {
    const seeded = importSampleIntoEmpty().result.nextWorkspace;
    const snapshotBefore = structuredClone(seeded);

    const badCsv = [
      'supplier_name,po_number,original_promised_date,ordered_quantity',
      ',PO-BAD-1,not-a-date,-5',
      'Ghost Vendor,,2026-02-30,abc',
    ].join('\n');
    const parsed = parseCsvText(badCsv);
    assert.equal(parsed.ok, true);
    const report = validateAndPreviewCsvImport({
      fileName: 'broken.csv',
      table: parsed.table,
      mapping: autoMapCsvColumns(parsed.table.headers),
      existingSuppliers: seeded.suppliers,
      existingCommitments: seeded.commitments,
      duplicatePolicy: 'skip',
      unknownSupplierPolicy: 'create_automatically',
      targetMode: 'replace_my_workspace',
    });

    assert.equal(report.canImport, false);
    const exec = applyCsvImportToWorkspace({
      baseWorkspace: seeded,
      table: parsed.table,
      report,
      targetMode: 'replace_my_workspace',
    });

    assert.equal(exec.ok, false);
    assert.deepEqual(exec.nextWorkspace, snapshotBefore);
    assert.ok(exec.rejectedRowsCsv !== null);
  });

  it('11. Repeated import without duplicate creation — re-importing identical 14-row CSV creates zero duplicates or extra revisions', () => {
    const { table, mapping, result: first } = importSampleIntoEmpty();
    const afterFirst = first.nextWorkspace;

    // Repeat with skip policy
    const secondSkipReport = validateAndPreviewCsvImport({
      fileName: 'commitcheck-sample-procurement.csv',
      table,
      mapping,
      existingSuppliers: afterFirst.suppliers,
      existingCommitments: afterFirst.commitments,
      duplicatePolicy: 'skip',
      unknownSupplierPolicy: 'create_automatically',
      targetMode: 'merge_into_my_workspace',
    });
    assert.equal(secondSkipReport.duplicateCount, 14);
    assert.equal(secondSkipReport.validCreateCount, 0);
    assert.equal(secondSkipReport.canImport, false);

    // Repeat with update_safe policy must also create 0 new suppliers, 0 new POs, and 0 duplicate revisions
    const secondSafeReport = validateAndPreviewCsvImport({
      fileName: 'commitcheck-sample-procurement.csv',
      table,
      mapping,
      existingSuppliers: afterFirst.suppliers,
      existingCommitments: afterFirst.commitments,
      duplicatePolicy: 'update_safe',
      unknownSupplierPolicy: 'create_automatically',
      targetMode: 'merge_into_my_workspace',
    });
    const revCountBefore = afterFirst.commitments.reduce((s, c) => s + c.revisions.length, 0);
    const rcptCountBefore = afterFirst.commitments.reduce((s, c) => s + c.receipts.length, 0);
    const secondSafeResult = applyCsvImportToWorkspace({
      baseWorkspace: afterFirst,
      table,
      report: secondSafeReport,
      targetMode: 'merge_into_my_workspace',
    });
    const revCountAfter = secondSafeResult.nextWorkspace.commitments.reduce(
      (s, c) => s + c.revisions.length,
      0
    );
    const rcptCountAfter = secondSafeResult.nextWorkspace.commitments.reduce(
      (s, c) => s + c.receipts.length,
      0
    );
    assert.equal(secondSafeResult.nextWorkspace.suppliers.length, 3);
    assert.equal(secondSafeResult.nextWorkspace.commitments.length, 14);
    assert.equal(revCountAfter, revCountBefore);
    assert.equal(rcptCountAfter, rcptCountBefore);
  });

  it('12. JSON backup compatibility — preserves new dataSource/importHistory metadata and still imports legacy v1 JSON cleanly', () => {
    const imported = importSampleIntoEmpty().result.nextWorkspace;
    const roundTrip = validateWorkspaceImport(JSON.parse(JSON.stringify(imported)));
    assert.equal(roundTrip.ok, true);
    if (roundTrip.ok) {
      assert.equal(roundTrip.state.dataSource, 'real_csv');
      assert.equal(roundTrip.state.importHistory?.length, 1);
      assert.equal(roundTrip.state.suppliers.length, 3);
      assert.equal(roundTrip.state.commitments.length, 14);
    }

    // Legacy v1 JSON backup lacking dataSource, importHistory, and originalPromisedDate
    const legacyPayload = {
      version: 1,
      suppliers: [
        {
          id: 'sup-legacy-1',
          name: 'Legacy Precision Co.',
          code: 'LP-01',
          category: 'CNC & Metalwork',
        },
      ],
      commitments: [
        {
          id: 'cmt-legacy-1',
          supplierId: 'sup-legacy-1',
          poNumber: 'PO-LEG-1',
          itemDescription: 'Legacy bracket',
          orderedQuantity: 50,
          deliveredQuantity: 50,
          orderDate: '2026-08-01',
          promisedDate: '2026-08-15',
          actualDeliveryDate: '2026-08-15',
        },
      ],
    };
    const legacyCheck = validateWorkspaceImport(legacyPayload);
    assert.equal(legacyCheck.ok, true);
    if (legacyCheck.ok) {
      assert.equal(legacyCheck.state.dataSource, undefined);
      assert.equal(legacyCheck.state.importHistory, undefined);
      assert.equal(legacyCheck.state.commitments[0].originalPromisedDate, '2026-08-15');
    }
  });

  it('13. Demo mode isolation from real workspace data — switching to Demo and back preserves exact real records across reloads', () => {
    withMockWindowStorage(() => {
      const realState: WorkspaceState = importSampleIntoEmpty().result.nextWorkspace;
      const committed = commitRealWorkspaceSession(realState);
      assert.equal(committed.mode, 'real');
      assert.equal(window.localStorage.getItem(ACTIVE_MODE_KEY), 'real');
      assert.ok(window.localStorage.getItem(REAL_WORKSPACE_KEY));
      assert.ok(window.localStorage.getItem(STORAGE_KEY));

      // Switch to Demo Mode
      const demoSession = switchToDemoSession('real', realState);
      assert.equal(demoSession.mode, 'demo');
      assert.equal(demoSession.workspace.dataSource, 'demo');
      assert.equal(demoSession.workspace.suppliers.length, 7);
      assert.equal(demoSession.savedRealWorkspace?.suppliers.length, 3);

      // Simulate full page reload while in Demo Mode
      const reloadedDemo = loadWorkspaceSession();
      assert.equal(reloadedDemo.mode, 'demo');
      assert.equal(reloadedDemo.workspace.suppliers.length, 7);
      assert.equal(reloadedDemo.savedRealWorkspace?.suppliers.length, 3);

      // Return to My Workspace — must restore exact 3 real suppliers and 14 real POs, zero demo leakage
      const restoredReal = returnToRealSession();
      assert.equal(restoredReal.mode, 'real');
      assert.equal(restoredReal.workspace.dataSource, 'real_csv');
      assert.equal(restoredReal.workspace.suppliers.length, 3);
      assert.equal(restoredReal.workspace.commitments.length, 14);
      assert.ok(
        restoredReal.workspace.suppliers.every((s) => !s.id.startsWith('sup-kestrel')),
        'No demo suppliers may leak into restored real workspace'
      );

      // Simulate reload while back in Real Mode
      const reloadedReal = loadWorkspaceSession();
      assert.equal(reloadedReal.mode, 'real');
      assert.equal(reloadedReal.workspace.commitments.length, 14);
    });
  });

  it('14. Imported data flows cleanly through ALL THREE engines (Risk Radar, Promise Integrity, Procurement Decision Intelligence)', () => {
    const ws = importSampleIntoEmpty().result.nextWorkspace;
    const supMap = new Map(ws.suppliers.map((s) => [s.id, s]));
    const computedCommitments = ws.commitments.map((c) =>
      computeCommitmentMetrics(c, supMap.get(c.supplierId), ws.scoringConfig, ANCHOR_TODAY)
    );
    const supplierMetrics = ws.suppliers.map((s) =>
      computeSupplierMetrics(s, computedCommitments, ws.scoringConfig)
    );
    const integrity = computePortfolioPromiseIntegrity(
      ws.suppliers,
      ws.commitments,
      ws.promiseIntegrityConfig,
      ANCHOR_TODAY
    );
    const radar = computeCommitmentRiskRadar(
      computedCommitments,
      supplierMetrics,
      ws.scoringConfig,
      ANCHOR_TODAY,
      integrity
    );
    const decisions = computePortfolioProcurementDecisions(
      supplierMetrics,
      integrity,
      radar,
      ws.scoringConfig,
      ws.promiseIntegrityConfig
    );

    const byName = (name: string) =>
      decisions.bySupplier.find((d) => d.supplierName === name)!;

    const harbor = byName('Harbor Precision CNC');
    const ironclad = byName('Ironclad Hydraulics Inc.');
    const summit = byName('Summit Surface Coatings');

    assert.ok(harbor && ironclad && summit);
    // 5 completed orders, 4/5 = 80% on-time vs original (1 honored +3d revision) -> PROCEED_WITH_MONITORING per Feature 3 rules
    assert.ok(
      harbor.category === 'PROCEED' || harbor.category === 'PROCEED_WITH_MONITORING',
      `Expected Harbor Precision CNC to be PROCEED or PROCEED_WITH_MONITORING, got ${harbor.category}`
    );
    assert.equal(harbor.category, 'PROCEED_WITH_MONITORING');
    assert.ok(
      ironclad.category === 'CONSIDER_ALTERNATIVE' || ironclad.category === 'LIMIT_EXPOSURE',
      `Expected Ironclad Hydraulics to be CONSIDER_ALTERNATIVE or LIMIT_EXPOSURE, got ${ironclad.category}`
    );
    assert.equal(summit.category, 'INSUFFICIENT_EVIDENCE');

    // Risk Radar flags Ironclad's overdue partial PO (PO-REAL-5105) as Critical
    const overduePartialAssessment = radar.assessments.find(
      (a) => a.poNumber === 'PO-REAL-5105'
    );
    assert.ok(overduePartialAssessment);
    assert.equal(overduePartialAssessment.riskLevel, 'Critical');
    assert.equal(overduePartialAssessment.isCurrentlyPartial, true);
    assert.equal(overduePartialAssessment.isOverdue, true);

    // Promise Integrity engine preserves Ironclad's 5 revised POs and buyer attribution
    const ironcladIntegrity = integrity.bySupplier.find(
      (s) => s.supplierName === 'Ironclad Hydraulics Inc.'
    )!;
    assert.equal(ironcladIntegrity.revisedCommitmentCount, 5);
    assert.ok(ironcladIntegrity.totalDaysExtended > 30);
    assert.ok(ironcladIntegrity.revisedDatesMissedCount >= 4);
  });

  it('15. Accessible validation, formula-injection neutralization in rejected CSV, and all 4 DataSourceBar states', () => {
    // Formula-injection vectors in rejected CSV rows must be prefixed with leading single quote
    const dangerousCsv = [
      'supplier_name,po_number,original_promised_date,ordered_quantity,notes',
      '"=CMD(""calc"")",PO-X1,bad-date,10,"+SUM(1,2)"',
      '@RISK,-PO-X2,2026-02-30,10,-1+1',
      'Safe Supplier,PO-OK,2026-10-15,10,Clean row',
    ].join('\n');
    const parsed = parseCsvText(dangerousCsv);
    assert.equal(parsed.ok, true);
    const report = validateAndPreviewCsvImport({
      fileName: 'mixed-security.csv',
      table: parsed.table,
      mapping: autoMapCsvColumns(parsed.table.headers),
      existingSuppliers: [],
      existingCommitments: [],
      duplicatePolicy: 'skip',
      unknownSupplierPolicy: 'create_automatically',
      targetMode: 'merge_into_my_workspace',
    });

    const rejectedCsv = buildRejectedRowsCsv(parsed.table, report, true);
    assert.ok(rejectedCsv !== null);
    assert.ok(rejectedCsv.includes("'=CMD"));
    assert.ok(rejectedCsv.includes("'+SUM(1,2)"));
    assert.ok(rejectedCsv.includes("'@RISK"));
    assert.ok(rejectedCsv.includes("'-1+1"));

    const exec = applyCsvImportToWorkspace({
      baseWorkspace: createEmptyWorkspace(),
      table: parsed.table,
      report,
      targetMode: 'merge_into_my_workspace',
    });
    assert.equal(exec.ok, true);
    assert.equal(exec.auditEntry.status, 'partial');
    assert.match(exec.headline, /1 record imported successfully/i);
    assert.match(exec.headline, /2 records need correction/i);
    assert.match(exec.headline, /rejected rows/i);

    // Derive all 4 explicit workspace data-source states
    const realWs = importSampleIntoEmpty().result.nextWorkspace;
    const supMap = new Map(realWs.suppliers.map((s) => [s.id, s]));
    const cc = realWs.commitments.map((c) =>
      computeCommitmentMetrics(c, supMap.get(c.supplierId), realWs.scoringConfig, ANCHOR_TODAY)
    );
    const sm = realWs.suppliers.map((s) =>
      computeSupplierMetrics(s, cc, realWs.scoringConfig)
    );
    const realDash = computeDashboardMetrics(sm, cc);

    const stateReal = deriveWorkspaceDataState({
      mode: 'real',
      workspace: realWs,
      dashboard: realDash,
      lastImportError: null,
    });
    assert.equal(stateReal.state, 'REAL_DATA');

    const stateDemo = deriveWorkspaceDataState({
      mode: 'demo',
      workspace: { ...realWs, dataSource: 'demo' },
      dashboard: realDash,
      lastImportError: null,
    });
    assert.equal(stateDemo.state, 'DEMO_DATA');

    const stateError = deriveWorkspaceDataState({
      mode: 'real',
      workspace: realWs,
      dashboard: realDash,
      lastImportError: {
        occurredAt: '2026-12-07T18:00:00.000Z',
        sourceType: 'csv',
        fileName: 'broken.csv',
        headline: 'Could not parse CSV.',
        correctiveAction: 'Check unclosed quotes.',
      },
    });
    assert.equal(stateError.state, 'IMPORT_ERROR');

    const emptyWs = createEmptyWorkspace();
    const stateInsufficientEmpty = deriveWorkspaceDataState({
      mode: 'real',
      workspace: emptyWs,
      dashboard: {
        totalSuppliers: 0,
        evaluatedSuppliers: 0,
        insufficientDataSuppliers: 0,
        totalCommitments: 0,
        evaluatedCommitments: 0,
      },
      lastImportError: null,
    });
    assert.equal(stateInsufficientEmpty.state, 'INSUFFICIENT_DATA');

    const stateInsufficientPartial = deriveWorkspaceDataState({
      mode: 'real',
      workspace: { ...emptyWs, dataSource: 'real_csv' },
      dashboard: {
        totalSuppliers: 1,
        evaluatedSuppliers: 0,
        insufficientDataSuppliers: 1,
        totalCommitments: 2,
        evaluatedCommitments: 2,
      },
      lastImportError: null,
    });
    assert.equal(stateInsufficientPartial.state, 'INSUFFICIENT_DATA');
    assert.match(stateInsufficientPartial.headline, /not a risk finding/i);
  });

  it('16. Olist provenance disclosure — exact verbatim text, provenance detection, and report visibility scoping', () => {
    assert.equal(
      OLIST_PROVENANCE_DISCLOSURE,
      'Source: Olist Brazilian E-Commerce Dataset (2016–2018). The original seller shipping deadline is used as a dispatch deadline proxy, and the carrier handoff date is used as dispatch completion. These are marketplace operational proxies, not contractual procurement promises or final customer receipt dates.'
    );

    // Matches filename hint
    assert.equal(
      detectOlistProvenance({
        importHistory: [{ fileName: 'olist_dispatch_sample.csv' }],
      }),
      true
    );

    // Matches 2016–2018 historical Olist window
    assert.equal(
      detectOlistProvenance({
        commitments: [
          {
            orderDate: '2017-03-10',
            promisedDate: '2017-03-16',
            actualDeliveryDate: '2017-03-15',
          },
        ],
      }),
      true
    );

    // Does not falsely match 2026 non-Olist records
    const sampleWs = importSampleIntoEmpty().result.nextWorkspace;
    assert.equal(
      detectOlistProvenance({
        importHistory: sampleWs.importHistory,
        commitments: sampleWs.commitments,
      }),
      false
    );

    // Report disclosure visible for real imported data (CSV, JSON backup, or importHistory) and Olist proxies
    assert.equal(
      shouldShowOlistReportDisclosure({
        mode: 'real',
        dataSource: 'real_csv',
        importHistory: sampleWs.importHistory,
        commitments: sampleWs.commitments,
      }),
      true
    );
    assert.equal(
      shouldShowOlistReportDisclosure({
        mode: 'real',
        dataSource: 'real_backup',
        importHistory: [],
        commitments: [],
      }),
      true
    );
    // Hidden in pure illustrative demo mode and pure non-Olist manual workspaces
    assert.equal(
      shouldShowOlistReportDisclosure({
        mode: 'demo',
        dataSource: 'demo',
        importHistory: [{ fileName: 'olist_orders.csv' }],
        commitments: [],
      }),
      false
    );
    assert.equal(
      shouldShowOlistReportDisclosure({
        mode: 'real',
        dataSource: 'real_manual',
        importHistory: [],
        commitments: sampleWs.commitments,
      }),
      false
    );
  });

  it('17. Import history metadata — records filename, imported record count, distinct suppliers, dataset date range, and timestamp with storage round-trip', () => {
    const olistCsv = [
      'supplier_name,supplier_code,po_number,po_date,original_promised_date,actual_delivery_date,ordered_quantity,delivered_quantity,notes',
      'Seller SP-01,SLR-001,ORD-1001,2016-10-04,2016-10-12,2016-10-11,1,1,carrier_handoff proxy',
      'Seller SP-01,SLR-001,ORD-1002,2017-06-15,2017-06-22,2017-06-25,2,2,carrier_handoff late',
      'Seller RJ-02,SLR-002,ORD-1003,2018-08-20,2018-08-28,,1,0,awaiting carrier handoff',
    ].join('\n');

    const parsed = parseCsvText(olistCsv);
    assert.equal(parsed.ok, true);
    const base = createEmptyWorkspace();
    const report = validateAndPreviewCsvImport({
      fileName: 'olist_marketplace_2016_2018.csv',
      table: parsed.table,
      mapping: autoMapCsvColumns(parsed.table.headers),
      existingSuppliers: base.suppliers,
      existingCommitments: base.commitments,
      duplicatePolicy: 'skip',
      unknownSupplierPolicy: 'create_automatically',
      targetMode: 'merge_into_my_workspace',
    });
    const stamp = '2026-12-08T08:15:00.000Z';
    const res = applyCsvImportToWorkspace({
      baseWorkspace: base,
      table: parsed.table,
      report,
      targetMode: 'merge_into_my_workspace',
      nowISO: stamp,
    });

    assert.equal(res.ok, true);
    const entry = res.auditEntry;
    assert.equal(entry.fileName, 'olist_marketplace_2016_2018.csv');
    assert.equal(resolveAuditImportedRecordCount(entry), 3);
    assert.equal(entry.supplierCount, 2);
    assert.equal(resolveAuditSupplierCount(entry), 2);
    assert.equal(entry.dateRangeStart, '2016-10-04');
    assert.equal(entry.dateRangeEnd, '2018-08-28');
    assert.equal(
      formatDatasetDateRange(entry.dateRangeStart, entry.dateRangeEnd),
      '2016-10-04 – 2018-08-28'
    );
    assert.equal(entry.importedAt, stamp);

    // Verify Olist provenance detects the imported workspace
    assert.equal(
      detectOlistProvenance({
        importHistory: res.nextWorkspace.importHistory,
        commitments: res.nextWorkspace.commitments,
      }),
      true
    );

    // JSON backup round-trip retains dateRangeStart, dateRangeEnd, and supplierCount
    const roundTrip = validateWorkspaceImport(JSON.parse(JSON.stringify(res.nextWorkspace)));
    assert.equal(roundTrip.ok, true);
    if (roundTrip.ok) {
      const savedEntry = roundTrip.state.importHistory?.[0];
      assert.ok(savedEntry);
      assert.equal(savedEntry.fileName, 'olist_marketplace_2016_2018.csv');
      assert.equal(savedEntry.supplierCount, 2);
      assert.equal(savedEntry.dateRangeStart, '2016-10-04');
      assert.equal(savedEntry.dateRangeEnd, '2018-08-28');
      assert.equal(savedEntry.importedAt, stamp);
    }

    // Backwards compatibility: older audit entries lacking supplierCount and date ranges resolve cleanly
    const legacyEntry = { ...entry };
    delete legacyEntry.supplierCount;
    delete legacyEntry.dateRangeStart;
    delete legacyEntry.dateRangeEnd;
    assert.equal(resolveAuditSupplierCount(legacyEntry), 2);
    assert.equal(
      formatDatasetDateRange(legacyEntry.dateRangeStart, legacyEntry.dateRangeEnd),
      'Unavailable'
    );
    assert.equal(computeCommitmentDateRange([]), null);
    assert.equal(formatDatasetDateRange('2017-05-01', '2017-05-01'), '2017-05-01');
  });

  it('18. Signal distinction — separates insufficient evidence, missing dates, and unavailable signals from actual risk findings', () => {
    // Insufficient evidence states are NEVER classified as risk findings
    assert.equal(classifySignalKind('Insufficient Data'), 'insufficient_evidence');
    assert.equal(classifySignalKind('INSUFFICIENT_EVIDENCE'), 'insufficient_evidence');
    assert.notEqual(classifySignalKind('Insufficient Data'), 'risk_finding');
    assert.notEqual(classifySignalKind('INSUFFICIENT_EVIDENCE'), 'risk_finding');

    // Actual risk findings are strictly classified as risk_finding
    for (const riskVal of [
      'High Risk',
      'Moderate Risk',
      'Critical',
      'Elevated',
      'Low Integrity',
      'Moderate Integrity',
      'CONSIDER_ALTERNATIVE',
      'LIMIT_EXPOSURE',
      'REQUEST_CONFIRMATION',
    ] as const) {
      assert.equal(classifySignalKind(riskVal), 'risk_finding');
    }

    // Positive states classified cleanly
    for (const posVal of ['Low Risk', 'Low', 'High Integrity', 'PROCEED'] as const) {
      assert.equal(classifySignalKind(posVal), 'positive_signal');
    }

    // Invalid or absent dates never produce fabricated ranges
    assert.equal(formatDatasetDateRange(null, null), 'Unavailable');
    assert.equal(formatDatasetDateRange('not-a-date', '2026-02-30'), 'Unavailable');
    assert.equal(
      computeCommitmentDateRange([{ orderDate: 'invalid', promisedDate: '' }]),
      null
    );
  });
});
