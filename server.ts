import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_PORT = 3000;
const parsedPort = Number(process.env.PORT);
const PORT =
  Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535
    ? parsedPort
    : DEFAULT_PORT;

const GEMINI_MODEL = 'gemini-4-hydrogen';
const GEMINI_TIMEOUT_MS = 25_000;

// Rate-limit & concurrency guard constants (configurable via constants, no sensitive data stored)
const AI_RATE_LIMIT_WINDOW_MS = 60_000;
const AI_RATE_LIMIT_MAX_REQUESTS = 15;
const AI_RATE_LIMIT_MAX_TRACKED_CLIENTS = 10_000;
const AI_MAX_CONCURRENT_GLOBAL = 4;
const AI_MAX_CONCURRENT_PER_CLIENT = 2;

const INSIGHTS_BODY_LIMIT = '64kb';
const INSIGHTS_MAX_SERIALIZED_BYTES = 40_000;
const DECISION_BRIEF_BODY_LIMIT = '36kb';
const DECISION_BRIEF_MAX_SERIALIZED_BYTES = 24_000;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const DISALLOWED_PII_KEYS = new Set([
  'contactname',
  'contactemail',
  'contactphone',
  'email',
  'phone',
  'recordedby',
  'password',
  'apikey',
  'api_key',
  'token',
  'secret',
  'authorization',
]);

const VALID_RECOMMENDATION_CATEGORIES = new Set([
  'PROCEED',
  'PROCEED_WITH_MONITORING',
  'REQUEST_CONFIRMATION',
  'LIMIT_EXPOSURE',
  'CONSIDER_ALTERNATIVE',
  'INSUFFICIENT_EVIDENCE',
]);
const VALID_CONFIDENCE_LEVELS = new Set(['High', 'Moderate', 'Low', 'Insufficient']);
const VALID_HISTORICAL_POSTURES = new Set(['strong', 'mixed', 'weak', 'insufficient']);
const VALID_CURRENT_POSTURES = new Set([
  'clear',
  'watch',
  'elevated',
  'critical',
  'none_open',
  'insufficient',
]);

const SYSTEM_INSTRUCTION = [
  'You are an industrial procurement intelligence analyst for CommitCheck.',
  'Your role is strictly to interpret ALREADY-CALCULATED deterministic supplier commitment statistics and recorded delivery summaries.',
  'Strict rules:',
  '1. NEVER invent, estimate, or extrapolate missing transactions, purchase order numbers, dates, costs, or external vendor facts.',
  '2. NEVER alter, override, or recalculate the provided reliability score, percentages, day variances, or risk classification.',
  '3. NEVER claim a future delivery outcome or delay prediction is certain. Use calibrated, evidence-based language such as "indicates", "suggests elevated risk", or "based on observed deliveries".',
  '4. If a supplier is marked "Insufficient Data" or has a small sample size, explicitly state that conclusions are preliminary and cite the exact completed delivery count.',
  '5. Every finding and recommendation must directly reference the quantitative figures provided in the payload.',
  '6. Keep wording concise, operational, and executive-ready: executiveSummary (2-3 sentences), keyFindings (3-4 concise items), riskInterpretation (2 sentences), recommendations (2-3 actionable steps), caveats (1-2 sentences).',
].join('\n');

const INSIGHT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    executiveSummary: {
      type: Type.STRING,
      description: 'Concise 2-3 sentence synthesis strictly citing provided metrics.',
    },
    keyFindings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3 to 4 factual, evidence-backed observations citing exact numbers from the input.',
    },
    riskInterpretation: {
      type: Type.STRING,
      description:
        'Calibrated interpretation of trend, volatility, and sample confidence without claiming certainty.',
    },
    recommendations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          action: { type: Type.STRING, description: 'Concrete procurement action.' },
          rationale: {
            type: Type.STRING,
            description: 'Supporting evidence from provided figures.',
          },
          priority: {
            type: Type.STRING,
            enum: ['Immediate', 'Near-Term', 'Monitor'],
            description: 'Suggested urgency tier.',
          },
        },
        required: ['action', 'rationale', 'priority'],
      },
      description: '2 to 3 evidence-based recommendations.',
    },
    caveats: {
      type: Type.STRING,
      description: 'Data coverage, baseline rule, and uncertainty caveat.',
    },
  },
  required: [
    'executiveSummary',
    'keyFindings',
    'riskInterpretation',
    'recommendations',
    'caveats',
  ],
};

const DECISION_BRIEF_SYSTEM_INSTRUCTION = [
  'You are an industrial procurement communication assistant for CommitCheck.',
  'You receive an ALREADY-DECIDED deterministic procurement recommendation and its traceable evidence.',
  'Strict rules:',
  '1. NEVER change, override, soften, or escalate the provided recommendation category.',
  '2. NEVER recalculate or alter any score, day variance, percentage, or sample size.',
  '3. NEVER invent purchase order numbers, dates, costs, vendor motives, or external facts.',
  '4. NEVER claim a supplier acted dishonestly based on schedule revisions; describe revisions neutrally as operational schedule adjustments.',
  '5. NEVER invent numeric probabilities (e.g., "75% chance of delay").',
  '6. Keep output concise, neutral, and executive-ready: summary (2 sentences), keyTakeaways (2-3 factual bullets strictly citing supplied metrics), buyerTalkTrack (1-2 neutral sentences a buyer could use with the supplier), caveat (1 sentence noting sample size, missing signals, or uncertainty).',
].join('\n');

const DECISION_BRIEF_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: {
      type: Type.STRING,
      description:
        'Concise 2-sentence plain-language explanation preserving the exact recommendation category.',
    },
    keyTakeaways: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 3 concise factual points grounded strictly in supplied evidence.',
    },
    buyerTalkTrack: {
      type: Type.STRING,
      description:
        'Neutral, constructive 1-2 sentence talking point for discussing the order with the supplier.',
    },
    caveat: {
      type: Type.STRING,
      description: '1 sentence noting evidence completeness, sample size, or missing signals.',
    },
  },
  required: ['summary', 'keyTakeaways', 'buyerTalkTrack', 'caveat'],
};

type ValidationResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

function isPlainObject(val: unknown): val is Record<string, unknown> {
  if (typeof val !== 'object' || val === null || Array.isArray(val)) {
    return false;
  }
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function getClientKey(req: Request): string {
  const raw = req.ip || req.socket?.remoteAddress || 'unknown';
  return raw.slice(0, 64);
}

function stripControlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code !== 0x7f)) {
      out += input[i];
    }
  }
  return out;
}

function validateString(
  val: unknown,
  field: string,
  maxLen: number,
  options: { required?: boolean; allowNull?: boolean } = {}
): ValidationResult<string | null | undefined> {
  if (val === undefined) {
    return options.required
      ? { ok: false, status: 400, error: `Missing required field "${field}".` }
      : { ok: true, value: undefined };
  }
  if (val === null) {
    return options.allowNull
      ? { ok: true, value: null }
      : { ok: false, status: 400, error: `Field "${field}" must be a string.` };
  }
  if (typeof val !== 'string') {
    return { ok: false, status: 400, error: `Field "${field}" must be a string.` };
  }
  const cleaned = stripControlChars(val).trim();
  if (options.required && cleaned.length === 0) {
    return { ok: false, status: 400, error: `Field "${field}" must be a non-empty string.` };
  }
  if (cleaned.length > maxLen) {
    return {
      ok: false,
      status: 400,
      error: `Field "${field}" exceeds maximum length of ${maxLen} characters.`,
    };
  }
  return { ok: true, value: cleaned };
}

function validateNumber(
  val: unknown,
  field: string,
  min: number,
  max: number,
  options: { required?: boolean; allowNull?: boolean } = {}
): ValidationResult<number | null | undefined> {
  if (val === undefined) {
    return options.required
      ? { ok: false, status: 400, error: `Missing required field "${field}".` }
      : { ok: true, value: undefined };
  }
  if (val === null) {
    return options.allowNull
      ? { ok: true, value: null }
      : { ok: false, status: 400, error: `Field "${field}" must be a finite number.` };
  }
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return { ok: false, status: 400, error: `Field "${field}" must be a finite number.` };
  }
  if (val < min || val > max) {
    return {
      ok: false,
      status: 400,
      error: `Field "${field}" is outside the allowed numeric range.`,
    };
  }
  return { ok: true, value: val };
}

function assertAllowedKeys(
  obj: Record<string, unknown>,
  allowed: Set<string>,
  context: string
): ValidationResult<null> {
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(key)) {
      return { ok: false, status: 400, error: `Disallowed property key in "${context}".` };
    }
    if (DISALLOWED_PII_KEYS.has(key.toLowerCase())) {
      return {
        ok: false,
        status: 400,
        error: `Sensitive or personal field "${key}" is not accepted by AI endpoints.`,
      };
    }
    if (!allowed.has(key)) {
      return {
        ok: false,
        status: 400,
        error: `Unexpected property "${key}" in "${context}".`,
      };
    }
  }
  return { ok: true, value: null };
}

function validateScalarMap(
  raw: unknown,
  context: string,
  allowedKeys: Set<string>,
  maxStringLen = 80,
  allowNestedScalarKeys?: Set<string>
): ValidationResult<Record<string, unknown>> {
  if (!isPlainObject(raw)) {
    return { ok: false, status: 400, error: `Field "${context}" must be a JSON object.` };
  }
  const keyCheck = assertAllowedKeys(raw, allowedKeys, context);
  if (!keyCheck.ok) return keyCheck;

  const out: Record<string, unknown> = {};
  for (const key of Object.keys(raw)) {
    const val = raw[key];
    if (val === undefined) continue;
    if (val === null || typeof val === 'boolean') {
      out[key] = val;
    } else if (typeof val === 'number') {
      if (!Number.isFinite(val) || Math.abs(val) > 1e12) {
        return {
          ok: false,
          status: 400,
          error: `Field "${context}.${key}" must be a bounded finite number.`,
        };
      }
      out[key] = val;
    } else if (typeof val === 'string') {
      const checked = validateString(val, `${context}.${key}`, maxStringLen);
      if (!checked.ok) return checked;
      out[key] = checked.value;
    } else if (allowNestedScalarKeys?.has(key) && isPlainObject(val)) {
      const nestedKeys = Object.keys(val);
      if (nestedKeys.length > 16) {
        return {
          ok: false,
          status: 400,
          error: `Field "${context}.${key}" contains too many properties.`,
        };
      }
      const nestedOut: Record<string, number | string | boolean | null> = {};
      for (const nk of nestedKeys) {
        if (FORBIDDEN_KEYS.has(nk) || DISALLOWED_PII_KEYS.has(nk.toLowerCase())) {
          return {
            ok: false,
            status: 400,
            error: `Disallowed property key in "${context}.${key}".`,
          };
        }
        const nv = val[nk];
        if (nv === null || typeof nv === 'boolean') {
          nestedOut[nk] = nv;
        } else if (typeof nv === 'number' && Number.isFinite(nv) && Math.abs(nv) <= 1e9) {
          nestedOut[nk] = nv;
        } else if (typeof nv === 'string' && nv.length <= 64) {
          nestedOut[nk] = stripControlChars(nv).trim();
        } else {
          return {
            ok: false,
            status: 400,
            error: `Invalid value in "${context}.${key}.${nk}".`,
          };
        }
      }
      out[key] = nestedOut;
    } else {
      return {
        ok: false,
        status: 400,
        error: `Field "${context}.${key}" must be a scalar value.`,
      };
    }
  }
  return { ok: true, value: out };
}

