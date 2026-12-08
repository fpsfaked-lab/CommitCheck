import {
  SUPPLIER_CATEGORIES,
  type Commitment,
  type CsvColumnMapping,
  type CsvFieldIssue,
  type CsvImportExecutionResult,
  type CsvImportTargetMode,
  type CsvParsedTable,
  type CsvPreviewRow,
  type CsvRowValidationStatus,
  type CsvTargetField,
  type CsvValidationReport,
  type DateRevision,
  type DeliveryReceipt,
  type DuplicatePoPolicy,
  type ImportAuditEntry,
  type NormalizedCsvCommitmentDraft,
  type Supplier,
  type SupplierCategory,
  type UnknownSupplierPolicy,
  type WorkspaceState,
} from '../types/domain';
import { buildCsvContent } from '../utils/csv';
import { diffCalendarDays, isValidISODate } from '../utils/date';
import { computeCommitmentDateRange } from './dataSourceState';

/**
 * PROCUREMENT CSV INGESTION PIPELINE (Pure TypeScript, independent of React & Gemini)
 * -----------------------------------------------------------------------------------
 * Pipeline flow:
 *   Raw CSV File -> File/Structure Validation -> RFC 4180 Parsing -> Column Auto-Mapping
 *   -> Strict Date/Numeric/Integrity Validation -> Supplier & Duplicate PO Matching
 *   -> User Preview -> Safe, Idempotent Normalization into WorkspaceState
 *
 * Integrity guarantees:
 *  - Never silently discards invalid rows (every row classified as valid / duplicate /
 *    needs_correction / rejected with field-level issues).
 *  - Never silently overwrites an existing commitment's originalPromisedDate.
 *  - Never fabricates missing actual delivery dates or infers delivery from revised dates.
 *  - Keeps unknown values explicitly unknown; flags inferred original dates clearly.
 *  - Safe to repeat without accidentally creating duplicate suppliers or purchase orders.
 *  - Neutralizes spreadsheet formula injection in rejected-row CSV exports via `buildCsvContent`.
 */

export const MAX_CSV_FILE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_CSV_ROWS = 2000;
export const MAX_CSV_COLUMNS = 60;
export const MAX_CSV_CELL_LENGTH = 500;
export const ALLOWED_CSV_EXTENSIONS = ['.csv', '.tsv', '.txt'] as const;

export interface CsvFieldDefinition {
  key: CsvTargetField;
  label: string;
  group: 'core' | 'promise' | 'delivery' | 'context';
  requiredNote?: string;
  description: string;
  example: string;
  aliases: string[];
}

export const CSV_FIELD_DEFINITIONS: CsvFieldDefinition[] = [
  {
    key: 'supplierName',
    label: 'Supplier name',
    group: 'core',
    requiredNote: 'Required (or Supplier ID)',
    description: 'Legal or operating name of the supplier.',
    example: 'Kestrel Precision Machining',
    aliases: [
      'suppliername',
      'supplier',
      'vendorname',
      'vendor',
      'companyname',
      'manufacturer',
      'suppliercompany',
    ],
  },
  {
    key: 'supplierIdentifier',
    label: 'Supplier identifier / code',
    group: 'core',
    requiredNote: 'Required if name blank',
    description: 'Unique supplier code or ERP vendor ID used for matching.',
    example: 'KPM-01',
    aliases: [
      'supplieridentifier',
      'supplierid',
      'suppliercode',
      'vendorid',
      'vendorcode',
      'supcode',
      'accountcode',
    ],
  },
  {
    key: 'poNumber',
    label: 'Purchase order number',
    group: 'core',
    requiredNote: 'Required',
    description: 'Unique PO reference used to detect duplicates across imports.',
    example: 'PO-2026-4102',
    aliases: [
      'ponumber',
      'po',
      'purchaseordernumber',
      'purchaseorder',
      'ordernumber',
      'orderid',
      'pono',
      'poref',
      'commitmentid',
    ],
  },
  {
    key: 'orderDate',
    label: 'Purchase order date',
    group: 'core',
    description: 'Date PO was issued (YYYY-MM-DD). Defaults to promised date if absent.',
    example: '2026-10-01',
    aliases: [
      'orderdate',
      'purchaseorderdate',
      'podate',
      'issuedate',
      'createddate',
      'dateordered',
    ],
  },
  {
    key: 'originalPromisedDate',
    label: 'Original promised delivery date',
    group: 'promise',
    requiredNote: 'Required',
    description: 'Locked initial promised delivery date (YYYY-MM-DD). Never overwritten on repeat import.',
    example: '2026-10-15',
    aliases: [
      'originalpromiseddate',
      'originalpromiseddeliverydate',
      'promiseddate',
      'promiseddeliverydate',
      'initialpromiseddate',
      'origpromiseddate',
      'origduedate',
      'originalduedate',
      'duedate',
      'committeddate',
      'expecteddeliverydate',
    ],
  },
  {
    key: 'revisedPromisedDate',
    label: 'Revised promised delivery date',
    group: 'promise',
    description: 'Updated supplier promised delivery date (YYYY-MM-DD), if revised.',
    example: '2026-10-22',
    aliases: [
      'revisedpromiseddate',
      'revisedpromiseddeliverydate',
      'reviseddate',
      'reviseddeliverydate',
      'revisedduedate',
      'newpromiseddate',
      'updatedduedate',
      'currentduedate',
    ],
  },
  {
    key: 'revisionReason',
    label: 'Revision reason',
    group: 'promise',
    description: 'Recorded reason for a delivery-date revision.',
    example: 'Alloy bar mill queue delay',
    aliases: [
      'revisionreason',
      'delayreason',
      'changereason',
      'extensionreason',
      'reasonforrevision',
      'reschedulereason',
    ],
  },
  {
    key: 'revisionRecordedDate',
    label: 'Revision recorded date',
    group: 'promise',
    description: 'Date the schedule revision was logged (YYYY-MM-DD or ISO timestamp).',
    example: '2026-10-11',
    aliases: [
      'revisionrecordeddate',
      'revisiondate',
      'revisedon',
      'daterevised',
      'revisiontimestamp',
      'changedate',
    ],
  },
  {
    key: 'buyerAttribution',
    label: 'Buyer attribution',
    group: 'promise',
    description: 'Name or initials of buyer recording the revision (optional).',
    example: 'M. Patel',
    aliases: [
      'buyerattribution',
      'buyer',
      'buyername',
      'recordedby',
      'owner',
      'procurementlead',
      'updatedby',
    ],
  },
  {
    key: 'actualDeliveryDate',
    label: 'Actual delivery date',
    group: 'delivery',
    description: 'Actual dock receipt date (YYYY-MM-DD). Leave blank for open orders.',
    example: '2026-10-18',
    aliases: [
      'actualdeliverydate',
      'actualdate',
      'delivereddate',
      'deliverydate',
      'receiptdate',
      'receiveddate',
      'actualreceiptdate',
      'completeddate',
    ],
  },
  {
    key: 'deliveryStatus',
    label: 'Delivery status',
    group: 'delivery',
    description: 'Optional status hint (Pending, Open, Partial, Delivered, Delayed, Closed Short).',
    example: 'Delivered',
    aliases: [
      'deliverystatus',
      'status',
      'postatus',
      'orderstatus',
      'fulfillmentstatus',
      'receiptstatus',
    ],
  },
  {
    key: 'orderedQuantity',
    label: 'Ordered quantity',
    group: 'delivery',
    description: 'Positive numeric quantity ordered on the PO.',
    example: '250',
    aliases: [
      'orderedquantity',
      'orderedqty',
      'orderqty',
      'qtyordered',
      'quantityordered',
      'quantity',
      'qty',
    ],
  },
  {
    key: 'deliveredQuantity',
    label: 'Delivered quantity',
    group: 'delivery',
    description: 'Numeric quantity received so far (0 for undelivered open orders).',
    example: '250',
    aliases: [
      'deliveredquantity',
      'deliveredqty',
      'receivedquantity',
      'receivedqty',
      'qtydelivered',
      'qtyreceived',
      'shippedqty',
    ],
  },
  {
    key: 'unit',
    label: 'Unit of measure',
    group: 'delivery',
    description: 'Unit label such as pcs, units, kg, sets, pallets, meters, boxes, liters.',
    example: 'pcs',
    aliases: ['unit', 'uom', 'unitofmeasure', 'measure'],
  },
  {
    key: 'supplierCategory',
    label: 'Supplier category',
    group: 'context',
    description: 'Industrial category (defaults to "Other" for newly created suppliers).',
    example: 'CNC & Metalwork',
    aliases: ['suppliercategory', 'category', 'commodity', 'commoditygroup', 'vertical'],
  },
  {
    key: 'itemDescription',
    label: 'Item description',
    group: 'context',
    description: 'Short description of ordered part or material.',
    example: 'Anodized manifold block (Rev C)',
    aliases: [
      'itemdescription',
      'description',
      'item',
      'partdescription',
      'partname',
      'sku',
      'lineitem',
    ],
  },
  {
    key: 'orderValueUsd',
    label: 'Order value (USD)',
    group: 'context',
    description: 'Optional non-negative purchase order value in USD.',
    example: '14800',
    aliases: ['ordervalueusd', 'ordervalue', 'valueusd', 'amount', 'totalvalue', 'povalue', 'amountusd'],
  },
  {
    key: 'evidenceRef',
    label: 'Evidence / BOL reference',
    group: 'context',
    description: 'Optional packing slip, ASN, or bill of lading reference.',
    example: 'ASN-88341',
    aliases: ['evidenceref', 'bol', 'asn', 'packinglist', 'receiptref', 'trackingref', 'reference'],
  },
  {
    key: 'notes',
    label: 'Notes',
    group: 'context',
    description: 'Optional operational receiving notes.',
    example: 'Passed incoming dimensional check',
    aliases: ['notes', 'note', 'comments', 'comment', 'remarks'],
  },
];

