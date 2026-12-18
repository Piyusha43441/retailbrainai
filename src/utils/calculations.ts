import type {
  DailyReport,
  DashboardFilters,
  Product,
  QualityReviewItem,
  SalesRecordRaw,
  SalesRecordValidated,
  Store,
} from '../types/retail';
import { round2 } from './validationEngine';

export interface ScopeCompleteness {
  expectedReports: number;
  receivedCount: number;
  lateCount: number;
  confirmedZeroCount: number;
  missingCount: number;
  isComplete: boolean;
  missingReports: DailyReport[];
  confirmedZeroReports: DailyReport[];
}

export interface BreakdownRow {
  id: string;
  label: string;
  grossInr: number;
  discountsInr: number;
  netInr: number;
  unitsSold: number;
  transactionCount: number;
  lineCount: number;
}

export interface DailyTrendPoint {
  date: string;
  grossInr: number;
  discountsInr: number;
  netInr: number;
  routineNetInr: number;
  eventNetInr: number;
  unitsSold: number;
  hasMissingReport: boolean;
  hasConfirmedZero: boolean;
}

export interface SummaryMetrics {
  grossInr: number;
  discountsInr: number;
  netInr: number;
  unitsSold: number;
  transactionCount: number;
  lineCount: number;
  routineSales: {
    grossInr: number;
    discountsInr: number;
    netInr: number;
    unitsSold: number;
    transactionCount: number;
  };
  eventSales: {
    grossInr: number;
    discountsInr: number;
    netInr: number;
    unitsSold: number;
    transactionCount: number;
  };
  excludedDuplicatesCount: number;
  excludedDuplicatesValueInr: number;
  unresolvedCount: number;
  errorCount: number;
  completeness: ScopeCompleteness;
  salesByStore: BreakdownRow[];
  salesByProduct: BreakdownRow[];
  salesByChannel: BreakdownRow[];
  dailyTrend: DailyTrendPoint[];
}

export function enumerateDates(startIso: string, endIso: string): string[] {
  if (!startIso || !endIso || startIso > endIso) return [];
  const res: string[] = [];
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) return [];
  let cur = Date.UTC(sy, sm - 1, sd);
  const end = Date.UTC(ey, em - 1, ed);
  let guard = 0;
  while (cur <= end && guard < 366) {
    res.push(new Date(cur).toISOString().slice(0, 10));
    cur += 86400 * 1000;
    guard++;
  }
  return res;
}

export function filterSalesRecords(
  records: SalesRecordValidated[],
  filters: DashboardFilters
): SalesRecordValidated[] {
  return records.filter((r) => {
    if (filters.startDate && r.sale_date < filters.startDate) return false;
    if (filters.endDate && r.sale_date > filters.endDate) return false;
    if (filters.storeId !== 'ALL' && r.store_id !== filters.storeId) return false;
    if (filters.productId !== 'ALL' && r.product_id !== filters.productId) return false;
    if (filters.channel !== 'ALL' && r.channel !== filters.channel) return false;
    if (filters.orderType !== 'ALL' && r.order_type !== filters.orderType) return false;
    return true;
  });
}

