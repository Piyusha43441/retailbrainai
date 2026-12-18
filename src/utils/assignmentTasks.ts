import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import type {
  AssignmentTaskId,
  IndependentVerificationRecord,
  InspectionCopyFinding,
  InspectionCopyState,
  PreliminarySummarySnapshot,
  WorkspaceState,
} from '../types/retail';
import {
  computeScopeCompleteness,
  computeWeeklyVerification,
  deriveTwoWeekRanges,
} from './calculations';
import { sanitizeRowForExport } from './excelUtils';
import { formatDateDisplay, formatInr, parseStrictNumber, round2 } from './validationEngine';

let uidSeq = 0;
function nextUidSuffix(): string {
  uidSeq = (uidSeq + 1) % 10000;
  return `${Date.now().toString(36).toUpperCase()}-${String(uidSeq).padStart(2, '0')}`;
}

export interface AssignmentTaskMeta {
  id: AssignmentTaskId;
  numberLabel: string;
  shortTitle: string;
  fullTitle: string;
  description: string;
}

export const ASSIGNMENT_TASKS: AssignmentTaskMeta[] = [
  {
    id: 'task_01',
    numberLabel: 'Task 01',
    shortTitle: 'Business and Reports',
    fullTitle: 'Task 01 — Create your business and its reports',
    description:
      'Configure business profile, store and product details, daily reports, Excel/CSV import, schema validation, and completeness.',
  },
  {
    id: 'task_02',
    numberLabel: 'Task 02',
    shortTitle: 'Preliminary Summary',
    fullTitle: 'Task 02 — Combine the records and save a preliminary summary',
    description:
      'Combine source records into a unified preliminary dataset while preserving raw rows, compute preliminary totals, and save a dated snapshot.',
  },
  {
    id: 'task_03',
    numberLabel: 'Task 03',
    shortTitle: 'Inspect a Copy',
    fullTitle: 'Task 03 — Inspect a copy and explain the problems',
    description:
      'Create an isolated inspection copy without modifying original data. Document duplicates, missing values, unusual quantities, and missing reports.',
  },
  {
    id: 'task_04',
    numberLabel: 'Task 04',
    shortTitle: 'Evidence-Based Cleaning',
    fullTitle: 'Task 04 — Clean the records using evidence',
    description:
      'Review every flagged issue, record evidence and decision, apply approved corrections to the validated layer, and preserve full cleaning history.',
  },
  {
    id: 'task_05',
    numberLabel: 'Task 05',
    shortTitle: 'Final Verified Sales Summary',
    fullTitle: 'Task 05 — Produce and independently verify the final sales summary',
    description:
      'Calculate store sales across both weeks, run independent line-by-line reconciliation, and distinguish complete totals from observed subtotals.',
  },
  {
    id: 'task_06',
    numberLabel: 'Task 06',
    shortTitle: 'Shop-Owner Questions & Scenarios',
    fullTitle: 'Task 06 — Ask shop-owner questions and test changes',
    description:
      'Ask evidence-backed retail questions, test wording changes, missing-data sensitivity, and hypothetical scenarios on isolated copies with baseline restore.',
  },
  {
    id: 'task_07',
    numberLabel: 'Task 07',
    shortTitle: 'Reproducible Evidence Package',
    fullTitle: 'Task 07 — Submit a reproducible evidence package',
    description:
      'Generate a complete reproducible package with source records, cleaning decisions, calculations, verification, tests, and instructions (CSV, Excel, PDF, ZIP).',
  },
];

export interface TaskValidationCheck {
  label: string;
  passed: boolean;
}

export interface TaskReadinessResult {
  canComplete: boolean;
  checks: TaskValidationCheck[];
}

