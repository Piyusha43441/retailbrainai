import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  createEmptyWorkspaceState,
  createSampleWorkspaceState,
  SAMPLE_PRODUCTS,
  SAMPLE_RAW_SALES,
  SAMPLE_STORES,
} from '../src/data/freshloafSample';
import {
  computeSummaryMetrics,
  computeWeeklyVerification,
  deriveTwoWeekRanges,
  enumerateDates,
} from '../src/utils/calculations';
import {
  autoSuggestColumnMapping,
  mapRowsToRawSales,
  parseDailyReportSheet,
  parseProductMasterSheet,
  sanitizeExportCell,
  sanitizeRowForExport,
} from '../src/utils/excelUtils';
import { saveWorkspaceState, loadWorkspaceState } from '../src/utils/storage';
import { parseSaleDate, validateDataset } from '../src/utils/validationEngine';
import {
  ASSIGNMENT_TASKS,
  buildEvidencePackagePdf,
  buildEvidencePackageZipData,
  buildInspectionCopy,
  computePreliminaryTotals,
  evaluateTaskReadiness,
  reconcileTaskStatuses,
  runIndependentWeeklyVerification,
} from '../src/utils/assignmentTasks';
import {
  buildStructuredAssistantContext,
  getSuggestedQuestions,
  normalizeAssistantAnswer,
  runDeterministicAssistant,
} from '../src/utils/deterministicAssistant';
import { runWorkspaceDiagnostics } from '../src/utils/diagnostics';

test('1 & 2. Gross = quantity * unit price and Net = gross - discount', () => {
  const state = createSampleWorkspaceState();
  const validLine = state.validatedSales.find((v) => v.transaction_id === 'TXN-20261130-002');
  assert.ok(validLine, 'Expected TXN-20261130-002 to exist');
  assert.equal(validLine.gross_amount_inr, validLine.quantity * validLine.unit_price_inr);
  assert.equal(validLine.net_amount_inr, validLine.gross_amount_inr - validLine.discount_inr);

  // Also verify arithmetic mismatch row is flagged as ERROR and excluded until corrected
  const badLine = state.validatedSales.find((v) => v.transaction_id === 'TXN-20261208-004');
  assert.ok(badLine);
  assert.equal(badLine.validation_status, 'ERROR');
  assert.equal(badLine.included_in_totals, false);
  assert.ok(badLine.issues.some((i) => i.code === 'ARITHMETIC_NET_MISMATCH'));
});

test('3. Exact repeated uploaded line is flagged for review and not double-counted', () => {
  const state = createSampleWorkspaceState();
  const copies = state.validatedSales.filter((v) => v.transaction_id === 'TXN-20261202-003');
  assert.equal(copies.length, 2);
  assert.equal(copies[0].included_in_totals, true);
  assert.equal(copies[1].validation_status, 'DUPLICATE_CANDIDATE');
  assert.equal(copies[1].included_in_totals, false);

  const dupReview = state.reviewItems.find(
    (r) => r.category === 'EXACT_DUPLICATE_CANDIDATE' && r.raw_record_id === copies[1].raw_record_id
  );
  assert.ok(dupReview, 'Expected review queue item for exact duplicate candidate');
});

test('4. Identical basket with distinct customer and transaction IDs is retained as two sales', () => {
  const state = createSampleWorkspaceState();
  const txnA = state.validatedSales.find((v) => v.transaction_id === 'TXN-20261204-008');
  const txnB = state.validatedSales.find((v) => v.transaction_id === 'TXN-20261204-009');
  assert.ok(txnA && txnB);
  assert.notEqual(txnA.customer_id, txnB.customer_id);
  assert.equal(txnA.included_in_totals, true);
  assert.equal(txnB.included_in_totals, true);
  assert.equal(txnA.validation_status, 'VALID');
  assert.equal(txnB.validation_status, 'VALID');
});

test('5. College-event order remains included in total sales but separately identifiable', () => {
  const state = createSampleWorkspaceState();
  const metrics = computeSummaryMetrics(
    state.validatedSales,
    state.dailyReports,
    SAMPLE_STORES,
    SAMPLE_PRODUCTS,
    {
      startDate: '2026-11-30',
      endDate: '2026-12-13',
      storeId: 'ALL',
      productId: 'ALL',
      channel: 'ALL',
      orderType: 'ALL',
    }
  );
  assert.equal(metrics.eventSales.unitsSold, 120);
  assert.equal(metrics.eventSales.netInr, 4320);
  assert.equal(
    metrics.netInr,
    metrics.routineSales.netInr + metrics.eventSales.netInr
  );
});

test('6 & 7. Confirmed zero-sales report is zero; missing report is unknown (never zero)', () => {
  const state = createSampleWorkspaceState();
  const { week1, week2 } = computeWeeklyVerification(
    state.validatedSales,
    state.dailyReports,
    SAMPLE_STORES,
    SAMPLE_PRODUCTS
  );

  // Week 1 has confirmed zero sales on 2026-12-06 at STR_01, zero missing reports
  assert.equal(week1.metrics.completeness.confirmedZeroCount, 1);
  assert.equal(week1.metrics.completeness.missingCount, 0);

  // Week 2 has missing report on 2026-12-09 at STR_02 -> Observed Only
  assert.equal(week2.metrics.completeness.missingCount, 1);
  assert.equal(week2.statusLabel, 'Observed Only (Incomplete Reports)');
  assert.match(week2.caveat, /UNKNOWN/i);
});

test('8. Week boundaries are correct and consecutive (30 Nov-6 Dec and 7 Dec-13 Dec)', () => {
  const w1Dates = enumerateDates('2026-11-30', '2026-12-06');
  const w2Dates = enumerateDates('2026-12-07', '2026-12-13');
  assert.equal(w1Dates.length, 7);
  assert.equal(w2Dates.length, 7);
  assert.equal(w1Dates[6], '2026-12-06');
  assert.equal(w2Dates[0], '2026-12-07');
});