export type CsvFileCheckResult =
  | { ok: true; safeFileName: string }
  | { ok: false; headline: string; correctiveAction: string; technicalDetails: string };

export function sanitizeFileName(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() ?? 'import.csv';
  const cleaned = sanitizeImportedText(base, 120).replace(/[<>:"|?*]/g, '_');
  return cleaned || 'import.csv';
}

/**
 * Strips NUL bytes and non-printable ASCII control characters while preserving tabs/spaces/newlines
 * safely normalized to single spaces for structured display fields.
 */
export function sanitizeImportedText(raw: string, maxLength: number): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      out += ' ';
    } else if (code >= 0x20 && code !== 0x7f) {
      out += raw[i];
    }
  }
  const collapsed = out.replace(/\s+/g, ' ').trim();
  return collapsed.length > maxLength ? collapsed.slice(0, maxLength).trim() : collapsed;
}

export function validateCsvFileMeta(file: {
  name: string;
  size: number;
  type?: string;
}): CsvFileCheckResult {
  const safeFileName = sanitizeFileName(file.name);
  const lower = safeFileName.toLowerCase();
  const hasAllowedExt = ALLOWED_CSV_EXTENSIONS.some((ext) => lower.endsWith(ext));

  if (!hasAllowedExt) {
    return {
      ok: false,
      headline: `Unsupported file type for "${safeFileName}".`,
      correctiveAction: 'Export your procurement sheet as a UTF-8 .csv (or .tsv) file and try again.',
      technicalDetails: `Extension check failed. File: "${safeFileName}", MIME: "${file.type || 'unknown'}". Allowed extensions: ${ALLOWED_CSV_EXTENSIONS.join(', ')}.`,
    };
  }

  if (file.size === 0) {
    return {
      ok: false,
      headline: `The file "${safeFileName}" is empty.`,
      correctiveAction: 'Select a CSV file that contains a header row and at least one purchase order row.',
      technicalDetails: 'Reported file byte size is 0.',
    };
  }

  if (file.size > MAX_CSV_FILE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(2);
    return {
      ok: false,
      headline: `The file "${safeFileName}" is too large (${mb} MB).`,
      correctiveAction: 'Split the dataset into batches of 2 MB or smaller (up to 2,000 rows per file).',
      technicalDetails: `Byte size ${file.size} exceeds MAX_CSV_FILE_BYTES (${MAX_CSV_FILE_BYTES}).`,
    };
  }

  return { ok: true, safeFileName };
}

function detectDelimiter(headerSample: string): ',' | ';' | '\t' {
  let inQuotes = false;
  let commas = 0;
  let semis = 0;
  let tabs = 0;
  for (let i = 0; i < headerSample.length; i += 1) {
    const ch = headerSample[i];
    if (ch === '"') {
      if (inQuotes && headerSample[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === '\n' || ch === '\r') break;
      if (ch === ',') commas += 1;
      else if (ch === ';') semis += 1;
      else if (ch === '\t') tabs += 1;
    }
  }
  if (tabs > commas && tabs >= semis && tabs > 0) return '\t';
  if (semis > commas && semis > 0) return ';';
  return ',';
}

export type CsvParseResult =
  | { ok: true; table: CsvParsedTable }
  | { ok: false; headline: string; correctiveAction: string; technicalDetails: string };

/**
 * Pure RFC 4180 CSV parser with UTF-8 BOM stripping, quoted newline/comma support,
 * delimiter auto-detection (comma / semicolon / tab), binary check, and strict safety bounds.
 */
export function parseCsvText(rawText: string): CsvParseResult {
  if (typeof rawText !== 'string') {
    return {
      ok: false,
      headline: 'Unable to read CSV text.',
      correctiveAction: 'Select a valid UTF-8 text CSV file and retry.',
      technicalDetails: `Expected string input, received ${typeof rawText}.`,
    };
  }

  if (rawText.includes('\u0000')) {
    return {
      ok: false,
      headline: 'The selected file appears to be binary rather than plain-text CSV.',
      correctiveAction:
        'If this is an Excel (.xlsx) or PDF file, re-export it as "CSV UTF-8 (Comma delimited)" before importing.',
      technicalDetails: 'NUL byte (0x00) detected in uploaded content.',
    };
  }

  const byteLen = rawText.length * 2;
  if (byteLen > MAX_CSV_FILE_BYTES * 2) {
    return {
      ok: false,
      headline: 'CSV content exceeds the 2 MB browser safety limit.',
      correctiveAction: 'Split the CSV into smaller batches (up to 2,000 rows per file) and retry.',
      technicalDetails: `Character length ${rawText.length} exceeds permitted limit.`,
    };
  }

  const text = rawText.startsWith('\uFEFF') ? rawText.slice(1) : rawText;
  if (text.trim().length === 0) {
    return {
      ok: false,
      headline: 'The CSV file contains no data.',
      correctiveAction: 'Ensure the file includes a header row and at least one purchase order row.',
      technicalDetails: 'Input is empty or whitespace-only after BOM stripping.',
    };
  }

  const delimiter = detectDelimiter(text);
  const records: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;
  let quoteStartLine = 1;
  let currentLine = 1;
  let cellTruncatedCount = 0;

  const pushCell = () => {
    if (currentCell.length > MAX_CSV_CELL_LENGTH) {
      cellTruncatedCount += 1;
      currentRow.push(currentCell.slice(0, MAX_CSV_CELL_LENGTH));
    } else {
      currentRow.push(currentCell);
    }
    currentCell = '';
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          if (currentCell.length <= MAX_CSV_CELL_LENGTH) currentCell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === '\n') currentLine += 1;
        if (currentCell.length <= MAX_CSV_CELL_LENGTH) currentCell += ch;
      }
    } else if (ch === '"') {
      if (currentCell.length > 0 && currentCell.trim().length > 0) {
        return {
          ok: false,
          headline: `Malformed quotation mark near line ${currentLine}.`,
          correctiveAction:
            'Wrap fields containing quotes in double quotes and escape inner quotes as "" (RFC 4180), then re-upload.',
          technicalDetails: `Unexpected unescaped '"' inside unquoted field at line ${currentLine}, column ${currentRow.length + 1}.`,
        };
      }
      currentCell = '';
      inQuotes = true;
      quoteStartLine = currentLine;
    } else if (ch === delimiter) {
      pushCell();
      if (currentRow.length > MAX_CSV_COLUMNS) {
        return {
          ok: false,
          headline: `CSV exceeds the maximum of ${MAX_CSV_COLUMNS} columns (line ${currentLine}).`,
          correctiveAction: 'Remove unused extra columns from the export and try again.',
          technicalDetails: `Column count exceeded MAX_CSV_COLUMNS=${MAX_CSV_COLUMNS} at line ${currentLine}.`,
        };
      }
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      pushCell();
      records.push(currentRow);
      currentRow = [];
      currentLine += 1;
      if (records.length > MAX_CSV_ROWS + 1) {
        return {
          ok: false,
          headline: `CSV contains more than ${MAX_CSV_ROWS.toLocaleString()} data rows.`,
          correctiveAction: `Split your export into files of ${MAX_CSV_ROWS.toLocaleString()} rows or fewer and import them in sequence (duplicates are automatically skipped).`,
          technicalDetails: `Row count exceeded MAX_CSV_ROWS=${MAX_CSV_ROWS} (plus 1 header row).`,
        };
      }
    } else {
      if (currentCell.length <= MAX_CSV_CELL_LENGTH) currentCell += ch;
    }
  }

  if (inQuotes) {
    return {
      ok: false,
      headline: `Unclosed quoted field starting on line ${quoteStartLine}.`,
      correctiveAction:
        'Check line ' +
        quoteStartLine +
        ' in a spreadsheet or text editor for a missing closing double quote (") and re-save as CSV.',
      technicalDetails: `Reached EOF while inside quoted field opened at line ${quoteStartLine}.`,
    };
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    pushCell();
    records.push(currentRow);
  }

  // Drop completely blank lines while preserving non-empty rows
  const nonEmptyRecords = records.filter((row) => row.some((c) => c.trim().length > 0));
  if (nonEmptyRecords.length === 0) {
    return {
      ok: false,
      headline: 'The CSV file contains no readable rows.',
      correctiveAction: 'Confirm the file has a header line followed by commitment rows.',
      technicalDetails: 'All parsed records were blank.',
    };
  }

  if (nonEmptyRecords.length > MAX_CSV_ROWS + 1) {
    return {
      ok: false,
      headline: `CSV contains more than ${MAX_CSV_ROWS.toLocaleString()} data rows.`,
      correctiveAction: `Split your export into files of ${MAX_CSV_ROWS.toLocaleString()} rows or fewer and import them in sequence (duplicates are automatically skipped).`,
      technicalDetails: `Row count (${nonEmptyRecords.length - 1}) exceeded MAX_CSV_ROWS=${MAX_CSV_ROWS} (plus 1 header row).`,
    };
  }

  const rawHeaderRow = nonEmptyRecords[0];
  if (rawHeaderRow.length < 2) {
    return {
      ok: false,
      headline: 'Could not detect multiple columns in the header row.',
      correctiveAction:
        'Verify the file uses commas (,), semicolons (;), or tabs to separate columns and contains at least Supplier, PO Number, and Promised Date.',
      technicalDetails: `Parsed ${rawHeaderRow.length} column(s) in header using delimiter "${delimiter === '\t' ? '\\t' : delimiter}".`,
    };
  }

  const parseWarnings: string[] = [];
  const seenHeaders = new Map<string, number>();
  const originalHeaders = rawHeaderRow.map((h) => sanitizeImportedText(h, 80));
  const headers = originalHeaders.map((raw, idx) => {
    const base = raw || `Column ${idx + 1}`;
    if (!raw) {
      parseWarnings.push(`Blank header in column ${idx + 1} was labelled "${base}".`);
    }
    const key = base.toLowerCase();
    const count = (seenHeaders.get(key) ?? 0) + 1;
    seenHeaders.set(key, count);
    if (count > 1) {
      const renamed = `${base} (${count})`;
      parseWarnings.push(`Duplicate header "${base}" was labelled "${renamed}" for mapping.`);
      return renamed;
    }
    return base;
  });

  const dataRows = nonEmptyRecords.slice(1);
  if (dataRows.length === 0) {
    return {
      ok: false,
      headline: 'Header row found, but there are no purchase commitment rows below it.',
      correctiveAction: 'Add at least one commitment row below the header line and upload again.',
      technicalDetails: `Detected ${headers.length} headers and 0 data rows.`,
    };
  }

  if (cellTruncatedCount > 0) {
    parseWarnings.push(
      `${cellTruncatedCount} cell${cellTruncatedCount === 1 ? '' : 's'} exceeded ${MAX_CSV_CELL_LENGTH} characters and ${cellTruncatedCount === 1 ? 'was' : 'were'} trimmed for safety.`
    );
  }
  if (delimiter !== ',') {
    parseWarnings.push(
      `Detected ${delimiter === ';' ? 'semicolon (;)' : 'tab'} column delimiter automatically.`
    );
  }

  return {
    ok: true,
    table: {
      headers,
      originalHeaders,
      rows: dataRows,
      delimiter,
      parseWarnings,
    },
  };
}