const SCORING_MODEL_KEYS = new Set([
  'onTimeWeightPct',
  'delaySeverityWeightPct',
  'partialDeliveryWeightPct',
  'graceWindowDays',
  'maxDelayCapDays',
  'minSampleSize',
  'highRiskThreshold',
  'moderateRiskThreshold',
  'varianceBaseline',
]);

const SUPPLIER_STATS_KEYS = new Set([
  'supplierName',
  'supplierCode',
  'category',
  'location',
  'targetLeadTimeDays',
  'scoringModel',
  'metrics',
  'trend',
  'detectedRiskSignals',
  'recentCompletedDeliveries',
  'openOverdueOrders',
]);

const SUPPLIER_METRIC_KEYS = new Set([
  'totalCommitments',
  'completedDeliveries',
  'activeCommitments',
  'openOverdueCommitments',
  'onTimeCount',
  'lateCount',
  'earlyCount',
  'onTimeRatePct',
  'signedAverageDelayDays',
  'averageExcessDelayDays',
  'medianDelayDays',
  'minDelayDays',
  'maxDelayDays',
  'delayStdDevDays',
  'partialDeliveryFrequencyPct',
  'partialAffectedOrders',
  'closedShortOrders',
  'averageFillRatePct',
  'revisedCommitmentCount',
  'totalRevisionEvents',
  'currentConsecutiveDelays',
  'maxConsecutiveDelays',
  'hasSufficientData',
  'confidence',
  'reliabilityScore',
  'riskLevel',
  'scoreBreakdown',
]);

const TREND_KEYS = new Set([
  'direction',
  'recentAvgDelay',
  'earlierAvgDelay',
  'delayDelta',
  'recentOnTimeRate',
  'earlierOnTimeRate',
  'earlierCount',
  'recentCount',
  'summary',
]);

const PORTFOLIO_STATS_KEYS = new Set([
  'scoringModel',
  'portfolioSummary',
  'monthlyTrend',
  'suppliers',
]);

const PORTFOLIO_SUMMARY_KEYS = new Set([
  'totalSuppliers',
  'evaluatedSuppliers',
  'insufficientDataSuppliers',
  'totalCommitments',
  'activeCommitments',
  'overdueCommitments',
  'maxOverdueDays',
  'evaluatedCommitments',
  'onTimeDeliveryRatePct',
  'averageDelayDays',
  'medianDelayDays',
  'highRiskSuppliersCount',
  'moderateRiskSuppliersCount',
  'lowRiskSuppliersCount',
  'worseningSuppliersCount',
]);

const MONTHLY_TREND_KEYS = new Set([
  'monthKey',
  'label',
  'completedCount',
  'onTimeCount',
  'lateCount',
  'onTimeRate',
  'averageDelay',
]);

const PORTFOLIO_SUPPLIER_ROW_KEYS = new Set([
  'name',
  'category',
  'evaluatedCount',
  'overdueCount',
  'reliabilityScore',
  'riskLevel',
  'confidence',
  'onTimeRatePct',
  'averageDelayDays',
  'medianDelayDays',
  'partialDeliveryFrequencyPct',
  'currentConsecutiveDelays',
  'trendDirection',
  'trendDelayDelta',
  'signals',
]);

const DECISION_PAYLOAD_KEYS = new Set([
  'supplierCode',
  'supplierName',
  'supplierCategory',
  'recommendationCategory',
  'recommendationLabel',
  'recommendationTitle',
  'deterministicExplanation',
  'confidence',
  'confidenceRationale',
  'historicalPosture',
  'historicalSummary',
  'currentRiskPosture',
  'currentRiskSummary',
  'metrics',
  'positiveEvidence',
  'negativeEvidence',
  'missingEvidence',
  'recommendedNextAction',
]);

const DECISION_METRICS_KEYS = new Set([
  'reliabilityScore',
  'reliabilityRiskLevel',
  'onTimeRate',
  'averageDelay',
  'currentConsecutiveDelays',
  'partialDeliveryFrequency',
  'trendDirection',
  'trendDelayDelta',
  'evaluatedCount',
  'totalCommitments',
  'overdueCount',
  'promiseIntegrityScore',
  'promiseIntegrityTier',
  'originalPromiseAdherenceRate',
  'revisedPromiseAdherenceRate',
  'revisionFrequency',
  'totalRevisions',
  'totalDaysExtended',
  'averageOriginalSlippage',
  'revisedDatesMissedCount',
  'openCommitmentsCount',
  'criticalOpenCount',
  'elevatedOpenCount',
  'watchOpenCount',
  'lowOpenCount',
  'insufficientOpenCount',
  'highestOpenRisk',
]);

