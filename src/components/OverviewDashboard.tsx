import { useEffect, useMemo } from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useWorkspace } from '../context/WorkspaceContext';
import { computeSummaryMetrics } from '../utils/calculations';
import { formatDateDisplay, formatInr } from '../utils/validationEngine';

export function OverviewDashboard() {
  const { state, filters, setFilters, setActiveRoute } = useWorkspace();

  const storeIds = useMemo(() => new Set(state.stores.map((s) => s.store_id)), [state.stores]);
  const productIds = useMemo(() => new Set(state.products.map((p) => p.product_id)), [state.products]);
  const channelOptions = useMemo(
    () =>
      Array.from(new Set(state.validatedSales.map((v) => v.channel).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [state.validatedSales]
  );

  useEffect(() => {
    setFilters((f) => {
      const nextStore = f.storeId !== 'ALL' && !storeIds.has(f.storeId) ? 'ALL' : f.storeId;
      const nextProduct =
        f.productId !== 'ALL' && !productIds.has(f.productId) ? 'ALL' : f.productId;
      const nextChannel =
        f.channel !== 'ALL' && !channelOptions.includes(f.channel) ? 'ALL' : f.channel;
      if (nextStore === f.storeId && nextProduct === f.productId && nextChannel === f.channel) {
        return f;
      }
      return { ...f, storeId: nextStore, productId: nextProduct, channel: nextChannel };
    });
  }, [storeIds, productIds, channelOptions, setFilters]);

  const metrics = computeSummaryMetrics(
    state.validatedSales,
    state.dailyReports,
    state.stores,
    state.products,
    filters
  );

  const isVerifiedComplete = metrics.completeness.isComplete && metrics.unresolvedCount === 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {state.businessProfile.businessName}
            {state.businessProfile.city ? ` · ${state.businessProfile.city}` : ''} ·{' '}
            {state.datasetOrigin === 'SAMPLE'
              ? 'Fictional Educational Sample Dataset'
              : 'User Imported Dataset'}
          </p>
          <h1 className="text-2xl md:text-3xl font-bold text-slate-900 mt-1 text-balance">
            Retail intelligence, backed by evidence.
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Understand your sales records before making your next decision.
          </p>
        </div>

        {/* Global Filters */}
        <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-lg p-2">
          <input
            type="date"
            aria-label="Filter start date"
            value={filters.startDate}
            onChange={(e) => setFilters((f) => ({ ...f, startDate: e.target.value }))}
            className="text-xs border border-slate-300 rounded px-2 py-1.5 bg-white text-slate-800"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            aria-label="Filter end date"
            value={filters.endDate}
            onChange={(e) => setFilters((f) => ({ ...f, endDate: e.target.value }))}
            className="text-xs border border-slate-300 rounded px-2 py-1.5 bg-white text-slate-800"
          />
          <select
            aria-label="Filter by store"
            value={filters.storeId}
            onChange={(e) => setFilters((f) => ({ ...f, storeId: e.target.value }))}
            className="text-xs border border-slate-300 rounded px-2 py-1.5 bg-white text-slate-800"
          >
            <option value="ALL">All Stores</option>
            {state.stores.map((s) => (
              <option key={s.store_id} value={s.store_id}>
                {s.store_name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by product"
            value={filters.productId}
            onChange={(e) => setFilters((f) => ({ ...f, productId: e.target.value }))}
            className="text-xs border border-slate-300 rounded px-2 py-1.5 bg-white text-slate-800"
          >
            <option value="ALL">All Products</option>
            {state.products.map((p) => (
              <option key={p.product_id} value={p.product_id}>
                {p.product_name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by channel"
            value={filters.channel}
            onChange={(e) => setFilters((f) => ({ ...f, channel: e.target.value }))}
            className="text-xs border border-slate-300 rounded px-2 py-1.5 bg-white text-slate-800"
          >
            <option value="ALL">All Channels</option>
            {channelOptions.map((ch) => (
              <option key={ch} value={ch}>
                {ch}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filters.startDate && filters.endDate && filters.startDate > filters.endDate && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-950 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            Filter start date ({formatDateDisplay(filters.startDate)}) is after end date (
            {formatDateDisplay(filters.endDate)}). Adjust the date range to view records.
          </span>
        </div>
      )}

      {/* Incomplete / Caveat Banner */}
      {!isVerifiedComplete ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-950 space-y-1">
              <p className="font-semibold text-sm">
                Observed Recorded Figures Only — Scope Not Verified Complete
              </p>
              <p>
                {metrics.completeness.missingCount > 0 && (
                  <span>
                    {metrics.completeness.missingCount} expected daily report(s) are missing (
                    {metrics.completeness.missingReports
                      .map((m) => `${m.store_id} on ${formatDateDisplay(m.business_date)}`)
                      .join(', ')}
                    ). Missing reports represent <strong>UNKNOWN</strong> sales, never zero.{' '}
                  </span>
                )}
                {metrics.unresolvedCount > 0 && (
                  <span>
                    {metrics.unresolvedCount} transaction line(s) are pending data-quality review.
                  </span>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveRoute('quality')}
            className="px-3.5 py-2 text-xs font-medium text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 whitespace-nowrap shrink-0"
          >
            Review Quality Queue
          </button>
        </div>
      ) : (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
          <p className="text-xs text-emerald-950">
            <strong>Verified Complete Scope:</strong> All {metrics.completeness.expectedReports}{' '}
            expected daily reports accounted for and zero unresolved transactions in the selected
            filters.
          </p>
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={isVerifiedComplete ? 'Verified Net Sales' : 'Observed Net Sales'}
          value={formatInr(metrics.netInr)}
          subtext={`Routine ${formatInr(metrics.routineSales.netInr)} · Event ${formatInr(metrics.eventSales.netInr)}`}
          definition="Net Sales = Gross Sales − Discounts across all included validated transaction lines in scope."
        />
        <KpiCard
          label="Gross Sales & Discounts"
          value={formatInr(metrics.grossInr)}
          subtext={`Discounts: ${formatInr(metrics.discountsInr)} · ${metrics.transactionCount} transactions`}
          definition="Gross Sales = Quantity × Unit Price. Discounts are tracked separately and never subtracted silently."
        />
        <KpiCard
          label="Units Sold"
          value={metrics.unitsSold.toLocaleString('en-IN')}
          subtext={`${metrics.lineCount} included lines · ${metrics.excludedDuplicatesCount} excluded dup`}
          definition="Total units sold across included lines. Excluded duplicate candidates are omitted."
        />
        <KpiCard
          label="Reporting Completeness"
          value={`${metrics.completeness.expectedReports - metrics.completeness.missingCount} / ${metrics.completeness.expectedReports}`}
          subtext={`${metrics.completeness.missingCount} missing (unknown) · ${metrics.completeness.confirmedZeroCount} zero-sales`}
          definition="Number of store-dates with a received/late/confirmed-zero report divided by expected store-dates."
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Daily Net Sales Trend (Routine vs. College Event)
              </h2>
              <p className="text-xs text-slate-500">
                Dates with missing reports reflect observed recorded store(s) only, not complete demand
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            {metrics.dailyTrend.length === 0 ? (
              <div className="h-full w-full flex items-center justify-center text-xs text-slate-500">
                No daily sales records in the selected scope.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={metrics.dailyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickFormatter={(v: string) => v.slice(5)}
                  />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip
                    formatter={(val: unknown) => formatInr(Number(val) || 0)}
                    labelFormatter={(label: unknown) => {
                      const iso = String(label);
                      const pt = metrics.dailyTrend.find((d) => d.date === iso);
                      const base = `Date: ${formatDateDisplay(iso)}`;
                      if (pt?.hasMissingReport) return `${base} (Missing report: observed only)`;
                      if (pt?.hasConfirmedZero) return `${base} (Confirmed zero-sales report)`;
                      return base;
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line
                    type="monotone"
                    dataKey="routineNetInr"
                    name="Routine Retail (₹)"
                    stroke="#0f766e"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="eventNetInr"
                    name="College Event (₹)"
                    stroke="#1d4ed8"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900">Net Sales by Store</h2>
          <p className="text-xs text-slate-500 mb-4">
            Store totals reflect current filters
          </p>
          <div className="h-64 w-full">
            {metrics.salesByStore.length === 0 ? (
              <div className="h-full w-full flex items-center justify-center text-xs text-slate-500">
                No store sales in the selected scope.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.salesByStore}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip formatter={(val: unknown) => formatInr(Number(val) || 0)} />
                  <Bar dataKey="netInr" name="Net Sales (₹)" fill="#0f172a" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Product & Channel Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Sales by Product</h2>
          <table className="w-full text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 text-left font-medium">Product</th>
                <th className="py-2 text-right font-medium">Units</th>
                <th className="py-2 text-right font-medium">Gross</th>
                <th className="py-2 text-right font-medium">Discounts</th>
                <th className="py-2 text-right font-medium">Net Sales</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {metrics.salesByProduct.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500">
                    No product sales in the selected scope.
                  </td>
                </tr>
              ) : (
                metrics.salesByProduct.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 font-medium text-slate-900">{p.label}</td>
                    <td className="py-2.5 text-right tabular-nums">{p.unitsSold}</td>
                    <td className="py-2.5 text-right tabular-nums">{formatInr(p.grossInr)}</td>
                    <td className="py-2.5 text-right tabular-nums">{formatInr(p.discountsInr)}</td>
                    <td className="py-2.5 text-right font-semibold tabular-nums">
                      {formatInr(p.netInr)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Channel Split</h2>
          <table className="w-full text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 text-left font-medium">Channel</th>
                <th className="py-2 text-right font-medium">Transactions</th>
                <th className="py-2 text-right font-medium">Units</th>
                <th className="py-2 text-right font-medium">Net Sales</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {metrics.salesByChannel.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-500">
                    No channel sales in the selected scope.
                  </td>
                </tr>
              ) : (
                metrics.salesByChannel.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 font-medium text-slate-900">{c.label}</td>
                    <td className="py-2.5 text-right tabular-nums">{c.transactionCount}</td>
                    <td className="py-2.5 text-right tabular-nums">{c.unitsSold}</td>
                    <td className="py-2.5 text-right font-semibold tabular-nums">
                      {formatInr(c.netInr)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  subtext,
  definition,
}: {
  label: string;
  value: string;
  subtext: string;
  definition: string;
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-600">{label}</span>
        <span title={definition} className="text-slate-400 hover:text-slate-600 cursor-help">
          <Info className="w-3.5 h-3.5" aria-label={definition} />
        </span>
      </div>
      <div className="text-2xl font-bold text-slate-900 tabular-nums mt-2">{value}</div>
      <p className="text-xs text-slate-500 mt-1.5">{subtext}</p>
    </div>
  );
}
