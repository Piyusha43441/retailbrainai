import type { WorkspaceState } from '../types/retail';
import {
  computeSummaryMetrics,
  computeWeeklyVerification,
  deriveTwoWeekRanges,
  enumerateDates,
} from './calculations';
import { formatDateDisplay, formatInr, round2 } from './validationEngine';

export interface StructuredAssistantAnswer {
  directAnswer: string;
  evidenceUsed: string[];
  calculationMethod: string;
  caveatsUnknowns: string;
  suggestedNextStep: string;
}

export function normalizeAssistantAnswer(
  raw: unknown,
  fallback?: StructuredAssistantAnswer
): StructuredAssistantAnswer {
  const base = fallback ?? {
    directAnswer: 'No direct answer available.',
    evidenceUsed: [],
    calculationMethod: 'Deterministic calculation.',
    caveatsUnknowns: 'Verify report completeness before deciding.',
    suggestedNextStep: 'Review Task 05 verification ledger.',
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return base;
  }
  const obj = raw as Record<string, unknown>;
  return {
    directAnswer:
      typeof obj.directAnswer === 'string' && obj.directAnswer.trim()
        ? obj.directAnswer.trim()
        : base.directAnswer,
    evidenceUsed: Array.isArray(obj.evidenceUsed)
      ? obj.evidenceUsed.map((e) => String(e ?? '').trim()).filter(Boolean)
      : base.evidenceUsed,
    calculationMethod:
      typeof obj.calculationMethod === 'string' && obj.calculationMethod.trim()
        ? obj.calculationMethod.trim()
        : base.calculationMethod,
    caveatsUnknowns:
      typeof obj.caveatsUnknowns === 'string' && obj.caveatsUnknowns.trim()
        ? obj.caveatsUnknowns.trim()
        : base.caveatsUnknowns,
    suggestedNextStep:
      typeof obj.suggestedNextStep === 'string' && obj.suggestedNextStep.trim()
        ? obj.suggestedNextStep.trim()
        : base.suggestedNextStep,
  };
}

export const SUGGESTED_QUESTIONS = [
  'Did we actually sell less whole-wheat bread?',
  'Which store performed better?',
  'What were our net sales in Week 1 and Week 2?',
  'Are the two similar purchases duplicates?',
  "Why is the Family store's 9 December report incomplete?",
  'How much did the college event contribute?',
  'What should Nisha order next week?',
];

export function getSuggestedQuestions(state: WorkspaceState): string[] {
  if (state.businessProfile.isSampleData) {
    return SUGGESTED_QUESTIONS;
  }
  const questions = [
    'What were our net sales in Week 1 and Week 2?',
    state.stores.length > 1 ? 'Which store performed better?' : 'Summarize total sales by store.',
    'Which product generated the highest net sales?',
    'How do sales split across channels?',
    'Are there any duplicate records or data quality issues?',
    'Are any daily reports missing or incomplete?',
  ];
  const hasEvents = state.validatedSales.some(
    (v) => v.order_type === 'COLLEGE_EVENT' && v.included_in_totals
  );
  if (hasEvents) {
    questions.push('How much did event orders contribute?');
  }
  return questions;
}

export function buildStructuredAssistantContext(state: WorkspaceState) {
  const start = state.businessProfile.reportingPeriodStart;
  const end = state.businessProfile.reportingPeriodEnd;
  const overall = computeSummaryMetrics(
    state.validatedSales,
    state.dailyReports,
    state.stores,
    state.products,
    {
      startDate: start,
      endDate: end,
      storeId: 'ALL',
      productId: 'ALL',
      channel: 'ALL',
      orderType: 'ALL',
    }
  );

  const ranges = deriveTwoWeekRanges(start, end);
  const weekly = computeWeeklyVerification(
    state.validatedSales,
    state.dailyReports,
    state.stores,
    state.products,
    ranges.week1Start,
    ranges.week1End,
    ranges.week2Start,
    ranges.week2End
  );

  const similarBaskets = state.reviewItems.filter(
    (r) => r.category === 'SIMILAR_DISTINCT_BASKET'
  );
  const duplicateCandidates = state.reviewItems.filter(
    (r) => r.category === 'EXACT_DUPLICATE_CANDIDATE'
  );
  const errorItems = state.reviewItems.filter(
    (r) => r.severity === 'HIGH' && r.category !== 'MISSING_REPORT' && r.category !== 'EXACT_DUPLICATE_CANDIDATE'
  );
  const eventOrders = state.validatedSales.filter(
    (r) => r.order_type === 'COLLEGE_EVENT' && r.included_in_totals
  );

  const w2Empty = weekly.week2.startDate > weekly.week2.endDate;

  return {
    business: {
      name: state.businessProfile.businessName,
      city: state.businessProfile.city,
      period: `${start} to ${end}`,
      isSampleData: state.businessProfile.isSampleData,
    },
    stores: state.stores,
    products: state.products.map((p) => ({
      product_id: p.product_id,
      product_name: p.product_name,
      list_price_inr: p.list_price_inr,
    })),
    overallTotals: {
      grossInr: overall.grossInr,
      discountsInr: overall.discountsInr,
      netInr: overall.netInr,
      unitsSold: overall.unitsSold,
      transactionCount: overall.transactionCount,
      routineSales: overall.routineSales,
      eventSales: overall.eventSales,
      excludedDuplicatesCount: overall.excludedDuplicatesCount,
      excludedDuplicatesValueInr: overall.excludedDuplicatesValueInr,
      unresolvedCount: overall.unresolvedCount,
      errorCount: overall.errorCount,
      salesByStore: overall.salesByStore,
      salesByProduct: overall.salesByProduct,
      salesByChannel: overall.salesByChannel,
    },
    completeness: {
      expectedReports: overall.completeness.expectedReports,
      receivedCount: overall.completeness.receivedCount,
      lateCount: overall.completeness.lateCount,
      confirmedZeroCount: overall.completeness.confirmedZeroCount,
      missingCount: overall.completeness.missingCount,
      isComplete: overall.completeness.isComplete,
      missingReports: overall.completeness.missingReports.slice(0, 20).map((m) => ({
        report_id: m.report_id,
        business_date: m.business_date,
        store_id: m.store_id,
        notes: m.notes,
      })),
      confirmedZeroReports: overall.completeness.confirmedZeroReports.slice(0, 20).map((z) => ({
        report_id: z.report_id,
        business_date: z.business_date,
        store_id: z.store_id,
        notes: z.notes,
      })),
    },
    weeklyVerification: {
      week1: {
        range: `${weekly.week1.startDate} to ${weekly.week1.endDate}`,
        statusLabel: weekly.week1.statusLabel,
        netInr: weekly.week1.metrics.netInr,
        grossInr: weekly.week1.metrics.grossInr,
        discountsInr: weekly.week1.metrics.discountsInr,
        unitsSold: weekly.week1.metrics.unitsSold,
        salesByProduct: weekly.week1.metrics.salesByProduct,
        salesByStore: weekly.week1.metrics.salesByStore,
        eventSales: weekly.week1.metrics.eventSales,
        caveat: weekly.week1.caveat,
      },
      week2: {
        range: w2Empty ? 'No dates in scope' : `${weekly.week2.startDate} to ${weekly.week2.endDate}`,
        isEmptyWindow: w2Empty,
        statusLabel: weekly.week2.statusLabel,
        netInr: weekly.week2.metrics.netInr,
        grossInr: weekly.week2.metrics.grossInr,
        discountsInr: weekly.week2.metrics.discountsInr,
        unitsSold: weekly.week2.metrics.unitsSold,
        salesByProduct: weekly.week2.metrics.salesByProduct,
        salesByStore: weekly.week2.metrics.salesByStore,
        eventSales: weekly.week2.metrics.eventSales,
        caveat: weekly.week2.caveat,
      },
    },
    keyReviewFindings: {
      duplicateCandidates: duplicateCandidates.slice(0, 15).map((d) => ({
        id: d.id,
        title: d.title,
        evidence: d.evidence,
        status: d.status,
      })),
      similarDistinctBaskets: similarBaskets.slice(0, 15).map((s) => ({
        id: s.id,
        title: s.title,
        evidence: s.evidence,
        status: s.status,
      })),
      highSeverityErrors: errorItems.slice(0, 15).map((e) => ({
        id: e.id,
        category: e.category,
        title: e.title,
        status: e.status,
      })),
      eventOrders: eventOrders.slice(0, 15).map((e) => ({
        transaction_id: e.transaction_id,
        sale_date: e.sale_date,
        store_id: e.store_id,
        product_id: e.product_id,
        quantity: e.quantity,
        gross_amount_inr: e.gross_amount_inr,
        discount_inr: e.discount_inr,
        net_amount_inr: e.net_amount_inr,
        note: e.data_quality_note,
      })),
    },
  };
}

export type StructuredAssistantContext = ReturnType<typeof buildStructuredAssistantContext>;

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