function validateInsightsPayload(
  body: unknown
): ValidationResult<{ scope: 'supplier' | 'portfolio'; serializedStats: string }> {
  if (!isPlainObject(body)) {
    return { ok: false, status: 400, error: 'Invalid request body. Expected JSON object.' };
  }
  const topCheck = assertAllowedKeys(body, new Set(['scope', 'stats']), 'body');
  if (!topCheck.ok) return topCheck;

  const scope = body.scope;
  if (scope !== 'supplier' && scope !== 'portfolio') {
    return { ok: false, status: 400, error: 'Invalid scope. Must be "supplier" or "portfolio".' };
  }
  if (!isPlainObject(body.stats)) {
    return { ok: false, status: 400, error: 'Missing deterministic statistics payload.' };
  }

  const stats = body.stats;
  const sanitized: Record<string, unknown> = {};

  if (scope === 'supplier') {
    const kCheck = assertAllowedKeys(stats, SUPPLIER_STATS_KEYS, 'stats');
    if (!kCheck.ok) return kCheck;

    const name = validateString(stats.supplierName, 'stats.supplierName', 120, { required: true });
    if (!name.ok) return name;
    sanitized.supplierName = name.value;

    const code = validateString(stats.supplierCode, 'stats.supplierCode', 32);
    if (!code.ok) return code;
    if (code.value !== undefined) sanitized.supplierCode = code.value;

    const cat = validateString(stats.category, 'stats.category', 64);
    if (!cat.ok) return cat;
    if (cat.value !== undefined) sanitized.category = cat.value;

    const loc = validateString(stats.location, 'stats.location', 120);
    if (!loc.ok) return loc;
    if (loc.value !== undefined) sanitized.location = loc.value;

    const lead = validateNumber(stats.targetLeadTimeDays, 'stats.targetLeadTimeDays', 0, 3650);
    if (!lead.ok) return lead;
    if (lead.value !== undefined) sanitized.targetLeadTimeDays = lead.value;

    if (stats.scoringModel !== undefined) {
      const model = validateScalarMap(stats.scoringModel, 'stats.scoringModel', SCORING_MODEL_KEYS, 32);
      if (!model.ok) return model;
      sanitized.scoringModel = model.value;
    }

    const metrics = validateScalarMap(
      stats.metrics,
      'stats.metrics',
      SUPPLIER_METRIC_KEYS,
      48,
      new Set(['scoreBreakdown'])
    );
    if (!metrics.ok) return metrics;
    sanitized.metrics = metrics.value;

    if (stats.trend !== undefined) {
      const trend = validateScalarMap(stats.trend, 'stats.trend', TREND_KEYS, 300);
      if (!trend.ok) return trend;
      sanitized.trend = trend.value;
    }

    if (stats.detectedRiskSignals !== undefined) {
      if (!Array.isArray(stats.detectedRiskSignals) || stats.detectedRiskSignals.length > 25) {
        return {
          ok: false,
          status: 400,
          error: 'Field "stats.detectedRiskSignals" must be an array of at most 25 items.',
        };
      }
      const signals: Record<string, unknown>[] = [];
      for (let i = 0; i < stats.detectedRiskSignals.length; i += 1) {
        const item = stats.detectedRiskSignals[i];
        const s = validateScalarMap(
          item,
          `stats.detectedRiskSignals[${i}]`,
          new Set(['label', 'severity', 'evidence']),
          320
        );
        if (!s.ok) return s;
        signals.push(s.value);
      }
      sanitized.detectedRiskSignals = signals;
    }

    if (stats.recentCompletedDeliveries !== undefined) {
      if (
        !Array.isArray(stats.recentCompletedDeliveries) ||
        stats.recentCompletedDeliveries.length > 20
      ) {
        return {
          ok: false,
          status: 400,
          error: 'Field "stats.recentCompletedDeliveries" must be an array of at most 20 items.',
        };
      }
      const deliveries: Record<string, unknown>[] = [];
      const deliveryKeys = new Set([
        'poNumber',
        'promisedDate',
        'revisedDate',
        'actualDeliveryDate',
        'delayDaysVsBaseline',
        'orderedQuantity',
        'deliveredQuantity',
        'hadPartialDelivery',
        'closedShort',
        'noteExcerpt',
      ]);
      for (let i = 0; i < stats.recentCompletedDeliveries.length; i += 1) {
        const d = validateScalarMap(
          stats.recentCompletedDeliveries[i],
          `stats.recentCompletedDeliveries[${i}]`,
          deliveryKeys,
          200
        );
        if (!d.ok) return d;
        deliveries.push(d.value);
      }
      sanitized.recentCompletedDeliveries = deliveries;
    }

    if (stats.openOverdueOrders !== undefined) {
      if (!Array.isArray(stats.openOverdueOrders) || stats.openOverdueOrders.length > 20) {
        return {
          ok: false,
          status: 400,
          error: 'Field "stats.openOverdueOrders" must be an array of at most 20 items.',
        };
      }
      const overdue: Record<string, unknown>[] = [];
      const overdueKeys = new Set(['poNumber', 'currentDueDate', 'overdueDays', 'fillRatePct']);
      for (let i = 0; i < stats.openOverdueOrders.length; i += 1) {
        const o = validateScalarMap(
          stats.openOverdueOrders[i],
          `stats.openOverdueOrders[${i}]`,
          overdueKeys,
          60
        );
        if (!o.ok) return o;
        overdue.push(o.value);
      }
      sanitized.openOverdueOrders = overdue;
    }
  } else {
    const kCheck = assertAllowedKeys(stats, PORTFOLIO_STATS_KEYS, 'stats');
    if (!kCheck.ok) return kCheck;

    if (stats.scoringModel !== undefined) {
      const model = validateScalarMap(stats.scoringModel, 'stats.scoringModel', SCORING_MODEL_KEYS, 32);
      if (!model.ok) return model;
      sanitized.scoringModel = model.value;
    }

    const summary = validateScalarMap(
      stats.portfolioSummary,
      'stats.portfolioSummary',
      PORTFOLIO_SUMMARY_KEYS,
      48
    );
    if (!summary.ok) return summary;
    sanitized.portfolioSummary = summary.value;

    if (stats.monthlyTrend !== undefined) {
      if (!Array.isArray(stats.monthlyTrend) || stats.monthlyTrend.length > 24) {
        return {
          ok: false,
          status: 400,
          error: 'Field "stats.monthlyTrend" must be an array of at most 24 items.',
        };
      }
      const monthly: Record<string, unknown>[] = [];
      for (let i = 0; i < stats.monthlyTrend.length; i += 1) {
        const pt = validateScalarMap(
          stats.monthlyTrend[i],
          `stats.monthlyTrend[${i}]`,
          MONTHLY_TREND_KEYS,
          32
        );
        if (!pt.ok) return pt;
        monthly.push(pt.value);
      }
      sanitized.monthlyTrend = monthly;
    }

    if (!Array.isArray(stats.suppliers) || stats.suppliers.length > 150) {
      return {
        ok: false,
        status: 400,
        error: 'Field "stats.suppliers" must be an array of at most 150 items.',
      };
    }
    const rows: Record<string, unknown>[] = [];
    for (let i = 0; i < stats.suppliers.length; i += 1) {
      const row = stats.suppliers[i];
      if (!isPlainObject(row)) {
        return { ok: false, status: 400, error: `Field "stats.suppliers[${i}]" must be an object.` };
      }
      const rkCheck = assertAllowedKeys(row, PORTFOLIO_SUPPLIER_ROW_KEYS, `stats.suppliers[${i}]`);
      if (!rkCheck.ok) return rkCheck;

      const rowCopy: Record<string, unknown> = { ...row };
      const rawSignals = rowCopy.signals;
      delete rowCopy.signals;
      const scalarRow = validateScalarMap(
        rowCopy,
        `stats.suppliers[${i}]`,
        PORTFOLIO_SUPPLIER_ROW_KEYS,
        120
      );
      if (!scalarRow.ok) return scalarRow;

      if (rawSignals !== undefined) {
        if (!Array.isArray(rawSignals) || rawSignals.length > 15) {
          return {
            ok: false,
            status: 400,
            error: `Field "stats.suppliers[${i}].signals" must contain at most 15 items.`,
          };
        }
        const sigStrings: string[] = [];
        for (let j = 0; j < rawSignals.length; j += 1) {
          const sv = validateString(rawSignals[j], `stats.suppliers[${i}].signals[${j}]`, 120, {
            required: true,
          });
          if (!sv.ok) return sv;
          sigStrings.push(sv.value as string);
        }
        scalarRow.value.signals = sigStrings;
      }
      rows.push(scalarRow.value);
    }
    sanitized.suppliers = rows;
  }

  const serializedStats = JSON.stringify(sanitized);
  if (Buffer.byteLength(serializedStats, 'utf8') > INSIGHTS_MAX_SERIALIZED_BYTES) {
    return {
      ok: false,
      status: 413,
      error: 'Statistics payload exceeds maximum allowed size.',
    };
  }

  return { ok: true, value: { scope, serializedStats } };
}