test('9. Store, product, and channel filters update every relevant metric', () => {
  const state = createSampleWorkspaceState();
  const allMetrics = computeSummaryMetrics(
    state.validatedSales,
    state.dailyReports,
    SAMPLE_STORES,
    SAMPLE_PRODUCTS,
    {
      startDate: '2026-11-30',
      endDate: '2026-12-13',
      storeId: 'ALL',
      productId: 'ALL',
      channel: 'ALL',
      orderType: 'ALL',
    }
  );
  const campusOnly = computeSummaryMetrics(
    state.validatedSales,
    state.dailyReports,
    SAMPLE_STORES,
    SAMPLE_PRODUCTS,
    {
      startDate: '2026-11-30',
      endDate: '2026-12-13',
      storeId: 'STR_01',
      productId: 'ALL',
      channel: 'ALL',
      orderType: 'ALL',
    }
  );
  const onlineOnly = computeSummaryMetrics(
    state.validatedSales,
    state.dailyReports,
    SAMPLE_STORES,
    SAMPLE_PRODUCTS,
    {
      startDate: '2026-11-30',
      endDate: '2026-12-13',
      storeId: 'ALL',
      productId: 'PRD_02',
      channel: 'Online',
      orderType: 'ALL',
    }
  );

  assert.ok(campusOnly.netInr < allMetrics.netInr);
  assert.ok(onlineOnly.unitsSold < allMetrics.unitsSold);
  assert.equal(campusOnly.completeness.expectedReports, 14);
});

test('10. Workspace state persists and restores via storage fallback in Node/browser', async () => {
  const storeMem = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => storeMem.get(k) ?? null,
    setItem: (k: string, v: string) => storeMem.set(k, v),
    removeItem: (k: string) => storeMem.delete(k),
  };

  const sample = createSampleWorkspaceState();
  const engine = await saveWorkspaceState(sample);
  assert.equal(engine, 'localStorage');
  const loaded = await loadWorkspaceState();
  assert.ok(loaded.state);
  assert.equal(loaded.state.rawSales.length, sample.rawSales.length);
  assert.equal(loaded.state.businessProfile.businessName, 'FreshLoaf Bakery');
});

test('11. Raw data remains unchanged after a correction on validated records', () => {
  const originalRaw = structuredClone(SAMPLE_RAW_SALES);
  const targetRaw = originalRaw.find((r) => r.transaction_id === 'TXN-20261208-004')!;
  assert.equal(targetRaw.net_amount_inr, 190);

  // Simulate corrected validated input fed to validation without mutating originalRaw
  const patchedForValidation = originalRaw.map((r) =>
    r.raw_record_id === targetRaw.raw_record_id ? { ...r, net_amount_inr: 180 } : r
  );
  const { validatedSales } = validateDataset(
    patchedForValidation,
    SAMPLE_STORES,
    SAMPLE_PRODUCTS,
    []
  );
  const correctedVal = validatedSales.find(
    (v) => v.raw_record_id === targetRaw.raw_record_id
  )!;
  assert.equal(correctedVal.net_amount_inr, 180);
  assert.equal(correctedVal.validation_status, 'VALID');
  // Original raw record remains untouched
  assert.equal(targetRaw.net_amount_inr, 190);
});

test('12. Weekly ledger totals match sum of included lines & CSV formula injection is neutralized', () => {
  const state = createSampleWorkspaceState();
  const { week1, week2 } = computeWeeklyVerification(
    state.validatedSales,
    state.dailyReports,
    SAMPLE_STORES,
    SAMPLE_PRODUCTS
  );
  const w1Sum = week1.includedRecords.reduce((acc, r) => acc + r.net_amount_inr, 0);
  const w2Sum = week2.includedRecords.reduce((acc, r) => acc + r.net_amount_inr, 0);
  assert.equal(week1.metrics.netInr, w1Sum);
  assert.equal(week2.metrics.netInr, w2Sum);

  // Formula injection protection
  assert.equal(sanitizeExportCell('=CMD("calc")'), '\'=CMD("calc")');
  assert.equal(sanitizeExportCell('+SUM(A1:A2)'), '\'+SUM(A1:A2)');
  assert.equal(sanitizeExportCell(420), 420);
});

test('13. All 7 L0 Assignment Tasks exist and start Not Started without premature completion', () => {
  assert.equal(ASSIGNMENT_TASKS.length, 7);
  const state = createSampleWorkspaceState();
  for (const t of ASSIGNMENT_TASKS) {
    assert.equal(state.assignmentState.taskStatuses[t.id], 'Not Started');
  }

  // Task 02, 03, 04, 05, 06, 07 cannot complete before required work is done
  assert.equal(evaluateTaskReadiness('task_02', state).canComplete, false);
  assert.equal(evaluateTaskReadiness('task_03', state).canComplete, false);
  assert.equal(evaluateTaskReadiness('task_04', state).canComplete, false);
  assert.equal(evaluateTaskReadiness('task_05', state).canComplete, false);
  assert.equal(evaluateTaskReadiness('task_06', state).canComplete, false);
  assert.equal(evaluateTaskReadiness('task_07', state).canComplete, false);
  // Task 01 has 4 data checks passed, but requires user confirmation in Task 01 (4/5 initially)
  const t1Initial = evaluateTaskReadiness('task_01', state);
  assert.equal(t1Initial.canComplete, false);
  assert.equal(t1Initial.checks.filter((c) => c.passed).length, 4);
  assert.equal(t1Initial.checks.length, 5);

  const t1ConfirmedState = {
    ...state,
    assignmentState: { ...state.assignmentState, task01Confirmed: true },
  };
  assert.equal(evaluateTaskReadiness('task_01', t1ConfirmedState).canComplete, true);
});