export function evaluateTaskReadiness(
  taskId: AssignmentTaskId,
  state: WorkspaceState
): TaskReadinessResult {
  const a = state.assignmentState;
  const highPending = state.reviewItems.filter(
    (r) => r.severity === 'HIGH' && r.status === 'PENDING'
  ).length;

  switch (taskId) {
    case 'task_01': {
      const checks: TaskValidationCheck[] = [
        {
          label: 'Business profile configured (name & reporting dates)',
          passed:
            Boolean(state.businessProfile.businessName.trim()) &&
            Boolean(state.businessProfile.reportingPeriodStart) &&
            Boolean(state.businessProfile.reportingPeriodEnd),
        },
        {
          label: 'At least 1 store and 1 product defined',
          passed: state.stores.length > 0 && state.products.length > 0,
        },
        {
          label: 'Sales records imported or sample dataset loaded',
          passed: state.rawSales.length > 0,
        },
        {
          label: 'Daily reports log populated',
          passed: state.dailyReports.length > 0,
        },
        {
          label: 'Business setup, schema check & report completeness saved/confirmed in Task 01',
          passed: a.task01Confirmed,
        },
      ];
      return { canComplete: checks.every((c) => c.passed), checks };
    }
    case 'task_02': {
      const checks: TaskValidationCheck[] = [
        {
          label: 'Raw source records combined (at least 1 raw row)',
          passed: state.rawSales.length > 0,
        },
        {
          label: 'At least one dated preliminary summary saved',
          passed: a.preliminarySummaries.length > 0,
        },
      ];
      return { canComplete: checks.every((c) => c.passed), checks };
    }
    case 'task_03': {
      const copy = a.inspectionCopy;
      const hasExplanation = Boolean(
        copy &&
          (copy.overall_explanation.trim().length >= 15 ||
            copy.findings.some((f) => f.user_explanation.trim().length >= 10))
      );
      const checks: TaskValidationCheck[] = [
        {
          label: 'Isolated inspection copy created (original data untouched)',
          passed: Boolean(copy && copy.row_count > 0),
        },
        {
          label: 'Data-quality problems documented with written explanation',
          passed: hasExplanation,
        },
      ];
      return { canComplete: checks.every((c) => c.passed), checks };
    }
    case 'task_04': {
      const checks: TaskValidationCheck[] = [
        {
          label: `All HIGH-severity issues reviewed (${highPending} pending)`,
          passed: state.rawSales.length > 0 && highPending === 0,
        },
        {
          label: 'Cleaning evidence & audit history confirmed',
          passed: a.task04Confirmed,
        },
      ];
      return { canComplete: checks.every((c) => c.passed), checks };
    }
    case 'task_05': {
      const v = a.task05Verification;
      const checks: TaskValidationCheck[] = [
        {
          label: 'Independent line-by-line verification executed',
          passed: Boolean(v),
        },
        {
          label: 'Line totals reconciled with weekly summary engine',
          passed: Boolean(v && v.reconciled),
        },
      ];
      return { canComplete: checks.every((c) => c.passed), checks };
    }
    case 'task_06': {
      const checks: TaskValidationCheck[] = [
        {
          label: 'At least 1 shop-owner question or scenario test executed',
          passed: a.task06ScenarioRuns.length > 0,
        },
        {
          label: 'Baseline restored and results reproduced cleanly',
          passed: a.task06BaselineRestoredCount > 0 && a.task06ReproducedVerified,
        },
      ];
      return { canComplete: checks.every((c) => c.passed), checks };
    }
    case 'task_07': {
      const checks: TaskValidationCheck[] = [
        {
          label: 'Short project explanation provided',
          passed: a.task07ProjectExplanation.trim().length >= 20,
        },
        {
          label: 'Reproducible evidence package exported (CSV, Excel, PDF, or ZIP)',
          passed: a.task07ExportHistory.length > 0,
        },
      ];
      return { canComplete: checks.every((c) => c.passed), checks };
    }
    default:
      return { canComplete: false, checks: [] };
  }
}