function validateEvidenceList(
  raw: unknown,
  field: string,
  includeSourceAndPo: boolean
): ValidationResult<Record<string, unknown>[]> {
  if (raw === undefined) return { ok: true, value: [] };
  if (!Array.isArray(raw) || raw.length > 12) {
    return {
      ok: false,
      status: 400,
      error: `Field "${field}" must be an array of at most 12 items.`,
    };
  }
  const allowed = includeSourceAndPo
    ? new Set(['label', 'metricValue', 'source', 'poNumber'])
    : new Set(['label', 'metricValue']);
  const out: Record<string, unknown>[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isPlainObject(item)) {
      return { ok: false, status: 400, error: `Field "${field}[${i}]" must be an object.` };
    }
    const kc = assertAllowedKeys(item, allowed, `${field}[${i}]`);
    if (!kc.ok) return kc;
    const label = validateString(item.label, `${field}[${i}].label`, 180, { required: true });
    if (!label.ok) return label;
    const metricValue = validateString(item.metricValue, `${field}[${i}].metricValue`, 80, {
      required: true,
    });
    if (!metricValue.ok) return metricValue;
    const clean: Record<string, unknown> = {
      label: label.value,
      metricValue: metricValue.value,
    };
    if (includeSourceAndPo) {
      const source = validateString(item.source, `${field}[${i}].source`, 64);
      if (!source.ok) return source;
      if (source.value !== undefined) clean.source = source.value;
      const po = validateString(item.poNumber, `${field}[${i}].poNumber`, 48, { allowNull: true });
      if (!po.ok) return po;
      if (po.value !== undefined) clean.poNumber = po.value;
    }
    out.push(clean);
  }
  return { ok: true, value: out };
}