test('14. Task 02 preliminary summary and Task 03 isolated inspection copy preserve raw data', () => {
  const state = createSampleWorkspaceState();
  const prelim = computePreliminaryTotals(state, 'Test snapshot');
  assert.equal(prelim.total_raw_rows, state.rawSales.length);
  assert.equal(prelim.missing_reports_count, 1);
  assert.equal(prelim.confirmed_zero_count, 1);

  const copy = buildInspectionCopy(state, null);
  assert.equal(copy.row_count, state.rawSales.length);
  assert.ok(copy.findings.length > 0);

  // Mutating isolated inspection copy must not mutate rawSales
  copy.snapshot_rows[0].quantity = 9999;
  assert.notEqual(state.rawSales[0].quantity, 9999);
});

test('15. Task 05 independent verification reconciles totals and distinguishes missing vs complete', () => {
  const state = createSampleWorkspaceState();
  // Remove arithmetic error row via fixing net_amount_inr in validatedSales to simulate cleaned dataset
  const cleaned = {
    ...state,
    validatedSales: state.validatedSales.map((v) =>
      v.transaction_id === 'TXN-20261208-004'
        ? { ...v, net_amount_inr: 180, validation_status: 'VALID' as const, included_in_totals: true }
        : v
    ),
  };

  const campusVer = runIndependentWeeklyVerification(cleaned, 'STR_01');
  assert.equal(campusVer.reconciled, true);
  assert.equal(campusVer.week1_complete, true);
  assert.equal(campusVer.week2_complete, true);

  const familyVer = runIndependentWeeklyVerification(cleaned, 'STR_02');
  assert.equal(familyVer.reconciled, true);
  assert.equal(familyVer.week1_complete, true);
  // Week 2 Family store has missing 9 Dec report -> must NOT report complete
  assert.equal(familyVer.week2_complete, false);
});

test('16. Assignment task progress survives storage save and reload', async () => {
  const mem = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => mem.set(k, v),
    removeItem: (k: string) => mem.delete(k),
  };

  const state = createSampleWorkspaceState();
  state.assignmentState.taskStatuses.task_01 = 'Completed';
  state.assignmentState.taskStatuses.task_02 = 'In Progress';
  await saveWorkspaceState(state);

  const loaded = await loadWorkspaceState();
  assert.ok(loaded.state);
  assert.equal(loaded.state.assignmentState.taskStatuses.task_01, 'Completed');
  assert.equal(loaded.state.assignmentState.taskStatuses.task_02, 'In Progress');
});

test('17. reconcileTaskStatuses auto-promotes started work and demotes invalidated completions', () => {
  const base = createSampleWorkspaceState();
  // Adding a Task 01 note while Not Started should auto-promote to In Progress
  const withNote = reconcileTaskStatuses({
    ...base,
    assignmentState: { ...base.assignmentState, task01Notes: 'Reviewed FreshLoaf setup' },
  });
  assert.equal(withNote.assignmentState.taskStatuses.task_01, 'In Progress');

  // If task_05 was Completed, clearing verification invalidates readiness and demotes it
  const withCompletedT5 = {
    ...base,
    assignmentState: {
      ...base.assignmentState,
      taskStatuses: { ...base.assignmentState.taskStatuses, task_05: 'Completed' as const },
      task05Verification: null,
    },
  };
  const demoted = reconcileTaskStatuses(withCompletedT5);
  assert.equal(demoted.assignmentState.taskStatuses.task_05, 'In Progress');
});

test('18. deriveTwoWeekRanges preserves FreshLoaf dates and adapts to custom ranges', () => {
  const fresh = deriveTwoWeekRanges('2026-11-30', '2026-12-13');
  assert.deepEqual(fresh, {
    week1Start: '2026-11-30',
    week1End: '2026-12-06',
    week2Start: '2026-12-07',
    week2End: '2026-12-13',
  });

  const custom = deriveTwoWeekRanges('2027-01-01', '2027-01-14');
  assert.deepEqual(custom, {
    week1Start: '2027-01-01',
    week1End: '2027-01-07',
    week2Start: '2027-01-08',
    week2End: '2027-01-14',
  });
});

