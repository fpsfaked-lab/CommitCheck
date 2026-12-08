# CommitCheck — Final Polish & Security Audit Walkthrough

# Security Summary

**Reviewed Files**: 22 (server proxy, storage layer, CSV parser/exporter, AI client service, data-source provenance engine, intelligence engines, core pages, modals, and layout shell)
**Issues Resolved**: 4

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Prototype-Polluting Record IDs | `src/utils/storage.ts` | 156, 179 | Imported JSON backups accepted special object keys such as `__proto__`, `constructor`, or `prototype` as supplier or commitment IDs, which are used as lookup keys in plain objects (for example `aiCache` and `bySupplierId`). | Medium | Fixed | Added a `FORBIDDEN_KEYS` check (`isSafeRecordKey`) rejecting reserved keys and blank/whitespace IDs during `validateWorkspaceImport`. Also constrained imported `activity.type` values to an explicit allowlist. |
| Unvalidated Cached AI Insights | `src/utils/storage.ts` | 460, 485 | `loadWorkspaceState` and `loadSavedRealWorkspace` copied `parsed.aiCache` directly from `localStorage` via a type assertion without validating keys, entry structure, array fields, or size limits. Malformed or tampered storage could inject unexpected keys or crash UI rendering when mapping `keyFindings` or `recommendations`. | Medium | Fixed | Implemented `sanitizeAiCache` to strip reserved prototype keys, reject invalid scopes or missing required fields, normalize array fields safely, cap strings, and limit cache size to 100 entries. |
| Leading-Whitespace CSV Formula Neutralization | `src/utils/csv.ts` | 1 | `escapeCsvCell` neutralized strings starting directly with `=`, `+`, `-`, `@`, `\t`, or `\r`, but did not prefix strings starting with `\n` or leading spaces/control characters immediately before a formula operator (e.g., `" =CMD()"`). | Low | Fixed | Tightened `FORMULA_PREFIX` to also neutralize leading newlines and leading whitespace/control characters followed by `=`, `+`, `-`, or `@` on string values while keeping numeric primitives unquoted. |
| Off-by-One CSV Row Limit at EOF | `src/engine/csvPipeline.ts` | 579 | `parseCsvText` checked `MAX_CSV_ROWS` only when encountering newline characters inside the loop, allowing a file with `2,001` data rows and no trailing newline to slip past the documented `2,000`-row limit. | Low | Fixed | Added a post-EOF row-count check on `nonEmptyRecords` immediately after flushing the final record and dropping blank lines. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server.ts`, `.env.example`, `.gitignore` | `GEMINI_API_KEY` is read exclusively from server-side `process.env`, never sent to the browser, and excluded from Git via `.gitignore` (`.env*` with `!.env.example`). |
| AI Proxy Input Validation & Rate Limiting | `server.ts` | Enforces `Content-Type: application/json` (`415`), per-client rate limits (15 req/60s, max 10k tracked clients with periodic cleanup), global and per-client concurrency limits (4 global / 2 per client), request payload caps (`64kb` / `36kb` + serialized size guards), strict allowlisted schemas, PII key rejection, reserved key blocking, 25s upstream timeouts, and generic client error messages without stack traces. |
| Security Headers & Static Hosting | `server.ts` | Disables `X-Powered-By`, sets `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and `Cache-Control: no-store` on `/api/*`, serves `dist/` with `dotfiles: 'ignore'`, and rejects non-GET/HEAD SPA requests with `405`. |
| Safe Rendering | `src/**` | Zero uses of `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`, `window.alert`, `window.open`, or `window.confirm`. All user and CSV values are rendered through React's built-in text escaping. |
| Workspace Isolation | `src/utils/storage.ts`, `src/App.tsx` | User data (`commitcheck_real_workspace_v1`) is stored separately from illustrative Demo Mode so switching into Demo Mode or refreshing never overwrites real imported records. |
| Client-Side AI Request Timeouts | `src/services/aiService.ts` | Deduplicated fetch logic via `postAiJson` with a 32-second `AbortController` timeout and optional caller cancellation so stalled requests cannot hang the UI. |
| Dependency Vulnerabilities | `bun.lock`, `package.json` | Verified with `bun audit` across 299 packages: **0 vulnerabilities found**. |

## PoC Verification