function normalizeHeaderToken(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Automatically maps parsed CSV headers onto CommitCheck fields using unambiguous alias matching.
 */
export function autoMapCsvColumns(headers: string[]): CsvColumnMapping {
  const mapping: CsvColumnMapping = {};
  const usedHeaders = new Set<string>();
  const normalizedHeaders = headers.map((h) => ({ header: h, token: normalizeHeaderToken(h) }));

  // Pass 1: exact normalized alias match
  for (const def of CSV_FIELD_DEFINITIONS) {
    const match = normalizedHeaders.find(
      (nh) => !usedHeaders.has(nh.header) && def.aliases.includes(nh.token)
    );
    if (match) {
      mapping[def.key] = match.header;
      usedHeaders.add(match.header);
    }
  }

  // Pass 2: safe substring fallback for longer descriptive headers (e.g. "Vendor Name (Legal)")
  for (const def of CSV_FIELD_DEFINITIONS) {
    if (mapping[def.key]) continue;
    const match = normalizedHeaders.find(
      (nh) =>
        !usedHeaders.has(nh.header) &&
        def.aliases.some((alias) => alias.length >= 6 && nh.token.includes(alias))
    );
    if (match) {
      mapping[def.key] = match.header;
      usedHeaders.add(match.header);
    }
  }

  return mapping;
}

/**
 * Parses an unambiguous calendar date into strict YYYY-MM-DD.
 * Accepts YYYY-MM-DD, YYYY/MM/DD, and ISO-8601 timestamps (extracting the date portion).
 * Rejects ambiguous regional formats (e.g. 03/04/2026) and impossible dates (e.g. 2026-02-30).
 */
export function parseCsvDate(raw: string): { ok: true; iso: string } | { ok: false; reason: string } {
  const cleaned = sanitizeImportedText(raw, 40);
  if (!cleaned) return { ok: false, reason: 'Date is empty.' };

  // ISO date with optional time component: YYYY-MM-DD or YYYY-MM-DDTHH:mm... or YYYY-MM-DD HH:mm...
  const isoMatch = /^(\d{4})[-/](\d{2})[-/](\d{2})(?:[T\s].*)?$/.exec(cleaned);
  if (isoMatch) {
    const candidate = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    if (isValidISODate(candidate)) {
      const year = Number(isoMatch[1]);
      if (year < 2000 || year > 2100) {
        return {
          ok: false,
          reason: `Year ${year} is outside the supported range (2000–2100).`,
        };
      }
      return { ok: true, iso: candidate };
    }
    return {
      ok: false,
      reason: `"${cleaned}" is not a valid calendar date.`,
    };
  }

  return {
    ok: false,
    reason: `Unrecognized or ambiguous date "${cleaned}". Use unambiguous YYYY-MM-DD format (e.g. 2026-11-15).`,
  };
}

function parseCsvNumber(
  raw: string,
  options: { allowCurrency?: boolean; min: number; max: number; label: string }
): { ok: true; value: number } | { ok: false; reason: string } {
  let cleaned = sanitizeImportedText(raw, 40).replace(/,/g, '');
  if (options.allowCurrency) {
    cleaned = cleaned.replace(/^\$/, '').replace(/^USD\s*/i, '');
  }
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    return { ok: false, reason: `${options.label} "${raw.trim()}" is not a valid number.` };
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num)) {
    return { ok: false, reason: `${options.label} is not a finite number.` };
  }
  if (num < options.min || num > options.max) {
    return {
      ok: false,
      reason: `${options.label} (${num}) must be between ${options.min} and ${options.max.toLocaleString()}.`,
    };
  }
  return { ok: true, value: num };
}

function normalizeSupplierCategory(raw: string | undefined): SupplierCategory {
  if (!raw) return 'Other';
  const cleaned = sanitizeImportedText(raw, 60).toLowerCase();
  const exact = SUPPLIER_CATEGORIES.find((c) => c.toLowerCase() === cleaned);
  if (exact) return exact;
  if (cleaned.includes('cnc') || cleaned.includes('metal') || cleaned.includes('machin')) {
    return 'CNC & Metalwork';
  }
  if (cleaned.includes('fastener') || cleaned.includes('hardware') || cleaned.includes('bolt')) {
    return 'Hardware & Fasteners';
  }
  if (cleaned.includes('plastic') || cleaned.includes('polymer') || cleaned.includes('mold')) {
    return 'Plastics & Molding';
  }
  if (cleaned.includes('hydraulic') || cleaned.includes('valve') || cleaned.includes('fluid')) {
    return 'Fluid Power & Valves';
  }
  if (cleaned.includes('packag') || cleaned.includes('corrugat') || cleaned.includes('crat')) {
    return 'Corrugated & Crating';
  }
  if (cleaned.includes('electron') || cleaned.includes('pcb') || cleaned.includes('circuit')) {
    return 'Electronics & Controls';
  }
  if (cleaned.includes('coat') || cleaned.includes('finish') || cleaned.includes('plat')) {
    return 'Surface Finishing';
  }
  if (cleaned.includes('raw') || cleaned.includes('steel') || cleaned.includes('alloy')) {
    return 'Raw Materials';
  }
  if (cleaned.includes('freight') || cleaned.includes('logistic') || cleaned.includes('ship')) {
    return 'Logistics & Freight';
  }
  return 'Other';
}

function normalizeDeliveryStatusHint(
  raw: string | undefined
): 'delivered' | 'partial' | 'closed_short' | 'open' | 'unknown' {
  if (!raw) return 'unknown';
  const s = sanitizeImportedText(raw, 40).toLowerCase().replace(/[_-]/g, ' ');
  if (!s) return 'unknown';
  if (s.includes('short') || s.includes('closed short')) return 'closed_short';
  if (s.includes('partial') || s.includes('split') || s.includes('backorder')) return 'partial';
  if (
    s === 'delivered' ||
    s === 'completed' ||
    s === 'complete' ||
    s === 'received' ||
    s === 'on time' ||
    s === 'ontime' ||
    s === 'delayed' ||
    s === 'late' ||
    s === 'closed'
  ) {
    return 'delivered';
  }
  if (
    s === 'pending' ||
    s === 'open' ||
    s === 'in transit' ||
    s === 'overdue' ||
    s === 'scheduled' ||
    s === 'ordered'
  ) {
    return 'open';
  }
  return 'unknown';
}