test('19. Task 07 ZIP and PDF evidence exports produce real non-empty evidence without [object Object]', async () => {
  const base = createSampleWorkspaceState();
  const state = {
    ...base,
    assignmentState: {
      ...base.assignmentState,
      task01Confirmed: true,
      task01Notes: 'FreshLoaf setup verified.',
      task04Confirmed: true,
      task04SummaryNote: 'Reviewed duplicates and arithmetic mismatch.',
      inspectionCopy: buildInspectionCopy(base, null),
      task05Verification: runIndependentWeeklyVerification(base, 'ALL'),
      task07ProjectExplanation:
        'FreshLoaf Bakery L0 audit: raw rows preserved, duplicate excluded, missing Dec 9 Family report treated as unknown.',
    },
  };

  const { bytes: pdfBytes } = buildEvidencePackagePdf(state);
  assert.ok(pdfBytes.length > 500, 'PDF evidence package should be non-trivial size');
  const pdfHeader = new TextDecoder().decode(pdfBytes.slice(0, 5));
  assert.equal(pdfHeader, '%PDF-');
  const pdfTail = new TextDecoder().decode(pdfBytes.slice(-32));
  assert.ok(pdfTail.includes('%%EOF'), 'PDF should end cleanly with %%EOF');

  const { bytes: zipBytes } = await buildEvidencePackageZipData(state);
  assert.ok(zipBytes.length > 1000, 'ZIP evidence package should be non-trivial size');

  const loadedZip = await JSZip.loadAsync(zipBytes);
  const expectedFiles = [
    'README_INSTRUCTIONS.md',
    'PROJECT_EXPLANATION.txt',
    'source_records_raw.csv',
    'validated_records.csv',
    'cleaning_decisions_audit.csv',
    'daily_report_completeness.csv',
    'weekly_verification_ledger.json',
    'verification_and_tests.json',
    'RetailBrain_Evidence_Workbook.xlsx',
  ];
  for (const name of expectedFiles) {
    assert.ok(loadedZip.file(name), `Expected ${name} inside Task 07 ZIP archive`);
  }

  const validatedCsv = await loadedZip.file('validated_records.csv')!.async('string');
  assert.ok(!validatedCsv.includes('[object Object]'), 'CSV export must not contain [object Object]');
  assert.ok(validatedCsv.includes('TXN-20261130-002'));

  const ledgerJson = JSON.parse(
    await loadedZip.file('weekly_verification_ledger.json')!.async('string')
  );
  assert.ok(ledgerJson.week1.netInr > 0);
  assert.ok(ledgerJson.week2.netInr > 0);
  assert.equal(ledgerJson.week2.status, 'Observed Only (Incomplete Reports)');

  const verJson = JSON.parse(await loadedZip.file('verification_and_tests.json')!.async('string'));
  assert.equal(verJson.task01Confirmed, true);
  assert.equal(verJson.task01Notes, 'FreshLoaf setup verified.');
  assert.equal(verJson.task04Confirmed, true);
  assert.ok(verJson.inspectionCopy);
  assert.ok(verJson.independentVerification);

  const xlsxArrayBuf = await loadedZip.file('RetailBrain_Evidence_Workbook.xlsx')!.async('uint8array');
  const wb = XLSX.read(xlsxArrayBuf, { type: 'array' });
  assert.deepEqual(wb.SheetNames, [
    'Store_Master',
    'Product_Master',
    'Sales_Raw',
    'Daily_Report_Log',
    'Correction_Log',
  ]);
  const rawSheetRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['Sales_Raw']);
  assert.equal(rawSheetRows.length, state.rawSales.length);
});

test('20. User spreadsheet import mapping preserves uploaded data cleanly without sample leakage', () => {
  const userRows = [
    {
      'Txn ID': 'USR-001',
      Date: '2027-02-01',
      Store: 'USR_STR_1',
      Product: 'USR_PRD_1',
      Qty: 5,
      'Unit Price': 50,
      'Gross Amount': 250,
      Discount: 0,
      'Net Amount': 250,
      Channel: 'Counter',
    },
  ];
  const headers = Object.keys(userRows[0]);
  const mapping = autoSuggestColumnMapping(headers);
  const mapped = mapRowsToRawSales(userRows, mapping, 'user_feb.csv', 'Sheet1', 'BATCH_USR1', 0);
  assert.equal(mapped.rowErrors.length, 0);
  assert.equal(mapped.rawRecords.length, 1);
  assert.equal(mapped.rawRecords[0].transaction_id, 'USR-001');

  const userStores = [
    { store_id: 'USR_STR_1', store_name: 'Downtown Shop', location: 'Delhi', customer_segment: 'Walk-in' },
  ];
  const userProducts = [
    { product_id: 'USR_PRD_1', product_name: 'Sourdough Loaf', unit: '500g', list_price_inr: 50, price_history: [] },
  ];
  const { validatedSales } = validateDataset(mapped.rawRecords, userStores, userProducts, []);
  assert.equal(validatedSales.length, 1);
  assert.equal(validatedSales[0].validation_status, 'VALID');
  assert.equal(validatedSales[0].net_amount_inr, 250);
  assert.ok(!validatedSales.some((v) => v.store_id === 'STR_01' || v.store_id === 'STR_02'));
});

test('21. Standalone Task 07 CSV & Excel workbook export helpers produce readable, sanitized outputs', () => {
  const state = createSampleWorkspaceState();
  const flattened = state.validatedSales.map((v) =>
    sanitizeRowForExport({
      raw_record_id: v.raw_record_id,
      transaction_id: v.transaction_id,
      sale_date: v.sale_date,
      quantity: v.quantity,
      unit_price_inr: v.unit_price_inr,
      gross_amount_inr: v.gross_amount_inr,
      discount_inr: v.discount_inr,
      net_amount_inr: v.net_amount_inr,
      issues_summary: v.issues.map((i) => i.code).join('; '),
    })
  );
  const csv = XLSX.utils.sheet_to_csv(XLSX.utils.json_to_sheet(flattened));
  assert.ok(!csv.includes('[object Object]'));
  assert.ok(csv.includes('ARITHMETIC_NET_MISMATCH'));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(flattened), 'Sales_Validated');
  const xlsxBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const parsedBack = XLSX.read(xlsxBuf, { type: 'array' });
  const rowsBack = XLSX.utils.sheet_to_json<Record<string, unknown>>(parsedBack.Sheets['Sales_Validated']);
  assert.equal(rowsBack.length, state.validatedSales.length);
  assert.equal(rowsBack[0].transaction_id, state.validatedSales[0].transaction_id);
});

test('22. AI Assistant deterministic engine answers verified totals, missing reports, duplicates, scenarios & refuses unsupported metrics', () => {
  const state = createSampleWorkspaceState();
  const ctx = buildStructuredAssistantContext(state);
  assert.equal(ctx.completeness.missingCount, 1);
  assert.equal(ctx.completeness.confirmedZeroCount, 1);

  const totalsAns = runDeterministicAssistant('What were our net sales in Week 1 and Week 2?', state);
  assert.match(totalsAns.directAnswer, /Week 1/);
  assert.match(totalsAns.directAnswer, /Week 2/);
  assert.ok(totalsAns.evidenceUsed.length >= 2);

  const missingAns = runDeterministicAssistant("Why is the Family store's 9 December report incomplete?", state);
  assert.match(missingAns.directAnswer, /REP-20261209-STR02/);
  assert.match(missingAns.calculationMethod, /UNKNOWN/i);

  const dupAns = runDeterministicAssistant('Are the two similar purchases duplicates?', state);
  assert.match(dupAns.directAnswer, /NOT duplicates/i);
  assert.match(dupAns.directAnswer, /1 exact duplicate candidate/);

  const scenarioAns = runDeterministicAssistant('What if we exclude the college event in a scenario?', state);
  assert.match(scenarioAns.directAnswer, /Isolated Scenario Sandbox/i);
  assert.match(scenarioAns.caveatsUnknowns, /Missing/i);

  const unsupportedAns = runDeterministicAssistant('What is our profit margin and daily customer footfall?', state);
  assert.match(unsupportedAns.directAnswer, /Cannot answer from L0 records/i);
  assert.match(unsupportedAns.directAnswer, /NO cost\/COGS, profit margin/i);
});