export function computeScopeCompleteness(
  dailyReports: DailyReport[],
  stores: Store[],
  startDate: string,
  endDate: string,
  storeIdFilter: string = 'ALL'
): ScopeCompleteness {
  const targetStores =
    storeIdFilter === 'ALL' ? stores : stores.filter((s) => s.store_id === storeIdFilter);
  const dates = enumerateDates(startDate, endDate);
  const expectedReports = targetStores.length * dates.length;

  const scopedReports = dailyReports.filter((rep) => {
    if (startDate && rep.business_date < startDate) return false;
    if (endDate && rep.business_date > endDate) return false;
    if (storeIdFilter !== 'ALL' && rep.store_id !== storeIdFilter) return false;
    return true;
  });

  // Check if any expected store-date pair has no report row at all
  const repMap = new Map(scopedReports.map((r) => [`${r.business_date}|${r.store_id}`, r]));
  const syntheticMissing: DailyReport[] = [];
  for (const d of dates) {
    for (const s of targetStores) {
      const key = `${d}|${s.store_id}`;
      if (!repMap.has(key)) {
        syntheticMissing.push({
          report_id: `UNSUBMITTED_${s.store_id}_${d}`,
          business_date: d,
          store_id: s.store_id,
          source_file: 'Not recorded',
          report_status: 'Missing',
          received_at: '',
          submission_deadline: '',
          sales_status: 'Unknown',
          notes: 'No daily report entry exists for this store and date.',
        });
      }
    }
  }

  const missingReports = [
    ...scopedReports.filter(
      (r) => r.report_status === 'Missing' || r.sales_status === 'Unknown'
    ),
    ...syntheticMissing,
  ];
  const confirmedZeroReports = scopedReports.filter(
    (r) => r.sales_status === 'Confirmed zero sales' && r.report_status !== 'Missing'
  );
  const receivedCount = scopedReports.filter((r) => r.report_status === 'Received').length;
  const lateCount = scopedReports.filter((r) => r.report_status === 'Late').length;

  return {
    expectedReports: Math.max(expectedReports, scopedReports.length),
    receivedCount,
    lateCount,
    confirmedZeroCount: confirmedZeroReports.length,
    missingCount: missingReports.length,
    isComplete: missingReports.length === 0 && expectedReports > 0,
    missingReports,
    confirmedZeroReports,
  };
}