function generateDeterministicSupplierCode(
  name: string,
  usedCodes: Set<string>
): string {
  const letters = name
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 3);
  const prefix = (letters || 'SUP').padEnd(3, 'X');
  let n = 1;
  while (n < 9999) {
    const candidate = `${prefix}-${String(n).padStart(2, '0')}`;
    if (!usedCodes.has(candidate.toLowerCase())) {
      usedCodes.add(candidate.toLowerCase());
      return candidate;
    }
    n += 1;
  }
  return `IMP-${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

export interface ValidateCsvOptions {
  fileName: string;
  table: CsvParsedTable;
  mapping: CsvColumnMapping;
  existingSuppliers: Supplier[];
  existingCommitments: Commitment[];
  duplicatePolicy: DuplicatePoPolicy;
  unknownSupplierPolicy: UnknownSupplierPolicy;
  targetMode: CsvImportTargetMode;
}

/**
 * Validates every parsed CSV row against the mapped CommitCheck schema, matches existing
 * suppliers, flags duplicate PO numbers (in-file and workspace), and classifies every row
 * transparently without silently discarding invalid records.
 */
export function validateAndPreviewCsvImport(options: ValidateCsvOptions): CsvValidationReport {
  const {
    fileName,
    table,
    mapping,
    duplicatePolicy,
    unknownSupplierPolicy,
    targetMode,
  } = options;

  const baseSuppliers = targetMode === 'replace_my_workspace' ? [] : options.existingSuppliers;
  const baseCommitments = targetMode === 'replace_my_workspace' ? [] : options.existingCommitments;

  const headerIndex = new Map<string, number>();
  table.headers.forEach((h, idx) => headerIndex.set(h, idx));

  const missingMandatoryColumns: string[] = [];
  if (!mapping.supplierName && !mapping.supplierIdentifier) {
    missingMandatoryColumns.push('Supplier name (or Supplier identifier)');
  }
  if (!mapping.poNumber) {
    missingMandatoryColumns.push('Purchase order number');
  }
  if (!mapping.originalPromisedDate && !mapping.revisedPromisedDate) {
    missingMandatoryColumns.push('Original promised delivery date');
  }

  const globalWarnings: string[] = [...table.parseWarnings];
  if (!mapping.originalPromisedDate && mapping.revisedPromisedDate) {
    globalWarnings.push(
      'Original promised date column is not mapped. Promised dates will be flagged as inferred from the revised promised date per Feature 2 Promise Integrity rules.'
    );
  }
  if (!mapping.orderedQuantity) {
    globalWarnings.push(
      'Ordered quantity column is not mapped. Records will default to 1 unit for date-variance tracking.'
    );
  }

  const supplierByCode = new Map<string, Supplier>();
  const supplierByName = new Map<string, Supplier>();
  const usedCodes = new Set<string>();
  for (const s of baseSuppliers) {
    if (s.code.trim()) {
      supplierByCode.set(s.code.trim().toLowerCase(), s);
      usedCodes.add(s.code.trim().toLowerCase());
    }
    supplierByName.set(s.name.trim().toLowerCase(), s);
  }

  const existingByPo = new Map<string, Commitment>();
  for (const c of baseCommitments) {
    existingByPo.set(c.poNumber.trim().toLowerCase(), c);
  }

  const seenPoInFile = new Map<string, number>();
  const pendingNewSuppliers = new Map<string, { code: string; name: string; category: SupplierCategory }>();
  const matchedSupplierIds = new Set<string>();

  const getCell = (row: string[], field: CsvTargetField): string => {
    const mappedHeader = mapping[field];
    if (!mappedHeader) return '';
    const idx = headerIndex.get(mappedHeader);
    if (idx === undefined) return '';
    return row[idx] ?? '';
  };

  const rows: CsvPreviewRow[] = table.rows.map((rawValues, idx) => {
    const rowNumber = idx + 2; // 1-indexed including header row
    const rawByHeader: Record<string, string> = {};
    table.headers.forEach((h, ci) => {
      rawByHeader[h] = rawValues[ci] ?? '';
    });

    const errors: CsvFieldIssue[] = [];
    const warnings: CsvFieldIssue[] = [];

    if (rawValues.length !== table.headers.length) {
      warnings.push({
        field: 'row',
        severity: 'warning',
        code: 'COLUMN_COUNT_MISMATCH',
        message: `Row has ${rawValues.length} column(s) while header defines ${table.headers.length}. Verify values aligned properly.`,
      });
    }

    if (missingMandatoryColumns.length > 0) {
      errors.push({
        field: 'row',
        severity: 'error',
        code: 'MISSING_MANDATORY_COLUMNS',
        message: `Map mandatory columns first: ${missingMandatoryColumns.join(', ')}.`,
      });
      return {
        rowNumber,
        rawValues,
        rawByHeader,
        status: 'rejected',
        errors,
        warnings,
        draft: null,
      };
    }

    // 1. PO Number
    const poNumber = sanitizeImportedText(getCell(rawValues, 'poNumber'), 40);
    if (!poNumber) {
      errors.push({
        field: 'poNumber',
        severity: 'error',
        code: 'MISSING_PO_NUMBER',
        message: 'Purchase order number is required.',
      });
    }

    // 2. Supplier identification & matching
    const rawSupName = sanitizeImportedText(getCell(rawValues, 'supplierName'), 120);
    const rawSupCode = sanitizeImportedText(getCell(rawValues, 'supplierIdentifier'), 24);
    const supCategory = normalizeSupplierCategory(getCell(rawValues, 'supplierCategory'));

    if (!rawSupName && !rawSupCode) {
      errors.push({
        field: 'supplierName',
        severity: 'error',
        code: 'MISSING_SUPPLIER',
        message: 'Supplier name or supplier identifier is required.',
      });
    }

    let matchedSupplier: Supplier | undefined;
    let supplierMatchKind: NormalizedCsvCommitmentDraft['supplierMatchKind'] = 'new_supplier';
    if (rawSupCode && supplierByCode.has(rawSupCode.toLowerCase())) {
      matchedSupplier = supplierByCode.get(rawSupCode.toLowerCase());
      supplierMatchKind = 'existing_by_code';
    } else if (rawSupName && supplierByName.has(rawSupName.toLowerCase())) {
      matchedSupplier = supplierByName.get(rawSupName.toLowerCase());
      supplierMatchKind = 'existing_by_name';
    }

    let unknownSupplierRejected = false;
    if (!matchedSupplier && (rawSupName || rawSupCode)) {
      if (unknownSupplierPolicy === 'reject_unknown') {
        unknownSupplierRejected = true;
        errors.push({
          field: rawSupName ? 'supplierName' : 'supplierIdentifier',
          severity: 'error',
          code: 'UNKNOWN_SUPPLIER',
          message: `Unknown supplier "${rawSupName || rawSupCode}" is not in the workspace. Add it first or allow automatic supplier creation.`,
        });
      }
    }

    // 3. Dates (strict, never fabricated)
    const rawOrigDate = getCell(rawValues, 'originalPromisedDate').trim();
    const rawRevDate = getCell(rawValues, 'revisedPromisedDate').trim();
    const rawOrderDate = getCell(rawValues, 'orderDate').trim();
    const rawActualDate = getCell(rawValues, 'actualDeliveryDate').trim();
    const rawRevRecDate = getCell(rawValues, 'revisionRecordedDate').trim();

    let originalPromisedDate: string | undefined;
    let originalPromiseInferred = false;
    let promisedDate = '';

    if (rawOrigDate) {
      const parsed = parseCsvDate(rawOrigDate);
      if (parsed.ok) {
        originalPromisedDate = parsed.iso;
        promisedDate = parsed.iso;
      } else {
        errors.push({
          field: 'originalPromisedDate',
          severity: 'error',
          code: 'INVALID_ORIGINAL_DATE',
          message: `Original promised date: ${parsed.reason}`,
        });
      }
    }

    let revisedDate: string | undefined;
    if (rawRevDate) {
      const parsed = parseCsvDate(rawRevDate);
      if (parsed.ok) {
        revisedDate = parsed.iso;
      } else {
        errors.push({
          field: 'revisedPromisedDate',
          severity: 'error',
          code: 'INVALID_REVISED_DATE',
          message: `Revised promised date: ${parsed.reason}`,
        });
      }
    }

    if (!rawOrigDate) {
      if (revisedDate) {
        // Explicit fallback per Feature 2: do NOT mark as explicit original date or invent a revision
        promisedDate = revisedDate;
        originalPromisedDate = undefined;
        originalPromiseInferred = true;
        warnings.push({
          field: 'originalPromisedDate',
          severity: 'warning',
          code: 'ORIGINAL_DATE_INFERRED',
          message:
            'Original promised date is missing. Marked as inferred from revised date without fabricating a revision entry.',
        });
      } else if (!rawRevDate) {
        errors.push({
          field: 'originalPromisedDate',
          severity: 'error',
          code: 'MISSING_ORIGINAL_PROMISED_DATE',
          message: 'Original promised delivery date is required (YYYY-MM-DD).',
        });
      }
    }

    let orderDate = promisedDate;
    if (rawOrderDate) {
      const parsed = parseCsvDate(rawOrderDate);
      if (parsed.ok) {
        orderDate = parsed.iso;
      } else {
        errors.push({
          field: 'orderDate',
          severity: 'error',
          code: 'INVALID_ORDER_DATE',
          message: `Purchase order date: ${parsed.reason}`,
        });
      }
    } else if (promisedDate) {
      warnings.push({
        field: 'orderDate',
        severity: 'warning',
        code: 'MISSING_ORDER_DATE',
        message: 'Purchase order date blank; anchored to promised delivery date.',
      });
    }

    let actualDeliveryDate: string | undefined;
    if (rawActualDate) {
      const parsed = parseCsvDate(rawActualDate);
      if (parsed.ok) {
        actualDeliveryDate = parsed.iso;
      } else {
        errors.push({
          field: 'actualDeliveryDate',
          severity: 'error',
          code: 'INVALID_ACTUAL_DATE',
          message: `Actual delivery date: ${parsed.reason}`,
        });
      }
    }

    let revisionRecordedDate: string | undefined;
    if (rawRevRecDate) {
      const parsed = parseCsvDate(rawRevRecDate);
      if (parsed.ok) {
        revisionRecordedDate = parsed.iso;
      } else {
        warnings.push({
          field: 'revisionRecordedDate',
          severity: 'warning',
          code: 'INVALID_REVISION_RECORDED_DATE',
          message: `Revision recorded date ignored: ${parsed.reason}`,
        });
      }
    }

    // Chronological sanity checks
    if (orderDate && promisedDate && diffCalendarDays(orderDate, promisedDate) < 0) {
      warnings.push({
        field: 'originalPromisedDate',
        severity: 'warning',
        code: 'PROMISED_BEFORE_ORDER',
        message: `Promised date (${promisedDate}) is earlier than PO date (${orderDate}).`,
      });
    }
    if (orderDate && actualDeliveryDate && diffCalendarDays(orderDate, actualDeliveryDate) < 0) {
      errors.push({
        field: 'actualDeliveryDate',
        severity: 'error',
        code: 'ACTUAL_BEFORE_ORDER',
        message: `Actual delivery date (${actualDeliveryDate}) cannot be earlier than PO date (${orderDate}).`,
      });
    }
    if (originalPromisedDate && revisedDate && revisedDate === originalPromisedDate) {
      warnings.push({
        field: 'revisedPromisedDate',
        severity: 'warning',
        code: 'REVISED_EQUALS_ORIGINAL',
        message: 'Revised date matches original promised date; no schedule revision created.',
      });
      revisedDate = undefined;
    }

    // 4. Status & Quantities (never infer actualDeliveryDate from status or revisedDate!)
    const statusHint = normalizeDeliveryStatusHint(getCell(rawValues, 'deliveryStatus'));
    if ((statusHint === 'delivered' || statusHint === 'closed_short') && !actualDeliveryDate) {
      errors.push({
        field: 'actualDeliveryDate',
        severity: 'error',
        code: 'DELIVERED_WITHOUT_DATE',
        message:
          'Delivery status indicates completed/delivered, but actual delivery date is blank. CommitCheck will not fabricate a delivery date.',
      });
    }

    const rawOrdQty = getCell(rawValues, 'orderedQuantity').trim();
    const rawDelQty = getCell(rawValues, 'deliveredQuantity').trim();

    let orderedQuantity = 1;
    if (rawOrdQty) {
      const parsed = parseCsvNumber(rawOrdQty, {
        min: 0.0001,
        max: 100_000_000,
        label: 'Ordered quantity',
      });
      if (parsed.ok) {
        orderedQuantity = parsed.value;
      } else {
        errors.push({
          field: 'orderedQuantity',
          severity: 'error',
          code: 'INVALID_ORDERED_QTY',
          message: parsed.reason,
        });
      }
    } else if (mapping.orderedQuantity) {
      warnings.push({
        field: 'orderedQuantity',
        severity: 'warning',
        code: 'BLANK_ORDERED_QTY',
        message: 'Ordered quantity blank; defaulted to 1 unit.',
      });
    }

    let deliveredQuantity = 0;
    if (rawDelQty) {
      const parsed = parseCsvNumber(rawDelQty, {
        min: 0,
        max: orderedQuantity * 2,
        label: 'Delivered quantity',
      });
      if (parsed.ok) {
        deliveredQuantity = parsed.value;
      } else {
        errors.push({
          field: 'deliveredQuantity',
          severity: 'error',
          code: 'INVALID_DELIVERED_QTY',
          message: parsed.reason,
        });
      }
    } else if (actualDeliveryDate) {
      if (statusHint === 'partial' || statusHint === 'closed_short') {
        errors.push({
          field: 'deliveredQuantity',
          severity: 'error',
          code: 'PARTIAL_MISSING_QTY',
          message:
            'Status indicates partial or short delivery, so delivered quantity must be provided.',
        });
      } else {
        deliveredQuantity = orderedQuantity;
        if (mapping.deliveredQuantity) {
          warnings.push({
            field: 'deliveredQuantity',
            severity: 'warning',
            code: 'DELIVERED_QTY_DEFAULTED',
            message: `Delivered quantity blank alongside actual delivery date; assumed full quantity (${orderedQuantity}).`,
          });
        }
      }
    }

    const closedShort =
      statusHint === 'closed_short' && Boolean(actualDeliveryDate) && deliveredQuantity < orderedQuantity;
    const isPartialRow =
      statusHint === 'partial' ||
      closedShort ||
      (deliveredQuantity > 0 && deliveredQuantity < orderedQuantity);

    if (deliveredQuantity > 0 && deliveredQuantity >= orderedQuantity && !actualDeliveryDate) {
      warnings.push({
        field: 'actualDeliveryDate',
        severity: 'warning',
        code: 'QTY_FULL_NO_ACTUAL_DATE',
        message:
          'Delivered quantity meets ordered quantity, but actual delivery date is blank. Order will remain open until actual receipt date is recorded.',
      });
    }

    // Optional order value
    let orderValueUsd: number | undefined;
    const rawValue = getCell(rawValues, 'orderValueUsd').trim();
    if (rawValue) {
      const parsed = parseCsvNumber(rawValue, {
        allowCurrency: true,
        min: 0,
        max: 1_000_000_000,
        label: 'Order value (USD)',
      });
      if (parsed.ok) {
        orderValueUsd = parsed.value;
      } else {
        warnings.push({
          field: 'orderValueUsd',
          severity: 'warning',
          code: 'INVALID_ORDER_VALUE',
          message: `${parsed.reason} Field left blank.`,
        });
      }
    }

    // 5. Duplicate PO detection (in-file + existing workspace)
    const poKey = poNumber.toLowerCase();
    if (poKey && seenPoInFile.has(poKey)) {
      const firstRow = seenPoInFile.get(poKey)!;
      errors.push({
        field: 'poNumber',
        severity: 'error',
        code: 'DUPLICATE_IN_FILE',
        message: `Duplicate purchase order "${poNumber}" inside CSV (already appears on row ${firstRow}).`,
      });
      return {
        rowNumber,
        rawValues,
        rawByHeader,
        status: 'duplicate',
        errors,
        warnings,
        draft: null,
      };
    }

    const existingCommitment = poKey ? existingByPo.get(poKey) : undefined;
    if (existingCommitment && duplicatePolicy === 'skip' && errors.length === 0) {
      seenPoInFile.set(poKey, rowNumber);
      warnings.push({
        field: 'poNumber',
        severity: 'warning',
        code: 'DUPLICATE_IN_WORKSPACE',
        message: `Purchase order "${poNumber}" already exists in your workspace and will be skipped (original promised date preserved).`,
      });
      return {
        rowNumber,
        rawValues,
        rawByHeader,
        status: 'duplicate',
        errors,
        warnings,
        draft: {
          supplierMatchKind,
          existingSupplierId: matchedSupplier?.id,
          supplierName: matchedSupplier?.name ?? (rawSupName || rawSupCode),
          supplierCode: matchedSupplier?.code ?? rawSupCode,
          supplierCategory: matchedSupplier?.category ?? supCategory,
          poNumber,
          itemDescription: sanitizeImportedText(getCell(rawValues, 'itemDescription'), 200) || existingCommitment.itemDescription,
          orderDate,
          promisedDate,
          originalPromisedDate,
          originalPromiseInferred,
          revisedDate,
          actualDeliveryDate,
          orderedQuantity,
          deliveredQuantity,
          unit: sanitizeImportedText(getCell(rawValues, 'unit'), 20) || 'pcs',
          orderValueUsd,
          hadPartialDelivery: isPartialRow,
          closedShort,
          revisionReason: sanitizeImportedText(getCell(rawValues, 'revisionReason'), 300) || undefined,
          revisionRecordedDate,
          buyerAttribution: sanitizeImportedText(getCell(rawValues, 'buyerAttribution'), 80) || undefined,
          notes: sanitizeImportedText(getCell(rawValues, 'notes'), 1500),
          evidenceRef: sanitizeImportedText(getCell(rawValues, 'evidenceRef'), 120),
          existingCommitmentId: existingCommitment.id,
          actionKind: 'skip_duplicate',
        },
      };
    }

    if (errors.length > 0) {
      const status: CsvRowValidationStatus = unknownSupplierRejected
        ? 'rejected'
        : errors.some(
              (e) =>
                e.code === 'MISSING_PO_NUMBER' ||
                e.code === 'MISSING_SUPPLIER' ||
                e.code === 'MISSING_MANDATORY_COLUMNS'
            )
          ? 'rejected'
          : 'needs_correction';
      return {
        rowNumber,
        rawValues,
        rawByHeader,
        status,
        errors,
        warnings,
        draft: null,
      };
    }

    // Valid row (create or safe update)
    seenPoInFile.set(poKey, rowNumber);

    let resolvedName = matchedSupplier?.name ?? (rawSupName || `Supplier ${rawSupCode}`);
    let resolvedCode = matchedSupplier?.code ?? rawSupCode;
    let resolvedCategory = matchedSupplier?.category ?? supCategory;

    if (matchedSupplier) {
      matchedSupplierIds.add(matchedSupplier.id);
    } else {
      const newKey = (rawSupCode || rawSupName).toLowerCase();
      const existingPending = pendingNewSuppliers.get(newKey);
      if (existingPending) {
        resolvedName = existingPending.name;
        resolvedCode = existingPending.code;
        resolvedCategory = existingPending.category;
      } else {
        if (!resolvedCode) {
          resolvedCode = generateDeterministicSupplierCode(resolvedName, usedCodes);
        } else {
          usedCodes.add(resolvedCode.toLowerCase());
        }
        pendingNewSuppliers.set(newKey, {
          code: resolvedCode,
          name: resolvedName,
          category: resolvedCategory,
        });
      }
      warnings.push({
        field: 'supplierName',
        severity: 'warning',
        code: 'NEW_SUPPLIER_CREATED',
        message: `New supplier "${resolvedName}" (${resolvedCode}) will be created on import.`,
      });
    }

    let actionKind: NormalizedCsvCommitmentDraft['actionKind'] = 'create';
    if (existingCommitment && duplicatePolicy === 'update_safe') {
      actionKind = 'update_safe';
      if (
        originalPromisedDate &&
        existingCommitment.originalPromisedDate &&
        originalPromisedDate !== existingCommitment.originalPromisedDate
      ) {
        warnings.push({
          field: 'originalPromisedDate',
          severity: 'warning',
          code: 'ORIGINAL_DATE_LOCKED',
          message: `Existing locked original promised date (${existingCommitment.originalPromisedDate}) will NOT be overwritten by CSV value (${originalPromisedDate}).`,
        });
      }
    }

    return {
      rowNumber,
      rawValues,
      rawByHeader,
      status: 'valid',
      errors: [],
      warnings,
      draft: {
        supplierMatchKind,
        existingSupplierId: matchedSupplier?.id,
        supplierName: resolvedName,
        supplierCode: resolvedCode,
        supplierCategory: resolvedCategory,
        poNumber,
        itemDescription:
          sanitizeImportedText(getCell(rawValues, 'itemDescription'), 200) ||
          `Purchase order ${poNumber}`,
        orderDate,
        promisedDate,
        originalPromisedDate,
        originalPromiseInferred,
        revisedDate,
        actualDeliveryDate,
        orderedQuantity,
        deliveredQuantity,
        unit: sanitizeImportedText(getCell(rawValues, 'unit'), 20) || 'pcs',
        orderValueUsd,
        hadPartialDelivery: isPartialRow,
        closedShort,
        revisionReason: sanitizeImportedText(getCell(rawValues, 'revisionReason'), 300) || undefined,
        revisionRecordedDate,
        buyerAttribution: sanitizeImportedText(getCell(rawValues, 'buyerAttribution'), 80) || undefined,
        notes: sanitizeImportedText(getCell(rawValues, 'notes'), 1500),
        evidenceRef: sanitizeImportedText(getCell(rawValues, 'evidenceRef'), 120),
        existingCommitmentId: existingCommitment?.id,
        actionKind,
      },
    };
  });

  const validCreateCount = rows.filter(
    (r) => r.status === 'valid' && r.draft?.actionKind === 'create'
  ).length;
  const validUpdateCount = rows.filter(
    (r) => r.status === 'valid' && r.draft?.actionKind === 'update_safe'
  ).length;
  const duplicateCount = rows.filter((r) => r.status === 'duplicate').length;
  const needsCorrectionCount = rows.filter((r) => r.status === 'needs_correction').length;
  const rejectedCount = rows.filter((r) => r.status === 'rejected').length;
  const warningRowCount = rows.filter((r) => r.warnings.length > 0).length;

  return {
    fileName: sanitizeFileName(fileName),
    totalRows: rows.length,
    missingMandatoryColumns,
    canImport: missingMandatoryColumns.length === 0 && validCreateCount + validUpdateCount > 0,
    validCreateCount,
    validUpdateCount,
    duplicateCount,
    needsCorrectionCount,
    rejectedCount,
    warningRowCount,
    newSuppliersToCreate: Array.from(pendingNewSuppliers.values()),
    matchedSuppliersCount: matchedSupplierIds.size,
    globalWarnings,
    rows,
  };
}

/**
 * Generates an RFC 4180 CSV containing every non-imported row (needs_correction, rejected,
 * and optionally duplicates) with formula-injection neutralization and exact validation reasons.
 */
export function buildRejectedRowsCsv(
  table: CsvParsedTable,
  report: CsvValidationReport,
  includeDuplicates = true
): string | null {
  const flagged = report.rows.filter(
    (r) =>
      r.status === 'needs_correction' ||
      r.status === 'rejected' ||
      (includeDuplicates && r.status === 'duplicate')
  );
  if (flagged.length === 0) return null;

  const headers = [
    'csv_row_number',
    'validation_status',
    'validation_errors',
    'validation_warnings',
    ...table.headers,
  ];
  const rows = flagged.map((r) => [
    r.rowNumber,
    r.status,
    r.errors.map((e) => e.message).join(' | '),
    r.warnings.map((w) => w.message).join(' | '),
    ...table.headers.map((_, idx) => r.rawValues[idx] ?? ''),
  ]);
  return buildCsvContent(headers, rows);
}

function makeStableId(prefix: string, seed: string, existing: Set<string>): string {
  const slug = seed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  let candidate = `${prefix}-${slug || 'item'}`;
  let n = 2;
  while (existing.has(candidate)) {
    candidate = `${prefix}-${slug || 'item'}-${n}`;
    n += 1;
  }
  existing.add(candidate);
  return candidate;
}

/**
 * Applies a validated CSV preview report to the target real WorkspaceState safely and
 * idempotently. Never mutates the input workspace; on failure (0 importable rows) returns
 * the original workspace intact with a clear audit summary.
 */
export function applyCsvImportToWorkspace(params: {
  baseWorkspace: WorkspaceState;
  table: CsvParsedTable;
  report: CsvValidationReport;
  targetMode: CsvImportTargetMode;
  nowISO?: string;
}): CsvImportExecutionResult {
  const { baseWorkspace, table, report, targetMode } = params;
  const nowISO = params.nowISO ?? new Date().toISOString();
  const rejectedRowsCsv = buildRejectedRowsCsv(table, report, true);

  const highLevelWarnings: string[] = [];
  for (const gw of report.globalWarnings) {
    if (highLevelWarnings.length < 10) highLevelWarnings.push(gw);
  }
  const warningCodeCounts = new Map<string, number>();
  for (const row of report.rows) {
    for (const w of row.warnings) {
      warningCodeCounts.set(w.code, (warningCodeCounts.get(w.code) ?? 0) + 1);
    }
  }
  const warningLabelMap: Record<string, string> = {
    ORIGINAL_DATE_INFERRED: 'row(s) missing original promised date (inferred from revised date)',
    MISSING_ORDER_DATE: 'row(s) missing PO date (anchored to promised date)',
    ORIGINAL_DATE_LOCKED: 'row(s) kept existing locked original promised date',
    DELIVERED_QTY_DEFAULTED: 'delivered row(s) defaulted delivered quantity to ordered quantity',
    PROMISED_BEFORE_ORDER: 'row(s) had promised date earlier than PO date',
    COLUMN_COUNT_MISMATCH: 'row(s) had unexpected column counts',
    QTY_FULL_NO_ACTUAL_DATE: 'row(s) had full delivered quantity without an actual delivery date',
  };
  for (const [code, count] of warningCodeCounts) {
    const desc = warningLabelMap[code];
    if (desc && highLevelWarnings.length < 10) {
      highLevelWarnings.push(`${count} ${desc}.`);
    }
  }

  const issueCount = report.needsCorrectionCount + report.rejectedCount;
  const validRows = report.rows.filter((r) => r.status === 'valid' && r.draft !== null);

  if (!report.canImport || validRows.length === 0) {
    const reason =
      report.missingMandatoryColumns.length > 0
        ? `Missing mandatory columns: ${report.missingMandatoryColumns.join(', ')}.`
        : report.duplicateCount === report.totalRows
          ? `All ${report.duplicateCount} rows matched existing purchase orders and were skipped.`
          : `No valid records could be imported. ${issueCount} record${issueCount === 1 ? '' : 's'} need correction or were rejected.`;

    const auditEntry: ImportAuditEntry = {
      id: `imp-${Date.now().toString(36)}-${report.totalRows}`,
      importedAt: nowISO,
      sourceType: 'csv',
      fileName: report.fileName,
      mode: targetMode,
      totalRows: report.totalRows,
      importedSuppliersCount: 0,
      matchedSuppliersCount: report.matchedSuppliersCount,
      importedCommitmentsCount: 0,
      updatedCommitmentsCount: 0,
      duplicateCount: report.duplicateCount,
      needsCorrectionCount: report.needsCorrectionCount,
      rejectedCount: report.rejectedCount,
      warningCount: report.warningRowCount,
      status: report.duplicateCount === report.totalRows && issueCount === 0 ? 'partial' : 'failed',
      summaryMessage: reason,
      warnings: highLevelWarnings,
    };

    // Preserve baseWorkspace records untouched (only fail cleanly)
    return {
      ok: false,
      nextWorkspace: baseWorkspace,
      auditEntry,
      headline: reason,
      rejectedRowsCsv,
    };
  }

  const nextSuppliers: Supplier[] =
    targetMode === 'replace_my_workspace' ? [] : baseWorkspace.suppliers.map((s) => ({ ...s }));
  const nextCommitments: Commitment[] =
    targetMode === 'replace_my_workspace'
      ? []
      : baseWorkspace.commitments.map((c) => ({
          ...c,
          revisions: c.revisions.map((r) => ({ ...r })),
          receipts: c.receipts.map((r) => ({ ...r })),
        }));

  const usedSupplierIds = new Set(nextSuppliers.map((s) => s.id));
  const usedCommitmentIds = new Set(nextCommitments.map((c) => c.id));
  const supByCode = new Map<string, Supplier>(
    nextSuppliers.map((s) => [s.code.trim().toLowerCase(), s])
  );
  const supByName = new Map<string, Supplier>(
    nextSuppliers.map((s) => [s.name.trim().toLowerCase(), s])
  );
  const cmtById = new Map<string, Commitment>(nextCommitments.map((c) => [c.id, c]));

  let createdSuppliersCount = 0;
  let createdCommitmentsCount = 0;
  let updatedCommitmentsCount = 0;

  for (const row of validRows) {
    const d = row.draft!;

    let supplier =
      (d.existingSupplierId
        ? nextSuppliers.find((s) => s.id === d.existingSupplierId)
        : undefined) ??
      supByCode.get(d.supplierCode.toLowerCase()) ??
      supByName.get(d.supplierName.toLowerCase());

    if (!supplier) {
      const id = makeStableId('sup-imp', d.supplierCode || d.supplierName, usedSupplierIds);
      supplier = {
        id,
        code: d.supplierCode.slice(0, 24),
        name: d.supplierName.slice(0, 120),
        category: d.supplierCategory,
        contactName: '',
        contactEmail: '',
        contactPhone: '',
        location: '',
        targetLeadTimeDays: 14,
        notes: 'Created via CSV import.',
        createdAt: nowISO,
        updatedAt: nowISO,
      };
      nextSuppliers.push(supplier);
      supByCode.set(supplier.code.toLowerCase(), supplier);
      supByName.set(supplier.name.toLowerCase(), supplier);
      createdSuppliersCount += 1;
    }

    if (d.actionKind === 'update_safe' && d.existingCommitmentId) {
      const existing = cmtById.get(d.existingCommitmentId);
      if (existing) {
        let changed = false;
        // CRITICAL: Never overwrite existing.promisedDate or existing.originalPromisedDate!
        const priorDue = existing.revisedDate ?? existing.promisedDate;
        if (d.revisedDate && d.revisedDate !== priorDue && d.revisedDate !== existing.promisedDate) {
          const alreadyLogged = existing.revisions.some(
            (r) => r.previousDate === priorDue && r.newDate === d.revisedDate
          );
          if (!alreadyLogged) {
            const newRev: DateRevision = {
              id: `rev-imp-${existing.id}-${existing.revisions.length + 1}`,
              previousDate: priorDue,
              newDate: d.revisedDate,
              reason: d.revisionReason || 'Updated via CSV import',
              recordedAt: d.revisionRecordedDate
                ? `${d.revisionRecordedDate}T12:00:00.000Z`
                : nowISO,
              ...(d.buyerAttribution ? { recordedBy: d.buyerAttribution } : {}),
            };
            existing.revisions.push(newRev);
            existing.revisedDate = d.revisedDate;
            changed = true;
          }
        }
        if (d.deliveredQuantity > existing.deliveredQuantity) {
          const delta = d.deliveredQuantity - existing.deliveredQuantity;
          existing.deliveredQuantity = d.deliveredQuantity;
          if (d.hadPartialDelivery || existing.deliveredQuantity < existing.orderedQuantity) {
            existing.hadPartialDelivery = true;
          }
          if (d.actualDeliveryDate) {
            existing.receipts.push({
              id: `rcpt-imp-${existing.id}-${existing.receipts.length + 1}`,
              receivedDate: d.actualDeliveryDate,
              quantity: delta,
              evidenceRef: d.evidenceRef,
              notes: 'Logged via CSV import update',
              recordedAt: nowISO,
            });
          }
          changed = true;
        }
        if (d.actualDeliveryDate && existing.actualDeliveryDate !== d.actualDeliveryDate) {
          existing.actualDeliveryDate = d.actualDeliveryDate;
          changed = true;
        }
        if (d.closedShort && !existing.closedShort) {
          existing.closedShort = true;
          existing.hadPartialDelivery = true;
          changed = true;
        }
        if (changed) {
          existing.updatedAt = nowISO;
          updatedCommitmentsCount += 1;
        }
      }
      continue;
    }

    // Create new commitment
    const cmtId = makeStableId('cmt-imp', d.poNumber, usedCommitmentIds);
    const revisions: DateRevision[] = [];
    if (d.originalPromisedDate && d.revisedDate && d.revisedDate !== d.originalPromisedDate) {
      revisions.push({
        id: `rev-imp-${cmtId}-1`,
        previousDate: d.originalPromisedDate,
        newDate: d.revisedDate,
        reason: d.revisionReason || 'Imported schedule revision',
        recordedAt: d.revisionRecordedDate
          ? `${d.revisionRecordedDate}T12:00:00.000Z`
          : `${d.orderDate}T12:00:00.000Z`,
        ...(d.buyerAttribution ? { recordedBy: d.buyerAttribution } : {}),
      });
    }

    const receipts: DeliveryReceipt[] = [];
    if (d.deliveredQuantity > 0 && d.actualDeliveryDate) {
      receipts.push({
        id: `rcpt-imp-${cmtId}-1`,
        receivedDate: d.actualDeliveryDate,
        quantity: d.deliveredQuantity,
        evidenceRef: d.evidenceRef,
        notes: d.hadPartialDelivery ? 'Partial receipt imported via CSV' : 'Receipt imported via CSV',
        recordedAt: nowISO,
      });
    }

    const created: Commitment = {
      id: cmtId,
      supplierId: supplier.id,
      poNumber: d.poNumber,
      itemDescription: d.itemDescription,
      orderedQuantity: d.orderedQuantity,
      deliveredQuantity: d.deliveredQuantity,
      unit: d.unit,
      ...(d.orderValueUsd !== undefined ? { orderValueUsd: d.orderValueUsd } : {}),
      orderDate: d.orderDate,
      promisedDate: d.promisedDate,
      // Explicitly omit originalPromisedDate when inferred so Feature 2 flags it cleanly
      ...(d.originalPromiseInferred ? {} : { originalPromisedDate: d.originalPromisedDate }),
      originalPromiseCreatedAt: `${d.orderDate}T09:00:00.000Z`,
      ...(d.revisedDate ? { revisedDate: d.revisedDate } : {}),
      ...(d.actualDeliveryDate ? { actualDeliveryDate: d.actualDeliveryDate } : {}),
      hadPartialDelivery: d.hadPartialDelivery,
      closedShort: d.closedShort,
      notes: d.notes,
      evidenceRef: d.evidenceRef,
      revisions,
      receipts,
      createdAt: `${d.orderDate}T09:00:00.000Z`,
      updatedAt: nowISO,
    };
    nextCommitments.push(created);
    cmtById.set(created.id, created);
    createdCommitmentsCount += 1;
  }

  const totalApplied = createdCommitmentsCount + updatedCommitmentsCount;
  const parts: string[] = [
    `${totalApplied} record${totalApplied === 1 ? '' : 's'} imported successfully.`,
  ];
  if (report.duplicateCount > 0) {
    parts.push(`${report.duplicateCount} duplicate${report.duplicateCount === 1 ? '' : 's'} skipped.`);
  }
  if (issueCount > 0) {
    parts.push(
      `${issueCount} record${issueCount === 1 ? '' : 's'} need correction. Download the rejected rows to review the errors.`
    );
  }
  const headline = parts.join(' ');

  const importedSupplierKeys = new Set<string>();
  for (const row of validRows) {
    const d = row.draft;
    if (!d) continue;
    importedSupplierKeys.add(
      d.existingSupplierId ||
        d.supplierCode.trim().toLowerCase() ||
        d.supplierName.trim().toLowerCase()
    );
  }
  const importedDateRange = computeCommitmentDateRange(
    validRows
      .map((r) => r.draft)
      .filter((d): d is NormalizedCsvCommitmentDraft => d !== null)
  );

  const auditEntry: ImportAuditEntry = {
    id: `imp-${Date.now().toString(36)}-${totalApplied}`,
    importedAt: nowISO,
    sourceType: 'csv',
    fileName: report.fileName,
    mode: targetMode,
    totalRows: report.totalRows,
    importedSuppliersCount: createdSuppliersCount,
    matchedSuppliersCount: report.matchedSuppliersCount,
    supplierCount: importedSupplierKeys.size,
    importedCommitmentsCount: createdCommitmentsCount,
    updatedCommitmentsCount,
    duplicateCount: report.duplicateCount,
    needsCorrectionCount: report.needsCorrectionCount,
    rejectedCount: report.rejectedCount,
    warningCount: report.warningRowCount,
    ...(importedDateRange
      ? { dateRangeStart: importedDateRange.start, dateRangeEnd: importedDateRange.end }
      : {}),
    status: issueCount > 0 || report.duplicateCount > 0 ? 'partial' : 'success',
    summaryMessage: headline,
    warnings: highLevelWarnings,
  };

  const prevHistory = Array.isArray(baseWorkspace.importHistory) ? baseWorkspace.importHistory : [];
  const nextHistory = [auditEntry, ...prevHistory].slice(0, 25);

  const nextWorkspace: WorkspaceState = {
    version: baseWorkspace.version,
    suppliers: nextSuppliers,
    commitments: nextCommitments,
    scoringConfig: baseWorkspace.scoringConfig,
    promiseIntegrityConfig: baseWorkspace.promiseIntegrityConfig,
    activities: [
      {
        id: `act-imp-${Date.now().toString(36)}`,
        type: 'csv_imported',
        title: `Imported CSV: ${report.fileName}`,
        detail: `${createdCommitmentsCount} new POs, ${updatedCommitmentsCount} updated, ${createdSuppliersCount} new suppliers, ${report.duplicateCount} duplicates, ${issueCount} rejected`,
        timestamp: nowISO,
      },
      ...baseWorkspace.activities.slice(0, 99),
    ],
    aiCache: {},
    dataSource: 'real_csv',
    importHistory: nextHistory,
  };

  return {
    ok: true,
    nextWorkspace,
    auditEntry,
    headline,
    rejectedRowsCsv,
  };
}

/**
 * Generates a realistic, downloadable sample procurement CSV template demonstrating all
 * supported columns (on-time, delayed, revised with buyer attribution, partial, open, overdue).
 */
export function buildSampleCsvTemplate(): string {
  const headers = [
    'supplier_name',
    'supplier_code',
    'supplier_category',
    'po_number',
    'item_description',
    'po_date',
    'original_promised_date',
    'revised_promised_date',
    'actual_delivery_date',
    'delivery_status',
    'ordered_quantity',
    'delivered_quantity',
    'unit',
    'order_value_usd',
    'revision_reason',
    'revision_recorded_date',
    'buyer_attribution',
    'evidence_ref',
    'notes',
  ];

  const rows: Array<Array<string | number>> = [
    ['Harbor Precision CNC', 'HPC-01', 'CNC & Metalwork', 'PO-REAL-5001', 'Stainless pump housing', '2026-08-05', '2026-08-19', '', '2026-08-19', 'Delivered', 120, 120, 'pcs', 18400, '', '', '', 'ASN-7101', 'Exact on-time receipt'],
    ['Harbor Precision CNC', 'HPC-01', 'CNC & Metalwork', 'PO-REAL-5002', 'Bearing retainer flange', '2026-08-28', '2026-09-11', '', '2026-09-10', 'Delivered', 200, 200, 'pcs', 11200, '', '', '', 'ASN-7142', 'Arrived 1 day early'],
    ['Harbor Precision CNC', 'HPC-01', 'CNC & Metalwork', 'PO-REAL-5003', 'Drive shaft collar', '2026-09-18', '2026-10-02', '', '2026-10-02', 'Delivered', 150, 150, 'pcs', 9600, '', '', '', 'ASN-7190', 'Passed QC'],
    ['Harbor Precision CNC', 'HPC-01', 'CNC & Metalwork', 'PO-REAL-5004', 'CNC valve manifold', '2026-10-12', '2026-10-26', '2026-10-29', '2026-10-29', 'Delivered', 80, 80, 'pcs', 22100, 'Customer drawing update', '2026-10-18', 'R. Chen', 'ASN-7225', 'Honored revised date'],
    ['Harbor Precision CNC', 'HPC-01', 'CNC & Metalwork', 'PO-REAL-5005', 'Precision spacer kit', '2026-11-04', '2026-11-18', '', '2026-11-18', 'Delivered', 300, 300, 'sets', 12900, '', '', '', 'ASN-7288', 'Complete shipment'],
    ['Harbor Precision CNC', 'HPC-01', 'CNC & Metalwork', 'PO-REAL-5006', 'Pump cover assembly', '2026-12-01', '2026-12-18', '', '', 'Pending', 100, 0, 'pcs', 15500, '', '', '', '', 'Scheduled upcoming delivery'],
    ['Ironclad Hydraulics Inc.', 'IHI-02', 'Fluid Power & Valves', 'PO-REAL-5101', 'Proportional control valve', '2026-08-10', '2026-08-24', '2026-08-31', '2026-09-02', 'Delayed', 40, 40, 'units', 26000, 'Sub-tier spool shortage', '2026-08-21', 'M. Patel', 'BOL-4012', 'Missed revised date by 2d'],
    ['Ironclad Hydraulics Inc.', 'IHI-02', 'Fluid Power & Valves', 'PO-REAL-5102', 'High-pressure hose kit', '2026-09-03', '2026-09-17', '2026-09-25', '2026-09-29', 'Delayed', 100, 100, 'sets', 14200, 'Crimping press outage', '2026-09-15', 'M. Patel', 'BOL-4058', 'Extended 8d, delivered 4d late'],
    ['Ironclad Hydraulics Inc.', 'IHI-02', 'Fluid Power & Valves', 'PO-REAL-5103', 'Check valve cartridge', '2026-09-25', '2026-10-09', '2026-10-19', '2026-10-22', 'Closed Short', 120, 95, 'pcs', 19800, 'Heat-treat backlog', '2026-10-06', 'R. Chen', 'BOL-4109', 'Short-closed 25 pcs'],
    ['Ironclad Hydraulics Inc.', 'IHI-02', 'Fluid Power & Valves', 'PO-REAL-5104', 'Cylinder seal pack', '2026-10-18', '2026-11-01', '2026-11-08', '2026-11-12', 'Delayed', 250, 250, 'sets', 8750, 'Freight consolidation delay', '2026-10-29', 'M. Patel', 'BOL-4171', 'Consecutive late delivery'],
    ['Ironclad Hydraulics Inc.', 'IHI-02', 'Fluid Power & Valves', 'PO-REAL-5105', 'Rotary actuator assembly', '2026-11-10', '2026-11-26', '2026-12-02', '', 'Partial', 50, 30, 'units', 31500, 'Testing bench capacity', '2026-11-24', 'M. Patel', 'BOL-4210', '20 units backordered, overdue'],
    ['Summit Surface Coatings', 'SSC-03', 'Surface Finishing', 'PO-REAL-5201', 'Hardcoat anodize batch A', '2026-10-20', '2026-10-30', '', '2026-10-30', 'Delivered', 60, 60, 'pcs', 4200, '', '', '', 'REC-901', 'Trial batch 1'],
    ['Summit Surface Coatings', 'SSC-03', 'Surface Finishing', 'PO-REAL-5202', 'Hardcoat anodize batch B', '2026-11-12', '2026-11-22', '', '2026-11-23', 'Delivered', 60, 60, 'pcs', 4200, '', '', '', 'REC-934', 'Trial batch 2 (1d late)'],
    ['Summit Surface Coatings', 'SSC-03', 'Surface Finishing', 'PO-REAL-5203', 'Hardcoat anodize batch C', '2026-12-02', '2026-12-16', '', '', 'Pending', 80, 0, 'pcs', 5400, '', '', '', '', 'Pending 3rd order to qualify'],
  ];

  return buildCsvContent(headers, rows);
}