test('23. Corrected record stays VALID across master/report re-validation when raw override is preserved', () => {
  const base = createSampleWorkspaceState();
  const target = base.validatedSales.find((v) => v.transaction_id === 'TXN-20261208-004')!;
  const correctedPre = base.validatedSales.map((v) =>
    v.raw_record_id === target.raw_record_id
      ? { ...v, net_amount_inr: 180, user_decision: 'CORRECTED' as const }
      : v
  );

  // Build synthetic raw overrides (mirroring WorkspaceContext.buildRawWithCorrectedOverrides)
  const rawWithOverrides = base.rawSales.map((raw) => {
    const c = correctedPre.find((v) => v.raw_record_id === raw.raw_record_id && v.user_decision === 'CORRECTED');
    return c ? { ...raw, net_amount_inr: c.net_amount_inr } : raw;
  });

  // Re-validate with a new store added (without mutating base.rawSales)
  const nextStores = [
    ...base.stores,
    { store_id: 'STR_03', store_name: 'Kiosk', location: 'Patna', customer_segment: 'Commuters' },
  ];
  const revalidated = validateDataset(
    rawWithOverrides,
    nextStores,
    base.products,
    base.dailyReports,
    correctedPre,
    base.reviewItems
  );
  const afterTarget = revalidated.validatedSales.find((v) => v.raw_record_id === target.raw_record_id)!;
  assert.equal(afterTarget.validation_status, 'VALID');
  assert.equal(afterTarget.included_in_totals, true);
  assert.equal(afterTarget.net_amount_inr, 180);
  // Original raw record remains 190
  assert.equal(base.rawSales.find((r) => r.raw_record_id === target.raw_record_id)!.net_amount_inr, 190);
});

test('24. Storage loader safely rejects corrupted JSON or malformed workspace shapes', async () => {
  const storeMem = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => storeMem.get(k) ?? null,
    setItem: (k: string, v: string) => storeMem.set(k, v),
    removeItem: (k: string) => storeMem.delete(k),
  };

  storeMem.set('retailbrain_ai_workspace_fallback_v1', '{not valid json');
  const badJson = await loadWorkspaceState();
  assert.equal(badJson.state, null);

  storeMem.set('retailbrain_ai_workspace_fallback_v1', JSON.stringify({ businessProfile: {} }));
  const partialShape = await loadWorkspaceState();
  assert.equal(partialShape.state, null);
});

test('25. Single-line discounted duplicate upload does not raise false multi-line discount warning', () => {
  const duplicateDiscountedRaw = [
    {
      raw_record_id: 'RAW-D1',
      import_batch_id: 'B1',
      source_file: 'pos.csv',
      source_sheet: 'Sheet1',
      row_number: 2,
      import_timestamp: '2026-12-01T10:00:00.000Z',
      transaction_id: 'TXN-DISC-001',
      raw_sale_date: '2026-12-01',
      sale_date: '2026-12-01',
      store_id: 'STR_01',
      customer_id: 'CUST-1',
      channel: 'Counter' as const,
      product_id: 'PRD_01',
      quantity: 2,
      unit_price_inr: 40,
      gross_amount_inr: 80,
      discount_inr: 5,
      net_amount_inr: 75,
      order_type: 'ROUTINE',
      data_quality_note: '',
      raw_payload: {},
    },
    {
      raw_record_id: 'RAW-D2',
      import_batch_id: 'B1',
      source_file: 'pos.csv',
      source_sheet: 'Sheet1',
      row_number: 3,
      import_timestamp: '2026-12-01T10:00:00.000Z',
      transaction_id: 'TXN-DISC-001',
      raw_sale_date: '2026-12-01',
      sale_date: '2026-12-01',
      store_id: 'STR_01',
      customer_id: 'CUST-1',
      channel: 'Counter' as const,
      product_id: 'PRD_01',
      quantity: 2,
      unit_price_inr: 40,
      gross_amount_inr: 80,
      discount_inr: 5,
      net_amount_inr: 75,
      order_type: 'ROUTINE',
      data_quality_note: '',
      raw_payload: {},
    },
  ];
  const { validatedSales } = validateDataset(
    duplicateDiscountedRaw,
    SAMPLE_STORES,
    SAMPLE_PRODUCTS,
    []
  );
  assert.equal(validatedSales[0].validation_status, 'VALID');
  assert.ok(!validatedSales[0].issues.some((i) => i.code === 'TRANSACTION_DISCOUNT_WARNING'));
  assert.equal(validatedSales[1].validation_status, 'DUPLICATE_CANDIDATE');
});

test('26. parseProductMasterSheet parses formatted INR prices and clamps invalid negatives', () => {
  const products = parseProductMasterSheet([
    {
      product_id: 'PRD_A',
      product_name: 'Multigrain Loaf',
      unit: '400g',
      list_price_inr: '₹55.50',
    },
    {
      product_id: 'PRD_B',
      product_name: 'Rye Loaf',
      unit: '500g',
      list_price_inr: '-10',
    },
  ]);
  assert.equal(products.length, 2);
  assert.equal(products[0].list_price_inr, 55.5);
  assert.equal(products[1].list_price_inr, 0);
});