const GENERIC_ENTITY_WORDS = new Set([
  'store',
  'stores',
  'shop',
  'branch',
  'outlet',
  'bakery',
  'freshloaf',
  'mart',
  'product',
  'products',
  'bread',
  'loaf',
  'item',
  'items',
  'the',
  'and',
  'for',
  'with',
]);

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractIsoDateFromQuery(q: string, state: WorkspaceState): string | null {
  const isoMatch = q.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];

  const dayMonth = q.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(20\d{2}))?\b/i
  );
  const monthDay = q.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(20\d{2}))?\b/i
  );

  let day = '';
  let month = '';
  let explicitYear = '';
  if (dayMonth) {
    day = dayMonth[1].padStart(2, '0');
    month = MONTH_MAP[dayMonth[2].toLowerCase()] ?? '';
    explicitYear = dayMonth[3] ?? '';
  } else if (monthDay) {
    month = MONTH_MAP[monthDay[1].toLowerCase()] ?? '';
    day = monthDay[2].padStart(2, '0');
    explicitYear = monthDay[3] ?? '';
  }
  if (!day || !month) return null;

  if (explicitYear) return `${explicitYear}-${month}-${day}`;

  const suffix = `-${month}-${day}`;
  const periodDates = enumerateDates(
    state.businessProfile.reportingPeriodStart,
    state.businessProfile.reportingPeriodEnd
  );
  const matchInPeriod = periodDates.find((d) => d.endsWith(suffix));
  if (matchInPeriod) return matchInPeriod;

  const yearHint =
    state.businessProfile.reportingPeriodStart?.slice(0, 4) ||
    state.businessProfile.reportingPeriodEnd?.slice(0, 4) ||
    String(new Date().getUTCFullYear());
  return `${yearHint}-${month}-${day}`;
}

function findMentionedId(q: string, ids: string[], minLen = 4): string | null {
  const unique = Array.from(new Set(ids.filter((id) => id && id.length >= minLen))).sort(
    (a, b) => b.length - a.length
  );
  for (const id of unique) {
    const re = new RegExp(`(^|[^a-z0-9])${escapeRegExp(id.toLowerCase())}($|[^a-z0-9])`);
    if (re.test(q)) return id;
  }
  return null;
}

function findMentionedStores(q: string, state: WorkspaceState) {
  const normQ = ` ${normalizeText(q)} `;
  return state.stores.filter((s) => {
    const idNorm = normalizeText(s.store_id);
    if (idNorm && normQ.includes(` ${idNorm} `)) return true;
    const fullNorm = normalizeText(s.store_name);
    if (fullNorm && fullNorm.length >= 3 && normQ.includes(` ${fullNorm} `)) return true;
    const distinctTokens = fullNorm
      .split(' ')
      .filter((t) => t.length >= 4 && !GENERIC_ENTITY_WORDS.has(t));
    return distinctTokens.some((tok) => normQ.includes(` ${tok} `));
  });
}

function findMentionedProducts(q: string, state: WorkspaceState) {
  const normQ = ` ${normalizeText(q)} `;
  return state.products.filter((p) => {
    const idNorm = normalizeText(p.product_id);
    if (idNorm && normQ.includes(` ${idNorm} `)) return true;
    const fullNorm = normalizeText(p.product_name);
    if (fullNorm && fullNorm.length >= 3 && normQ.includes(` ${fullNorm} `)) return true;
    const distinctTokens = fullNorm
      .split(' ')
      .filter((t) => t.length >= 4 && !GENERIC_ENTITY_WORDS.has(t));
    return distinctTokens.some((tok) => normQ.includes(` ${tok} `));
  });
}

function hasUnsupportedMetricKeyword(q: string): boolean {
  return (
    q.includes('profit') ||
    q.includes('margin') ||
    q.includes('cost') ||
    q.includes('cogs') ||
    q.includes('expense') ||
    q.includes('salary') ||
    q.includes('salaries') ||
    q.includes('rent') ||
    q.includes('footfall') ||
    q.includes('weather') ||
    q.includes('spoilage') ||
    q.includes('waste') ||
    q.includes('inventory') ||
    q.includes('on-hand') ||
    q.includes('on hand') ||
    q.includes('supplier') ||
    /\bgst\b|\btax\b/.test(q)
  );
}

interface TaggedAnswer {
  intent: string;
  answer: StructuredAssistantAnswer;
}

/**
 * Built-in local deterministic evidence engine (runs in milliseconds with zero API keys or tokens).
 */
export function runDeterministicAssistant(
  question: string,
  state: WorkspaceState,
  precomputedCtx?: StructuredAssistantContext
): StructuredAssistantAnswer {
  const ctx = precomputedCtx ?? buildStructuredAssistantContext(state);
  const trimmed = question.trim();
  const qLower = trimmed.toLowerCase();

  // Support multi-part questions like "Why is 9 Dec incomplete and what is our profit margin?"
  const rawClauses = trimmed
    .split(/(?:\?\s+|;\s+|\s+and\s+(?=(?:what|why|how|which|who|when|where|are|is|did|do|does|can|show|tell|list|compare)\b)|\s+also\s+)/i)
    .map((c) => c.trim().replace(/[?!.]+$/, '').trim())
    .filter((c) => c.length >= 12);

  if (rawClauses.length >= 2 && rawClauses.length <= 3) {
    const resolved = rawClauses.map((clause) => runSingleIntent(clause, state, ctx));
    const distinctSpecific: TaggedAnswer[] = [];
    const seenIntents = new Set<string>();
    for (const item of resolved) {
      if (item.intent === 'overview_fallback') continue;
      if (!seenIntents.has(item.intent)) {
        seenIntents.add(item.intent);
        distinctSpecific.push(item);
      }
    }
    if (distinctSpecific.length >= 2) {
      const evidenceSet = new Set<string>();
      for (const item of distinctSpecific) {
        for (const ev of item.answer.evidenceUsed) evidenceSet.add(ev);
      }
      return {
        directAnswer: distinctSpecific.map((d) => d.answer.directAnswer).join(' '),
        evidenceUsed: Array.from(evidenceSet).slice(0, 10),
        calculationMethod: Array.from(
          new Set(distinctSpecific.map((d) => d.answer.calculationMethod))
        ).join(' '),
        caveatsUnknowns: Array.from(
          new Set(distinctSpecific.map((d) => d.answer.caveatsUnknowns))
        ).join(' '),
        suggestedNextStep: distinctSpecific[0].answer.suggestedNextStep,
      };
    }
  }

  return runSingleIntent(qLower, state, ctx).answer;
}