export function computeSummaryMetrics(
  validatedRecords: SalesRecordValidated[],
  dailyReports: DailyReport[],
  stores: Store[],
  products: Product[],
  filters: DashboardFilters
): SummaryMetrics {
  const scopedAll = filterSalesRecords(validatedRecords, filters);
  const included = scopedAll.filter((r) => r.included_in_totals);

  const excludedDuplicates = scopedAll.filter(
    (r) =>
      r.validation_status === 'EXCLUDED' ||
      r.validation_status === 'DUPLICATE_CANDIDATE' ||
      r.user_decision === 'EXCLUDED_DUPLICATE'
  );
  const unresolvedCount = scopedAll.filter(
    (r) =>
      r.validation_status === 'DUPLICATE_CANDIDATE' ||
      r.validation_status === 'UNRESOLVED' ||
      (r.validation_status === 'ERROR' && r.user_decision === 'PENDING')
  ).length;
  const errorCount = scopedAll.filter((r) => r.validation_status === 'ERROR').length;

  let grossInr = 0;
  let discountsInr = 0;
  let netInr = 0;
  let unitsSold = 0;
  const txnSet = new Set<string>();

  let rGross = 0;
  let rDisc = 0;
  let rNet = 0;
  let rUnits = 0;
  const rTxnSet = new Set<string>();

  let eGross = 0;
  let eDisc = 0;
  let eNet = 0;
  let eUnits = 0;
  const eTxnSet = new Set<string>();

  const storeAgg = new Map<string, BreakdownRow & { txns: Set<string> }>();
  for (const s of stores) {
    storeAgg.set(s.store_id, {
      id: s.store_id,
      label: s.store_name,
      grossInr: 0,
      discountsInr: 0,
      netInr: 0,
      unitsSold: 0,
      transactionCount: 0,
      lineCount: 0,
      txns: new Set(),
    });
  }

  const productAgg = new Map<string, BreakdownRow & { txns: Set<string> }>();
  for (const p of products) {
    productAgg.set(p.product_id, {
      id: p.product_id,
      label: p.product_name,
      grossInr: 0,
      discountsInr: 0,
      netInr: 0,
      unitsSold: 0,
      transactionCount: 0,
      lineCount: 0,
      txns: new Set(),
    });
  }

  const channelAgg = new Map<string, BreakdownRow & { txns: Set<string> }>();
  const dayAgg = new Map<
    string,
    {
      grossInr: number;
      discountsInr: number;
      netInr: number;
      routineNetInr: number;
      eventNetInr: number;
      unitsSold: number;
    }
  >();

  for (const r of included) {
    grossInr = round2(grossInr + r.gross_amount_inr);
    discountsInr = round2(discountsInr + r.discount_inr);
    netInr = round2(netInr + r.net_amount_inr);
    unitsSold += r.quantity;
    txnSet.add(r.transaction_id);

    if (r.order_type === 'COLLEGE_EVENT') {
      eGross = round2(eGross + r.gross_amount_inr);
      eDisc = round2(eDisc + r.discount_inr);
      eNet = round2(eNet + r.net_amount_inr);
      eUnits += r.quantity;
      eTxnSet.add(r.transaction_id);
    } else {
      rGross = round2(rGross + r.gross_amount_inr);
      rDisc = round2(rDisc + r.discount_inr);
      rNet = round2(rNet + r.net_amount_inr);
      rUnits += r.quantity;
      rTxnSet.add(r.transaction_id);
    }

    const st = storeAgg.get(r.store_id) ?? {
      id: r.store_id,
      label: r.store_id,
      grossInr: 0,
      discountsInr: 0,
      netInr: 0,
      unitsSold: 0,
      transactionCount: 0,
      lineCount: 0,
      txns: new Set<string>(),
    };
    st.grossInr = round2(st.grossInr + r.gross_amount_inr);
    st.discountsInr = round2(st.discountsInr + r.discount_inr);
    st.netInr = round2(st.netInr + r.net_amount_inr);
    st.unitsSold += r.quantity;
    st.lineCount += 1;
    st.txns.add(r.transaction_id);
    storeAgg.set(r.store_id, st);

    const pr = productAgg.get(r.product_id) ?? {
      id: r.product_id,
      label: r.product_id,
      grossInr: 0,
      discountsInr: 0,
      netInr: 0,
      unitsSold: 0,
      transactionCount: 0,
      lineCount: 0,
      txns: new Set<string>(),
    };
    pr.grossInr = round2(pr.grossInr + r.gross_amount_inr);
    pr.discountsInr = round2(pr.discountsInr + r.discount_inr);
    pr.netInr = round2(pr.netInr + r.net_amount_inr);
    pr.unitsSold += r.quantity;
    pr.lineCount += 1;
    pr.txns.add(r.transaction_id);
    productAgg.set(r.product_id, pr);

    const ch = channelAgg.get(r.channel) ?? {
      id: r.channel,
      label: r.channel,
      grossInr: 0,
      discountsInr: 0,
      netInr: 0,
      unitsSold: 0,
      transactionCount: 0,
      lineCount: 0,
      txns: new Set<string>(),
    };
    ch.grossInr = round2(ch.grossInr + r.gross_amount_inr);
    ch.discountsInr = round2(ch.discountsInr + r.discount_inr);
    ch.netInr = round2(ch.netInr + r.net_amount_inr);
    ch.unitsSold += r.quantity;
    ch.lineCount += 1;
    ch.txns.add(r.transaction_id);
    channelAgg.set(r.channel, ch);

    const day = dayAgg.get(r.sale_date) ?? {
      grossInr: 0,
      discountsInr: 0,
      netInr: 0,
      routineNetInr: 0,
      eventNetInr: 0,
      unitsSold: 0,
    };
    day.grossInr = round2(day.grossInr + r.gross_amount_inr);
    day.discountsInr = round2(day.discountsInr + r.discount_inr);
    day.netInr = round2(day.netInr + r.net_amount_inr);
    if (r.order_type === 'COLLEGE_EVENT') {
      day.eventNetInr = round2(day.eventNetInr + r.net_amount_inr);
    } else {
      day.routineNetInr = round2(day.routineNetInr + r.net_amount_inr);
    }
    day.unitsSold += r.quantity;
    dayAgg.set(r.sale_date, day);
  }

  const completeness = computeScopeCompleteness(
    dailyReports,
    stores,
    filters.startDate,
    filters.endDate,
    filters.storeId
  );

  const allDates = enumerateDates(filters.startDate, filters.endDate);
  const dateKeys = allDates.length > 0 ? allDates : Array.from(dayAgg.keys()).sort();
  const missingDateSet = new Set(completeness.missingReports.map((m) => m.business_date));
  const zeroDateSet = new Set(completeness.confirmedZeroReports.map((z) => z.business_date));

  const dailyTrend: DailyTrendPoint[] = dateKeys.map((d) => {
    const agg = dayAgg.get(d);
    return {
      date: d,
      grossInr: agg?.grossInr ?? 0,
      discountsInr: agg?.discountsInr ?? 0,
      netInr: agg?.netInr ?? 0,
      routineNetInr: agg?.routineNetInr ?? 0,
      eventNetInr: agg?.eventNetInr ?? 0,
      unitsSold: agg?.unitsSold ?? 0,
      hasMissingReport: missingDateSet.has(d),
      hasConfirmedZero: zeroDateSet.has(d),
    };
  });

  const finalize = (map: Map<string, BreakdownRow & { txns: Set<string> }>): BreakdownRow[] =>
    Array.from(map.values()).map(({ txns, ...rest }) => ({
      ...rest,
      transactionCount: txns.size,
    }));

  return {
    grossInr,
    discountsInr,
    netInr,
    unitsSold,
    transactionCount: txnSet.size,
    lineCount: included.length,
    routineSales: {
      grossInr: rGross,
      discountsInr: rDisc,
      netInr: rNet,
      unitsSold: rUnits,
      transactionCount: rTxnSet.size,
    },
    eventSales: {
      grossInr: eGross,
      discountsInr: eDisc,
      netInr: eNet,
      unitsSold: eUnits,
      transactionCount: eTxnSet.size,
    },
    excludedDuplicatesCount: excludedDuplicates.length,
    excludedDuplicatesValueInr: round2(
      excludedDuplicates.reduce((acc, r) => acc + r.net_amount_inr, 0)
    ),
    unresolvedCount,
    errorCount,
    completeness,
    salesByStore: finalize(storeAgg),
    salesByProduct: finalize(productAgg),
    salesByChannel: finalize(channelAgg),
    dailyTrend,
  };
}