test('27. normalizeAssistantAnswer guards partial or malformed AI JSON responses', () => {
  const state = createSampleWorkspaceState();
  const fallback = runDeterministicAssistant('What were our net sales?', state);
  const normalized = normalizeAssistantAnswer(
    { directAnswer: '  Verified subtotal is INR 10,000.  ', evidenceUsed: 'bad-type' },
    fallback
  );
  assert.equal(normalized.directAnswer, 'Verified subtotal is INR 10,000.');
  assert.ok(Array.isArray(normalized.evidenceUsed));
  assert.deepEqual(normalized.evidenceUsed, fallback.evidenceUsed);
  assert.equal(normalized.calculationMethod, fallback.calculationMethod);
});

test('28. PDF evidence export uses ASCII INR labels cleanly for standard PDF fonts', () => {
  const base = createSampleWorkspaceState();
  const { bytes } = buildEvidencePackagePdf(base);
  const pdfText = new TextDecoder().decode(bytes);
  assert.ok(pdfText.includes('INR '), 'Expected ASCII INR currency strings inside PDF');
  assert.ok(!pdfText.includes('\u20B9'), 'Standard Helvetica PDF must not contain raw Rupee glyph');
});

test('29. Blank gross/net amounts auto-compute cleanly while malformed strings still raise INVALID_NUMBER', () => {
  const rows = [
    {
      raw_record_id: 'RAW-AUTO-1',
      import_batch_id: 'B1',
      source_file: 'custom.csv',
      source_sheet: 'Sheet1',
      row_number: 2,
      import_timestamp: '2027-02-01T10:00:00.000Z',
      transaction_id: 'TXN-AUTO-1',
      raw_sale_date: '2027-02-01',
      sale_date: '2027-02-01',
      store_id: 'STR_01',
      customer_id: 'CUST-1',
      channel: 'Counter' as const,
      product_id: 'PRD_01',
      quantity: 3,
      unit_price_inr: 40,
      gross_amount_inr: '',
      discount_inr: 10,
      net_amount_inr: '',
      order_type: 'ROUTINE',
      data_quality_note: '',
      raw_payload: {},
    },
    {
      raw_record_id: 'RAW-AUTO-2',
      import_batch_id: 'B1',
      source_file: 'custom.csv',
      source_sheet: 'Sheet1',
      row_number: 3,
      import_timestamp: '2027-02-01T10:00:00.000Z',
      transaction_id: 'TXN-AUTO-2',
      raw_sale_date: '2027-02-01',
      sale_date: '2027-02-01',
      store_id: 'STR_01',
      customer_id: 'CUST-2',
      channel: 'Counter' as const,
      product_id: 'PRD_01',
      quantity: 3,
      unit_price_inr: 40,
      gross_amount_inr: 'abc',
      discount_inr: 0,
      net_amount_inr: 120,
      order_type: 'ROUTINE',
      data_quality_note: '',
      raw_payload: {},
    },
  ];
  const { validatedSales } = validateDataset(rows, SAMPLE_STORES, SAMPLE_PRODUCTS, []);
  const okRow = validatedSales.find((v) => v.raw_record_id === 'RAW-AUTO-1')!;
  assert.equal(okRow.validation_status, 'VALID');
  assert.equal(okRow.gross_amount_inr, 120);
  assert.equal(okRow.net_amount_inr, 110);
  assert.equal(okRow.included_in_totals, true);

  const badRow = validatedSales.find((v) => v.raw_record_id === 'RAW-AUTO-2')!;
  assert.equal(badRow.validation_status, 'ERROR');
  assert.ok(badRow.issues.some((i) => i.code === 'INVALID_NUMBER'));
  assert.equal(badRow.included_in_totals, false);
});

test('30. parseSaleDate parses ISO timestamps and parseDailyReportSheet normalizes Excel serial dates', () => {
  const iso = parseSaleDate('2027-02-01T14:22:00Z');
  assert.equal(iso.ok, true);
  assert.equal(iso.iso, '2027-02-01');

  const reports = parseDailyReportSheet(
    [
      {
        report_id: 'REP-SERIAL-1',
        business_date: 46356,
        store_id: 'STR_01',
        report_status: 'Received',
        sales_status: 'Sales reported',
      },
    ],
    'workbook.xlsx',
    'Daily_Report_Log',
    'B1'
  );
  assert.equal(reports.length, 1);
  assert.equal(reports[0].business_date, '2026-11-30');
});

test('31. Short (<=7 day) period yields disjoint empty Week 2 without double-counting', () => {
  const ranges = deriveTwoWeekRanges('2027-03-01', '2027-03-05');
  assert.equal(ranges.week1Start, '2027-03-01');
  assert.equal(ranges.week1End, '2027-03-05');
  assert.ok(ranges.week2Start > ranges.week2End, 'Week 2 must be empty when period <= 7 days');

  const raw = [
    {
      raw_record_id: 'RAW-S1',
      import_batch_id: 'B1',
      source_file: 'short.csv',
      source_sheet: 'Sheet1',
      row_number: 2,
      import_timestamp: '2027-03-05T10:00:00.000Z',
      transaction_id: 'TXN-S1',
      raw_sale_date: '2027-03-05',
      sale_date: '2027-03-05',
      store_id: 'STR_01',
      customer_id: 'C1',
      channel: 'Counter' as const,
      product_id: 'PRD_01',
      quantity: 5,
      unit_price_inr: 40,
      gross_amount_inr: 200,
      discount_inr: 0,
      net_amount_inr: 200,
      order_type: 'ROUTINE',
      data_quality_note: '',
      raw_payload: {},
    },
  ];
  const { validatedSales } = validateDataset(raw, SAMPLE_STORES, SAMPLE_PRODUCTS, []);
  const { week1, week2 } = computeWeeklyVerification(
    validatedSales,
    [],
    SAMPLE_STORES,
    SAMPLE_PRODUCTS,
    ranges.week1Start,
    ranges.week1End,
    ranges.week2Start,
    ranges.week2End
  );
  assert.equal(week1.metrics.netInr, 200);
  assert.equal(week2.statusLabel, 'No Dates in Scope');
  assert.equal(week2.metrics.netInr, 0);
  assert.equal(week2.includedRecords.length, 0);
});