function validateDecisionBriefPayload(body: unknown): ValidationResult<string> {
  if (!isPlainObject(body)) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid request body. Expected { decision } JSON object.',
    };
  }
  const topCheck = assertAllowedKeys(body, new Set(['decision']), 'body');
  if (!topCheck.ok) return topCheck;

  if (!isPlainObject(body.decision)) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid request body. Expected { decision } JSON object.',
    };
  }
  const d = body.decision;
  const keyCheck = assertAllowedKeys(d, DECISION_PAYLOAD_KEYS, 'decision');
  if (!keyCheck.ok) return keyCheck;

  const supplierName = validateString(d.supplierName, 'decision.supplierName', 120, {
    required: true,
  });
  if (!supplierName.ok) return supplierName;
  const supplierCode = validateString(d.supplierCode, 'decision.supplierCode', 32);
  if (!supplierCode.ok) return supplierCode;
  const supplierCategory = validateString(d.supplierCategory, 'decision.supplierCategory', 64);
  if (!supplierCategory.ok) return supplierCategory;

  const recCat = validateString(d.recommendationCategory, 'decision.recommendationCategory', 40, {
    required: true,
  });
  if (!recCat.ok) return recCat;
  if (!VALID_RECOMMENDATION_CATEGORIES.has(recCat.value as string)) {
    return {
      ok: false,
      status: 400,
      error: 'Field "decision.recommendationCategory" is not a recognized category.',
    };
  }

  const confidence = validateString(d.confidence, 'decision.confidence', 24, { required: true });
  if (!confidence.ok) return confidence;
  if (!VALID_CONFIDENCE_LEVELS.has(confidence.value as string)) {
    return {
      ok: false,
      status: 400,
      error: 'Field "decision.confidence" must be High, Moderate, Low, or Insufficient.',
    };
  }

  const recLabel = validateString(d.recommendationLabel, 'decision.recommendationLabel', 64);
  if (!recLabel.ok) return recLabel;
  const recTitle = validateString(d.recommendationTitle, 'decision.recommendationTitle', 200);
  if (!recTitle.ok) return recTitle;
  const detExp = validateString(
    d.deterministicExplanation,
    'decision.deterministicExplanation',
    1200
  );
  if (!detExp.ok) return detExp;
  const confRat = validateString(d.confidenceRationale, 'decision.confidenceRationale', 500);
  if (!confRat.ok) return confRat;

  const histPosture = validateString(d.historicalPosture, 'decision.historicalPosture', 24);
  if (!histPosture.ok) return histPosture;
  if (histPosture.value !== undefined && !VALID_HISTORICAL_POSTURES.has(histPosture.value as string)) {
    return { ok: false, status: 400, error: 'Invalid "decision.historicalPosture" value.' };
  }
  const histSummary = validateString(d.historicalSummary, 'decision.historicalSummary', 500);
  if (!histSummary.ok) return histSummary;

  const currPosture = validateString(d.currentRiskPosture, 'decision.currentRiskPosture', 24);
  if (!currPosture.ok) return currPosture;
  if (currPosture.value !== undefined && !VALID_CURRENT_POSTURES.has(currPosture.value as string)) {
    return { ok: false, status: 400, error: 'Invalid "decision.currentRiskPosture" value.' };
  }
  const currSummary = validateString(d.currentRiskSummary, 'decision.currentRiskSummary', 500);
  if (!currSummary.ok) return currSummary;

  const metrics = validateScalarMap(d.metrics, 'decision.metrics', DECISION_METRICS_KEYS, 48);
  if (!metrics.ok) return metrics;

  const posEv = validateEvidenceList(d.positiveEvidence, 'decision.positiveEvidence', true);
  if (!posEv.ok) return posEv;
  const negEv = validateEvidenceList(d.negativeEvidence, 'decision.negativeEvidence', true);
  if (!negEv.ok) return negEv;
  const missEv = validateEvidenceList(d.missingEvidence, 'decision.missingEvidence', false);
  if (!missEv.ok) return missEv;

  const nextAct = validateString(d.recommendedNextAction, 'decision.recommendedNextAction', 400);
  if (!nextAct.ok) return nextAct;

  // Guard helper unused reference avoided by clean validation
  const sanitized = {
    supplierCode: supplierCode.value,
    supplierName: supplierName.value,
    supplierCategory: supplierCategory.value,
    recommendationCategory: recCat.value,
    recommendationLabel: recLabel.value,
    recommendationTitle: recTitle.value,
    deterministicExplanation: detExp.value,
    confidence: confidence.value,
    confidenceRationale: confRat.value,
    historicalPosture: histPosture.value,
    historicalSummary: histSummary.value,
    currentRiskPosture: currPosture.value,
    currentRiskSummary: currSummary.value,
    metrics: metrics.value,
    positiveEvidence: posEv.value,
    negativeEvidence: negEv.value,
    missingEvidence: missEv.value,
    recommendedNextAction: nextAct.value,
  };

  const serialized = JSON.stringify(sanitized);
  if (Buffer.byteLength(serialized, 'utf8') > DECISION_BRIEF_MAX_SERIALIZED_BYTES) {
    return {
      ok: false,
      status: 413,
      error: 'Decision payload exceeds maximum allowed size.',
    };
  }

  return { ok: true, value: serialized };
}

function createClientRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  maxTrackedClients: number;
}): RequestHandler {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  const prune = (now: number) => {
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= now) {
        buckets.delete(key);
      }
    }
  };

  const timer = setInterval(() => prune(Date.now()), options.windowMs);
  timer.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (buckets.size >= options.maxTrackedClients) {
      prune(now);
      if (buckets.size >= options.maxTrackedClients) {
        res.setHeader('Retry-After', String(Math.ceil(options.windowMs / 1000)));
        res.status(503).json({
          error: 'AI service is handling high traffic. Please try again shortly.',
        });
        return;
      }
    }

    const clientKey = getClientKey(req);
    let entry = buckets.get(clientKey);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + options.windowMs };
      buckets.set(clientKey, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, options.maxRequests - entry.count);
    const resetSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(resetSeconds));

    if (entry.count > options.maxRequests) {
      res.setHeader('Retry-After', String(resetSeconds));
      res.status(429).json({
        error: `Too many AI requests from this client. Please wait ${resetSeconds} seconds before trying again.`,
        retryAfterSeconds: resetSeconds,
      });
      return;
    }

    next();
  };
}

function createConcurrencyGuard(options: {
  maxGlobal: number;
  maxPerClient: number;
}): RequestHandler {
  let activeGlobal = 0;
  const activeByClient = new Map<string, number>();

  return (req: Request, res: Response, next: NextFunction) => {
    const clientKey = getClientKey(req);
    const clientActive = activeByClient.get(clientKey) ?? 0;

    if (clientActive >= options.maxPerClient) {
      res.setHeader('Retry-After', '2');
      res.status(429).json({
        error: 'Too many concurrent AI requests in progress for this client. Please wait for the current request to finish.',
      });
      return;
    }
    if (activeGlobal >= options.maxGlobal) {
      res.setHeader('Retry-After', '3');
      res.status(503).json({
        error: 'The AI explanation service is currently busy. Please retry in a few seconds.',
      });
      return;
    }

    activeGlobal += 1;
    activeByClient.set(clientKey, clientActive + 1);

    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      activeGlobal = Math.max(0, activeGlobal - 1);
      const current = activeByClient.get(clientKey) ?? 0;
      if (current <= 1) {
        activeByClient.delete(clientKey);
      } else {
        activeByClient.set(clientKey, current - 1);
      }
    };

    res.once('finish', release);
    res.once('close', release);
    next();
  };
}

function requireJsonContentType(req: Request, res: Response, next: NextFunction): void {
  if (!req.is('application/json')) {
    res.status(415).json({ error: 'Unsupported Media Type. Set Content-Type: application/json.' });
    return;
  }
  next();
}