export function reconcileTaskStatuses(state: WorkspaceState): WorkspaceState {
  const a = state.assignmentState;
  const nextStatuses = { ...a.taskStatuses };
  let changed = false;

  const workStartedByTask: Record<AssignmentTaskId, boolean> = {
    task_01: a.task01Confirmed || Boolean(a.task01Notes.trim()),
    task_02: a.preliminarySummaries.length > 0,
    task_03: Boolean(a.inspectionCopy),
    task_04: a.task04Confirmed || state.correctionLog.length > 0,
    task_05: Boolean(a.task05Verification),
    task_06:
      a.task06ScenarioRuns.length > 0 ||
      a.task06BaselineRestoredCount > 0 ||
      a.task06ReproducedVerified,
    task_07: a.task07ExportHistory.length > 0,
  };

  for (const t of ASSIGNMENT_TASKS) {
    const cur = nextStatuses[t.id];
    const readiness = evaluateTaskReadiness(t.id, state);
    if (cur === 'Completed' && !readiness.canComplete) {
      nextStatuses[t.id] = 'In Progress';
      changed = true;
    } else if (cur === 'Not Started' && workStartedByTask[t.id]) {
      nextStatuses[t.id] = 'In Progress';
      changed = true;
    }
  }

  if (!changed) return state;
  return {
    ...state,
    assignmentState: {
      ...a,
      taskStatuses: nextStatuses,
    },
  };
}

export function computePreliminaryTotals(
  state: WorkspaceState,
  notes: string
): PreliminarySummarySnapshot {
  let gross = 0;
  let discounts = 0;
  let net = 0;
  let units = 0;
  const files = new Set<string>();

  for (const r of state.rawSales) {
    const q = parseStrictNumber(r.quantity);
    const p = parseStrictNumber(r.unit_price_inr);
    const grossBlank = r.gross_amount_inr === '' || r.gross_amount_inr === null || r.gross_amount_inr === undefined;
    const g = grossBlank && q.ok && p.ok ? { ok: true, value: round2(q.value * p.value) } : parseStrictNumber(r.gross_amount_inr);
    const d =
      r.discount_inr === '' || r.discount_inr === null || r.discount_inr === undefined
        ? { ok: true, value: 0 }
        : parseStrictNumber(r.discount_inr);
    const netBlank = r.net_amount_inr === '' || r.net_amount_inr === null || r.net_amount_inr === undefined;
    const n = netBlank && g.ok && d.ok ? { ok: true, value: round2(g.value - d.value) } : parseStrictNumber(r.net_amount_inr);
    if (q.ok) units += q.value;
    if (g.ok) gross = round2(gross + g.value);
    if (d.ok) discounts = round2(discounts + d.value);
    if (n.ok) net = round2(net + n.value);
    if (r.source_file) files.add(r.source_file);
  }

  const completeness = computeScopeCompleteness(
    state.dailyReports,
    state.stores,
    state.businessProfile.reportingPeriodStart,
    state.businessProfile.reportingPeriodEnd,
    'ALL'
  );

  return {
    snapshot_id: `PRELIM-${nextUidSuffix()}`,
    created_at: new Date().toISOString(),
    dataset_origin: state.datasetOrigin,
    total_raw_rows: state.rawSales.length,
    total_gross_inr: gross,
    total_discounts_inr: discounts,
    total_net_inr: net,
    total_units: units,
    source_files: Array.from(files),
    missing_reports_count: completeness.missingCount,
    confirmed_zero_count: completeness.confirmedZeroCount,
    notes,
  };
}

export function buildInspectionCopy(
  state: WorkspaceState,
  existingCopy: InspectionCopyState | null
): InspectionCopyState {
  const snapshotRows = state.rawSales.map((r) => ({
    ...r,
    raw_payload: { ...r.raw_payload },
  }));

  const prevExplanations = new Map(
    (existingCopy?.findings ?? []).map((f) => [f.finding_id, f.user_explanation])
  );

  const findings: InspectionCopyFinding[] = [];

  for (const item of state.reviewItems) {
    findings.push({
      finding_id: item.id,
      category: item.category,
      record_ref: item.raw_record_id,
      auto_summary: `${item.title} — ${item.evidence}`,
      user_explanation: prevExplanations.get(item.id) ?? '',
    });
  }

  // Also check for unusual routine quantities (>= 25 units) not already tagged COLLEGE_EVENT
  for (const v of state.validatedSales) {
    if (v.quantity >= 25 && v.order_type !== 'COLLEGE_EVENT') {
      const fid = `inspect_unusual_qty_${v.raw_record_id}`;
      findings.push({
        finding_id: fid,
        category: 'UNUSUAL_QUANTITY',
        record_ref: v.transaction_id,
        auto_summary: `${v.transaction_id} (${v.sale_date}, ${v.store_id}) recorded ${v.quantity} units of ${v.product_id} as ROUTINE.`,
        user_explanation: prevExplanations.get(fid) ?? '',
      });
    }
  }

  return {
    copy_id: `COPY-${nextUidSuffix()}`,
    created_at: new Date().toISOString(),
    row_count: snapshotRows.length,
    snapshot_rows: snapshotRows,
    findings,
    overall_explanation: existingCopy?.overall_explanation ?? '',
  };
}

