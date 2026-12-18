import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  Eye,
  FileSpreadsheet,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import type { SalesRecordValidated } from '../types/retail';
import { computeWeeklyVerification, deriveTwoWeekRanges } from '../utils/calculations';
import {
  downloadSampleWorkbook,
  exportRowsToCsv,
  exportSheetsToExcel,
} from '../utils/excelUtils';
import { formatDateDisplay, formatInr, round2 } from '../utils/validationEngine';

interface DataWorkspaceProps {
  onOpenImportModal: () => void;
}

type WorkspaceTab = 'records' | 'task1_setup' | 'task4_lineage' | 'task6_weekly' | 'task7_next_cycle';

function shiftIsoDate(iso: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return '';
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function DataWorkspace({ onOpenImportModal }: DataWorkspaceProps) {
  const {
    state,
    updateBusinessProfile,
    correctValidatedRecord,
    addSourceRegisterEntry,
    createReportingCycle,
    toggleCycleChecklist,
    setActiveRoute,
    showToast,
  } = useWorkspace();

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('records');
  const [viewMode, setViewMode] = useState<'validated' | 'raw'>('validated');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [storeFilter, setStoreFilter] = useState('ALL');
  const [sortField, setSortField] = useState<'sale_date' | 'transaction_id' | 'net_amount_inr' | 'quantity'>('sale_date');
  const [sortAsc, setSortAsc] = useState(true);
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [visibleCols, setVisibleCols] = useState({
    customer_id: true,
    channel: true,
    order_type: true,
    source_file: true,
    discount_inr: true,
  });
  const [showColMenu, setShowColMenu] = useState(false);
  const colMenuRef = useRef<HTMLDivElement | null>(null);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);

  useEffect(() => {
    if (!showColMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (colMenuRef.current && !colMenuRef.current.contains(e.target as Node)) {
        setShowColMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowColMenu(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showColMenu]);

  useEffect(() => {
    if (storeFilter !== 'ALL' && !state.stores.some((s) => s.store_id === storeFilter)) {
      setStoreFilter('ALL');
      setPage(1);
    }
  }, [state.stores, storeFilter]);

  // Task 1 editable form state
  const [bizName, setBizName] = useState(state.businessProfile.businessName);
  const [bizCity, setBizCity] = useState(state.businessProfile.city);
  const [periodStart, setPeriodStart] = useState(state.businessProfile.reportingPeriodStart);
  const [periodEnd, setPeriodEnd] = useState(state.businessProfile.reportingPeriodEnd);
  const [deadlineTime, setDeadlineTime] = useState(state.businessProfile.submissionDeadlineTime);
  const [expectedReports, setExpectedReports] = useState(
    String(state.businessProfile.expectedTotalReports)
  );

  useEffect(() => {
    setBizName(state.businessProfile.businessName);
    setBizCity(state.businessProfile.city);
    setPeriodStart(state.businessProfile.reportingPeriodStart);
    setPeriodEnd(state.businessProfile.reportingPeriodEnd);
    setDeadlineTime(state.businessProfile.submissionDeadlineTime);
    setExpectedReports(String(state.businessProfile.expectedTotalReports));
  }, [state.businessProfile]);

  // Task 4 add source form
  const [srcName, setSrcName] = useState('');
  const [srcOrigin, setSrcOrigin] = useState('');
  const [srcNotes, setSrcNotes] = useState('');

  // Task 7 new cycle form
  const [cycleLabel, setCycleLabel] = useState('');
  const [cycleStart, setCycleStart] = useState('');
  const [cycleEnd, setCycleEnd] = useState('');

  useEffect(() => {
    const nextStart = shiftIsoDate(state.businessProfile.reportingPeriodEnd, 1);
    const nextEnd = nextStart ? shiftIsoDate(nextStart, 13) : '';
    const nextNum = Math.max(2, state.reportingCycles.length + 1);
    setCycleStart(nextStart);
    setCycleEnd(nextEnd);
    setCycleLabel(
      nextStart && nextEnd
        ? `Cycle ${nextNum} (${formatDateDisplay(nextStart)} – ${formatDateDisplay(nextEnd)})`
        : `Cycle ${nextNum}`
    );
  }, [state.businessProfile.reportingPeriodEnd, state.reportingCycles.length]);

  // Row correction drawer state
  const selectedValidated = state.validatedSales.find(
    (v) => v.raw_record_id === selectedRecordId
  );
  const selectedRaw = state.rawSales.find((r) => r.raw_record_id === selectedRecordId);
  const [editQty, setEditQty] = useState('');
  const [editUnitPrice, setEditUnitPrice] = useState('');
  const [editDiscount, setEditDiscount] = useState('');
  const [editOrderType, setEditOrderType] = useState('');
  const [editReason, setEditReason] = useState('');

  const openDrawer = (rec: SalesRecordValidated) => {
    setSelectedRecordId(rec.raw_record_id);
    setEditQty(String(rec.quantity));
    setEditUnitPrice(String(rec.unit_price_inr));
    setEditDiscount(String(rec.discount_inr));
    setEditOrderType(rec.order_type);
    setEditReason('');
  };

  // Filtered & sorted rows
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.validatedSales
      .filter((r) => {
        if (statusFilter !== 'ALL' && r.validation_status !== statusFilter) return false;
        if (storeFilter !== 'ALL' && r.store_id !== storeFilter) return false;
        if (q) {
          const hay = [
            r.raw_record_id,
            r.transaction_id,
            r.sale_date,
            r.store_id,
            r.customer_id,
            r.product_id,
            r.source_file,
            r.order_type,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'net_amount_inr' || sortField === 'quantity') {
          cmp = a[sortField] - b[sortField];
        } else {
          cmp = String(a[sortField]).localeCompare(String(b[sortField]));
        }
        return sortAsc ? cmp : -cmp;
      });
  }, [state.validatedSales, search, statusFilter, storeFilter, sortField, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize);

  const weekly = useMemo(() => {
    const ranges = deriveTwoWeekRanges(
      state.businessProfile.reportingPeriodStart,
      state.businessProfile.reportingPeriodEnd
    );
    return computeWeeklyVerification(
      state.validatedSales,
      state.dailyReports,
      state.stores,
      state.products,
      ranges.week1Start,
      ranges.week1End,
      ranges.week2Start,
      ranges.week2End
    );
  }, [
    state.validatedSales,
    state.dailyReports,
    state.stores,
    state.products,
    state.businessProfile.reportingPeriodStart,
    state.businessProfile.reportingPeriodEnd,
  ]);

  // Accurate L0 7-task status derived from real workspace state
  const pendingReviewCount = state.reviewItems.filter(
    (r) => r.severity === 'HIGH' && r.status === 'PENDING'
  ).length;
  const l0Tasks = [
    {
      num: 1,
      title: 'Create business & reports',
      status: state.stores.length > 0 && state.products.length > 0 ? 'Complete' : 'In progress',
      tab: 'task1_setup' as WorkspaceTab,
    },
    {
      num: 2,
      title: 'Import & inspect records',
      status: state.rawSales.length > 0 ? 'Complete' : 'Pending',
      action: onOpenImportModal,
    },
    {
      num: 3,
      title: 'Investigate data quality',
      status:
        state.rawSales.length === 0
          ? 'Pending'
          : pendingReviewCount === 0
            ? 'Complete'
            : `${pendingReviewCount} pending`,
      route: 'quality' as const,
    },
    {
      num: 4,
      title: 'Connect records & sources',
      status: state.sourceRegister.length > 0 ? 'Active' : 'Pending',
      tab: 'task4_lineage' as WorkspaceTab,
    },
    {
      num: 5,
      title: 'Explain corrections',
      status: state.correctionLog.length > 0 ? `${state.correctionLog.length} logged` : 'Ready',
      route: 'quality' as const,
    },
    {
      num: 6,
      title: 'Verify two weekly totals',
      status:
        weekly.week1.statusLabel === 'Verified Complete' &&
        weekly.week2.statusLabel === 'Verified Complete'
          ? 'Verified'
          : 'Observed Only',
      tab: 'task6_weekly' as WorkspaceTab,
    },
    {
      num: 7,
      title: 'Prepare next cycle',
      status: state.reportingCycles.length > 1 ? 'Cycle Created' : 'Ready',
      tab: 'task7_next_cycle' as WorkspaceTab,
    },
  ];

  const handleExportFiltered = (format: 'csv' | 'xlsx') => {
    if (filteredRows.length === 0) {
      showToast('info', 'No matching rows to export. Clear filters or import data first.');
      return;
    }
    const rows = filteredRows.map((r) => ({
      raw_record_id: r.raw_record_id,
      transaction_id: r.transaction_id,
      sale_date: r.sale_date,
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
      validation_status: r.validation_status,
      included_in_totals: r.included_in_totals ? 'YES' : 'NO',
      source_file: r.source_file,
      row_number: r.row_number,
    }));
    if (format === 'csv') {
      exportRowsToCsv(rows, 'RetailBrain_Filtered_Records.csv');
      showToast('success', `Exported ${rows.length} filtered row(s) to CSV.`);
    } else {
      exportSheetsToExcel(
        [{ name: 'Filtered_Sales', rows }],
        'RetailBrain_Filtered_Records.xlsx'
      );
      showToast('success', `Exported ${rows.length} filtered row(s) to Excel.`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">L0 Data Workspace</h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Guided 7-task dataset preparation · Immutable raw records · Spreadsheet explorer
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={downloadSampleWorkbook}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Template (.xlsx)
          </button>
          <button
            type="button"
            onClick={onOpenImportModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Import Excel / CSV
          </button>
        </div>
      </div>

      {/* 7-Task L0 Stepper */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {l0Tasks.map((t) => {
          const isActive = t.tab && activeTab === t.tab;
          return (
            <button
              key={t.num}
              type="button"
              onClick={() => {
                if (t.tab) setActiveTab(t.tab);
                else if (t.action) t.action();
                else if (t.route) setActiveRoute(t.route);
              }}
              className={`text-left p-3 rounded-lg border transition-colors ${
                isActive
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-800 border-slate-200 hover:border-slate-400'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] opacity-75">
                <span>Task {t.num}</span>
                <span className="font-mono">{t.status}</span>
              </div>
              <p className="text-xs font-semibold mt-1 line-clamp-2">{t.title}</p>
            </button>
          );
        })}
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        {[
          { id: 'records', label: 'Spreadsheet Explorer' },
          { id: 'task1_setup', label: 'Task 1: Business & Rules' },
          { id: 'task4_lineage', label: 'Task 4: Sources & Lineage' },
          { id: 'task6_weekly', label: 'Task 6: Weekly Verification' },
          { id: 'task7_next_cycle', label: 'Task 7: Next Cycle' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as WorkspaceTab)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: SPREADSHEET EXPLORER */}
      {activeTab === 'records' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {/* Toolbar */}
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search txn, customer, file..."
                  className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-52 bg-white"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by validation status"
                className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
              >
                <option value="ALL">All Statuses</option>
                <option value="VALID">Valid</option>
                <option value="WARNING">Warning</option>
                <option value="ERROR">Error</option>
                <option value="DUPLICATE_CANDIDATE">Duplicate Candidate</option>
                <option value="EXCLUDED">Excluded</option>
                <option value="UNRESOLVED">Unresolved</option>
              </select>

              <select
                value={storeFilter}
                onChange={(e) => {
                  setStoreFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by store"
                className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
              >
                <option value="ALL">All Stores</option>
                {state.stores.map((s) => (
                  <option key={s.store_id} value={s.store_id}>
                    {s.store_name}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
                <button
                  type="button"
                  onClick={() => setViewMode('validated')}
                  className={`px-2.5 py-1 text-xs rounded ${
                    viewMode === 'validated' ? 'bg-white text-slate-900 font-medium shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Validated View
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('raw')}
                  className={`px-2.5 py-1 text-xs rounded ${
                    viewMode === 'raw' ? 'bg-white text-slate-900 font-medium shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Immutable Raw View
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 relative" ref={colMenuRef}>
              <button
                type="button"
                aria-expanded={showColMenu}
                aria-haspopup="menu"
                onClick={() => setShowColMenu((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Columns3 className="w-3.5 h-3.5" />
                Columns
              </button>
              {showColMenu && (
                <div className="absolute right-24 top-9 z-20 bg-white border border-slate-200 rounded-lg shadow-lg p-3 w-44 space-y-2">
                  {Object.entries(visibleCols).map(([col, checked]) => (
                    <label key={col} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setVisibleCols((prev) => ({
                            ...prev,
                            [col]: !prev[col as keyof typeof prev],
                          }))
                        }
                      />
                      <span>{col}</span>
                    </label>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => handleExportFiltered('csv')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={() => handleExportFiltered('xlsx')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                Excel
              </button>
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-medium">
                    <button
                      type="button"
                      onClick={() => {
                        if (sortField === 'transaction_id') setSortAsc(!sortAsc);
                        else {
                          setSortField('transaction_id');
                          setSortAsc(true);
                        }
                      }}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Txn ID <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5 font-medium">
                    <button
                      type="button"
                      onClick={() => {
                        if (sortField === 'sale_date') setSortAsc(!sortAsc);
                        else {
                          setSortField('sale_date');
                          setSortAsc(true);
                        }
                      }}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Date <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5 font-medium">Store</th>
                  {visibleCols.customer_id && <th className="px-3 py-2.5 font-medium">Customer</th>}
                  {visibleCols.channel && <th className="px-3 py-2.5 font-medium">Channel</th>}
                  <th className="px-3 py-2.5 font-medium">Product</th>
                  <th className="px-3 py-2.5 font-medium text-right">Qty</th>
                  <th className="px-3 py-2.5 font-medium text-right">Gross</th>
                  {visibleCols.discount_inr && (
                    <th className="px-3 py-2.5 font-medium text-right">Disc</th>
                  )}
                  <th className="px-3 py-2.5 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => {
                        if (sortField === 'net_amount_inr') setSortAsc(!sortAsc);
                        else {
                          setSortField('net_amount_inr');
                          setSortAsc(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Net (₹) <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  {visibleCols.order_type && <th className="px-3 py-2.5 font-medium">Order Type</th>}
                  {visibleCols.source_file && <th className="px-3 py-2.5 font-medium">Source (Row)</th>}
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pageRows.length === 0 ? (
                  <tr>
                    <td colSpan={14} className="px-4 py-10 text-center text-slate-500">
                      No transaction lines match the current filter.
                    </td>
                  </tr>
                ) : (
                  pageRows.map((valRow) => {
                    const rawRow = state.rawSales.find(
                      (r) => r.raw_record_id === valRow.raw_record_id
                    );
                    const row = viewMode === 'raw' && rawRow ? rawRow : valRow;
                    return (
                      <tr key={valRow.raw_record_id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-mono text-slate-900">
                          {row.transaction_id}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-700">
                          {viewMode === 'raw' ? String(rawRow?.raw_sale_date ?? '') : valRow.sale_date}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-700">{row.store_id}</td>
                        {visibleCols.customer_id && (
                          <td className="px-3 py-2 font-mono text-slate-600">
                            {row.customer_id || '—'}
                          </td>
                        )}
                        {visibleCols.channel && (
                          <td className="px-3 py-2 text-slate-700">{row.channel}</td>
                        )}
                        <td className="px-3 py-2 font-mono text-slate-700">{row.product_id}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {String(row.quantity)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {String(row.gross_amount_inr)}
                        </td>
                        {visibleCols.discount_inr && (
                          <td className="px-3 py-2 text-right tabular-nums">
                            {String(row.discount_inr)}
                          </td>
                        )}
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">
                          {String(row.net_amount_inr)}
                        </td>
                        {visibleCols.order_type && (
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                            {row.order_type}
                          </td>
                        )}
                        {visibleCols.source_file && (
                          <td className="px-3 py-2 text-slate-500">
                            {row.source_file} (r{row.row_number})
                          </td>
                        )}
                        <td className="px-3 py-2">
                          <StatusText status={valRow.validation_status} included={valRow.included_in_totals} />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => openDrawer(valRow)}
                            className="inline-flex items-center gap-1 text-teal-700 hover:underline font-medium"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Details
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
            <span className="tabular-nums">
              Showing {filteredRows.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–
              {Math.min(safePage * pageSize, filteredRows.length)} of {filteredRows.length} rows
              {viewMode === 'raw' ? ' (immutable raw values shown)' : ''}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 border border-slate-300 rounded disabled:opacity-40 hover:bg-slate-50"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 tabular-nums">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 border border-slate-300 rounded disabled:opacity-40 hover:bg-slate-50"
                aria-label="Next page"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: TASK 1 BUSINESS & REPORTING RULES */}
      {activeTab === 'task1_setup' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">
              Task 1: Business Profile &amp; Reporting Calendar
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Business Name
                </label>
                <input
                  type="text"
                  value={bizName}
                  onChange={(e) => setBizName(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  City / Region
                </label>
                <input
                  type="text"
                  value={bizCity}
                  onChange={(e) => setBizCity(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Period Start
                </label>
                <input
                  type="date"
                  value={periodStart}
                  onChange={(e) => setPeriodStart(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Period End
                </label>
                <input
                  type="date"
                  value={periodEnd}
                  onChange={(e) => setPeriodEnd(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Next-Day Report Deadline
                </label>
                <input
                  type="time"
                  value={deadlineTime}
                  onChange={(e) => setDeadlineTime(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Expected Total Reports
                </label>
                <input
                  type="number"
                  value={expectedReports}
                  onChange={(e) => setExpectedReports(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!periodStart || !periodEnd || periodStart > periodEnd) {
                  showToast('error', 'Reporting Period Start must be on or before Period End.');
                  return;
                }
                const expNum = Number(expectedReports);
                if (!Number.isFinite(expNum) || expNum <= 0) {
                  showToast('error', 'Expected Total Reports must be a positive number.');
                  return;
                }
                updateBusinessProfile({
                  businessName: bizName.trim() || state.businessProfile.businessName,
                  city: bizCity.trim() || state.businessProfile.city,
                  reportingPeriodStart: periodStart,
                  reportingPeriodEnd: periodEnd,
                  submissionDeadlineTime: deadlineTime,
                  expectedTotalReports: Math.round(expNum),
                });
              }}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
            >
              Save Business Rules
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              L0 Governance Assumptions
            </h2>
            <p className="text-xs text-slate-500">
              These foundational rules govern how validation, missing reports, and AI answers behave.
            </p>
            <div className="divide-y divide-slate-100">
              {state.businessProfile.assumptions.map((a) => (
                <div key={a.id} className="py-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900">{a.label}</span>
                    <span className="font-mono text-slate-400">{a.id}</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{a.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: TASK 4 SOURCE REGISTER & LINEAGE */}
      {activeTab === 'task4_lineage' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-semibold text-slate-900 mb-1">
              Data Lineage Summary
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              Every validated record traces back to an import batch, original filename, sheet name, and row number.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-xs text-slate-500">Import Batches</p>
                <p className="text-lg font-semibold tabular-nums mt-0.5">{state.importBatches.length}</p>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-xs text-slate-500">Immutable Raw Rows</p>
                <p className="text-lg font-semibold tabular-nums mt-0.5">{state.rawSales.length}</p>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-xs text-slate-500">Included Validated Rows</p>
                <p className="text-lg font-semibold text-teal-700 tabular-nums mt-0.5">
                  {state.validatedSales.filter((v) => v.included_in_totals).length}
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-xs text-slate-500">Excluded / Unresolved</p>
                <p className="text-lg font-semibold text-amber-700 tabular-nums mt-0.5">
                  {state.validatedSales.filter((v) => !v.included_in_totals).length}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">Source Register</h2>
              <span className="text-xs text-slate-500">{state.sourceRegister.length} registered source(s)</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Source ID</th>
                    <th className="px-3 py-2">Source Name</th>
                    <th className="px-3 py-2">Data Type</th>
                    <th className="px-3 py-2">Origin / Owner</th>
                    <th className="px-3 py-2">Location</th>
                    <th className="px-3 py-2">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.sourceRegister.map((s) => (
                    <tr key={s.source_id}>
                      <td className="px-3 py-2 font-mono">{s.source_id}</td>
                      <td className="px-3 py-2 font-medium text-slate-900">{s.source_name}</td>
                      <td className="px-3 py-2">{s.data_type}</td>
                      <td className="px-3 py-2">{s.owner_or_origin}</td>
                      <td className="px-3 py-2 font-mono">{s.workbook_location}</td>
                      <td className="px-3 py-2 text-slate-600">{s.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-end gap-2">
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">New Source Filename</label>
                <input
                  type="text"
                  value={srcName}
                  onChange={(e) => setSrcName(e.target.value)}
                  placeholder="e.g. Family_Dec09_Recovery.csv"
                  className="text-xs border border-slate-300 rounded px-2.5 py-1.5 w-56"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">Owner / Origin</label>
                <input
                  type="text"
                  value={srcOrigin}
                  onChange={(e) => setSrcOrigin(e.target.value)}
                  placeholder="Store 2 Manager"
                  className="text-xs border border-slate-300 rounded px-2.5 py-1.5 w-44"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">Notes</label>
                <input
                  type="text"
                  value={srcNotes}
                  onChange={(e) => setSrcNotes(e.target.value)}
                  placeholder="Purpose of file"
                  className="text-xs border border-slate-300 rounded px-2.5 py-1.5 w-56"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!srcName.trim()) {
                    showToast('error', 'Please enter a source filename before registering.');
                    return;
                  }
                  addSourceRegisterEntry({
                    source_id: `SRC_${Date.now().toString(36).toUpperCase().slice(-4)}_${String(state.sourceRegister.length + 1).padStart(2, '0')}`,
                    source_name: srcName.trim(),
                    data_type: 'Transaction Lines',
                    frequency: 'Ad-hoc',
                    owner_or_origin: srcOrigin.trim() || 'Operations',
                    workbook_location: 'Sales_Raw',
                    notes: srcNotes.trim(),
                  });
                  setSrcName('');
                  setSrcOrigin('');
                  setSrcNotes('');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                <Plus className="w-3.5 h-3.5" />
                Register Source
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: TASK 6 WEEKLY VERIFICATION LEDGER */}
      {activeTab === 'task6_weekly' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {[weekly.week1, weekly.week2].map((wk) => (
              <div key={wk.weekLabel} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      {wk.weekLabel}:{' '}
                      {wk.startDate > wk.endDate
                        ? 'No dates in scope'
                        : `${formatDateDisplay(wk.startDate)} – ${formatDateDisplay(wk.endDate)}`}
                    </h2>
                    <p
                      className={`text-xs font-medium mt-0.5 ${
                        wk.statusLabel === 'Verified Complete'
                          ? 'text-emerald-700'
                          : wk.statusLabel === 'No Dates in Scope'
                            ? 'text-slate-500'
                            : 'text-amber-700'
                      }`}
                    >
                      {wk.statusLabel}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-500">Net Sales</p>
                    <p className="text-xl font-bold text-slate-900 tabular-nums">
                      {formatInr(wk.metrics.netInr)}
                    </p>
                  </div>
                </div>

                <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3">
                  {wk.caveat}
                </p>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                    <span className="text-slate-500">Gross</span>
                    <div className="font-semibold tabular-nums mt-0.5">{formatInr(wk.metrics.grossInr)}</div>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                    <span className="text-slate-500">Discounts</span>
                    <div className="font-semibold tabular-nums mt-0.5">{formatInr(wk.metrics.discountsInr)}</div>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                    <span className="text-slate-500">Units Sold</span>
                    <div className="font-semibold tabular-nums mt-0.5">{wk.metrics.unitsSold}</div>
                  </div>
                </div>

                <div className="text-xs space-y-2">
                  <p className="font-semibold text-slate-800">Store Breakdown</p>
                  {wk.metrics.salesByStore.map((s) => (
                    <div key={s.id} className="flex justify-between tabular-nums">
                      <span className="text-slate-600">{s.label}</span>
                      <span className="font-medium">
                        {s.unitsSold} units · {formatInr(s.netInr)}
                      </span>
                    </div>
                  ))}
                  <p className="font-semibold text-slate-800 pt-2">Product Breakdown</p>
                  {wk.metrics.salesByProduct.map((p) => (
                    <div key={p.id} className="flex justify-between tabular-nums">
                      <span className="text-slate-600">{p.label}</span>
                      <span className="font-medium">
                        {p.unitsSold} units · {formatInr(p.netInr)}
                      </span>
                    </div>
                  ))}
                  <p className="font-semibold text-slate-800 pt-2">Event vs Routine Segmentation</p>
                  <div className="flex justify-between tabular-nums">
                    <span className="text-slate-600">Routine Retail</span>
                    <span className="font-medium">
                      {wk.metrics.routineSales.unitsSold} units · {formatInr(wk.metrics.routineSales.netInr)}
                    </span>
                  </div>
                  <div className="flex justify-between tabular-nums">
                    <span className="text-slate-600">College Event (COLLEGE_EVENT)</span>
                    <span className="font-medium">
                      {wk.metrics.eventSales.unitsSold} units · {formatInr(wk.metrics.eventSales.netInr)}
                    </span>
                  </div>
                  <div className="flex justify-between tabular-nums text-slate-500 pt-1">
                    <span>Excluded Lines (Duplicates / Errors)</span>
                    <span>
                      {wk.excludedRecords.length} row(s) · {formatInr(wk.metrics.excludedDuplicatesValueInr)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Reproducible Calculation Ledger (Formula: Net = (Qty × Unit Price) − Discount)
                </h3>
                <p className="text-xs text-slate-500">
                  Lists exact included and excluded lines across Week 1 and Week 2.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const toLedgerRow = (r: SalesRecordValidated) => ({
                    raw_record_id: r.raw_record_id,
                    transaction_id: r.transaction_id,
                    sale_date: r.sale_date,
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
                    validation_status: r.validation_status,
                    user_decision: r.user_decision,
                    included_in_totals: r.included_in_totals ? 'YES' : 'NO',
                    issues_summary: r.issues.map((i) => i.code).join('; '),
                    source_file: r.source_file,
                    row_number: r.row_number,
                  });
                  exportSheetsToExcel(
                    [
                      {
                        name: 'Week1_Included',
                        rows: weekly.week1.includedRecords.map(toLedgerRow),
                      },
                      {
                        name: 'Week2_Included',
                        rows: weekly.week2.includedRecords.map(toLedgerRow),
                      },
                      {
                        name: 'Excluded_Lines',
                        rows: [...weekly.week1.excludedRecords, ...weekly.week2.excludedRecords].map(
                          toLedgerRow
                        ),
                      },
                    ],
                    'RetailBrain_Weekly_Verification_Ledger.xlsx'
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                Export Ledger (.xlsx)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: TASK 7 PREPARE NEXT CYCLE */}
      {activeTab === 'task7_next_cycle' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">
              Task 7: Create Next Reporting Cycle
            </h2>
            <p className="text-xs text-slate-600">
              Create a planned next reporting period and reusable import checklist without
              overwriting the current{' '}
              {state.businessProfile.reportingPeriodStart && state.businessProfile.reportingPeriodEnd
                ? `${formatDateDisplay(state.businessProfile.reportingPeriodStart)} – ${formatDateDisplay(state.businessProfile.reportingPeriodEnd)}`
                : 'active'}{' '}
              period.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Cycle Label</label>
                <input
                  type="text"
                  value={cycleLabel}
                  onChange={(e) => setCycleLabel(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Start Date</label>
                  <input
                    type="date"
                    value={cycleStart}
                    onChange={(e) => setCycleStart(e.target.value)}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">End Date</label>
                  <input
                    type="date"
                    value={cycleEnd}
                    onChange={(e) => setCycleEnd(e.target.value)}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!cycleLabel.trim()) {
                      showToast('error', 'Please enter a cycle label.');
                      return;
                    }
                    if (!cycleStart || !cycleEnd || cycleStart > cycleEnd) {
                      showToast('error', 'Cycle Start Date must be on or before End Date.');
                      return;
                    }
                    createReportingCycle(cycleLabel.trim(), cycleStart, cycleEnd);
                  }}
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
                >
                  Create Planned Cycle
                </button>
                <button
                  type="button"
                  onClick={downloadSampleWorkbook}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Reusable Import Template
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Reporting Cycles &amp; Checklist</h2>
            <div className="space-y-4">
              {state.reportingCycles.map((cyc) => (
                <div key={cyc.cycle_id} className="border border-slate-200 rounded-lg p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900">{cyc.label}</span>
                    <span className="font-mono text-slate-500">{cyc.status}</span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {formatDateDisplay(cyc.start_date)} – {formatDateDisplay(cyc.end_date)}
                  </p>
                  <div className="space-y-1.5 pt-1">
                    {cyc.checklist.map((item) => (
                      <label key={item.id} className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.completed}
                          onChange={() => toggleCycleChecklist(cyc.cycle_id, item.id)}
                          className="mt-0.5"
                        />
                        <span className={item.completed ? 'line-through text-slate-400' : ''}>
                          {item.label}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Row Details & Lineage Drawer */}
      {selectedValidated && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Row details and correction drawer"
        >
          <div className="bg-white w-full max-w-lg h-full overflow-y-auto border-l border-slate-200 p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Record Lineage &amp; Correction: {selectedValidated.transaction_id}
                </h2>
                <p className="text-xs text-slate-500 font-mono mt-0.5">
                  {selectedValidated.raw_record_id} · {selectedValidated.source_file} (
                  {selectedValidated.source_sheet} row {selectedValidated.row_number})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecordId(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
                aria-label="Close drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedValidated.issues.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-800">Validation Findings</p>
                {selectedValidated.issues.map((iss, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-lg border text-xs ${
                      iss.severity === 'ERROR'
                        ? 'bg-red-50 border-red-200 text-red-900'
                        : iss.severity === 'WARNING'
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                  >
                    <p className="font-mono font-semibold">{iss.code}</p>
                    <p className="mt-0.5">{iss.message}</p>
                  </div>
                ))}
              </div>
            )}

            <div className="border border-slate-200 rounded-lg p-4 bg-slate-50 space-y-2">
              <p className="text-xs font-semibold text-slate-900">
                Immutable Raw Imported Values (Never Modified)
              </p>
              <div className="grid grid-cols-2 gap-2 text-xs font-mono text-slate-700">
                <span>Date: {selectedRaw?.raw_sale_date}</span>
                <span>Qty: {String(selectedRaw?.quantity)}</span>
                <span>Unit Price: ₹{String(selectedRaw?.unit_price_inr)}</span>
                <span>Gross: ₹{String(selectedRaw?.gross_amount_inr)}</span>
                <span>Discount: ₹{String(selectedRaw?.discount_inr)}</span>
                <span>Net: ₹{String(selectedRaw?.net_amount_inr)}</span>
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg p-4 space-y-3">
              <p className="text-xs font-semibold text-slate-900">
                Correct Validated Record (Logged to Audit Trail)
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Quantity</label>
                  <input
                    type="number"
                    value={editQty}
                    onChange={(e) => setEditQty(e.target.value)}
                    className="w-full text-xs border border-slate-300 rounded px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Unit Price (₹)</label>
                  <input
                    type="number"
                    value={editUnitPrice}
                    onChange={(e) => setEditUnitPrice(e.target.value)}
                    className="w-full text-xs border border-slate-300 rounded px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Discount (₹)</label>
                  <input
                    type="number"
                    value={editDiscount}
                    onChange={(e) => setEditDiscount(e.target.value)}
                    className="w-full text-xs border border-slate-300 rounded px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Order Type</label>
                  <select
                    value={editOrderType}
                    onChange={(e) => setEditOrderType(e.target.value)}
                    className="w-full text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                  >
                    <option value="ROUTINE">ROUTINE</option>
                    <option value="COLLEGE_EVENT">COLLEGE_EVENT</option>
                    {editOrderType &&
                      editOrderType !== 'ROUTINE' &&
                      editOrderType !== 'COLLEGE_EVENT' && (
                        <option value={editOrderType}>{editOrderType}</option>
                      )}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">
                  Reason for Correction (required for audit log)
                </label>
                <input
                  type="text"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="e.g. Recalculated Net = Gross - Discount"
                  className="w-full text-xs border border-slate-300 rounded px-2.5 py-1.5"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  const q = Number(editQty);
                  const up = Number(editUnitPrice);
                  const d = Number(editDiscount);
                  if (!Number.isFinite(q) || q <= 0) {
                    showToast('error', 'Quantity must be a positive number greater than 0.');
                    return;
                  }
                  if (!Number.isFinite(up) || up < 0 || !Number.isFinite(d) || d < 0) {
                    showToast('error', 'Unit price and discount must be valid non-negative numbers.');
                    return;
                  }
                  const g = round2(q * up);
                  const n = round2(g - d);
                  if (n < 0) {
                    showToast('error', 'Discount cannot exceed Gross Amount (Net cannot be negative).');
                    return;
                  }
                  correctValidatedRecord(
                    selectedValidated.raw_record_id,
                    {
                      quantity: q,
                      unit_price_inr: up,
                      gross_amount_inr: g,
                      discount_inr: d,
                      net_amount_inr: n,
                      order_type: editOrderType,
                    },
                    editReason.trim() || 'Manual arithmetic correction in Data Workspace'
                  );
                  setSelectedRecordId(null);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800"
              >
                <Check className="w-3.5 h-3.5" />
                Save Validated Correction
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatusText({ status, included }: { status: string; included: boolean }) {
  const color =
    status === 'VALID'
      ? 'text-emerald-700'
      : status === 'WARNING'
        ? 'text-amber-700'
        : status === 'ERROR' || status === 'DUPLICATE_CANDIDATE' || status === 'UNRESOLVED'
          ? 'text-red-700'
          : 'text-slate-500';
  return (
    <span className={`font-medium ${color}`}>
      {status}
      {!included ? ' (excl.)' : ''}
    </span>
  );
}