function hasGeminiApiKey(): boolean {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  return Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getHttpStatusFromError(err: unknown): number {
  if (typeof err === 'object' && err !== null) {
    const rec = err as Record<string, unknown>;
    if (rec.name === 'TimeoutError' || rec.code === 'GEMINI_TIMEOUT') {
      return 504;
    }
    if (typeof rec.status === 'number' && rec.status >= 400 && rec.status < 600) {
      return rec.status;
    }
    const msg = typeof rec.message === 'string' ? rec.message : '';
    if (msg.includes('API_KEY_INVALID') || msg.includes('400')) return 400;
    if (msg.includes('PERMISSION_DENIED') || msg.includes('403')) return 403;
    if (msg.includes('NOT_FOUND') || msg.includes('404')) return 404;
    if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) return 429;
  }
  return 502;
}

function classifySafeErrorCategory(status: number): string {
  if (status === 400 || status === 403) return 'auth_or_request_rejected';
  if (status === 404) return 'model_not_found';
  if (status === 429) return 'upstream_rate_limited';
  if (status === 504) return 'upstream_timeout';
  return 'upstream_error';
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error('Gemini request timed out') as Error & { code?: string };
      err.name = 'TimeoutError';
      err.code = 'GEMINI_TIMEOUT';
      reject(err);
    }, timeoutMs);
    timer.unref();
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function generateStructuredGeminiJson(
  ai: GoogleGenAI,
  params: {
    prompt: string;
    systemInstruction: string;
    responseSchema: Record<string, unknown>;
    maxAttempts?: number;
  }
): Promise<string> {
  const maxAttempts = params.maxAttempts ?? 2;
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: params.prompt,
          config: {
            systemInstruction: params.systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: params.responseSchema,
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.LOW,
            },
          },
        }),
        GEMINI_TIMEOUT_MS
      );

      const text = response.text?.trim();
      if (!text) {
        throw new Error('Empty response received from Gemini model.');
      }
      return text;
    } catch (err) {
      lastError = err;
      const status = getHttpStatusFromError(err);
      const isRetryable = status === 429 || (status >= 500 && status !== 504);
      if (!isRetryable || attempt === maxAttempts) {
        throw err;
      }
      const backoffMs = 400 * 2 ** (attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }
  throw lastError;
}

function sendSafeAiError(route: string, err: unknown, res: Response, fallbackMessage: string): void {
  const status = getHttpStatusFromError(err);
  const category = classifySafeErrorCategory(status);
  // Never log API keys, request payloads, prompts, or raw upstream stack traces.
  console.error(`[CommitCheck AI] route=${route} status=${status} reason=${category}`);

  if (status === 400 || status === 403) {
    res.status(status).json({
      error:
        'Gemini API rejected the server credentials. Please verify GEMINI_API_KEY configuration on the server.',
    });
    return;
  }
  if (status === 429) {
    res.status(429).json({
      error:
        'Gemini API rate or quota limit reached. Please wait a moment and try again.',
    });
    return;
  }
  if (status === 504) {
    res.status(504).json({
      error: 'The AI service took too long to respond. Deterministic analytics remain available; please retry shortly.',
    });
    return;
  }
  res.status(status >= 400 && status < 600 ? status : 502).json({
    error: fallbackMessage,
  });
}