function runSingleIntent(
  question: string,
  state: WorkspaceState,
  ctx: StructuredAssistantContext
): TaggedAnswer {
  const q = question.toLowerCase();
  const isSample = state.businessProfile.isSampleData;
  const bizName = state.businessProfile.businessName || 'the active workspace';
  const w1 = ctx.weeklyVerification.week1;
  const w2 = ctx.weeklyVerification.week2;
  const missingList = ctx.completeness.missingReports;
  const totalMissingCount = ctx.completeness.missingCount;
  const missingSummaryText =
    missingList.length > 0
      ? missingList
          .slice(0, 5)
          .map((m) => `${m.report_id}: ${m.store_id} on ${formatDateDisplay(m.business_date)}`)
          .join('; ') + (totalMissingCount > 5 ? ` (+${totalMissingCount - 5} more)` : '')
      : '';
  const missingCaveat =
    totalMissingCount > 0
      ? `${totalMissingCount} daily report(s) are missing (${missingSummaryText}). Missing reports mean UNKNOWN sales, never zero.`
      : ctx.completeness.expectedReports === 0
        ? 'No store-date daily report schedule is configured for this date range yet.'
        : 'All expected daily reports in the period are accounted for.';

  const storeNameById = (id: string) =>
    state.stores.find((s) => s.store_id === id)?.store_name ?? id;
  const productNameById = (id: string) =>
    state.products.find((p) => p.product_id === id)?.product_name ?? id;

  const includedRows = state.validatedSales.filter((v) => v.included_in_totals);

  if (hasUnsupportedMetricKeyword(q)) {
    return {
      intent: 'unsupported_metric',
      answer: {
        directAnswer: `Cannot answer from L0 records: the dataset contains sales transactions (gross, discount, net, quantity, unit price) and daily report submission logs only—it has NO cost/COGS, profit margin, operating expense, footfall, weather, or inventory/waste data. No unsupported figures can be calculated.`,
        evidenceUsed: [
          `Available schema fields: transaction_id, sale_date, store_id, customer_id, channel, product_id, quantity, unit_price_inr, gross_amount_inr, discount_inr, net_amount_inr, order_type`,
          `Recorded revenue baseline (not profit): ${formatInr(ctx.overallTotals.netInr)} net sales across ${ctx.overallTotals.unitsSold} units`,
        ],
        calculationMethod:
          'Checked available L0 fields against question requirements and halted without fabricating cost, margin, footfall, or inventory numbers.',
        caveatsUnknowns: `Unsupported metric requested. Additionally, ${missingCaveat}`,
        suggestedNextStep:
          'Supply verified cost/inventory/footfall tables in future levels (L2/L5) before requesting margin or operational efficiency metrics.',
      },
    };
  }

  // Exact Transaction ID lookup
  const matchedTxnId = findMentionedId(
    q,
    state.validatedSales.map((v) => v.transaction_id),
    4
  );
  if (matchedTxnId) {
    const lines = state.validatedSales.filter(
      (v) => v.transaction_id.toLowerCase() === matchedTxnId.toLowerCase()
    );
    const includedLines = lines.filter((l) => l.included_in_totals);
    const netSum = round2(includedLines.reduce((acc, l) => acc + l.net_amount_inr, 0));
    const unitSum = includedLines.reduce((acc, l) => acc + l.quantity, 0);
    const issueCodes = Array.from(new Set(lines.flatMap((l) => l.issues.map((i) => i.code))));
    const first = lines[0];
    return {
      intent: `txn_${matchedTxnId}`,
      answer: {
        directAnswer: `Transaction ${matchedTxnId} (${formatDateDisplay(first.sale_date)}, ${storeNameById(first.store_id)}, ${first.channel}) has ${lines.length} line(s): ${includedLines.length} included totaling ${unitSum} unit(s) and ${formatInr(netSum)} net, and ${lines.length - includedLines.length} excluded/pending line(s).${issueCodes.length > 0 ? ` Validation flags: ${issueCodes.join(', ')}.` : ' No validation issues flagged.'}`,
        evidenceUsed: lines.map(
          (l) =>
            `${l.raw_record_id}: ${productNameById(l.product_id)} × ${l.quantity} @ ${formatInr(l.unit_price_inr)} − disc ${formatInr(l.discount_inr)} = ${formatInr(l.net_amount_inr)} [${l.validation_status}, ${l.included_in_totals ? 'included' : 'excluded'}] (${l.source_file} row ${l.row_number})`
        ),
        calculationMethod:
          'Looked up all validated rows matching transaction_id (both included and excluded) and summed net_amount_inr across included lines only.',
        caveatsUnknowns:
          lines.length > includedLines.length
            ? `${lines.length - includedLines.length} line(s) are currently excluded from totals due to duplicate-candidate status, validation errors, or manual exclusion.`
            : 'All lines for this transaction are included in workspace totals.',
        suggestedNextStep:
          issueCodes.length > 0
            ? 'Inspect this transaction in Data Quality or the Data Workspace details drawer to review or resolve flagged issues.'
            : 'Open Data Workspace to inspect raw immutable source fields if needed.',
      },
    };
  }

  // Exact Report ID lookup
  const matchedReportId = findMentionedId(
    q,
    state.dailyReports.map((r) => r.report_id),
    4
  );
  if (matchedReportId) {
    const rep = state.dailyReports.find(
      (r) => r.report_id.toLowerCase() === matchedReportId.toLowerCase()
    )!;
    return {
      intent: `report_${matchedReportId}`,
      answer: {
        directAnswer: `Daily report ${rep.report_id} (${storeNameById(rep.store_id)}, ${formatDateDisplay(rep.business_date)}) has report_status "${rep.report_status}" and sales_status "${rep.sales_status}".${rep.notes ? ` Notes: ${rep.notes}` : ''}`,
        evidenceUsed: [
          `${rep.report_id} | Store: ${rep.store_id} | Date: ${rep.business_date}`,
          `Status: ${rep.report_status} / ${rep.sales_status}`,
          `Source: ${rep.source_file || 'Daily_Report_Log'}${rep.submission_deadline ? ` | Deadline: ${rep.submission_deadline}` : ''}`,
        ],
        calculationMethod: 'Direct lookup in Daily_Report_Log by report_id.',
        caveatsUnknowns:
          rep.report_status === 'Missing' || rep.sales_status === 'Unknown'
            ? 'Under L0 governance rule ASM_03, a missing report represents UNKNOWN sales and is never converted to ₹0.'
            : 'Report status is recorded and counted in completeness totals.',
        suggestedNextStep:
          rep.report_status === 'Missing'
            ? 'Recover the missing store report or log evidence-backed confirmation in Data Quality.'
            : 'Inspect completeness across all dates in Data Quality or Task 01.',
      },
    };
  }

  // Exact Customer ID lookup
  const matchedCustomerId = findMentionedId(
    q,
    state.validatedSales.map((v) => v.customer_id).filter(Boolean),
    4
  );
  if (matchedCustomerId) {
    const lines = includedRows.filter(
      (v) => v.customer_id.toLowerCase() === matchedCustomerId.toLowerCase()
    );
    const txns = Array.from(new Set(lines.map((l) => l.transaction_id)));
    const netSum = round2(lines.reduce((acc, l) => acc + l.net_amount_inr, 0));
    const unitSum = lines.reduce((acc, l) => acc + l.quantity, 0);
    return {
      intent: `cust_${matchedCustomerId}`,
      answer: {
        directAnswer:
          lines.length > 0
            ? `Customer ${matchedCustomerId} appears in ${txns.length} included transaction(s) (${lines.length} line(s)) totaling ${unitSum} unit(s) and ${formatInr(netSum)} net sales.`
            : `Customer ${matchedCustomerId} exists in the dataset but has 0 included validated lines (all matching rows are excluded or pending error review).`,
        evidenceUsed: lines
          .slice(0, 8)
          .map(
            (l) =>
              `${l.transaction_id} (${formatDateDisplay(l.sale_date)}, ${storeNameById(l.store_id)}): ${productNameById(l.product_id)} × ${l.quantity} = ${formatInr(l.net_amount_inr)}`
          ),
        calculationMethod:
          'Filtered included validated sales lines by exact customer_id and summed quantity and net_amount_inr.',
        caveatsUnknowns: missingCaveat,
        suggestedNextStep: 'Search this customer ID in Data Workspace for full line-level details.',
      },
    };
  }

  if (
    q.includes('what if') ||
    q.includes('hypothetical') ||
    q.includes('scenario') ||
    q.includes('simulate') ||
    q.includes('without event') ||
    q.includes('exclude event')
  ) {
    const hasEvent = ctx.overallTotals.eventSales.netInr > 0 || isSample;
    return {
      intent: 'scenario',
      answer: {
        directAnswer: `Verified baseline net sales for ${bizName} remain ${formatInr(ctx.overallTotals.netInr)}${hasEvent ? ` (Routine ${formatInr(ctx.overallTotals.routineSales.netInr)} + COLLEGE_EVENT ${formatInr(ctx.overallTotals.eventSales.netInr)})` : ''}. Hypothetical changes—such as isolating event orders or testing recovered missing-report revenue—must be evaluated strictly inside the Task 06 Isolated Scenario Sandbox without modifying verified L0 records or treating missing reports as ₹0.`,
        evidenceUsed: [
          `Baseline Net: ${formatInr(ctx.overallTotals.netInr)} (${ctx.overallTotals.unitsSold} units)`,
          `Routine Only Net: ${formatInr(ctx.overallTotals.routineSales.netInr)} (${ctx.overallTotals.routineSales.unitsSold} units)`,
          ...(hasEvent
            ? [`COLLEGE_EVENT Net: ${formatInr(ctx.overallTotals.eventSales.netInr)} (${ctx.overallTotals.eventSales.unitsSold} units)`]
            : []),
          ...missingList.slice(0, 5).map((m) => `${m.report_id} (${m.store_id} ${m.business_date}: Unknown)`),
        ],
        calculationMethod:
          'Preserved verified baseline totals under L0 rules (ASM_03 missing = unknown, ASM_04 event separation) and separated routine vs event figures for isolated scenario comparison.',
        caveatsUnknowns: `${missingCaveat} Any hypothetical recovery value is an unverified assumption until an actual store report is imported.`,
        suggestedNextStep:
          'Use the Task 06 Scenario Sandbox controls to toggle event orders or test hypothetical missing-report recovery, then click Restore Baseline.',
      },
    };
  }

  if (
    q.includes('whole-wheat') ||
    q.includes('whole wheat') ||
    (isSample && q.includes('less') && !q.includes('store') && !q.includes('which'))
  ) {
    const ww1 = w1.salesByProduct.find((p) => p.label.toLowerCase().includes('whole'));
    const ww2 = w2.salesByProduct.find((p) => p.label.toLowerCase().includes('whole'));
    const wb1 = w1.salesByProduct.find((p) => p.label.toLowerCase().includes('white'));
    const wb2 = w2.salesByProduct.find((p) => p.label.toLowerCase().includes('white'));

    if (!isSample && !ww1 && !ww2) {
      return {
        intent: 'product_whole_wheat',
        answer: {
          directAnswer: `No Whole-Wheat product appears in ${bizName}'s active product master (${state.products.map((p) => p.product_name).join(', ') || 'none loaded'}).`,
          evidenceUsed: ctx.overallTotals.salesByProduct.map(
            (p) => `${p.id} (${p.label}): ${p.unitsSold} units, ${formatInr(p.netInr)} net`
          ),
          calculationMethod: 'Checked active product master and aggregated weekly product totals.',
          caveatsUnknowns: missingCaveat,
          suggestedNextStep: 'Ask about one of the products listed in your uploaded dataset.',
        },
      };
    }

    const wwLabel = ww1?.label ?? ww2?.label ?? 'Whole-Wheat Bread';
    const wwId = ww1?.id ?? ww2?.id ?? 'PRD_02';
    const wbId = wb1?.id ?? wb2?.id ?? 'PRD_01';
    const missingClause =
      totalMissingCount > 0
        ? `However, Week 2 is NOT verified complete because ${missingList[0] ? `${storeNameById(missingList[0].store_id)}'s ${formatDateDisplay(missingList[0].business_date)} report` : `${totalMissingCount} report(s)`} is missing${isSample ? '—and Whole-Wheat Bread is primarily bought at FreshLoaf Family' : ''}, so you cannot conclude demand truly fell until missing records are recovered.`
        : 'All expected daily reports in the period are present.';

    return {
      intent: 'product_whole_wheat',
      answer: {
        directAnswer: `Recorded ${wwLabel} sales were ${ww1?.unitsSold ?? 0} units (${formatInr(ww1?.netInr ?? 0)}) in Week 1 vs ${ww2?.unitsSold ?? 0} units (${formatInr(ww2?.netInr ?? 0)}) in Week 2. ${missingClause}`,
        evidenceUsed: [
          `Week 1 (${w1.range}): ${wwId} = ${ww1?.unitsSold ?? 0} units${wb1 ? `, ${wbId} = ${wb1.unitsSold} units` : ''}`,
          `Week 2 (${w2.range}): ${wwId} = ${ww2?.unitsSold ?? 0} units${wb2 ? `, ${wbId} = ${wb2.unitsSold} units` : ''}`,
          ...missingList.slice(0, 5).map((m) => `${m.report_id} (${m.store_id} ${m.business_date}: Missing/Unknown)`),
          ...ctx.keyReviewFindings.eventOrders.map(
            (e) => `${e.transaction_id} (COLLEGE_EVENT ${e.quantity} units of ${e.product_id})`
          ),
        ],
        calculationMethod: `Summed quantity and net_amount_inr across included validated rows grouped by product_id and weekly boundary (Week 1: ${w1.range}; Week 2: ${w2.range}), excluding pending/confirmed duplicates.`,
        caveatsUnknowns: `${missingCaveat}${ctx.overallTotals.eventSales.unitsSold > 0 ? ` Also note that recorded totals include ${ctx.overallTotals.eventSales.unitsSold} unit(s) from COLLEGE_EVENT orders, which shifts product mix percentages if not segmented separately.` : ''}`,
        suggestedNextStep:
          totalMissingCount > 0
            ? 'Recover and import missing daily reports before comparing Week 1 vs Week 2 product demand.'
            : 'Compare routine-only product totals across both weeks in Task 05.',
      },
    };
  }

  if (q.includes('similar') || q.includes('duplicate')) {
    const sims = ctx.keyReviewFindings.similarDistinctBaskets;
    const dups = ctx.keyReviewFindings.duplicateCandidates;
    return {
      intent: 'duplicates',
      answer: {
        directAnswer: `No—two similar-looking purchases with distinct transaction IDs and customer IDs are NOT duplicates and remain separate sales. Separately, ${dups.length} exact duplicate candidate(s) from a repeated file upload were flagged for review.`,
        evidenceUsed:
          sims.length + dups.length > 0
            ? [
                ...sims.map((s) => `${s.title}: ${s.evidence}`),
                ...dups.map((d) => `${d.title}: ${d.evidence}`),
              ]
            : ['No duplicate candidates or identical-basket pairs detected in the current dataset.'],
        calculationMethod:
          'Compared full transaction identity (transaction_id, customer_id, sale_date, store_id, product_id, quantity, unit_price_inr, net_amount_inr). Matching baskets with different transaction_id/customer_id stay separate; identical identity + financial fields across uploads are flagged as duplicate candidates.',
        caveatsUnknowns:
          dups.some((d) => d.status === 'PENDING')
            ? 'At least one exact duplicate candidate is still Pending human decision and is conservatively excluded from totals until confirmed.'
            : 'All flagged duplicate candidates have a recorded human review status (or none exist).',
        suggestedNextStep:
          dups.length > 0
            ? 'Review any Pending duplicate candidates in the Data Quality queue and document your decision reason.'
            : 'Continue inspecting remaining validation checks in Task 04.',
      },
    };
  }

  if (
    q.includes('9 dec') ||
    q.includes('9 december') ||
    q.includes('incomplete') ||
    q.includes('missing') ||
    q.includes('zero sales') ||
    q.includes('zero-sales') ||
    q.includes('no sales') ||
    q.includes('closed') ||
    q.includes('daily report') ||
    (isSample && q.includes('family') && (q.includes('report') || q.includes('why') || q.includes('power') || q.includes('outage')))
  ) {
    if (isSample && (q.includes('9 dec') || q.includes('9 december') || q.includes('family') || q.includes('power') || q.includes('outage'))) {
      const dec9 = state.dailyReports.find(
        (r) => r.business_date === '2026-12-09' && r.store_id === 'STR_02'
      );
      return {
        intent: 'missing_reports',
        answer: {
          directAnswer: dec9
            ? `FreshLoaf Family's 9 December 2026 report (${dec9.report_id}) has status "${dec9.report_status}" and sales_status "${dec9.sales_status}". Recorded reason: ${dec9.notes || 'No submission recorded.'}`
            : 'No daily report row was found for FreshLoaf Family (STR_02) on 2026-12-09, so its sales are treated as UNKNOWN.',
          evidenceUsed: dec9
            ? [`${dec9.report_id}`, `Source: ${dec9.source_file}`, `Deadline: ${dec9.submission_deadline}`]
            : ['STR_02 / 2026-12-09 missing from Daily_Report_Log'],
          calculationMethod:
            'Checked Daily_Report_Log completeness matrix for STR_02 on 2026-12-09. Under L0 rule ASM_03, a missing report is strictly UNKNOWN and never converted to ₹0.',
          caveatsUnknowns:
            'Because 9 Dec 2026 is missing for STR_02, Week 2 totals and FreshLoaf Family comparisons are observed-only, not verified complete.',
          suggestedNextStep:
            'Contact the FreshLoaf Family store manager to recover the 9 Dec register export or confirm whether zero sales occurred.',
        },
      };
    }

    return {
      intent: 'missing_reports',
      answer: {
        directAnswer:
          totalMissingCount > 0
            ? `${totalMissingCount} of ${ctx.completeness.expectedReports} expected daily report(s) are missing for ${bizName} (${ctx.business.period}), and ${ctx.completeness.confirmedZeroCount} are confirmed zero-sales days. Missing reports represent UNKNOWN sales, never ₹0.`
            : ctx.completeness.expectedReports === 0
              ? `No expected daily reports could be derived yet for ${bizName} (ensure stores and a valid reporting date range are set).`
              : `All ${ctx.completeness.expectedReports} expected daily report(s) for ${bizName} are accounted for (${ctx.completeness.receivedCount} Received, ${ctx.completeness.lateCount} Late, ${ctx.completeness.confirmedZeroCount} Confirmed Zero).`,
        evidenceUsed: [
          `Expected: ${ctx.completeness.expectedReports} | Received: ${ctx.completeness.receivedCount} | Late: ${ctx.completeness.lateCount} | Confirmed Zero: ${ctx.completeness.confirmedZeroCount} | Missing: ${totalMissingCount}`,
          ...missingList.slice(0, 6).map(
            (m) => `${m.report_id} (${m.store_id} ${m.business_date}): ${m.notes || 'Missing / Unknown'}`
          ),
          ...ctx.completeness.confirmedZeroReports.slice(0, 4).map(
            (z) => `${z.report_id} (${z.store_id} ${z.business_date}): Confirmed zero sales${z.notes ? ` — ${z.notes}` : ''}`
          ),
        ],
        calculationMethod:
          'Compared Daily_Report_Log entries against every expected store-date pair in the active reporting period. Missing reports are classified strictly as UNKNOWN, distinct from confirmed zero-sales submissions.',
        caveatsUnknowns: missingCaveat,
        suggestedNextStep:
          totalMissingCount > 0
            ? 'Log or import missing daily reports in Data Quality or Task 01 (or mark confirmed zero-sales only with evidence).'
            : 'Proceed to Task 05 to independently verify final weekly totals.',
      },
    };
  }

  // Specific calendar date lookup (e.g. "What happened on 2026-12-06?" or "sales on 5 dec")
  const mentionedDate = extractIsoDateFromQuery(q, state);
  if (mentionedDate && !q.includes('week 1') && !q.includes('week 2')) {
    const dayLines = includedRows.filter((v) => v.sale_date === mentionedDate);
    const dayReports = state.dailyReports.filter((r) => r.business_date === mentionedDate);
    const dayNet = round2(dayLines.reduce((acc, l) => acc + l.net_amount_inr, 0));
    const dayGross = round2(dayLines.reduce((acc, l) => acc + l.gross_amount_inr, 0));
    const dayUnits = dayLines.reduce((acc, l) => acc + l.quantity, 0);
    const dayTxns = new Set(dayLines.map((l) => l.transaction_id)).size;
    const missingOnDay = dayReports.filter(
      (r) => r.report_status === 'Missing' || r.sales_status === 'Unknown'
    );
    const zeroOnDay = dayReports.filter((r) => r.sales_status === 'Confirmed zero sales');
    return {
      intent: `date_${mentionedDate}`,
      answer: {
        directAnswer: `On ${formatDateDisplay(mentionedDate)}, ${bizName} recorded ${formatInr(dayNet)} net sales (${formatInr(dayGross)} gross) across ${dayUnits} unit(s) and ${dayTxns} transaction(s).${missingOnDay.length > 0 ? ` ${missingOnDay.length} store report(s) are missing/unknown on this date.` : ''}${zeroOnDay.length > 0 ? ` ${zeroOnDay.length} store report(s) are confirmed zero-sales.` : ''}`,
        evidenceUsed: [
          ...dayReports.map(
            (r) =>
              `${r.report_id} (${storeNameById(r.store_id)}): ${r.report_status} / ${r.sales_status}${r.notes ? ` — ${r.notes}` : ''}`
          ),
          ...dayLines
            .slice(0, 6)
            .map(
              (l) =>
                `${l.transaction_id} (${l.store_id}): ${productNameById(l.product_id)} × ${l.quantity} = ${formatInr(l.net_amount_inr)}`
            ),
          ...(dayReports.length === 0 && dayLines.length === 0
            ? [`No transactions or daily reports found for ${mentionedDate}.`]
            : []),
        ],
        calculationMethod: `Filtered included validated lines and Daily_Report_Log entries where date == "${mentionedDate}".`,
        caveatsUnknowns:
          missingOnDay.length > 0
            ? `Sales for ${missingOnDay.map((m) => storeNameById(m.store_id)).join(', ')} on ${formatDateDisplay(mentionedDate)} are UNKNOWN (missing report), not zero.`
            : 'All logged daily reports on this date are accounted for.',
        suggestedNextStep:
          'Filter Overview or Data Workspace to this exact date to inspect every transaction line.',
      },
    };
  }

  // Week-over-week comparison / growth / trend
  if (
    q.includes('week over week') ||
    q.includes('week-over-week') ||
    /\bwow\b/.test(q) ||
    q.includes('compare week') ||
    q.includes('vs week') ||
    q.includes('growth') ||
    q.includes('increase') ||
    q.includes('decrease') ||
    q.includes('change') ||
    q.includes('spike') ||
    q.includes('trend')
  ) {
    if (w2.isEmptyWindow) {
      return {
        intent: 'wow_trend',
        answer: {
          directAnswer: `A Week 1 vs Week 2 comparison cannot be calculated because the active reporting period (${ctx.business.period}) spans 7 days or fewer—Week 2 has no dates in scope. Week 1 observed ${formatInr(w1.netInr)} net sales (${w1.unitsSold} units).`,
          evidenceUsed: [`Week 1 (${w1.range}): ${formatInr(w1.netInr)} net, ${w1.unitsSold} units`],
          calculationMethod: 'Checked disjoint Week 1 and Week 2 boundaries derived from the reporting period.',
          caveatsUnknowns: 'Upload at least 8 days of records to compare two weekly windows.',
          suggestedNextStep: 'Inspect day-by-day totals in Sales Analytics.',
        },
      };
    }
    const diffNet = round2(w2.netInr - w1.netInr);
    const pct = w1.netInr > 0 ? `${diffNet >= 0 ? '+' : ''}${((diffNet / w1.netInr) * 100).toFixed(1)}%` : 'N/A';
    const diffUnits = w2.unitsSold - w1.unitsSold;
    return {
      intent: 'wow_trend',
      answer: {
        directAnswer: `Recorded net sales moved from ${formatInr(w1.netInr)} in Week 1 to ${formatInr(w2.netInr)} in Week 2 (${diffNet >= 0 ? '+' : ''}${formatInr(diffNet)}, ${pct}; ${diffUnits >= 0 ? '+' : ''}${diffUnits} units).${ctx.overallTotals.eventSales.netInr > 0 ? ` Note that ${formatInr(ctx.overallTotals.eventSales.netInr)} came from non-routine COLLEGE_EVENT orders.` : ''}${totalMissingCount > 0 ? ` Because ${totalMissingCount} report(s) are missing, this change reflects observed records only.` : ''}`,
        evidenceUsed: [
          `Week 1 (${w1.range}): ${formatInr(w1.netInr)} net, ${w1.unitsSold} units (${w1.statusLabel})`,
          `Week 2 (${w2.range}): ${formatInr(w2.netInr)} net, ${w2.unitsSold} units (${w2.statusLabel})`,
          `Delta: ${diffNet >= 0 ? '+' : ''}${formatInr(diffNet)} (${pct})`,
        ],
        calculationMethod:
          'Computed (Week 2 Net − Week 1 Net) and percentage change over Week 1 Net from included validated lines.',
        caveatsUnknowns: `${w1.caveat} ${w2.caveat}`,
        suggestedNextStep: 'Review routine-only weekly comparison and reconcile in Task 05.',
      },
    };
  }

  // Discounts, AOV, pricing, gross
  if (
    q.includes('discount') ||
    q.includes('promo') ||
    q.includes('offer') ||
    q.includes('average order') ||
    /\baov\b/.test(q) ||
    q.includes('average transaction') ||
    q.includes('average sale') ||
    q.includes('basket size') ||
    q.includes('unit price') ||
    q.includes('pricing') ||
    q.includes('price')
  ) {
    const gross = ctx.overallTotals.grossInr;
    const disc = ctx.overallTotals.discountsInr;
    const net = ctx.overallTotals.netInr;
    const txns = ctx.overallTotals.transactionCount;
    const units = ctx.overallTotals.unitsSold;
    const discPct = gross > 0 ? ((disc / gross) * 100).toFixed(1) : '0.0';
    const aov = txns > 0 ? round2(net / txns) : 0;
    const avgUnitsPerTxn = txns > 0 ? (units / txns).toFixed(1) : '0.0';
    const avgNetPerUnit = units > 0 ? round2(net / units) : 0;
    const discountedLines = includedRows.filter((v) => v.discount_inr > 0);
    return {
      intent: 'discounts_pricing',
      answer: {
        directAnswer: `Across ${txns} included transaction(s), gross sales were ${formatInr(gross)}, total discounts were ${formatInr(disc)} (${discPct}% of gross across ${discountedLines.length} discounted line(s)), and net sales were ${formatInr(net)}. Average net order value (AOV) is ${formatInr(aov)} (${avgUnitsPerTxn} units/transaction; average net realization ${formatInr(avgNetPerUnit)}/unit).`,
        evidenceUsed: [
          `Gross: ${formatInr(gross)} | Discounts: ${formatInr(disc)} (${discPct}%) | Net: ${formatInr(net)}`,
          `Transactions: ${txns} | AOV: ${formatInr(aov)} | Avg Units/Txn: ${avgUnitsPerTxn}`,
          ...state.products.map(
            (p) => `${p.product_id} (${p.product_name}): list price ${formatInr(p.list_price_inr)}`
          ),
        ],
        calculationMethod:
          'Discount Rate = (Total Discounts / Gross Sales) × 100; AOV = Net Sales / Distinct Included Transaction IDs; Avg Units/Txn = Total Units / Distinct Transactions.',
        caveatsUnknowns: `${missingCaveat}${ctx.overallTotals.eventSales.netInr > 0 ? ` COLLEGE_EVENT bulk orders (${ctx.overallTotals.eventSales.unitsSold} units, ${formatInr(ctx.overallTotals.eventSales.discountsInr)} discount) pull AOV and discount totals upward.` : ''}`,
        suggestedNextStep:
          'Filter out COLLEGE_EVENT orders in Sales Analytics to inspect routine retail pricing and AOV.',
      },
    };
  }

  // Best / worst / peak / slowest day or daily breakdown
  if (
    q.includes('best day') ||
    q.includes('busiest') ||
    q.includes('highest day') ||
    q.includes('top day') ||
    q.includes('peak day') ||
    q.includes('lowest day') ||
    q.includes('slowest') ||
    q.includes('worst day') ||
    q.includes('daily sales') ||
    q.includes('daily breakdown') ||
    q.includes('by day') ||
    q.includes('day by day')
  ) {
    const overallFull = computeSummaryMetrics(
      state.validatedSales,
      state.dailyReports,
      state.stores,
      state.products,
      {
        startDate: state.businessProfile.reportingPeriodStart,
        endDate: state.businessProfile.reportingPeriodEnd,
        storeId: 'ALL',
        productId: 'ALL',
        channel: 'ALL',
        orderType: 'ALL',
      }
    );
    const activeDays = overallFull.dailyTrend.filter((d) => d.netInr > 0 || d.unitsSold > 0);
    if (activeDays.length === 0) {
      return {
        intent: 'daily_ranking',
        answer: {
          directAnswer: `No daily sales totals are recorded in ${ctx.business.period} for ${bizName}.`,
          evidenceUsed: [`Period: ${ctx.business.period}`],
          calculationMethod: 'Evaluated dailyTrend across included validated records.',
          caveatsUnknowns: missingCaveat,
          suggestedNextStep: 'Import sales records to inspect daily performance.',
        },
      };
    }
    const sortedDays = [...activeDays].sort((a, b) => b.netInr - a.netInr);
    const best = sortedDays[0];
    const lowest = sortedDays[sortedDays.length - 1];
    return {
      intent: 'daily_ranking',
      answer: {
        directAnswer: `Highest recorded sales day was ${formatDateDisplay(best.date)} at ${formatInr(best.netInr)} (${best.unitsSold} units${best.eventNetInr > 0 ? `, including ${formatInr(best.eventNetInr)} COLLEGE_EVENT` : ''}). Lowest positive sales day was ${formatDateDisplay(lowest.date)} at ${formatInr(lowest.netInr)} (${lowest.unitsSold} units${lowest.hasMissingReport ? ', incomplete—missing report' : ''}).`,
        evidenceUsed: sortedDays
          .slice(0, 5)
          .map(
            (d) =>
              `${formatDateDisplay(d.date)}: ${formatInr(d.netInr)} (${d.unitsSold} units)${d.hasMissingReport ? ' [missing report]' : ''}${d.hasConfirmedZero ? ' [confirmed zero store]' : ''}`
          ),
        calculationMethod:
          'Ranked dates with positive recorded sales descending by net_amount_inr across included validated lines.',
        caveatsUnknowns: `${missingCaveat} Dates with missing reports reflect observed stores only and may not represent true lowest demand.`,
        suggestedNextStep: 'Inspect the full daily trend chart on Overview or Sales Analytics.',
      },
    };
  }

  // Store comparison or single store lookup
  const mentionedStores = findMentionedStores(q, state);
  const isStoreCompareQuery =
    q.includes('which store') ||
    q.includes('better') ||
    q.includes('store performed') ||
    q.includes('by store') ||
    q.includes('top store') ||
    q.includes('best store') ||
    q.includes('worst store') ||
    q.includes('lowest store') ||
    q.includes('store sold less') ||
    q.includes('compare store') ||
    q.includes('all stores');

  if (isStoreCompareQuery || mentionedStores.length === 1) {
    if (mentionedStores.length === 1 && !isStoreCompareQuery) {
      const store = mentionedStores[0];
      const row = ctx.overallTotals.salesByStore.find((s) => s.id === store.store_id);
      const sW1 = w1.salesByStore.find((s) => s.id === store.store_id);
      const sW2 = w2.salesByStore.find((s) => s.id === store.store_id);
      const storeMissing = missingList.filter((m) => m.store_id === store.store_id);
      const storeLines = includedRows.filter((v) => v.store_id === store.store_id);
      const storeEventNet = round2(
        storeLines
          .filter((v) => v.order_type === 'COLLEGE_EVENT')
          .reduce((acc, v) => acc + v.net_amount_inr, 0)
      );
      return {
        intent: `store_${store.store_id}`,
        answer: {
          directAnswer: `${store.store_name} (${store.store_id}) recorded ${formatInr(row?.netInr ?? 0)} net sales (${row?.unitsSold ?? 0} units across ${row?.transactionCount ?? 0} transactions). Week 1: ${formatInr(sW1?.netInr ?? 0)}${w2.isEmptyWindow ? '' : `; Week 2: ${formatInr(sW2?.netInr ?? 0)}`}.${storeEventNet > 0 ? ` Includes ${formatInr(storeEventNet)} in COLLEGE_EVENT orders.` : ''}${storeMissing.length > 0 ? ` ${storeMissing.length} daily report(s) are missing for this store.` : ''}`,
          evidenceUsed: [
            `${store.store_id} (${store.store_name}): Gross ${formatInr(row?.grossInr ?? 0)}, Disc ${formatInr(row?.discountsInr ?? 0)}, Net ${formatInr(row?.netInr ?? 0)}`,
            `Week 1: ${formatInr(sW1?.netInr ?? 0)} (${sW1?.unitsSold ?? 0} units)${w2.isEmptyWindow ? '' : ` | Week 2: ${formatInr(sW2?.netInr ?? 0)} (${sW2?.unitsSold ?? 0} units)`}`,
            ...storeMissing.map((m) => `${m.report_id} (${m.business_date}): Missing / Unknown`),
          ],
          calculationMethod: `Filtered included validated lines where store_id == "${store.store_id}" across the reporting period and weekly windows.`,
          caveatsUnknowns:
            storeMissing.length > 0
              ? `${store.store_name} has ${storeMissing.length} missing report(s) (${storeMissing.map((m) => formatDateDisplay(m.business_date)).join(', ')}); totals are observed-only.`
              : `All expected daily reports for ${store.store_name} are accounted for.`,
          suggestedNextStep: 'Select this store in the Overview or Sales Analytics dropdown to inspect its daily trend.',
        },
      };
    }

    const sorted = [...ctx.overallTotals.salesByStore].sort((a, b) => b.netInr - a.netInr);
    if (sorted.length === 0) {
      return {
        intent: 'stores_compare',
        answer: {
          directAnswer: `No store sales are currently recorded for ${bizName}.`,
          evidenceUsed: [`Period: ${ctx.business.period}`, '0 stores in active workspace'],
          calculationMethod: 'Checked included validated lines grouped by store_id.',
          caveatsUnknowns: missingCaveat,
          suggestedNextStep: 'Import a CSV or Excel dataset in Data Workspace or Task 01.',
        },
      };
    }
    const top = sorted[0];
    const second = sorted[1];
    const eventStoreIds = Array.from(
      new Set(ctx.keyReviewFindings.eventOrders.map((e) => storeNameById(e.store_id)))
    );
    const missingStores = Array.from(
      new Set(missingList.map((m) => `${storeNameById(m.store_id)} (${formatDateDisplay(m.business_date)})`))
    );
    const qualifiers: string[] = [];
    if (ctx.overallTotals.eventSales.netInr > 0) {
      qualifiers.push(
        `${eventStoreIds.join(', ') || 'event store(s)'} includes ${formatInr(ctx.overallTotals.eventSales.netInr)} in non-routine COLLEGE_EVENT orders`
      );
    }
    if (totalMissingCount > 0) {
      qualifiers.push(
        `${totalMissingCount} daily report(s) are missing (${missingStores.slice(0, 3).join(', ')}${missingStores.length > 3 ? '…' : ''})`
      );
    }
    const comparisonText = second
      ? `${top.label} leads with ${formatInr(top.netInr)} net sales (${top.unitsSold} units), compared to ${second.label} at ${formatInr(second.netInr)} (${second.unitsSold} units)${sorted.length > 2 ? ` across ${sorted.length} total stores` : ''}.`
      : `${top.label} is the only active store and recorded ${formatInr(top.netInr)} net sales (${top.unitsSold} units).`;

    return {
      intent: 'stores_compare',
      answer: {
        directAnswer: `Based on currently recorded valid transactions, ${comparisonText}${qualifiers.length > 0 ? ` Note: ${qualifiers.join(', and ')}.` : ''}`,
        evidenceUsed: sorted.map(
          (s) => `${s.id} (${s.label}): ${formatInr(s.netInr)} net across ${s.transactionCount} transactions (${s.unitsSold} units)`
        ),
        calculationMethod:
          'Grouped included validated lines by store_id over the full reporting period and summed net_amount_inr and quantity.',
        caveatsUnknowns: `${missingCaveat} Routine-only net sales are ${formatInr(ctx.overallTotals.routineSales.netInr)}.${ctx.overallTotals.eventSales.netInr > 0 ? ` COLLEGE_EVENT orders account for ${formatInr(ctx.overallTotals.eventSales.netInr)}.` : ''}`,
        suggestedNextStep:
          totalMissingCount > 0
            ? 'Compare stores using routine-only sales once missing daily reports are imported.'
            : 'Inspect routine-only and channel breakdowns in Sales Analytics.',
      },
    };
  }

  // Specific product lookup or product ranking
  const mentionedProducts = findMentionedProducts(q, state);
  const isProductCompareQuery =
    q.includes('product') ||
    q.includes('sku') ||
    q.includes('item') ||
    q.includes('best selling') ||
    q.includes('best-selling') ||
    q.includes('top selling') ||
    q.includes('most popular');

  if (isProductCompareQuery || mentionedProducts.length === 1) {
    if (mentionedProducts.length === 1 && !q.includes('which product') && !q.includes('all product') && !q.includes('best selling') && !q.includes('top selling')) {
      const prod = mentionedProducts[0];
      const row = ctx.overallTotals.salesByProduct.find((p) => p.id === prod.product_id);
      const pW1 = w1.salesByProduct.find((p) => p.id === prod.product_id);
      const pW2 = w2.salesByProduct.find((p) => p.id === prod.product_id);
      return {
        intent: `product_${prod.product_id}`,
        answer: {
          directAnswer: `${prod.product_name} (${prod.product_id}) recorded ${formatInr(row?.netInr ?? 0)} net sales (${row?.unitsSold ?? 0} units, ${formatInr(row?.discountsInr ?? 0)} discounts) across ${row?.transactionCount ?? 0} transaction(s). Week 1: ${pW1?.unitsSold ?? 0} units (${formatInr(pW1?.netInr ?? 0)})${w2.isEmptyWindow ? '' : `; Week 2: ${pW2?.unitsSold ?? 0} units (${formatInr(pW2?.netInr ?? 0)})`}.`,
          evidenceUsed: [
            `${prod.product_id} (${prod.product_name}): list price ${formatInr(prod.list_price_inr)} | Gross ${formatInr(row?.grossInr ?? 0)} | Net ${formatInr(row?.netInr ?? 0)}`,
            `Week 1: ${pW1?.unitsSold ?? 0} units${w2.isEmptyWindow ? '' : ` | Week 2: ${pW2?.unitsSold ?? 0} units`}`,
          ],
          calculationMethod: `Filtered included validated lines where product_id == "${prod.product_id}" across the reporting period and weekly windows.`,
          caveatsUnknowns: missingCaveat,
          suggestedNextStep: 'Filter Sales Analytics by this product to view store and channel splits.',
        },
      };
    }

    const sorted = [...ctx.overallTotals.salesByProduct].sort((a, b) => b.netInr - a.netInr);
    if (sorted.length === 0) {
      return {
        intent: 'products_compare',
        answer: {
          directAnswer: `No product sales are recorded yet for ${bizName}.`,
          evidenceUsed: [`Period: ${ctx.business.period}`],
          calculationMethod: 'Grouped included validated lines by product_id.',
          caveatsUnknowns: missingCaveat,
          suggestedNextStep: 'Import a sales file with product IDs in Task 01.',
        },
      };
    }
    const top = sorted[0];
    return {
      intent: 'products_compare',
      answer: {
        directAnswer: `${top.label} (${top.id}) is the highest-selling product by net sales at ${formatInr(top.netInr)} (${top.unitsSold} units across ${top.transactionCount} transactions), out of ${sorted.length} active product(s).`,
        evidenceUsed: sorted.map(
          (p) => `${p.id} (${p.label}): ${formatInr(p.netInr)} net, ${p.unitsSold} units, ${formatInr(p.discountsInr)} discounts`
        ),
        calculationMethod:
          'Grouped included validated lines by product_id across the reporting period and sorted descending by net_amount_inr.',
        caveatsUnknowns: missingCaveat,
        suggestedNextStep: 'Review product trends by store and channel in Sales Analytics.',
      },
    };
  }

  // Channel lookup (including dynamic channels from custom uploads)
  const mentionedChannel = ctx.overallTotals.salesByChannel.find((c) => {
    const label = c.label.toLowerCase();
    return label.length >= 2 && new RegExp(`(^|[^a-z0-9])${escapeRegExp(label)}($|[^a-z0-9])`).test(q);
  });
  if (
    mentionedChannel ||
    q.includes('channel') ||
    q.includes('online') ||
    q.includes('counter') ||
    q.includes('delivery')
  ) {
    const sorted = [...ctx.overallTotals.salesByChannel].sort((a, b) => b.netInr - a.netInr);
    const totalNet = ctx.overallTotals.netInr;
    if (sorted.length === 0) {
      return {
        intent: 'channels',
        answer: {
          directAnswer: `No channel sales are currently recorded for ${bizName}.`,
          evidenceUsed: [`Period: ${ctx.business.period}`],
          calculationMethod: 'Grouped included validated lines by channel.',
          caveatsUnknowns: missingCaveat,
          suggestedNextStep: 'Import sales records containing a channel column.',
        },
      };
    }
    const summary = sorted
      .map((c) => {
        const pct = totalNet > 0 ? ` (${((c.netInr / totalNet) * 100).toFixed(1)}%)` : '';
        return `${c.label}: ${formatInr(c.netInr)}${pct}`;
      })
      .join(', ');
    return {
      intent: 'channels',
      answer: {
        directAnswer: `Recorded net sales split across ${sorted.length} channel(s) — ${summary}.`,
        evidenceUsed: sorted.map(
          (c) => `${c.label}: ${formatInr(c.netInr)} net, ${c.unitsSold} units, ${c.transactionCount} transactions`
        ),
        calculationMethod:
          'Grouped included validated lines by channel and divided each channel net total by combined net sales.',
        caveatsUnknowns: missingCaveat,
        suggestedNextStep: 'Use the channel dropdown on Overview or Sales Analytics to drill into individual channels.',
      },
    };
  }

  // Weekly / total sales / revenue / units
  if (
    q.includes('week 1') ||
    q.includes('week 2') ||
    q.includes('net sales') ||
    q.includes('total sales') ||
    q.includes('gross sales') ||
    q.includes('total revenue') ||
    q.includes('revenue') ||
    q.includes('how much did we sell') ||
    q.includes('total units') ||
    q.includes('how many units') ||
    q.includes('how many loaves')
  ) {
    const w2Text = w2.isEmptyWindow
      ? 'Week 2 has no dates in the current reporting period (period spans 7 days or fewer).'
      : `Week 2 (${w2.range}) observed ${formatInr(w2.netInr)} net sales (${w2.statusLabel}).`;

    return {
      intent: 'weekly_sales',
      answer: {
        directAnswer: `Week 1 (${w1.range}) recorded ${formatInr(w1.netInr)} net sales (${w1.statusLabel}). ${w2Text} Combined observed net sales are ${formatInr(ctx.overallTotals.netInr)} across ${ctx.overallTotals.unitsSold} units.`,
        evidenceUsed: [
          `Week 1 (${w1.range}): Gross ${formatInr(w1.grossInr)}, Discounts ${formatInr(w1.discountsInr)}, Net ${formatInr(w1.netInr)}, Units ${w1.unitsSold}`,
          ...(w2.isEmptyWindow
            ? ['Week 2: No dates fall inside the current reporting range']
            : [`Week 2 (${w2.range}): Gross ${formatInr(w2.grossInr)}, Discounts ${formatInr(w2.discountsInr)}, Net ${formatInr(w2.netInr)}, Units ${w2.unitsSold}`]),
          `Excluded duplicate candidates/lines: ${ctx.overallTotals.excludedDuplicatesCount} (${formatInr(ctx.overallTotals.excludedDuplicatesValueInr)})`,
        ],
        calculationMethod:
          'Calculated independently per week from included validated lines using Net = Gross − Discount, where Gross = Quantity × Unit Price.',
        caveatsUnknowns: `${w1.caveat} ${w2.caveat}`,
        suggestedNextStep:
          'Resolve any pending items in Data Quality and obtain missing daily reports before closing the L0 weekly ledger.',
      },
    };
  }

  // Data quality / errors / corrections / warnings
  if (
    q.includes('error') ||
    q.includes('quality') ||
    q.includes('invalid') ||
    q.includes('issue') ||
    q.includes('problem') ||
    q.includes('flagged') ||
    q.includes('unresolved') ||
    q.includes('warning') ||
    q.includes('correction') ||
    q.includes('audit')
  ) {
    const openHigh = state.reviewItems.filter(
      (r) => r.severity === 'HIGH' && (r.status === 'PENDING' || r.status === 'NEEDS_INVESTIGATION')
    ).length;
    const openMed = state.reviewItems.filter(
      (r) => r.severity === 'MEDIUM' && (r.status === 'PENDING' || r.status === 'NEEDS_INVESTIGATION')
    ).length;
    return {
      intent: 'data_quality',
      answer: {
        directAnswer: `${bizName} currently has ${ctx.overallTotals.errorCount} row(s) with validation errors, ${ctx.overallTotals.excludedDuplicatesCount} excluded/candidate duplicate row(s), ${ctx.overallTotals.unresolvedCount} unresolved transaction line(s), ${openHigh} open high-priority review item(s) (${openMed} medium), and ${state.correctionLog.length} logged correction(s).`,
        evidenceUsed: [
          `Raw rows: ${state.rawSales.length} | Included validated rows: ${includedRows.length} | Corrections logged: ${state.correctionLog.length}`,
          ...ctx.keyReviewFindings.highSeverityErrors.slice(0, 5).map((e) => `${e.id}: ${e.title} [${e.status}]`),
          ...ctx.keyReviewFindings.duplicateCandidates.slice(0, 3).map((d) => `${d.id}: ${d.title} [${d.status}]`),
        ],
        calculationMethod:
          'Counted validation statuses across validatedSales, open HIGH/MEDIUM items in the review queue, and recorded entries in correctionLog.',
        caveatsUnknowns: missingCaveat,
        suggestedNextStep: 'Open Data Quality or Task 04 to review and resolve each pending item with evidence.',
      },
    };
  }

  // College event / bulk orders
  if (q.includes('college event') || q.includes('event') || q.includes('contribute') || q.includes('bulk')) {
    const ev = ctx.overallTotals.eventSales;
    const share =
      ctx.overallTotals.netInr > 0
        ? ((ev.netInr / ctx.overallTotals.netInr) * 100).toFixed(1)
        : '0.0';
    return {
      intent: 'event_orders',
      answer: {
        directAnswer:
          ev.unitsSold > 0
            ? `College event orders (order_type = COLLEGE_EVENT) contributed ${formatInr(ev.netInr)} net sales (${formatInr(ev.grossInr)} gross, ${formatInr(ev.discountsInr)} discount) across ${ev.unitsSold} units—representing ${share}% of recorded net sales.`
            : `No included COLLEGE_EVENT orders are present in ${bizName}'s active dataset (0% of recorded net sales).`,
        evidenceUsed:
          ctx.keyReviewFindings.eventOrders.length > 0
            ? ctx.keyReviewFindings.eventOrders.map(
                (e) =>
                  `${e.transaction_id} (${e.sale_date}, ${e.store_id}, ${e.product_id}): ${e.quantity} units, net ${formatInr(e.net_amount_inr)}${e.note ? ` — ${e.note}` : ''}`
              )
            : ['0 included rows with order_type = COLLEGE_EVENT'],
        calculationMethod:
          'Filtered included validated rows where order_type == "COLLEGE_EVENT" and divided net sales by total recorded net sales.',
        caveatsUnknowns: `${missingCaveat}${totalMissingCount > 0 ? ' Percentage share may change once missing daily reports are imported.' : ''}`,
        suggestedNextStep:
          'Keep COLLEGE_EVENT segmented separately when estimating baseline weekly demand.',
      },
    };
  }

  // Reorder / restock / forecast
  if (
    q.includes('nisha') ||
    q.includes('order next week') ||
    q.includes('reorder') ||
    q.includes('restock') ||
    q.includes('forecast') ||
    q.includes('next week')
  ) {
    const dayCount = Math.max(
      1,
      enumerateDates(state.businessProfile.reportingPeriodStart, state.businessProfile.reportingPeriodEnd).length
    );
    const observedWeeks = Math.max(1 / 7, dayCount / 7);
    const avgWeeklyUnits = Math.round(ctx.overallTotals.routineSales.unitsSold / observedWeeks);
    return {
      intent: 'reorder',
      answer: {
        directAnswer: `A verified reorder quantity cannot yet be computed because L0 does not include inventory/waste records${totalMissingCount > 0 ? ` and ${totalMissingCount} daily report(s) are missing` : ''}. As an observed baseline only, routine retail demand averaged ${avgWeeklyUnits} units/week across ${dayCount} day(s)${ctx.overallTotals.eventSales.unitsSold > 0 ? ` (excluding ${ctx.overallTotals.eventSales.unitsSold} unit(s) from one-off COLLEGE_EVENT orders)` : ''}.`,
        evidenceUsed: [
          `Routine demand (${dayCount} days observed): ${ctx.overallTotals.routineSales.unitsSold} units (${formatInr(ctx.overallTotals.routineSales.netInr)})`,
          ...(ctx.overallTotals.eventSales.unitsSold > 0
            ? [`One-off COLLEGE_EVENT: ${ctx.overallTotals.eventSales.unitsSold} units (${formatInr(ctx.overallTotals.eventSales.netInr)})`]
            : []),
          ...missingList.slice(0, 5).map((m) => `${m.report_id} missing (${m.store_id} ${m.business_date})`),
        ],
        calculationMethod:
          'Separated routine demand from COLLEGE_EVENT orders and halted prescriptive reorder recommendations because on-hand inventory, shelf-life/waste, and any missing reports are absent from L0 data.',
        caveatsUnknowns: `Missing data required for accurate ordering: ${totalMissingCount > 0 ? '(1) missing daily sales reports, ' : ''}daily closing stock / spoilage logs, and upcoming confirmed bulk/event bookings (planned in L5 Forecasting).`,
        suggestedNextStep:
          totalMissingCount > 0 || ctx.overallTotals.unresolvedCount > 0
            ? 'Resolve missing daily reports and pending data-quality errors before planning next week’s replenishment.'
            : 'Confirm upcoming bulk orders and closing inventory before placing next week’s order.',
      },
    };
  }

  // Customers / transaction counts
  if (
    q.includes('customer') ||
    q.includes('buyer') ||
    q.includes('repeat') ||
    q.includes('how many transaction') ||
    q.includes('how many order') ||
    q.includes('transaction count') ||
    q.includes('order count')
  ) {
    const byCustomer = new Map<string, { txns: Set<string>; net: number; units: number }>();
    for (const r of includedRows) {
      const cid = r.customer_id || 'WALK-IN / UNSPECIFIED';
      const cur = byCustomer.get(cid) ?? { txns: new Set<string>(), net: 0, units: 0 };
      cur.txns.add(r.transaction_id);
      cur.net = round2(cur.net + r.net_amount_inr);
      cur.units += r.quantity;
      byCustomer.set(cid, cur);
    }
    const namedCustomers = Array.from(byCustomer.entries()).filter(
      ([cid]) => cid !== 'WALK-IN / UNSPECIFIED'
    );
    const repeatCount = namedCustomers.filter(([, v]) => v.txns.size > 1).length;
    const topCustomers = [...namedCustomers].sort((a, b) => b[1].net - a[1].net).slice(0, 5);
    return {
      intent: 'customers',
      answer: {
        directAnswer: `${bizName} recorded ${ctx.overallTotals.transactionCount} included transaction(s) (${includedRows.length} line(s)) across ${namedCustomers.length} distinct named customer ID(s), of whom ${repeatCount} placed more than one transaction.${byCustomer.has('WALK-IN / UNSPECIFIED') ? ` An additional ${byCustomer.get('WALK-IN / UNSPECIFIED')!.txns.size} transaction(s) have no customer ID recorded.` : ''}`,
        evidenceUsed:
          topCustomers.length > 0
            ? topCustomers.map(
                ([cid, v]) =>
                  `${cid}: ${v.txns.size} txn(s), ${v.units} units, ${formatInr(v.net)} net`
              )
            : ['No named customer_id values found in included records.'],
        calculationMethod:
          'Grouped included validated lines by customer_id, counting distinct transaction_id values and summing net_amount_inr.',
        caveatsUnknowns: missingCaveat,
        suggestedNextStep:
          'Ask about any specific customer ID (e.g. "Show purchases for <customer_id>") for full line-level history.',
      },
    };
  }

  // Help / greetings / explicit overview summary
  const sampleStoreHint = state.stores[0]?.store_name ?? 'a store';
  const sampleProductHint = state.products[0]?.product_name ?? 'a product';
  const isHelpOrSummary =
    /^(hi|hello|hey|help)\b/.test(q) ||
    q.includes('what can you') ||
    q.includes('capabilities') ||
    q.includes('summary') ||
    q.includes('summarize') ||
    q.includes('overview');

  return {
    intent: isHelpOrSummary ? 'summary_help' : 'overview_fallback',
    answer: {
      directAnswer: `${isHelpOrSummary ? `Here is the verified snapshot for ${bizName}: ` : ''}Across ${ctx.business.period}, ${bizName} recorded ${formatInr(ctx.overallTotals.netInr)} observed net sales (${ctx.overallTotals.unitsSold} units across ${ctx.overallTotals.transactionCount} transactions), with ${totalMissingCount} missing report(s) and ${ctx.overallTotals.unresolvedCount} unresolved transaction line(s).`,
      evidenceUsed: [
        `Period: ${ctx.business.period}`,
        `Stores: ${ctx.overallTotals.salesByStore.map((s) => `${s.label} (${formatInr(s.netInr)})`).join(', ') || 'None'}`,
        `Products: ${ctx.overallTotals.salesByProduct.map((p) => `${p.label} (${p.unitsSold} units)`).join(', ') || 'None'}`,
        `Reports: ${ctx.completeness.receivedCount} Received, ${ctx.completeness.lateCount} Late, ${ctx.completeness.confirmedZeroCount} Confirmed Zero, ${totalMissingCount} Missing`,
      ],
      calculationMethod:
        'Deterministic aggregation over validated sales lines with included_in_totals = true (computed locally in the browser with zero API keys).',
      caveatsUnknowns: missingCaveat,
      suggestedNextStep: `Try asking about "${sampleStoreHint}", "${sampleProductHint}", weekly comparison, best/slowest day, discounts & AOV, channels, customers, duplicates, missing reports, or a specific date/transaction ID.`,
    },
  };
}