### 1. Prototype-Polluting IDs & Malformed `aiCache` in Storage
#### Summary
| Field | Value |
|---|---|
| Issue Type | Reserved Object Keys & Unvalidated Browser Storage Hydration |
| Impact | Medium |
| Affected File | `src/utils/storage.ts:156`, `src/utils/storage.ts:179`, `src/utils/storage.ts:368` |
| Test Scenario | Importing `{ suppliers: [{ id: "__proto__", name: "Test" }], commitments: [] }` and loading a `localStorage` workspace whose `aiCache` contains `"__proto__"`, `"constructor"`, an invalid entry, and `"keyFindings": "not-an-array"`. |

#### How It Was Fixed
Added `isSafeRecordKey` to reject reserved prototype property names and blank IDs during backup validation, and replaced the raw `aiCache` cast with `sanitizeAiCache` which strictly validates every key, field type, array shape, priority enum, string length, and maximum entry count (100).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Backup JSON with `id: "__proto__"` enters `validateWorkspaceImport` (`src/utils/storage.ts:128`) | Input enters supplier validation loop |
| 2 | `isSafeRecordKey(normalizedSupplierId)` checks `FORBIDDEN_KEYS` (`src/utils/storage.ts:157`) | Returns `{ ok: false, error: "Invalid supplier identifier at index 0." }` |
| 3 | Stored `aiCache` with `"__proto__"`, `"constructor"`, and non-array `keyFindings` enters `sanitizeAiCache` (`src/utils/storage.ts:368`) | Reserved keys skipped, broken entries dropped, non-array `keyFindings` normalized to `[]` |
| 4 | Automated unit test #4 in `src/engine/__tests__/auditEdgeCases.test.ts` runs against `validateWorkspaceImport`, `sanitizeAiCache`, `loadWorkspaceState`, and `loadSavedRealWorkspace` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Neither imported backups nor tampered browser storage can introduce reserved prototype keys or malformed `aiCache` arrays into application state.

### 2. Leading-Whitespace CSV Formula Injection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Spreadsheet Formula Injection on Export |
| Impact | Low |
| Affected File | `src/utils/csv.ts:1` |
| Test Scenario | Exporting string cells `" =CMD()"`, `"   +1+1"`, `"\t=HYPERLINK()"`, `"\n=SUM(A1)"`, and `"\u0001@evil"` alongside numeric primitive `-5`. |

#### How It Was Fixed
Expanded `FORMULA_PREFIX` to detect leading newlines and any leading whitespace or control characters followed by `=`, `+`, `-`, or `@` on string cells, prefixing a neutral `'`, while leaving numeric primitives untouched.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `" =CMD()"` enters `escapeCsvCell` (`src/utils/csv.ts:8`) | Recognized as `typeof value === 'string'` |
| 2 | Tested against `FORMULA_PREFIX` (`src/utils/csv.ts:11`) | Matches leading space followed by `=` |
| 3 | Prefixed with `'` to produce `"' =CMD()"` while numeric `-5` returns `"-5"` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Automated unit test #2 confirms formula strings with or without leading whitespace/control characters are neutralized on export without corrupting numeric values.

### 3. Off-by-One CSV Row Limit at EOF
#### Summary
| Field | Value |
|---|---|
| Issue Type | Resource / Input Limit Bypass |
| Impact | Low |
| Affected File | `src/engine/csvPipeline.ts:579` |
| Test Scenario | Parsing a CSV string containing 1 header row + `2,001` (`MAX_CSV_ROWS + 1`) data rows with no trailing newline. |

#### How It Was Fixed
Added a post-EOF row count check against `MAX_CSV_ROWS + 1` after flushing the final record and removing blank lines.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | 2,001-row CSV without trailing newline enters `parseCsvText` (`src/engine/csvPipeline.ts:437`) | First 2,000 data rows parsed inside loop; row 2,001 flushed at EOF (`line 566`) |
| 2 | `nonEmptyRecords.length > MAX_CSV_ROWS + 1` evaluates `2002 > 2001` (`line 579`) | Returns `{ ok: false, headline: "CSV contains more than 2,000 data rows." }` |
| 3 | Automated unit test #3 verifies rejection | **Handled Safely** |

#### Conclusion
**Fix Verified** - The 2,000-row ingestion cap is now enforced consistently regardless of trailing newline presence.
