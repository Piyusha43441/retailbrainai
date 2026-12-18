import { useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  computeQualityMetrics,
  computeSummaryMetrics,
  computeWeeklyVerification,
  deriveTwoWeekRanges,
} from '../utils/calculations';
import { exportRowsToCsv, exportSheetsToExcel } from '../utils/excelUtils';
import { formatDateDisplay, formatInr } from '../utils/validationEngine';

type ReportType =
  | 'inventory'
  | 'import_summary'
  | 'data_quality'
  | 'duplicate_review'
  | 'missing_reports'
  | 'correction_audit'
  | 'weekly_verification'
  | 'store_comparison'
  | 'product_performance';

const REPORT_TYPES: { id: ReportType; title: string; description: string }[] = [
  {
    id: 'weekly_verification',
    title: 'Weekly Sales Verification',
    description: 'Week 1 vs Week 2 gross, discounts, net, event segmentation, and completeness caveats.',
  },
  {
    id: 'inventory',
    title: 'L0 Dataset Inventory',
    description: 'Overview of master tables, raw rows, validated rows, and reporting calendar scope.',
  },
  {
    id: 'import_summary',
    title: 'Import Summary',
    description: 'Batch history with original filenames, sheets, accepted, rejected, and warning counts.',
  },
  {
    id: 'data_quality',
    title: 'Data Quality Report',
    description: 'Five quality dimensions with transparent formulas and numerator/denominator counts.',
  },
  {
    id: 'duplicate_review',
    title: 'Duplicate Review Report',
    description: 'Exact duplicate candidates and similar distinct-ID baskets with review status.',
  },
  {
    id: 'missing_reports',
    title: 'Missing Report Register',
    description: 'Missing (unknown) vs confirmed zero-sales vs late daily store reports.',
  },
  {
    id: 'correction_audit',
    title: 'Correction Audit',
    description: 'Full audit trail of field corrections and review decisions with timestamps.',
  },
  {
    id: 'store_comparison',
    title: 'Store Comparison',
    description: 'Observed net sales, units, transactions, and completeness per store.',
  },
  {
    id: 'product_performance',
    title: 'Product Performance',
    description: 'Units, gross, discounts, and net sales across White Bread and Whole-Wheat Bread.',
  },
];