export function runIndependentWeeklyVerification(
  state: WorkspaceState,
  storeId: string
): IndependentVerificationRecord {
  const ranges = deriveTwoWeekRanges(
    state.businessProfile.reportingPeriodStart,
    state.businessProfile.reportingPeriodEnd
  );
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

  const filterByStore = (rows: typeof state.validatedSales) =>
    storeId === 'ALL' ? rows : rows.filter((r) => r.store_id === storeId);

  const w1Rows = filterByStore(weekly.week1.includedRecords);
  const w2Rows = filterByStore(weekly.week2.includedRecords);

  // Independent line-by-line calculation directly from quantity * unit_price - discount (or net_amount_inr)
  let lineSumW1 = 0;
  for (const r of w1Rows) {
    const lineNet = round2(round2(r.quantity * r.unit_price_inr) - r.discount_inr);
    lineSumW1 = round2(lineSumW1 + lineNet);
  }
  let lineSumW2 = 0;
  for (const r of w2Rows) {
    const lineNet = round2(round2(r.quantity * r.unit_price_inr) - r.discount_inr);
    lineSumW2 = round2(lineSumW2 + lineNet);
  }

  const engineW1 =
    storeId === 'ALL'
      ? weekly.week1.metrics.netInr
      : (weekly.week1.metrics.salesByStore.find((s) => s.id === storeId)?.netInr ?? 0);
  const engineW2 =
    storeId === 'ALL'
      ? weekly.week2.metrics.netInr
      : (weekly.week2.metrics.salesByStore.find((s) => s.id === storeId)?.netInr ?? 0);

  const compW1 = computeScopeCompleteness(
    state.dailyReports,
    state.stores,
    weekly.week1.startDate,
    weekly.week1.endDate,
    storeId
  );
  const compW2 = computeScopeCompleteness(
    state.dailyReports,
    state.stores,
    weekly.week2.startDate,
    weekly.week2.endDate,
    storeId
  );

  const w1Match = Math.abs(lineSumW1 - engineW1) < 0.01;
  const w2Match = Math.abs(lineSumW2 - engineW2) < 0.01;

  return {
    verified_at: new Date().toISOString(),
    store_id: storeId,
    week1_net_inr: engineW1,
    week2_net_inr: engineW2,
    line_sum_week1_inr: lineSumW1,
    line_sum_week2_inr: lineSumW2,
    reconciled: w1Match && w2Match,
    week1_complete: compW1.isComplete,
    week2_complete: compW2.isComplete,
    notes:
      w1Match && w2Match
        ? 'Independent line-by-line formula sum (Qty × Price − Discount) exactly matches weekly summary totals.'
        : 'Discrepancy detected between line-by-line formula sum and stored net amounts.',
  };
}