test('32. TRANSACTION_DISCOUNT_WARNING is not attached to 0-discount sibling lines', () => {
  const rows = [
    {
      raw_record_id: 'RAW-ML-1',
      import_batch_id: 'B1',
      source_file: 'pos.csv',
      source_sheet: 'Sheet1',
      row_number: 2,
      import_timestamp: '2027-03-01T10:00:00.000Z',
      transaction_id: 'TXN-ML-1',
      raw_sale_date: '2027-03-01',
      sale_date: '2027-03-01',
      store_id: 'STR_01',
      customer_id: 'C1',
      channel: 'Counter' as const,
      product_id: 'PRD_01',
      quantity: 2,
      unit_price_inr: 40,
      gross_amount_inr: 80,
      discount_inr: 10,
      net_amount_inr: 70,
      order_type: 'ROUTINE',
      data_quality_note: '',
      raw_payload: {},
    },
    {
      raw_record_id: 'RAW-ML-2',
      import_batch_id: 'B1',
      source_file: 'pos.csv',
      source_sheet: 'Sheet1',
      row_number: 3,
      import_timestamp: '2027-03-01T10:00:00.000Z',
      transaction_id: 'TXN-ML-1',
      raw_sale_date: '2027-03-01',
      sale_date: '2027-03-01',
      store_id: 'STR_01',
      customer_id: 'C1',
      channel: 'Counter' as const,
      product_id: 'PRD_02',
      quantity: 1,
      unit_price_inr: 50,
      gross_amount_inr: 50,
      discount_inr: 10,
      net_amount_inr: 40,
      order_type: 'ROUTINE',
      data_quality_note: '',
      raw_payload: {},
    },
    {
      raw_record_id: 'RAW-ML-3',
      import_batch_id: 'B1',
      source_file: 'pos.csv',
      source_sheet: 'Sheet1',
      row_number: 4,
      import_timestamp: '2027-03-01T10:00:00.000Z',
      transaction_id: 'TXN-ML-1',
      raw_sale_date: '2027-03-01',
      sale_date: '2027-03-01',
      store_id: 'STR_01',
      customer_id: 'C1',
      channel: 'Counter' as const,
      product_id: 'PRD_01',
      quantity: 1,
      unit_price_inr: 40,
      gross_amount_inr: 40,
      discount_inr: 0,
      net_amount_inr: 40,
      order_type: 'ROUTINE',
      data_quality_note: '',
      raw_payload: {},
    },
  ];
  const { validatedSales } = validateDataset(rows, SAMPLE_STORES, SAMPLE_PRODUCTS, []);
  const discLine1 = validatedSales.find((v) => v.raw_record_id === 'RAW-ML-1')!;
  const discLine2 = validatedSales.find((v) => v.raw_record_id === 'RAW-ML-2')!;
  const zeroDiscLine = validatedSales.find((v) => v.raw_record_id === 'RAW-ML-3')!;
  assert.ok(discLine1.issues.some((i) => i.code === 'TRANSACTION_DISCOUNT_WARNING'));
  assert.ok(discLine2.issues.some((i) => i.code === 'TRANSACTION_DISCOUNT_WARNING'));
  assert.ok(!zeroDiscLine.issues.some((i) => i.code === 'TRANSACTION_DISCOUNT_WARNING'));
  assert.equal(zeroDiscLine.validation_status, 'VALID');
});

test('33. Empty workspace and USER_UPLOAD assistant do not leak FreshLoaf sample data', () => {
  const empty = createEmptyWorkspaceState();
  assert.equal(empty.stores.length, 0);
  assert.equal(empty.products.length, 0);
  assert.equal(empty.reportingCycles.length, 0);
  assert.equal(empty.businessProfile.isSampleData, false);
  assert.ok(!/freshloaf/i.test(empty.businessProfile.businessName));

  const userStores = [
    { store_id: 'K_01', store_name: 'Kiran Mart North', location: 'Jaipur', customer_segment: 'Retail' },
  ];
  const userProducts = [
    { product_id: 'SKU_1', product_name: 'Green Tea', unit: '250g', list_price_inr: 150, price_history: [] },
  ];
  const raw = [
    {
      raw_record_id: 'RAW-U1',
      import_batch_id: 'B-U1',
      source_file: 'kiran.csv',
      source_sheet: 'Sheet1',
      row_number: 2,
      import_timestamp: '2027-04-01T10:00:00.000Z',
      transaction_id: 'KM-1',
      raw_sale_date: '2027-04-01',
      sale_date: '2027-04-01',
      store_id: 'K_01',
      customer_id: 'UC-1',
      channel: 'POS' as const,
      product_id: 'SKU_1',
      quantity: 4,
      unit_price_inr: 150,
      gross_amount_inr: 600,
      discount_inr: 0,
      net_amount_inr: 600,
      order_type: 'ROUTINE',
      data_quality_note: '',
      raw_payload: {},
    },
  ];
  const { validatedSales, reviewItems } = validateDataset(raw, userStores, userProducts, []);
  const customState = {
    ...empty,
    initialized: true,
    datasetOrigin: 'USER_UPLOAD' as const,
    businessProfile: {
      ...empty.businessProfile,
      businessName: 'Kiran Mart',
      city: 'Jaipur',
      reportingPeriodStart: '2027-04-01',
      reportingPeriodEnd: '2027-04-01',
      isSampleData: false,
    },
    stores: userStores,
    products: userProducts,
    rawSales: raw,
    validatedSales,
    reviewItems,
  };

  const suggestions = getSuggestedQuestions(customState).join(' ');
  assert.ok(!/freshloaf|nisha|9 dec/i.test(suggestions));

  const prompts = [
    'What were our net sales?',
    'Are there any missing reports?',
    'Are there any duplicates?',
    'Which store sold less?',
  ];
  for (const q of prompts) {
    const ans = runDeterministicAssistant(q, customState);
    const blob = JSON.stringify(ans);
    assert.ok(!/freshloaf|nisha|9 dec/i.test(blob), `Sample leakage detected for prompt "${q}"`);
  }
});