export interface WeeklyVerificationResult {
  weekLabel: string;
  startDate: string;
  endDate: string;
  metrics: SummaryMetrics;
  includedRecords: SalesRecordValidated[];
  excludedRecords: SalesRecordValidated[];
  statusLabel: 'Verified Complete' | 'Observed Only (Incomplete Reports)' | 'No Dates in Scope';
  caveat: string;
}

export function deriveTwoWeekRanges(
  startIso?: string,
  endIso?: string
): { week1Start: string; week1End: string; week2Start: string; week2End: string } {
  const validIso = (s?: string) => Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s));
  if (!validIso(startIso) || !validIso(endIso) || startIso! > endIso!) {
    return {
      week1Start: '2026-11-30',
      week1End: '2026-12-06',
      week2Start: '2026-12-07',
      week2End: '2026-12-13',
    };
  }
  const addDays = (iso: string, days: number) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
  };
  const w1EndCandidate = addDays(startIso!, 6);
  const week1End = w1EndCandidate <= endIso! ? w1EndCandidate : endIso!;
  const week2Start = addDays(week1End, 1);
  return {
    week1Start: startIso!,
    week1End,
    week2Start,
    week2End: endIso!,
  };
}

export function computeWeeklyVerification(
  validatedRecords: SalesRecordValidated[],
  dailyReports: DailyReport[],
  stores: Store[],
  products: Product[],
  week1Start = '2026-11-30',
  week1End = '2026-12-06',
  week2Start = '2026-12-07',
  week2End = '2026-12-13'
): { week1: WeeklyVerificationResult; week2: WeeklyVerificationResult } {
  const buildWeek = (label: string, start: string, end: string): WeeklyVerificationResult => {
    const filters: DashboardFilters = {
      startDate: start,
      endDate: end,
      storeId: 'ALL',
      productId: 'ALL',
      channel: 'ALL',
      orderType: 'ALL',
    };
    const scoped = filterSalesRecords(validatedRecords, filters);
    const metrics = computeSummaryMetrics(validatedRecords, dailyReports, stores, products, filters);
    const includedRecords = scoped.filter((r) => r.included_in_totals);
    const excludedRecords = scoped.filter((r) => !r.included_in_totals);

    const isEmptyWindow = start > end;
    const isComplete = !isEmptyWindow && metrics.completeness.isComplete && metrics.unresolvedCount === 0;
    const missingDesc = metrics.completeness.missingReports
      .map((m) => `${m.store_id} on ${m.business_date}`)
      .join(', ');

    let caveat = 'All expected daily reports received and no unresolved transaction lines remain.';
    if (isEmptyWindow) {
      caveat = 'No reporting dates fall in this week window (dataset spans 7 days or fewer).';
    } else if (!metrics.completeness.isComplete) {
      caveat = `Observed recorded sales only — ${metrics.completeness.missingCount} daily report(s) missing (${missingDesc}). Missing reports represent UNKNOWN sales, never zero.`;
    } else if (metrics.unresolvedCount > 0) {
      caveat = `All daily reports received, but ${metrics.unresolvedCount} transaction line(s) remain unresolved in the review queue.`;
    }

    return {
      weekLabel: label,
      startDate: start,
      endDate: end,
      metrics,
      includedRecords,
      excludedRecords,
      statusLabel: isEmptyWindow
        ? 'No Dates in Scope'
        : isComplete
          ? 'Verified Complete'
          : 'Observed Only (Incomplete Reports)',
      caveat,
    };
  };

  return {
    week1: buildWeek('Week 1', week1Start, week1End),
    week2: buildWeek('Week 2', week2Start, week2End),
  };
}