export function buildEvidencePackagePdf(state: WorkspaceState): {
  filename: string;
  doc: jsPDF;
  bytes: Uint8Array;
} {
  const filename = `RetailBrain_L0_Evidence_Package_${new Date().toISOString().slice(0, 10)}.pdf`;
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const ranges = deriveTwoWeekRanges(
    state.businessProfile.reportingPeriodStart,
    state.businessProfile.reportingPeriodEnd
  );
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

  const formatInrPdf = (val: number) => formatInr(val).replace(/₹/g, 'INR ');

  let y = 48;
  const addLine = (text: string, fontSize = 10, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    const wrapped = doc.splitTextToSize(text.replace(/₹/g, 'INR '), 500);
    for (const line of wrapped) {
      if (y > 780) {
        doc.addPage();
        y = 48;
      }
      doc.text(line, 48, y);
      y += fontSize + 5;
    }
  };

  addLine('RetailBrain AI - L0 Reproducible Evidence Package', 16, true);
  addLine(
    `Business: ${state.businessProfile.businessName} (${state.businessProfile.city}) | Period: ${formatDateDisplay(state.businessProfile.reportingPeriodStart)} - ${formatDateDisplay(state.businessProfile.reportingPeriodEnd)}`,
    10
  );
  addLine(`Generated: ${new Date().toISOString()} | Origin: ${state.datasetOrigin}`, 9);
  y += 10;

  addLine('1. Project Explanation', 12, true);
  addLine(state.assignmentState.task07ProjectExplanation || 'No explanation provided.', 10);
  y += 10;

  addLine('2. Weekly Sales Summary & Completeness Status', 12, true);
  for (const w of [weekly.week1, weekly.week2]) {
    const rangeStr = w.startDate > w.endDate ? 'No dates in scope' : `${w.startDate} to ${w.endDate}`;
    addLine(
      `${w.weekLabel} (${rangeStr}): ${w.statusLabel} | Net: ${formatInrPdf(w.metrics.netInr)} | Gross: ${formatInrPdf(w.metrics.grossInr)} | Discounts: ${formatInrPdf(w.metrics.discountsInr)} | Units: ${w.metrics.unitsSold}`,
      10,
      true
    );
    addLine(`Caveat: ${w.caveat}`, 9);
  }
  y += 10;

  addLine('3. Data Quality & Cleaning Decisions', 12, true);
  addLine(
    `Raw rows: ${state.rawSales.length} | Included validated rows: ${state.validatedSales.filter((v) => v.included_in_totals).length} | Corrections logged: ${state.correctionLog.length}`,
    10
  );
  for (const c of state.correctionLog.slice(0, 12)) {
    addLine(
      `- [${c.timestamp.slice(0, 19)}] ${c.record_id}: ${c.action} (${c.before_value} -> ${c.after_value}) Reason: ${c.reason}`,
      9
    );
  }
  y += 10;

  addLine('4. Independent Verification & Automated Tests', 12, true);
  const v = state.assignmentState.task05Verification;
  addLine(
    v
      ? `Store Scope: ${v.store_id} | Reconciled: ${v.reconciled ? 'YES' : 'NO'} | W1 Line Sum: ${formatInrPdf(v.line_sum_week1_inr)} | W2 Line Sum: ${formatInrPdf(v.line_sum_week2_inr)}`
      : 'Independent verification not yet recorded.',
    10
  );
  addLine(
    'Automated test suite (tests/retailbrain.test.ts) verifies: Gross=Qty*Price, Net=Gross-Discount, exact duplicate flagging, distinct identical basket retention, COLLEGE_EVENT separation, missing=unknown vs confirmed zero, consecutive week boundaries, CSV formula sanitization, and Task 07 evidence exports.',
    9
  );

  const bytes = new Uint8Array(doc.output('arraybuffer'));
  return { filename, doc, bytes };
}

export function exportEvidencePackagePdf(state: WorkspaceState): string {
  const { filename, doc } = buildEvidencePackagePdf(state);
  doc.save(filename);
  return filename;
}