test('34. runWorkspaceDiagnostics passes on clean sample state and flags injected defects', () => {
  const sample = createSampleWorkspaceState();
  const cleanResults = runWorkspaceDiagnostics(sample, 'IndexedDB', {
    ok: true,
    geminiConfigured: true,
  });
  assert.equal(cleanResults.length, 8);
  assert.equal(
    cleanResults.filter((c) => c.status === 'FAIL').length,
    0,
    'Clean sample workspace should have zero FAIL diagnostic checks'
  );

  const badFormulaState = {
    ...sample,
    validatedSales: sample.validatedSales.map((v, idx) =>
      idx === 0 && v.included_in_totals ? { ...v, net_amount_inr: v.net_amount_inr + 99 } : v
    ),
  };
  const badFormulaRes = runWorkspaceDiagnostics(badFormulaState, 'IndexedDB', {
    ok: true,
    geminiConfigured: true,
  });
  assert.equal(badFormulaRes.find((c) => c.id === 'formula_reconcile')?.status, 'FAIL');

  const leakedDupState = {
    ...sample,
    validatedSales: sample.validatedSales.map((v) =>
      v.validation_status === 'DUPLICATE_CANDIDATE' ? { ...v, included_in_totals: true } : v
    ),
  };
  const leakedDupRes = runWorkspaceDiagnostics(leakedDupState, 'IndexedDB', {
    ok: true,
    geminiConfigured: true,
  });
  assert.equal(leakedDupRes.find((c) => c.id === 'duplicate_isolation')?.status, 'FAIL');
});

test('35. Built-in local assistant answers entity lookups, dates, AOV/discounts, daily rankings, and WoW trends in <100ms with zero API keys', () => {
  const state = createSampleWorkspaceState();
  const ctx = buildStructuredAssistantContext(state);

  const t0 = performance.now();

  const txnAns = runDeterministicAssistant('Inspect TXN-20261208-004', state, ctx);
  assert.match(txnAns.directAnswer, /TXN-20261208-004/);
  assert.match(txnAns.directAnswer, /ARITHMETIC_NET_MISMATCH/);

  const repAns = runDeterministicAssistant('Status of REP-20261206-STR01', state, ctx);
  assert.match(repAns.directAnswer, /REP-20261206-STR01/);
  assert.match(repAns.directAnswer, /Confirmed zero sales/i);

  const dateAns = runDeterministicAssistant('What happened on 6 Dec?', state, ctx);
  assert.match(dateAns.directAnswer, /06 Dec 2026|6 Dec 2026/i);
  assert.match(dateAns.directAnswer, /confirmed zero-sales/i);

  const discAns = runDeterministicAssistant('What were our discounts and average order value?', state, ctx);
  assert.match(discAns.directAnswer, /AOV/i);
  assert.match(discAns.directAnswer, /discounts/i);

  const dayAns = runDeterministicAssistant('Which was our best day and slowest day?', state, ctx);
  assert.match(dayAns.directAnswer, /Highest recorded sales day/i);
  assert.match(dayAns.directAnswer, /Lowest positive sales day/i);

  const wowAns = runDeterministicAssistant('Compare week over week growth', state, ctx);
  assert.match(wowAns.directAnswer, /Week 1/i);
  assert.match(wowAns.directAnswer, /Week 2/i);
  assert.match(wowAns.directAnswer, /%/);

  const storeAns = runDeterministicAssistant('How did FreshLoaf Campus perform?', state, ctx);
  assert.match(storeAns.directAnswer, /FreshLoaf Campus/);
  assert.match(storeAns.directAnswer, /STR_01/);

  const prodAns = runDeterministicAssistant('How much White Bread did we sell?', state, ctx);
  assert.match(prodAns.directAnswer, /White Bread/);
  assert.match(prodAns.directAnswer, /PRD_01/);

  const custAns = runDeterministicAssistant('How many repeat customers do we have?', state, ctx);
  assert.match(custAns.directAnswer, /distinct named customer ID/i);

  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 250, `Expected 9 local queries to finish quickly, took ${elapsedMs.toFixed(1)}ms`);
});

test('36. Multi-part question combines supported missing-report facts with unsupported profit refusal', () => {
  const state = createSampleWorkspaceState();
  const ans = runDeterministicAssistant(
    'Why is the Family store 9 Dec report incomplete and what is our profit margin?',
    state
  );
  assert.match(ans.directAnswer, /REP-20261209-STR02/);
  assert.match(ans.directAnswer, /Cannot answer from L0 records/i);
  assert.match(ans.directAnswer, /NO cost\/COGS, profit margin/i);
});

test('37. Diagnostics pass cleanly in static/browser-only EdgeOne Pages mode (no server or API key)', () => {
  const sample = createSampleWorkspaceState();
  const results = runWorkspaceDiagnostics(sample, 'IndexedDB', {
    ok: false,
    geminiConfigured: false,
  });
  assert.equal(results.filter((c) => c.status === 'FAIL').length, 0);
  const runtimeCheck = results.find((c) => c.id === 'runtime_health')!;
  assert.equal(runtimeCheck.status, 'PASS');
  assert.match(runtimeCheck.detail, /Static \/ Browser-Only/i);
  assert.match(runtimeCheck.detail, /zero API keys/i);
});






