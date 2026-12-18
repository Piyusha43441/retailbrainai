import { useEffect, useState } from 'react';
import { Check, Download, HelpCircle, RotateCcw, X } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { computeQualityMetrics, enumerateDates } from '../utils/calculations';
import { exportRowsToCsv } from '../utils/excelUtils';
import { formatDateDisplay } from '../utils/validationEngine';

export function DataQualityCentre() {
  const { state, decideReviewItem, revertCorrection, updateDailyReport } = useWorkspace();
  const [activeTab, setActiveTab] = useState<'queue' | 'completeness' | 'audit'>('queue');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [notesByItem, setNotesByItem] = useState<Record<string, string>>({});

  useEffect(() => {
    setNotesByItem({});
  }, [state.datasetOrigin, state.rawSales.length]);

  const quality = computeQualityMetrics(
    state.rawSales,
    state.validatedSales,
    state.dailyReports,
    state.reviewItems,
    state.stores,
    state.businessProfile.reportingPeriodStart,
    state.businessProfile.reportingPeriodEnd
  );

  const filteredQueue = state.reviewItems.filter((item) => {
    if (categoryFilter === 'OPEN') {
      return item.status === 'PENDING' || item.status === 'NEEDS_INVESTIGATION';
    }
    if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
    return true;
  });

  const periodDates = enumerateDates(
    state.businessProfile.reportingPeriodStart,
    state.businessProfile.reportingPeriodEnd
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Data Quality &amp; Audit Centre</h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Transparent quality dimensions, duplicate review queue, completeness matrix, and reversible correction log
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-600 tabular-nums">
          <span>Open High Alerts: <strong className="text-red-700">{quality.openHighAlerts}</strong></span>
          <span>·</span>
          <span>Resolved: <strong className="text-emerald-700">{quality.resolvedAlerts}</strong></span>
        </div>
      </div>

      {/* Transparent 5-Dimension Quality Breakdown */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Diagnostic Quality Dimensions (Heuristic Only — Transparent Formulas)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{quality.overallFormula}</p>
          </div>
          <div className="text-right shrink-0">
            <span className="text-xs text-slate-500">Mean Heuristic Score</span>
            <div className="text-xl font-bold text-slate-900 tabular-nums">
              {quality.overallHeuristicScore !== null ? `${quality.overallHeuristicScore}%` : 'N/A'}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {quality.dimensions.map((d) => (
            <div key={d.key} className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-slate-800">{d.label}</span>
                  <span title={d.formula} className="text-slate-400 cursor-help">
                    <HelpCircle className="w-3.5 h-3.5" aria-label={d.formula} />
                  </span>
                </div>
                <div className="text-lg font-bold text-slate-900 tabular-nums mt-1.5">
                  {d.percentage !== null ? `${d.percentage}%` : 'N/A'}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    ({d.numerator}/{d.denominator})
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-slate-600 mt-2">{d.note}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        {[
          { id: 'queue', label: `Review Queue (${state.reviewItems.length})` },
          { id: 'completeness', label: 'Report Completeness Matrix' },
          { id: 'audit', label: `Correction Audit Log (${state.correctionLog.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id as 'queue' | 'completeness' | 'audit')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              activeTab === t.id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: REVIEW QUEUE */}
      {activeTab === 'queue' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter review queue"
              className="text-xs border border-slate-300 rounded-lg px-3 py-1.5 bg-white"
            >
              <option value="ALL">All Queue Items ({state.reviewItems.length})</option>
              <option value="OPEN">Open / Unresolved Only</option>
              <option value="EXACT_DUPLICATE_CANDIDATE">Exact Duplicate Candidates</option>
              <option value="SIMILAR_DISTINCT_BASKET">Similar Distinct Baskets</option>
              <option value="ARITHMETIC_MISMATCH">Arithmetic Mismatches</option>
              <option value="MISSING_REPORT">Missing Reports (Unknown)</option>
              <option value="ZERO_SALES_REPORT">Confirmed Zero-Sales Reports</option>
              <option value="COLLEGE_EVENT_ORDER">College Event Orders</option>
            </select>
          </div>

          <div className="space-y-3">
            {filteredQueue.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
                No items match this review filter.
              </div>
            ) : (
              filteredQueue.map((item) => (
                <div
                  key={item.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span
                          className={`font-semibold ${
                            item.severity === 'HIGH'
                              ? 'text-red-700'
                              : item.severity === 'MEDIUM'
                                ? 'text-amber-700'
                                : 'text-teal-700'
                          }`}
                        >
                          {item.severity}
                        </span>
                        <span>·</span>
                        <span className="font-mono">{item.category}</span>
                        <span>·</span>
                        <span>Status: <strong className="text-slate-900">{item.status}</strong></span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900 mt-1">{item.title}</h3>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400">
                      {item.raw_record_id}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <p className="font-semibold text-slate-800 mb-1">Evidence</p>
                      <p className="text-slate-600">{item.evidence}</p>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <p className="font-semibold text-slate-800 mb-1">Why Flagged</p>
                      <p className="text-slate-600">{item.why_flagged}</p>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <p className="font-semibold text-slate-800 mb-1">Suggested Action</p>
                      <p className="text-slate-600">{item.suggested_action}</p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
                    <input
                      type="text"
                      value={notesByItem[item.id] ?? item.decision_note}
                      onChange={(e) =>
                        setNotesByItem((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder="Add reason or audit comment..."
                      className="text-xs border border-slate-300 rounded-lg px-3 py-1.5 flex-1 bg-white"
                    />
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          decideReviewItem(
                            item.id,
                            'ACCEPTED',
                            notesByItem[item.id] ?? item.decision_note
                          )
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          decideReviewItem(
                            item.id,
                            'REJECTED',
                            notesByItem[item.id] ?? item.decision_note
                          )
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                      >
                        <X className="w-3.5 h-3.5" />
                        Reject
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          decideReviewItem(
                            item.id,
                            'NEEDS_INVESTIGATION',
                            notesByItem[item.id] ?? item.decision_note
                          )
                        }
                        className="px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100"
                      >
                        Needs Investigation
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: REPORT COMPLETENESS MATRIX */}
      {activeTab === 'completeness' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Daily Report Completeness Matrix (Store × Business Date)
              </h2>
              <p className="text-xs text-slate-500">
                Distinguishes Received, Late, Confirmed Zero Sales (₹0 verified), and Missing (Unknown sales).
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Business Date</th>
                  {state.stores.map((s) => (
                    <th key={s.store_id} className="px-3 py-2.5 font-medium">
                      {s.store_name} ({s.store_id})
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {periodDates.map((d) => (
                  <tr key={d}>
                    <td className="px-3 py-2.5 font-mono text-slate-900 whitespace-nowrap">
                      {formatDateDisplay(d)}
                    </td>
                    {state.stores.map((s) => {
                      const rep = state.dailyReports.find(
                        (r) => r.business_date === d && r.store_id === s.store_id
                      );
                      if (!rep) {
                        return (
                          <td key={s.store_id} className="px-3 py-2.5 text-red-700 font-medium">
                            Missing (No log row · Unknown)
                          </td>
                        );
                      }
                      const isMissing = rep.report_status === 'Missing' || rep.sales_status === 'Unknown';
                      const isZero = rep.sales_status === 'Confirmed zero sales';
                      const isLate = rep.report_status === 'Late';
                      return (
                        <td key={s.store_id} className="px-3 py-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <span
                                className={`font-semibold ${
                                  isMissing
                                    ? 'text-red-700'
                                    : isZero
                                      ? 'text-blue-700'
                                      : isLate
                                        ? 'text-amber-700'
                                        : 'text-emerald-700'
                                }`}
                              >
                                {rep.report_status} · {rep.sales_status}
                              </span>
                              <p className="text-[11px] text-slate-500 mt-0.5">{rep.notes}</p>
                            </div>
                            {isMissing && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateDailyReport(
                                    rep.report_id,
                                    {
                                      report_status: 'Late',
                                      sales_status: 'Confirmed zero sales',
                                      received_at: new Date().toISOString().slice(0, 16).replace('T', ' '),
                                      notes: 'Confirmed zero sales after manager follow-up.',
                                    },
                                    'Confirmed zero sales for missing report'
                                  )
                                }
                                className="px-2 py-1 text-[11px] border border-slate-300 rounded bg-white hover:bg-slate-50 whitespace-nowrap"
                              >
                                Mark Zero Sales
                              </button>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: CORRECTION AUDIT LOG */}
      {activeTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Correction &amp; Decision Audit Log</h2>
              <p className="text-xs text-slate-500">
                Every review decision and field correction is logged with before/after values while keeping raw imports untouched.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                exportRowsToCsv(
                  state.correctionLog as unknown as Record<string, unknown>[],
                  'RetailBrain_Correction_Audit_Log.csv'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export Correction Log
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Timestamp</th>
                  <th className="px-3 py-2">Record ID</th>
                  <th className="px-3 py-2">Action</th>
                  <th className="px-3 py-2">Field</th>
                  <th className="px-3 py-2">Before</th>
                  <th className="px-3 py-2">After</th>
                  <th className="px-3 py-2">Reason</th>
                  <th className="px-3 py-2 text-right">Revert</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.correctionLog.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-3 py-8 text-center text-slate-500">
                      No corrections or review decisions recorded yet.
                    </td>
                  </tr>
                ) : (
                  state.correctionLog.map((c) => (
                    <tr key={c.correction_id}>
                      <td className="px-3 py-2 font-mono text-slate-500">
                        {new Date(c.timestamp).toLocaleString('en-IN')}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-900">{c.record_id}</td>
                      <td className="px-3 py-2">{c.action}</td>
                      <td className="px-3 py-2 font-mono">{c.field}</td>
                      <td className="px-3 py-2 text-slate-500">{c.before_value}</td>
                      <td className="px-3 py-2 font-medium text-slate-900">{c.after_value}</td>
                      <td className="px-3 py-2 text-slate-600">{c.reason}</td>
                      <td className="px-3 py-2 text-right">
                        {c.reversible && (
                          <button
                            type="button"
                            onClick={() => revertCorrection(c.correction_id)}
                            className="inline-flex items-center gap-1 text-teal-700 hover:underline font-medium"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Undo
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