export async function buildEvidencePackageZipData(state: WorkspaceState): Promise<{
  filename: string;
  zip: JSZip;
  bytes: Uint8Array;
}> {
  const filename = `RetailBrain_L0_Submission_Package_${new Date().toISOString().slice(0, 10)}.zip`;
  const zip = new JSZip();

  const ranges = deriveTwoWeekRanges(
    state.businessProfile.reportingPeriodStart,
    state.businessProfile.reportingPeriodEnd
  );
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

  const toCsv = (rows: Record<string, unknown>[]) => {
    const safe = rows.length > 0 ? rows.map(sanitizeRowForExport) : [{ notice: 'No records' }];
    const ws = XLSX.utils.json_to_sheet(safe);
    return XLSX.utils.sheet_to_csv(ws);
  };

  zip.file(
    'README_INSTRUCTIONS.md',
    [
      '# RetailBrain AI — L0 Reproducible Evidence Package',
      '',
      `Business: ${state.businessProfile.businessName} (${state.businessProfile.city})`,
      `Reporting Period: ${state.businessProfile.reportingPeriodStart} to ${state.businessProfile.reportingPeriodEnd}`,
      `Dataset Origin: ${state.datasetOrigin}`,
      `Exported At: ${new Date().toISOString()}`,
      '',
      '## How to Reproduce Results',
      '1. Import `RetailBrain_Evidence_Workbook.xlsx` into RetailBrain AI (Data Workspace -> Import Excel / CSV).',
      '2. Inspect `source_records_raw.csv` (immutable raw rows) alongside `cleaning_decisions_audit.csv`.',
      '3. Verify weekly calculations in `weekly_verification_ledger.json` using Net = (Quantity * Unit_Price) - Discount.',
      '4. Run `npm test` in the project repository to verify all automated calculation, task-status, and export test suites.',
      '',
      '## Task Progress Snapshot',
      ...ASSIGNMENT_TASKS.map(
        (t) => `- ${t.fullTitle}: ${state.assignmentState.taskStatuses[t.id]}`
      ),
    ].join('\n')
  );

  zip.file(
    'PROJECT_EXPLANATION.txt',
    state.assignmentState.task07ProjectExplanation || 'No project explanation provided.'
  );

  zip.file(
    'source_records_raw.csv',
    toCsv(
      state.rawSales.map((r) => ({
        raw_record_id: r.raw_record_id,
        transaction_id: r.transaction_id,
        sale_date: r.raw_sale_date,
        store_id: r.store_id,
        customer_id: r.customer_id,
        channel: r.channel,
        product_id: r.product_id,
        quantity: r.quantity,
        unit_price_inr: r.unit_price_inr,
        gross_amount_inr: r.gross_amount_inr,
        discount_inr: r.discount_inr,
        net_amount_inr: r.net_amount_inr,
        order_type: r.order_type,
        source_file: r.source_file,
        row_number: r.row_number,
      }))
    )
  );

  zip.file(
    'validated_records.csv',
    toCsv(
      state.validatedSales.map((v) => ({
        raw_record_id: v.raw_record_id,
        transaction_id: v.transaction_id,
        sale_date: v.sale_date,
        store_id: v.store_id,
        customer_id: v.customer_id,
        channel: v.channel,
        product_id: v.product_id,
        quantity: v.quantity,
        unit_price_inr: v.unit_price_inr,
        gross_amount_inr: v.gross_amount_inr,
        discount_inr: v.discount_inr,
        net_amount_inr: v.net_amount_inr,
        order_type: v.order_type,
        validation_status: v.validation_status,
        user_decision: v.user_decision,
        included_in_totals: v.included_in_totals ? 'YES' : 'NO',
        issues_summary: v.issues.map((i) => i.code).join('; '),
      }))
    )
  );

  zip.file(
    'cleaning_decisions_audit.csv',
    toCsv(state.correctionLog as unknown as Record<string, unknown>[])
  );

  zip.file(
    'daily_report_completeness.csv',
    toCsv(state.dailyReports as unknown as Record<string, unknown>[])
  );

  zip.file(
    'weekly_verification_ledger.json',
    JSON.stringify(
      {
        week1: {
          period: `${weekly.week1.startDate} to ${weekly.week1.endDate}`,
          status: weekly.week1.statusLabel,
          netInr: weekly.week1.metrics.netInr,
          grossInr: weekly.week1.metrics.grossInr,
          discountsInr: weekly.week1.metrics.discountsInr,
          unitsSold: weekly.week1.metrics.unitsSold,
          caveat: weekly.week1.caveat,
          salesByStore: weekly.week1.metrics.salesByStore,
          salesByProduct: weekly.week1.metrics.salesByProduct,
        },
        week2: {
          period:
            weekly.week2.startDate > weekly.week2.endDate
              ? 'No dates in scope'
              : `${weekly.week2.startDate} to ${weekly.week2.endDate}`,
          status: weekly.week2.statusLabel,
          netInr: weekly.week2.metrics.netInr,
          grossInr: weekly.week2.metrics.grossInr,
          discountsInr: weekly.week2.metrics.discountsInr,
          unitsSold: weekly.week2.metrics.unitsSold,
          caveat: weekly.week2.caveat,
          salesByStore: weekly.week2.metrics.salesByStore,
          salesByProduct: weekly.week2.metrics.salesByProduct,
        },
      },
      null,
      2
    )
  );

  zip.file(
    'verification_and_tests.json',
    JSON.stringify(
      {
        task01Notes: state.assignmentState.task01Notes,
        task01Confirmed: state.assignmentState.task01Confirmed,
        task04Confirmed: state.assignmentState.task04Confirmed,
        task04SummaryNote: state.assignmentState.task04SummaryNote,
        inspectionCopy: state.assignmentState.inspectionCopy
          ? {
              copy_id: state.assignmentState.inspectionCopy.copy_id,
              created_at: state.assignmentState.inspectionCopy.created_at,
              row_count: state.assignmentState.inspectionCopy.row_count,
              overall_explanation: state.assignmentState.inspectionCopy.overall_explanation,
              findings: state.assignmentState.inspectionCopy.findings,
            }
          : null,
        independentVerification: state.assignmentState.task05Verification,
        preliminarySummaries: state.assignmentState.preliminarySummaries,
        scenarioRuns: state.assignmentState.task06ScenarioRuns,
        automatedTestCoverage: [
          'Gross = quantity * unit_price',
          'Net = gross - discount',
          'Exact repeated line flagged for review without double-counting',
          'Identical basket with distinct transaction & customer IDs retained as two sales',
          'COLLEGE_EVENT included in total sales and segmented separately',
          'Confirmed zero-sales report treated as zero; missing report treated as unknown',
          'Consecutive Week 1 and Week 2 boundaries',
          'Filter propagation, persistence round-trip, raw immutability, CSV formula neutralization, Task 07 exports',
        ],
      },
      null,
      2
    )
  );

  // Build Excel workbook inside ZIP
  const wb = XLSX.utils.book_new();
  const sheets: { name: string; rows: Record<string, unknown>[] }[] = [
    { name: 'Store_Master', rows: state.stores as unknown as Record<string, unknown>[] },
    {
      name: 'Product_Master',
      rows: state.products.map((p) => ({
        product_id: p.product_id,
        product_name: p.product_name,
        unit: p.unit,
        list_price_inr: p.list_price_inr,
      })),
    },
    {
      name: 'Sales_Raw',
      rows: state.rawSales.map((r) => ({
        raw_record_id: r.raw_record_id,
        transaction_id: r.transaction_id,
        sale_date: r.raw_sale_date,
        store_id: r.store_id,
        customer_id: r.customer_id,
        channel: r.channel,
        product_id: r.product_id,
        quantity: r.quantity,
        unit_price_inr: r.unit_price_inr,
        gross_amount_inr: r.gross_amount_inr,
        discount_inr: r.discount_inr,
        net_amount_inr: r.net_amount_inr,
        order_type: r.order_type,
        source_file: r.source_file,
      })),
    },
    { name: 'Daily_Report_Log', rows: state.dailyReports as unknown as Record<string, unknown>[] },
    { name: 'Correction_Log', rows: state.correctionLog as unknown as Record<string, unknown>[] },
  ];
  for (const s of sheets) {
    const safeRows = s.rows.length > 0 ? s.rows.map(sanitizeRowForExport) : [{ notice: 'Empty' }];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(safeRows), s.name);
  }
  const xlsxBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  zip.file('RetailBrain_Evidence_Workbook.xlsx', xlsxBuf);

  const bytes = await zip.generateAsync({ type: 'uint8array' });
  return { filename, zip, bytes };
}

export async function exportEvidencePackageZip(state: WorkspaceState): Promise<string> {
  const { filename, bytes } = await buildEvidencePackageZipData(state);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return filename;
}