async function startServer(): Promise<void> {
  const app = express();
  const distDir = path.resolve(__dirname, 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  const isProd =
    process.env.NODE_ENV === 'production' || process.env.npm_lifecycle_event === 'start';

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Baseline security headers (omit X-Frame-Options so iframe preview embeds keep working)
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    const frontendBuilt = fs.existsSync(distIndexPath);
    res.json({
      status: isProd && !frontendBuilt ? 'degraded' : 'ok',
      service: 'commitcheck',
      mode: isProd ? 'production' : 'development',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      aiConfigured: hasGeminiApiKey(),
      aiModel: GEMINI_MODEL,
      frontendBuilt,
    });
  });

  // Shared safeguards for all Gemini AI endpoints
  const aiRateLimiter = createClientRateLimiter({
    windowMs: AI_RATE_LIMIT_WINDOW_MS,
    maxRequests: AI_RATE_LIMIT_MAX_REQUESTS,
    maxTrackedClients: AI_RATE_LIMIT_MAX_TRACKED_CLIENTS,
  });
  const aiConcurrencyGuard = createConcurrencyGuard({
    maxGlobal: AI_MAX_CONCURRENT_GLOBAL,
    maxPerClient: AI_MAX_CONCURRENT_PER_CLIENT,
  });
  const insightsBodyParser = express.json({ limit: INSIGHTS_BODY_LIMIT, strict: true });
  const decisionBriefBodyParser = express.json({ limit: DECISION_BRIEF_BODY_LIMIT, strict: true });

  app.post(
    '/api/ai/insights',
    aiRateLimiter,
    requireJsonContentType,
    insightsBodyParser,
    aiConcurrencyGuard,
    async (req: Request, res: Response) => {
      try {
        const validated = validateInsightsPayload(req.body);
        if (!validated.ok) {
          res.status(validated.status).json({ error: validated.error });
          return;
        }

        const ai = getGeminiClient();
        if (!ai) {
          res.status(503).json({
            error:
              'Gemini AI explanations are unavailable because GEMINI_API_KEY is not configured on the server. All deterministic scoring, risk radar, promise integrity, and decision intelligence features remain fully available.',
          });
          return;
        }

        const { scope, serializedStats } = validated.value;
        const prompt =
          scope === 'supplier'
            ? `Interpret the following deterministic supplier commitment performance data. Do not alter any calculated score or invent missing orders.\n\nSUPPLIER_METRICS_JSON:\n${serializedStats}`
            : `Interpret the following deterministic portfolio-wide supplier commitment summary. Highlight the primary operational delay risks, worsening/improving trends, and any suppliers with insufficient data. Do not invent missing orders.\n\nPORTFOLIO_METRICS_JSON:\n${serializedStats}`;

        const rawText = await generateStructuredGeminiJson(ai, {
          prompt,
          systemInstruction: SYSTEM_INSTRUCTION,
          responseSchema: INSIGHT_RESPONSE_SCHEMA,
          maxAttempts: 3,
        });

        let parsed: unknown;
        try {
          parsed = JSON.parse(rawText);
        } catch {
          res.status(502).json({
            error: 'The AI service returned malformed JSON output. Please retry.',
          });
          return;
        }

        if (!isPlainObject(parsed)) {
          res.status(502).json({ error: 'Unexpected AI response structure. Please retry.' });
          return;
        }

        res.json({
          model: GEMINI_MODEL,
          generatedAt: new Date().toISOString(),
          executiveSummary: String(parsed.executiveSummary ?? '').slice(0, 2000),
          keyFindings: Array.isArray(parsed.keyFindings)
            ? parsed.keyFindings.map((item) => String(item).slice(0, 600)).slice(0, 6)
            : [],
          riskInterpretation: String(parsed.riskInterpretation ?? '').slice(0, 1500),
          recommendations: Array.isArray(parsed.recommendations)
            ? parsed.recommendations
                .filter((r): r is Record<string, unknown> => isPlainObject(r))
                .slice(0, 5)
                .map((r) => ({
                  action: String(r.action ?? '').slice(0, 400),
                  rationale: String(r.rationale ?? '').slice(0, 500),
                  priority:
                    r.priority === 'Immediate' ||
                    r.priority === 'Near-Term' ||
                    r.priority === 'Monitor'
                      ? r.priority
                      : 'Monitor',
                }))
            : [],
          caveats: String(parsed.caveats ?? '').slice(0, 1000),
        });
      } catch (err) {
        sendSafeAiError(
          '/api/ai/insights',
          err,
          res,
          'Unable to generate AI explanation right now. Please try again shortly.'
        );
      }
    }
  );

  app.post(
    '/api/ai/decision-brief',
    aiRateLimiter,
    requireJsonContentType,
    decisionBriefBodyParser,
    aiConcurrencyGuard,
    async (req: Request, res: Response) => {
      try {
        const validated = validateDecisionBriefPayload(req.body);
        if (!validated.ok) {
          res.status(validated.status).json({ error: validated.error });
          return;
        }

        const ai = getGeminiClient();
        if (!ai) {
          res.status(503).json({
            error:
              'Plain-language Gemini briefs are unavailable because GEMINI_API_KEY is not configured on the server. The deterministic procurement recommendation above remains fully available.',
          });
          return;
        }

        const rawText = await generateStructuredGeminiJson(ai, {
          prompt: `Translate the following already-calculated deterministic procurement recommendation into a concise plain-language brief. Keep the exact recommendation category and only cite facts present in the payload.\n\nDECISION_JSON:\n${validated.value}`,
          systemInstruction: DECISION_BRIEF_SYSTEM_INSTRUCTION,
          responseSchema: DECISION_BRIEF_SCHEMA,
          maxAttempts: 2,
        });

        let parsed: unknown;
        try {
          parsed = JSON.parse(rawText);
        } catch {
          res
            .status(502)
            .json({ error: 'The AI service returned malformed JSON output. Please retry.' });
          return;
        }

        if (!isPlainObject(parsed)) {
          res.status(502).json({ error: 'Unexpected AI response structure. Please retry.' });
          return;
        }

        res.json({
          model: GEMINI_MODEL,
          generatedAt: new Date().toISOString(),
          summary: String(parsed.summary ?? '').slice(0, 1500),
          keyTakeaways: Array.isArray(parsed.keyTakeaways)
            ? parsed.keyTakeaways.map((item) => String(item).slice(0, 500)).slice(0, 4)
            : [],
          buyerTalkTrack: String(parsed.buyerTalkTrack ?? '').slice(0, 1000),
          caveat: String(parsed.caveat ?? '').slice(0, 800),
        });
      } catch (err) {
        sendSafeAiError(
          '/api/ai/decision-brief',
          err,
          res,
          'Unable to generate plain-language brief right now.'
        );
      }
    }
  );

  // Convert body-parser errors (malformed JSON / oversized payload) into clean JSON responses
  app.use('/api', (err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (!err) {
      next();
      return;
    }
    const rec = typeof err === 'object' && err !== null ? (err as Record<string, unknown>) : {};
    if (rec.type === 'entity.too.large' || rec.status === 413) {
      res.status(413).json({ error: 'Request payload exceeds maximum allowed size.' });
      return;
    }
    if (rec.type === 'entity.parse.failed' || (err instanceof SyntaxError && rec.status === 400)) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    console.error('[CommitCheck API] Unexpected middleware error');
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distIndexPath)) {
    app.use(
      express.static(distDir, {
        index: false,
        dotfiles: 'ignore',
        maxAge: '1d',
      })
    );
    app.use((req: Request, res: Response) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.status(405).json({ error: 'Method not allowed.' });
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(distIndexPath);
    });
  } else {
    app.use((_req: Request, res: Response) => {
      res
        .status(503)
        .type('text/plain')
        .send('Production bundle missing. Run "npm run build" first.');
    });
  }

  // Final catch-all error handler — never expose internal stack traces
  app.use((_err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[CommitCheck Server] Unhandled error');
    if (res.headersSent) return;
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  });

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `CommitCheck server listening on http://0.0.0.0:${PORT} (mode=${isProd ? 'production' : 'development'}, aiConfigured=${hasGeminiApiKey()})`
    );
  });

  const shutdown = (signal: string) => {
    console.log(`CommitCheck server shutting down (${signal})`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch(() => {
  console.error('Failed to start CommitCheck server.');
  process.exit(1);
});
