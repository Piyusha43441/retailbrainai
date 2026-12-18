import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  Plus,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  buildInspectionCopy,
  computePreliminaryTotals,
} from '../../utils/assignmentTasks';
import { computeScopeCompleteness } from '../../utils/calculations';
import { formatDateDisplay, formatInr } from '../../utils/validationEngine';

interface Task01Props {
  onOpenImportModal: () => void;
}

export function Task01BusinessReports({ onOpenImportModal }: Task01Props) {
  const {
    state,
    updateBusinessProfile,
    addDailyReportEntry,
    setActiveRoute,
    updateAssignmentState,
    showToast,
  } = useWorkspace();

  const [bizName, setBizName] = useState(state.businessProfile.businessName);
  const [city, setCity] = useState(state.businessProfile.city);
  const [start, setStart] = useState(state.businessProfile.reportingPeriodStart);
  const [end, setEnd] = useState(state.businessProfile.reportingPeriodEnd);
  const [notes, setNotes] = useState(state.assignmentState.task01Notes);

  useEffect(() => {
    setBizName(state.businessProfile.businessName);
    setCity(state.businessProfile.city);
    setStart(state.businessProfile.reportingPeriodStart);
    setEnd(state.businessProfile.reportingPeriodEnd);
  }, [
    state.businessProfile.businessName,
    state.businessProfile.city,
    state.businessProfile.reportingPeriodStart,
    state.businessProfile.reportingPeriodEnd,
  ]);

  useEffect(() => {
    setNotes(state.assignmentState.task01Notes);
  }, [state.assignmentState.task01Notes]);

  // Create daily report form
  const [repDate, setRepDate] = useState(state.businessProfile.reportingPeriodEnd);
  const [repStore, setRepStore] = useState(state.stores[0]?.store_id ?? 'STR_01');
  const [repStatus, setRepStatus] = useState<'Received' | 'Missing' | 'Late'>('Received');
  const [repSalesStatus, setRepSalesStatus] = useState<
    'Sales reported' | 'Confirmed zero sales' | 'Unknown'
  >('Sales reported');
  const [repNotes, setRepNotes] = useState('');

  useEffect(() => {
    setRepDate(state.businessProfile.reportingPeriodEnd);
  }, [state.businessProfile.reportingPeriodEnd]);

  useEffect(() => {
    if (!state.stores.some((s) => s.store_id === repStore)) {
      setRepStore(state.stores[0]?.store_id ?? '');
    }
  }, [state.stores, repStore]);

  const completeness = computeScopeCompleteness(
    state.dailyReports,
    state.stores,
    state.businessProfile.reportingPeriodStart,
    state.businessProfile.reportingPeriodEnd,
    'ALL'
  );

  const schemaErrors = state.validatedSales.filter(
    (v) => v.validation_status === 'ERROR'
  ).length;

  return (
    <div className="space-y-6">
      {/* Business & Master Setup */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              1. Business Profile &amp; Reporting Scope
            </h3>
            <button
              type="button"
              onClick={() => setActiveRoute('stores_products')}
              className="text-xs font-medium text-teal-700 hover:underline"
            >
              Manage Stores &amp; Products
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">Business Name</label>
              <input
                type="text"
                value={bizName}
                onChange={(e) => setBizName(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">City</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">Period Start</label>
              <input
                type="date"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">Period End</label>
              <input
                type="date"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">Setup Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Document reporting assumptions or store notes..."
              className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                if (!start || !end || start > end) {
                  showToast('error', 'Reporting Period Start must be on or before Period End.');
                  return;
                }
                updateBusinessProfile({
                  businessName: bizName.trim() || state.businessProfile.businessName,
                  city: city.trim() || state.businessProfile.city,
                  reportingPeriodStart: start,
                  reportingPeriodEnd: end,
                });
                updateAssignmentState((prev) => ({
                  ...prev,
                  task01Notes: notes,
                  task01Confirmed: true,
                }));
              }}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
            >
              Save &amp; Confirm Business Setup
            </button>
            <span
              className={`text-[11px] font-medium ${
                state.assignmentState.task01Confirmed ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {state.assignmentState.task01Confirmed
                ? 'Task 01 Setup Confirmed'
                : 'Save setup to confirm Task 01'}
            </span>
          </div>
        </div>

        {/* Import & Schema Validation Status */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              2. Excel / CSV Import &amp; Schema Validation
            </h3>
            <button
              type="button"
              onClick={onOpenImportModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800"
            >
              <Upload className="w-3.5 h-3.5" />
              Import Excel / CSV
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-slate-500">Stores</span>
              <div className="text-lg font-bold tabular-nums mt-0.5">{state.stores.length}</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-slate-500">Products</span>
              <div className="text-lg font-bold tabular-nums mt-0.5">{state.products.length}</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-slate-500">Raw Rows</span>
              <div className="text-lg font-bold tabular-nums mt-0.5">{state.rawSales.length}</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-slate-500">Schema Errors</span>
              <div className="text-lg font-bold text-red-700 tabular-nums mt-0.5">
                {schemaErrors}
              </div>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
            <p className="font-semibold text-slate-800">Report Completeness Summary</p>
            <p className="text-slate-600 tabular-nums">
              Expected: {completeness.expectedReports} · Received: {completeness.receivedCount} ·
              Late: {completeness.lateCount} · Confirmed Zero: {completeness.confirmedZeroCount} ·{' '}
              <strong className="text-red-700">Missing (Unknown): {completeness.missingCount}</strong>
            </p>
          </div>
        </div>
      </div>

      {/* Create Daily Report */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900">
          3. Create or Update a Daily Store Report
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end">
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">Business Date</label>
            <input
              type="date"
              value={repDate}
              onChange={(e) => setRepDate(e.target.value)}
              className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">Store</label>
            <select
              value={repStore}
              onChange={(e) => setRepStore(e.target.value)}
              className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
            >
              {state.stores.map((s) => (
                <option key={s.store_id} value={s.store_id}>
                  {s.store_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">Report Status</label>
            <select
              value={repStatus}
              onChange={(e) => {
                const val = e.target.value as 'Received' | 'Missing' | 'Late';
                setRepStatus(val);
                if (val === 'Missing') setRepSalesStatus('Unknown');
              }}
              className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
            >
              <option value="Received">Received</option>
              <option value="Late">Late</option>
              <option value="Missing">Missing</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">Sales Status</label>
            <select
              value={repStatus === 'Missing' ? 'Unknown' : repSalesStatus}
              disabled={repStatus === 'Missing'}
              onChange={(e) =>
                setRepSalesStatus(
                  e.target.value as 'Sales reported' | 'Confirmed zero sales' | 'Unknown'
                )
              }
              className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white disabled:bg-slate-100 disabled:text-slate-500"
            >
              <option value="Sales reported">Sales reported</option>
              <option value="Confirmed zero sales">Confirmed zero sales</option>
              <option value="Unknown">Unknown</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">Notes</label>
            <input
              type="text"
              value={repNotes}
              onChange={(e) => setRepNotes(e.target.value)}
              placeholder="Report note..."
              className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              if (!repDate || !repStore) {
                showToast('error', 'Select a valid date and store.');
                return;
              }
              const cleanStore = repStore.replace(/[^A-Za-z0-9]/g, '');
              addDailyReportEntry({
                report_id: `REP-${repDate.replace(/-/g, '')}-${cleanStore}`,
                business_date: repDate,
                store_id: repStore,
                source_file: 'Manual_Report_Entry',
                report_status: repStatus,
                received_at:
                  repStatus === 'Missing'
                    ? ''
                    : new Date().toISOString().slice(0, 16).replace('T', ' '),
                submission_deadline: `${repDate} 10:00`,
                sales_status: repStatus === 'Missing' ? 'Unknown' : repSalesStatus,
                notes: repNotes.trim() || 'Added in Task 01 workspace',
              });
              setRepNotes('');
            }}
            className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" />
            Save Report
          </button>
        </div>
      </div>
    </div>
  );
}

export function Task02PreliminarySummary() {
  const { state, updateAssignmentState, showToast } = useWorkspace();
  const [summaryNote, setSummaryNote] = useState('');

  const livePrelim = computePreliminaryTotals(state, summaryNote);

  const handleSaveSnapshot = () => {
    const snap = computePreliminaryTotals(
      state,
      summaryNote.trim() || 'Combined preliminary raw totals prior to cleaning.'
    );
    updateAssignmentState((prev) => ({
      ...prev,
      preliminarySummaries: [snap, ...prev.preliminarySummaries],
    }));
    setSummaryNote('');
    showToast('success', `Saved dated preliminary summary ${snap.snapshot_id}.`);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Combined Preliminary Dataset (Immutable Raw Source Records)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Combines all imported source files without modifying original rows or excluding unreviewed duplicates yet.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-500">Combined Raw Rows</span>
            <div className="text-lg font-bold tabular-nums mt-0.5">{livePrelim.total_raw_rows}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-500">Preliminary Units</span>
            <div className="text-lg font-bold tabular-nums mt-0.5">{livePrelim.total_units}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-500">Preliminary Gross</span>
            <div className="text-lg font-bold tabular-nums mt-0.5">
              {formatInr(livePrelim.total_gross_inr)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-500">Preliminary Discounts</span>
            <div className="text-lg font-bold tabular-nums mt-0.5">
              {formatInr(livePrelim.total_discounts_inr)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-500">Preliminary Net</span>
            <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
              {formatInr(livePrelim.total_net_inr)}
            </div>
          </div>
        </div>

        <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
          Preliminary totals include uncleaned records from{' '}
          <strong>{livePrelim.source_files.join(', ') || '0 source files'}</strong> and observe{' '}
          <strong>{livePrelim.missing_reports_count}</strong> missing report(s). Do not treat these
          raw sums as final verified totals.
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={summaryNote}
            onChange={(e) => setSummaryNote(e.target.value)}
            placeholder="Optional note for this dated preliminary summary..."
            className="flex-1 text-xs border border-slate-300 rounded-lg px-3 py-2"
          />
          <button
            type="button"
            disabled={state.rawSales.length === 0}
            onClick={handleSaveSnapshot}
            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            Save Dated Preliminary Summary
          </button>
        </div>
      </div>

      {/* Saved Dated Snapshots */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">
          Saved Preliminary Summary History ({state.assignmentState.preliminarySummaries.length})
        </h3>
        {state.assignmentState.preliminarySummaries.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">
            No preliminary summary saved yet. Click &ldquo;Save Dated Preliminary Summary&rdquo; above to record one.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Snapshot ID</th>
                  <th className="px-3 py-2">Saved At</th>
                  <th className="px-3 py-2 text-right">Rows</th>
                  <th className="px-3 py-2 text-right">Units</th>
                  <th className="px-3 py-2 text-right">Preliminary Net</th>
                  <th className="px-3 py-2">Sources &amp; Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.assignmentState.preliminarySummaries.map((snap) => (
                  <tr key={snap.snapshot_id}>
                    <td className="px-3 py-2 font-mono">{snap.snapshot_id}</td>
                    <td className="px-3 py-2 font-mono text-slate-500">
                      {new Date(snap.created_at).toLocaleString('en-IN')}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{snap.total_raw_rows}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{snap.total_units}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">
                      {formatInr(snap.total_net_inr)}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{snap.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function Task03InspectCopy() {
  const { state, updateAssignmentState, showToast } = useWorkspace();
  const copy = state.assignmentState.inspectionCopy;
  const [overallText, setOverallText] = useState(copy?.overall_explanation ?? '');
  const [findingNotes, setFindingNotes] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const f of copy?.findings ?? []) map[f.finding_id] = f.user_explanation;
    return map;
  });

  useEffect(() => {
    setOverallText(copy?.overall_explanation ?? '');
    const map: Record<string, string> = {};
    for (const f of copy?.findings ?? []) map[f.finding_id] = f.user_explanation;
    setFindingNotes(map);
  }, [copy]);

  const handleCreateIsolatedCopy = () => {
    const built = buildInspectionCopy(state, copy);
    setOverallText(built.overall_explanation);
    const nextNotes: Record<string, string> = {};
    for (const f of built.findings) nextNotes[f.finding_id] = f.user_explanation;
    setFindingNotes(nextNotes);
    updateAssignmentState((prev) => ({
      ...prev,
      inspectionCopy: built,
    }));
    showToast(
      'success',
      `Created isolated inspection copy ${built.copy_id} (${built.row_count} rows). Original raw records untouched.`
    );
  };

  const handleSaveExplanations = () => {
    if (!copy) return;
    const updated = {
      ...copy,
      overall_explanation: overallText,
      findings: copy.findings.map((f) => ({
        ...f,
        user_explanation: findingNotes[f.finding_id] ?? f.user_explanation,
      })),
    };
    updateAssignmentState((prev) => ({
      ...prev,
      inspectionCopy: updated,
    }));
    showToast('success', 'Saved problem explanations on isolated inspection copy.');
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Isolated Inspection Copy (Read-Only From Original Raw Data)
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Creates a separate snapshot copy for investigating duplicates, missing values, unusual quantities, and missing reports without altering raw or validated tables.
          </p>
        </div>
        <button
          type="button"
          onClick={handleCreateIsolatedCopy}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <Copy className="w-3.5 h-3.5" />
          {copy ? 'Refresh Isolated Copy' : 'Create Isolated Copy'}
        </button>
      </div>

      {!copy ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          Click &ldquo;Create Isolated Copy&rdquo; to inspect a safe copy of the preliminary dataset.
        </div>
      ) : (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono font-semibold text-slate-900">
                Copy ID: {copy.copy_id} ({copy.row_count} isolated rows)
              </span>
              <span className="text-slate-500">
                Created {new Date(copy.created_at).toLocaleString('en-IN')}
              </span>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">
                Overall Data-Quality Problem Explanation
              </label>
              <textarea
                rows={3}
                value={overallText}
                onChange={(e) => setOverallText(e.target.value)}
                placeholder="Summarize the key issues found in this isolated copy (e.g., 1 exact duplicate upload TXN-20261202-003, 1 arithmetic net mismatch TXN-20261208-004, 1 missing report on 9 Dec for FreshLoaf Family, 1 bulk COLLEGE_EVENT order)..."
                className="w-full text-xs border border-slate-300 rounded-lg p-3"
              />
            </div>
            <button
              type="button"
              onClick={handleSaveExplanations}
              className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800"
            >
              Save Inspection Explanations
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Identified Findings in Isolated Copy ({copy.findings.length})
            </h3>
            <div className="space-y-3">
              {copy.findings.map((f) => (
                <div
                  key={f.finding_id}
                  className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-800">{f.category}</span>
                    <span className="font-mono text-slate-500">{f.record_ref}</span>
                  </div>
                  <p className="text-slate-700">{f.auto_summary}</p>
                  <input
                    type="text"
                    value={findingNotes[f.finding_id] ?? f.user_explanation}
                    onChange={(e) =>
                      setFindingNotes((prev) => ({ ...prev, [f.finding_id]: e.target.value }))
                    }
                    placeholder="Explain why this problem occurred or how it should be handled..."
                    className="w-full text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function Task04EvidenceCleaning() {
  const {
    state,
    decideReviewItem,
    correctValidatedRecord,
    revertCorrection,
    updateAssignmentState,
    showToast,
  } = useWorkspace();

  const [notes, setNotes] = useState<Record<string, string>>({});
  const [summaryNote, setSummaryNote] = useState(state.assignmentState.task04SummaryNote);

  useEffect(() => {
    setSummaryNote(state.assignmentState.task04SummaryNote);
  }, [state.assignmentState.task04SummaryNote]);

  useEffect(() => {
    setNotes({});
  }, [state.datasetOrigin, state.rawSales.length]);

  const highPending = state.reviewItems.filter(
    (r) => r.severity === 'HIGH' && r.status === 'PENDING'
  );
  const arithmeticErrors = state.validatedSales.filter(
    (v) => v.validation_status === 'ERROR'
  );

  return (
    <div className="space-y-6">
      {/* Status Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Evidence-Based Cleaning Queue &amp; Audit History
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Every approved decision updates the validated dataset while preserving immutable raw rows and logging before/after values.
          </p>
        </div>
        <div className="text-xs tabular-nums">
          High-Priority Pending:{' '}
          <strong className={highPending.length > 0 ? 'text-red-700' : 'text-emerald-700'}>
            {highPending.length}
          </strong>{' '}
          · Logged Corrections: <strong>{state.correctionLog.length}</strong>
        </div>
      </div>

      {/* Quick Fix for Arithmetic Errors */}
      {arithmeticErrors.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-3">
          <div className="flex items-start gap-2 text-xs text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                {arithmeticErrors.length} Arithmetic Error Row(s) Detected
              </p>
              <p>
                Apply formula-verified Net = (Qty × Unit Price) − Discount to the validated record
                while keeping the original raw row untouched.
              </p>
            </div>
          </div>
          {arithmeticErrors.map((errRow) => {
            const expectedGross = errRow.quantity * errRow.unit_price_inr;
            const expectedNet = expectedGross - errRow.discount_inr;
            return (
              <div
                key={errRow.raw_record_id}
                className="bg-white border border-amber-200 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-mono font-semibold">{errRow.transaction_id}</span> (
                  {formatDateDisplay(errRow.sale_date)}, {errRow.store_id}): recorded Net{' '}
                  <strong>{formatInr(errRow.net_amount_inr)}</strong> vs formula Net{' '}
                  <strong>{formatInr(expectedNet)}</strong> ({errRow.quantity} × ₹
                  {errRow.unit_price_inr} − ₹{errRow.discount_inr})
                </div>
                <button
                  type="button"
                  onClick={() =>
                    correctValidatedRecord(
                      errRow.raw_record_id,
                      { gross_amount_inr: expectedGross, net_amount_inr: expectedNet },
                      `Evidence-based arithmetic correction: Net = (${errRow.quantity} * ${errRow.unit_price_inr}) - ${errRow.discount_inr}`
                    )
                  }
                  className="px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
                >
                  Apply Formula Fix (₹{expectedNet})
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Review Items */}
      <div className="space-y-3">
        {state.reviewItems.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
            No data-quality review items are queued for this dataset.
          </div>
        ) : (
          state.reviewItems.map((item) => (
          <div key={item.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div>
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
                </span>{' '}
                · <span className="font-mono text-slate-500">{item.category}</span> · Status:{' '}
                <strong className="text-slate-900">{item.status}</strong>
                <h4 className="text-sm font-semibold text-slate-900 mt-0.5">{item.title}</h4>
              </div>
            </div>
            <p className="text-slate-600">
              <strong>Evidence:</strong> {item.evidence}
            </p>
            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <input
                type="text"
                value={notes[item.id] ?? item.decision_note}
                onChange={(e) => setNotes((p) => ({ ...p, [item.id]: e.target.value }))}
                placeholder="Evidence note / decision justification..."
                className="flex-1 text-xs border border-slate-300 rounded-lg px-3 py-1.5"
              />
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    decideReviewItem(item.id, 'ACCEPTED', notes[item.id] ?? item.decision_note)
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800"
                >
                  <Check className="w-3.5 h-3.5" />
                  Accept
                </button>
                <button
                  type="button"
                  onClick={() =>
                    decideReviewItem(item.id, 'REJECTED', notes[item.id] ?? item.decision_note)
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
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
                      notes[item.id] ?? item.decision_note
                    )
                  }
                  className="px-2.5 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100"
                >
                  Investigate
                </button>
              </div>
            </div>
          </div>
          ))
        )}
      </div>

      {/* Cleaning History + Confirmation */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Cleaning Decision &amp; Audit Log ({state.correctionLog.length})
          </h3>
          <FileSpreadsheet className="w-4 h-4 text-slate-400" />
        </div>
        {state.correctionLog.length > 0 && (
          <div className="overflow-x-auto max-h-56 overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Record</th>
                  <th className="px-3 py-2">Action</th>
                  <th className="px-3 py-2">Before → After</th>
                  <th className="px-3 py-2">Reason</th>
                  <th className="px-3 py-2 text-right">Revert</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.correctionLog.map((c) => (
                  <tr key={c.correction_id}>
                    <td className="px-3 py-2 font-mono">{c.record_id}</td>
                    <td className="px-3 py-2">{c.action}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {c.before_value} → <strong>{c.after_value}</strong>
                    </td>
                    <td className="px-3 py-2 text-slate-600">{c.reason}</td>
                    <td className="px-3 py-2 text-right">
                      {c.reversible && (
                        <button
                          type="button"
                          onClick={() => revertCorrection(c.correction_id)}
                          className="inline-flex items-center gap-1 text-teal-700 hover:underline"
                        >
                          <RotateCcw className="w-3 h-3" /> Undo
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row gap-2 items-center justify-between">
          <input
            type="text"
            value={summaryNote}
            onChange={(e) => setSummaryNote(e.target.value)}
            placeholder="Cleaning sign-off note..."
            className="w-full sm:flex-1 text-xs border border-slate-300 rounded-lg px-3 py-2"
          />
          <button
            type="button"
            onClick={() => {
              updateAssignmentState((prev) => ({
                ...prev,
                task04Confirmed: true,
                task04SummaryNote: summaryNote.trim() || 'Cleaning decisions reviewed and verified.',
              }));
              showToast('success', 'Confirmed cleaning evidence log for Task 04.');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Confirm Cleaning History
          </button>
        </div>
      </div>
    </div>
  );
}
