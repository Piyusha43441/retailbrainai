import type { WorkspaceState } from '../types/retail';
import { deriveTwoWeekRanges } from './calculations';
import { round2 } from './validationEngine';

export interface DiagnosticCheckResult {
  id: string;
  label: string;
  status: 'PASS' | 'WARN' | 'FAIL';
  detail: string;
}

export interface DiagnosticHealthInput {
  ok: boolean;
  geminiConfigured: boolean;
  primaryModel?: string;
  fallbackModel?: string;
}

/**
 * Runs deterministic workspace integrity & runtime diagnostic checks with zero fabricated metrics.
 */
export function runWorkspaceDiagnostics(
  state: WorkspaceState,
  storageEngine: 'IndexedDB' | 'localStorage' | 'None',
  health: DiagnosticHealthInput
): DiagnosticCheckResult[] {
  const checks: DiagnosticCheckResult[] = [];

  // 1. Initialization & sample-isolation check
  if (!state.initialized) {
    checks.push({
      id: 'init_origin',
      label: 'Workspace Initialization & Isolation',
      status: 'WARN',
      detail: 'Workspace is currently empty. Load the sample dataset or upload a CSV/Excel file.',
    });
  } else if (state.datasetOrigin === 'USER_UPLOAD') {
    const sampleBatchPresent = state.importBatches.some((b) => b.dataset_origin === 'SAMPLE');
    const flaggedSampleProfile = state.businessProfile.isSampleData;
    checks.push({
      id: 'init_origin',
      label: 'Workspace Initialization & Isolation',
      status: sampleBatchPresent || flaggedSampleProfile ? 'FAIL' : 'PASS',
      detail:
        sampleBatchPresent || flaggedSampleProfile
          ? 'Sample metadata flag or batch leaked into USER_UPLOAD workspace.'
          : `User dataset "${state.businessProfile.businessName}" is cleanly isolated from sample data.`,
    });
  } else {
    checks.push({
      id: 'init_origin',
      label: 'Workspace Initialization & Isolation',
      status: 'PASS',
      detail: `Sample dataset "${state.businessProfile.businessName}" initialized cleanly.`,
    });
  }

  // 2. Raw-to-validated parity (no silent row drops)
  const parityOk = state.rawSales.length === state.validatedSales.length;
  checks.push({
    id: 'raw_parity',
    label: 'Raw-to-Validated Row Parity',
    status: parityOk ? 'PASS' : 'FAIL',
    detail: parityOk
      ? `${state.rawSales.length} raw row(s) map 1:1 to ${state.validatedSales.length} validated row(s).`
      : `Mismatch: ${state.rawSales.length} raw rows vs ${state.validatedSales.length} validated rows.`,
  });

  // 3. Arithmetic formula reconciliation on all included rows
  const included = state.validatedSales.filter((v) => v.included_in_totals);
  const badFormulaRows = included.filter((v) => {
    const expectedGross = round2(v.quantity * v.unit_price_inr);
    const expectedNet = round2(expectedGross - v.discount_inr);
    return (
      Math.abs(v.gross_amount_inr - expectedGross) > 0.01 ||
      Math.abs(v.net_amount_inr - expectedNet) > 0.01
    );
  });
  checks.push({
    id: 'formula_reconcile',
    label: 'Arithmetic Reconciliation (Net = Qty × Price − Discount)',
    status: badFormulaRows.length === 0 ? 'PASS' : 'FAIL',
    detail:
      badFormulaRows.length === 0
        ? `All ${included.length} included validated row(s) satisfy Gross and Net formulas exactly.`
        : `${badFormulaRows.length} included row(s) violate Gross/Net arithmetic (${badFormulaRows
            .slice(0, 3)
            .map((r) => r.transaction_id || r.raw_record_id)
            .join(', ')}).`,
  });

  // 4. Duplicate isolation
  const leakedDuplicates = included.filter(
    (v) =>
      v.validation_status === 'DUPLICATE_CANDIDATE' ||
      v.validation_status === 'EXCLUDED' ||
      v.user_decision === 'EXCLUDED_DUPLICATE'
  );
  checks.push({
    id: 'duplicate_isolation',
    label: 'Duplicate Exclusion Guard',
    status: leakedDuplicates.length === 0 ? 'PASS' : 'FAIL',
    detail:
      leakedDuplicates.length === 0
        ? 'No pending duplicate candidate or excluded row is included in analytical totals.'
        : `${leakedDuplicates.length} duplicate/excluded row(s) are still marked included_in_totals.`,
  });

  // 5. Missing vs confirmed zero-sales report distinction
  const conflictingReports = state.dailyReports.filter(
    (r) => r.report_status === 'Missing' && r.sales_status !== 'Unknown'
  );
  const missingCount = state.dailyReports.filter(
    (r) => r.report_status === 'Missing' || r.sales_status === 'Unknown'
  ).length;
  const zeroCount = state.dailyReports.filter(
    (r) => r.sales_status === 'Confirmed zero sales' && r.report_status !== 'Missing'
  ).length;
  checks.push({
    id: 'missing_vs_zero',
    label: 'Missing vs. Confirmed Zero-Sales Integrity',
    status: conflictingReports.length > 0 ? 'FAIL' : missingCount > 0 ? 'WARN' : 'PASS',
    detail:
      conflictingReports.length > 0
        ? `${conflictingReports.length} Missing report(s) have non-Unknown sales_status.`
        : `${missingCount} Missing (Unknown) and ${zeroCount} Confirmed zero-sales report(s) tracked separately.`,
  });

  // 6. Referential integrity on included rows
  const storeIds = new Set(state.stores.map((s) => s.store_id));
  const productIds = new Set(state.products.map((p) => p.product_id));
  const orphanRows = included.filter(
    (v) => !storeIds.has(v.store_id) || !productIds.has(v.product_id)
  );
  checks.push({
    id: 'ref_integrity',
    label: 'Store & Product Referential Integrity',
    status: orphanRows.length === 0 ? 'PASS' : 'FAIL',
    detail:
      orphanRows.length === 0
        ? `All ${included.length} included row(s) match ${state.stores.length} store(s) and ${state.products.length} product(s).`
        : `${orphanRows.length} included row(s) reference a missing store_id or product_id.`,
  });

  // 7. Date range & non-overlapping two-week boundaries
  const start = state.businessProfile.reportingPeriodStart;
  const end = state.businessProfile.reportingPeriodEnd;
  const dateRangeValid = !state.initialized || (Boolean(start) && Boolean(end) && start <= end);
  const ranges = start && end && start <= end ? deriveTwoWeekRanges(start, end) : null;
  const weeksDisjoint = !ranges || ranges.week1End < ranges.week2Start;
  const invalidIncludedDates = included.filter((v) => !/^\d{4}-\d{2}-\d{2}$/.test(v.sale_date));
  checks.push({
    id: 'date_bounds',
    label: 'Date Range & Weekly Boundary Integrity',
    status: dateRangeValid && weeksDisjoint && invalidIncludedDates.length === 0 ? 'PASS' : 'FAIL',
    detail:
      !dateRangeValid
        ? `Invalid reporting period (${start || 'unset'} to ${end || 'unset'}).`
        : !weeksDisjoint
          ? `Week 1 (${ranges?.week1End}) overlaps Week 2 (${ranges?.week2Start}).`
          : invalidIncludedDates.length > 0
            ? `${invalidIncludedDates.length} included row(s) have non-ISO sale dates.`
            : start && end
              ? `Period ${start} to ${end} with disjoint Week 1 / Week 2 boundaries.`
              : 'No reporting period set yet.',
  });

  // 8. Persistence & assistant readiness (supports both full-stack and static/EdgeOne Pages hosting)
  const runtimeLabel = health.ok
    ? 'Full-Stack Server Online'
    : 'Static / Browser-Only (no backend required)';
  const assistantLabel = health.geminiConfigured
    ? `Built-In Local Engine + Optional Gemini (${health.primaryModel ?? 'gemini-3.5-flash-lite'})`
    : 'Built-In Local Engine (instant, zero API keys or tokens)';
  checks.push({
    id: 'runtime_health',
    label: 'Runtime, Assistant & Persistence Readiness',
    status: storageEngine === 'None' ? 'WARN' : 'PASS',
    detail: `Runtime: ${runtimeLabel} · Storage: ${storageEngine} · Assistant: ${assistantLabel}.`,
  });

  return checks;
}