export function ReportsExportsView() {
  const { state, filters } = useWorkspace();
  const [selected, setSelected] = useState<ReportType>('weekly_verification');

  const summary = computeSummaryMetrics(
    state.validatedSales,
    state.dailyReports,
    state.stores,
    state.products,
    filters
  );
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
  const quality = computeQualityMetrics(
    state.rawSales,
    state.validatedSales,
    state.dailyReports,
    state.reviewItems,
    state.stores,
    state.businessProfile.reportingPeriodStart,
    state.businessProfile.reportingPeriodEnd
  );

  const buildReportRows = (type: ReportType): Record<string, unknown>[] => {
    switch (type) {
      case 'inventory':
        return [
          { Category: 'Business', Name: state.businessProfile.businessName, Count_Or_Value: state.businessProfile.city, Origin: state.datasetOrigin },
          { Category: 'Stores', Name: 'Store_Master', Count_Or_Value: state.stores.length, Origin: state.datasetOrigin },
          { Category: 'Products', Name: 'Product_Master', Count_Or_Value: state.products.length, Origin: state.datasetOrigin },
          { Category: 'Raw Sales', Name: 'Sales_Raw (Immutable)', Count_Or_Value: state.rawSales.length, Origin: state.datasetOrigin },
          { Category: 'Included Validated Lines', Name: 'Sales_Validated', Count_Or_Value: state.validatedSales.filter((v) => v.included_in_totals).length, Origin: state.datasetOrigin },
          { Category: 'Daily Reports', Name: 'Daily_Report_Log', Count_Or_Value: state.dailyReports.length, Origin: state.datasetOrigin },
          { Category: 'Missing Reports (Unknown)', Name: 'Missing Count', Count_Or_Value: summary.completeness.missingCount, Origin: state.datasetOrigin },
        ];
      case 'import_summary':
        return state.importBatches.map((b) => ({
          batch_id: b.batch_id,
          filename: b.filename,
          imported_at: b.imported_at,
          origin: b.dataset_origin,
          accepted_count: b.accepted_count,
          rejected_count: b.rejected_count,
          warning_count: b.warning_count,
        }));
      case 'data_quality':
        return quality.dimensions.map((d) => ({
          dimension: d.label,
          score_percent: d.percentage ?? 'N/A',
          numerator: d.numerator,
          denominator: d.denominator,
          formula: d.formula,
          notes: d.note,
        }));
      case 'duplicate_review':
        return state.reviewItems
          .filter(
            (r) =>
              r.category === 'EXACT_DUPLICATE_CANDIDATE' ||
              r.category === 'SIMILAR_DISTINCT_BASKET'
          )
          .map((r) => ({
            review_id: r.id,
            category: r.category,
            status: r.status,
            title: r.title,
            evidence: r.evidence,
            decision_note: r.decision_note,
          }));
      case 'missing_reports':
        return state.dailyReports
          .filter(
            (r) =>
              r.report_status === 'Missing' ||
              r.report_status === 'Late' ||
              r.sales_status === 'Confirmed zero sales'
          )
          .map((r) => ({
            report_id: r.report_id,
            business_date: r.business_date,
            store_id: r.store_id,
            report_status: r.report_status,
            sales_status: r.sales_status,
            received_at: r.received_at || 'Not received',
            notes: r.notes,
          }));
      case 'correction_audit':
        return state.correctionLog.map((c) => ({
          correction_id: c.correction_id,
          timestamp: c.timestamp,
          record_id: c.record_id,
          action: c.action,
          field: c.field,
          before_value: c.before_value,
          after_value: c.after_value,
          reason: c.reason,
        }));
      case 'weekly_verification':
        return [weekly.week1, weekly.week2].map((w) => ({
          week: w.weekLabel,
          period: `${w.startDate} to ${w.endDate}`,
          status: w.statusLabel,
          gross_inr: w.metrics.grossInr,
          discounts_inr: w.metrics.discountsInr,
          net_inr: w.metrics.netInr,
          units_sold: w.metrics.unitsSold,
          routine_net_inr: w.metrics.routineSales.netInr,
          college_event_net_inr: w.metrics.eventSales.netInr,
          excluded_lines: w.excludedRecords.length,
          missing_reports: w.metrics.completeness.missingCount,
          caveat: w.caveat,
        }));
      case 'store_comparison':
        return summary.salesByStore.map((s) => ({
          store_id: s.id,
          store_name: s.label,
          units_sold: s.unitsSold,
          transactions: s.transactionCount,
          gross_inr: s.grossInr,
          discounts_inr: s.discountsInr,
          net_inr: s.netInr,
          scope_complete: summary.completeness.isComplete ? 'Yes' : 'Observed Only (Check missing reports)',
        }));
      case 'product_performance':
        return summary.salesByProduct.map((p) => ({
          product_id: p.id,
          product_name: p.label,
          units_sold: p.unitsSold,
          transactions: p.transactionCount,
          gross_inr: p.grossInr,
          discounts_inr: p.discountsInr,
          net_inr: p.netInr,
        }));
    }
  };

  const rows = buildReportRows(selected);
  const activeMeta = REPORT_TYPES.find((r) => r.id === selected) ?? REPORT_TYPES[0];

  const handleExportFullBundle = () => {
    exportSheetsToExcel(
      REPORT_TYPES.map((r) => ({
        name: r.title.slice(0, 31),
        rows: buildReportRows(r.id),
      })),
      'RetailBrain_L0_Full_Report_Pack.xlsx'
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Reports &amp; Exports</h1>
          <p className="text-xs text-slate-600 mt-0.5">
            All exports match the current validated calculation ledger and include formula-injection neutralization
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportFullBundle}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          Export Full 9-Sheet Pack (.xlsx)
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        <div className="space-y-1.5">
          {REPORT_TYPES.map((rep) => (
            <button
              key={rep.id}
              type="button"
              onClick={() => setSelected(rep.id)}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg border text-xs transition-colors ${
                selected === rep.id
                  ? 'bg-slate-900 text-white border-slate-900 font-medium'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {rep.title}
            </button>
          ))}
        </div>

        <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">{activeMeta.title}</h2>
              <p className="text-xs text-slate-500 mt-0.5">{activeMeta.description}</p>
              <p className="text-[11px] text-slate-500 mt-1">
                Active Scope: {formatDateDisplay(filters.startDate)} – {formatDateDisplay(filters.endDate)} ·{' '}
                {summary.completeness.isComplete
                  ? 'Verified Complete'
                  : `Observed Only (${summary.completeness.missingCount} missing report)`}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => exportRowsToCsv(rows, `RetailBrain_${selected}.csv`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  exportSheetsToExcel(
                    [{ name: activeMeta.title, rows }],
                    `RetailBrain_${selected}.xlsx`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                Excel
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            {rows.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                No rows available for this report in the current workspace.
              </p>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    {Object.keys(rows[0]).map((col) => (
                      <th key={col} className="px-3 py-2 font-medium whitespace-nowrap">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r, idx) => (
                    <tr key={idx}>
                      {Object.entries(r).map(([k, v]) => (
                        <td key={k} className="px-3 py-2 text-slate-800 tabular-nums">
                          {k.endsWith('_inr') && typeof v === 'number' ? formatInr(v) : String(v ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