export interface QualityDimension {
  key: 'completeness' | 'validity' | 'uniqueness' | 'consistency' | 'timeliness';
  label: string;
  percentage: number | null;
  numerator: number;
  denominator: number;
  formula: string;
  note: string;
}

export interface QualityMetricsSummary {
  overallHeuristicScore: number | null;
  overallFormula: string;
  dimensions: QualityDimension[];
  openHighAlerts: number;
  openMediumAlerts: number;
  resolvedAlerts: number;
}

export function computeQualityMetrics(
  rawSales: SalesRecordRaw[],
  validatedSales: SalesRecordValidated[],
  dailyReports: DailyReport[],
  reviewItems: QualityReviewItem[],
  stores: Store[],
  startDate: string,
  endDate: string
): QualityMetricsSummary {
  const completenessScope = computeScopeCompleteness(dailyReports, stores, startDate, endDate, 'ALL');
  const compDenom = completenessScope.expectedReports;
  const compNum = Math.max(0, compDenom - completenessScope.missingCount);
  const compPct = compDenom > 0 ? round2((compNum / compDenom) * 100) : null;

  const totalRows = validatedSales.length;
  const validSchemaRows = validatedSales.filter(
    (r) =>
      !r.issues.some((i) =>
        ['MISSING_REQUIRED_FIELD', 'INVALID_DATE', 'INVALID_NUMBER', 'UNKNOWN_STORE_ID', 'UNKNOWN_PRODUCT_ID', 'NEGATIVE_VALUE'].includes(
          i.code
        )
      )
  ).length;
  const valPct = totalRows > 0 ? round2((validSchemaRows / totalRows) * 100) : null;

  const nonDuplicateCandidateRows = validatedSales.filter(
    (r) => r.validation_status !== 'DUPLICATE_CANDIDATE' && r.validation_status !== 'EXCLUDED'
  ).length;
  const uniqPct = totalRows > 0 ? round2((nonDuplicateCandidateRows / totalRows) * 100) : null;

  const consistentRows = validatedSales.filter(
    (r) =>
      !r.issues.some((i) =>
        ['ARITHMETIC_GROSS_MISMATCH', 'ARITHMETIC_NET_MISMATCH'].includes(i.code)
      )
  ).length;
  const consPct = totalRows > 0 ? round2((consistentRows / totalRows) * 100) : null;

  const submittedReports = dailyReports.filter((r) => r.report_status !== 'Missing');
  const onTimeReports = submittedReports.filter((r) => r.report_status === 'Received');
  const timePct =
    submittedReports.length > 0
      ? round2((onTimeReports.length / submittedReports.length) * 100)
      : null;

  const dimensions: QualityDimension[] = [
    {
      key: 'completeness',
      label: 'Report Completeness',
      percentage: compPct,
      numerator: compNum,
      denominator: compDenom,
      formula: '(Expected store-date reports − Missing reports) / Expected reports',
      note:
        completenessScope.missingCount > 0
          ? `${completenessScope.missingCount} missing report(s) treated as unknown.`
          : 'All expected store-date reports accounted for (including confirmed zero-sales days).',
    },
    {
      key: 'validity',
      label: 'Schema & ID Validity',
      percentage: valPct,
      numerator: validSchemaRows,
      denominator: totalRows,
      formula: 'Rows passing date, numeric, and master ID checks / Total imported rows',
      note: `${totalRows - validSchemaRows} row(s) with schema/ID errors out of ${rawSales.length} raw rows.`,
    },
    {
      key: 'uniqueness',
      label: 'Uniqueness',
      percentage: uniqPct,
      numerator: nonDuplicateCandidateRows,
      denominator: totalRows,
      formula: 'Non-duplicate rows / Total imported rows',
      note: `${totalRows - nonDuplicateCandidateRows} row(s) flagged or excluded as duplicate upload copies.`,
    },
    {
      key: 'consistency',
      label: 'Arithmetic Consistency',
      percentage: consPct,
      numerator: consistentRows,
      denominator: totalRows,
      formula: 'Rows matching Gross = Qty × Price and Net = Gross − Discount / Total rows',
      note: `${totalRows - consistentRows} row(s) with arithmetic mismatch.`,
    },
    {
      key: 'timeliness',
      label: 'Reporting Timeliness',
      percentage: timePct,
      numerator: onTimeReports.length,
      denominator: submittedReports.length,
      formula: 'On-time Received reports / Total submitted reports (excl. Missing)',
      note: `${submittedReports.length - onTimeReports.length} submitted report(s) arrived Late.`,
    },
  ];

  const availablePcts = dimensions.map((d) => d.percentage).filter((p): p is number => p !== null);
  const overallHeuristicScore =
    availablePcts.length === dimensions.length
      ? round2(availablePcts.reduce((a, b) => a + b, 0) / dimensions.length)
      : null;

  const openHighAlerts = reviewItems.filter(
    (i) => i.severity === 'HIGH' && (i.status === 'PENDING' || i.status === 'NEEDS_INVESTIGATION')
  ).length;
  const openMediumAlerts = reviewItems.filter(
    (i) => i.severity === 'MEDIUM' && (i.status === 'PENDING' || i.status === 'NEEDS_INVESTIGATION')
  ).length;
  const resolvedAlerts = reviewItems.filter(
    (i) => i.status === 'ACCEPTED' || i.status === 'REJECTED'
  ).length;

  return {
    overallHeuristicScore,
    overallFormula:
      'Unweighted arithmetic mean of Completeness, Validity, Uniqueness, Consistency, and Timeliness (diagnostic heuristic only; inspect missing reports separately).',
    dimensions,
    openHighAlerts,
    openMediumAlerts,
    resolvedAlerts,
  };
}
