import { useEffect, useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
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
import { computeSummaryMetrics, computeWeeklyVerification, deriveTwoWeekRanges } from '../utils/calculations';
import { formatDateDisplay, formatInr } from '../utils/validationEngine';

export function SalesAnalyticsView() {
  const { state, filters, setFilters } = useWorkspace();

  const storeIds = useMemo(() => new Set(state.stores.map((s) => s.store_id)), [state.stores]);
  const productIds = useMemo(() => new Set(state.products.map((p) => p.product_id)), [state.products]);
  const channelOptions = useMemo(
    () =>
      Array.from(new Set(state.validatedSales.map((v) => v.channel).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [state.validatedSales]
  );
  const orderTypeOptions = useMemo(
    () =>
      Array.from(new Set(state.validatedSales.map((v) => v.order_type).filter(Boolean))).sort(
        (a, b) => a.localeCompare(b)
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
      const nextOrderType =
        f.orderType !== 'ALL' && !orderTypeOptions.includes(f.orderType) ? 'ALL' : f.orderType;
      if (
        nextStore === f.storeId &&
        nextProduct === f.productId &&
        nextChannel === f.channel &&
        nextOrderType === f.orderType
      ) {
        return f;
      }
      return {
        ...f,
        storeId: nextStore,
        productId: nextProduct,
        channel: nextChannel,
        orderType: nextOrderType,
      };
    });
  }, [storeIds, productIds, channelOptions, orderTypeOptions, setFilters]);

  const metrics = computeSummaryMetrics(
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

  const isWeek2Empty = weekly.week2.startDate > weekly.week2.endDate;

  const weeklyChartData = [
    {
      week: `Week 1 (${formatDateDisplay(weekly.week1.startDate)}–${formatDateDisplay(weekly.week1.endDate)})`,
      grossInr: weekly.week1.metrics.grossInr,
      discountsInr: weekly.week1.metrics.discountsInr,
      netInr: weekly.week1.metrics.netInr,
      routineInr: weekly.week1.metrics.routineSales.netInr,
      eventInr: weekly.week1.metrics.eventSales.netInr,
    },
    {
      week: isWeek2Empty
        ? 'Week 2 (No dates in scope)'
        : `Week 2 (${formatDateDisplay(weekly.week2.startDate)}–${formatDateDisplay(weekly.week2.endDate)})`,
      grossInr: weekly.week2.metrics.grossInr,
      discountsInr: weekly.week2.metrics.discountsInr,
      netInr: weekly.week2.metrics.netInr,
      routineInr: weekly.week2.metrics.routineSales.netInr,
      eventInr: weekly.week2.metrics.eventSales.netInr,
    },
  ];

  const eventVsRoutineData = [
    {
      segment: 'Routine Retail',
      netInr: metrics.routineSales.netInr,
      units: metrics.routineSales.unitsSold,
    },
    {
      segment: 'College Event',
      netInr: metrics.eventSales.netInr,
      units: metrics.eventSales.unitsSold,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Sales Analytics</h1>
          <p className="text-xs text-slate-600 mt-0.5">
            All charts derive directly from included validated records · Filters update every metric immediately
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-lg p-2">
          <select
            aria-label="Filter analytics by store"
            value={filters.storeId}
            onChange={(e) => setFilters((f) => ({ ...f, storeId: e.target.value }))}
            className="text-xs border border-slate-300 rounded px-2 py-1.5 bg-white"
          >
            <option value="ALL">All Stores</option>
            {state.stores.map((s) => (
              <option key={s.store_id} value={s.store_id}>
                {s.store_name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter analytics by product"
            value={filters.productId}
            onChange={(e) => setFilters((f) => ({ ...f, productId: e.target.value }))}
            className="text-xs border border-slate-300 rounded px-2 py-1.5 bg-white"
          >
            <option value="ALL">All Products</option>
            {state.products.map((p) => (
              <option key={p.product_id} value={p.product_id}>
                {p.product_name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter analytics by channel"
            value={filters.channel}
            onChange={(e) => setFilters((f) => ({ ...f, channel: e.target.value }))}
            className="text-xs border border-slate-300 rounded px-2 py-1.5 bg-white"
          >
            <option value="ALL">All Channels</option>
            {channelOptions.map((ch) => (
              <option key={ch} value={ch}>
                {ch}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter analytics by order type"
            value={filters.orderType}
            onChange={(e) => setFilters((f) => ({ ...f, orderType: e.target.value }))}
            className="text-xs border border-slate-300 rounded px-2 py-1.5 bg-white"
          >
            <option value="ALL">All Order Types</option>
            {orderTypeOptions.map((ot) => (
              <option key={ot} value={ot}>
                {ot === 'ROUTINE'
                  ? 'Routine Retail Only'
                  : ot === 'COLLEGE_EVENT'
                    ? 'College Event Only'
                    : ot}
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
            {formatDateDisplay(filters.endDate)}). Adjust the date range on the Overview page to
            view analytics.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Daily Sales Trend */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900">Daily Gross vs Net Sales Trend</h2>
          <p className="text-xs text-slate-500 mb-4">Daily totals across filtered scope</p>
          <div className="h-64 w-full">
            {metrics.dailyTrend.length === 0 ? (
              <div className="h-full w-full flex items-center justify-center text-xs text-slate-500">
                No daily sales records in the selected scope.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={metrics.dailyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(v: string) => v.slice(5)} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip
                    formatter={(val: unknown) => formatInr(Number(val) || 0)}
                    labelFormatter={(l: unknown) => {
                      const iso = String(l);
                      const pt = metrics.dailyTrend.find((d) => d.date === iso);
                      const base = formatDateDisplay(iso);
                      if (pt?.hasMissingReport) return `${base} (Missing report: observed only)`;
                      if (pt?.hasConfirmedZero) return `${base} (Confirmed zero-sales report)`;
                      return base;
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line type="monotone" dataKey="grossInr" name="Gross Sales (₹)" stroke="#64748b" strokeWidth={2} />
                  <Line type="monotone" dataKey="netInr" name="Net Sales (₹)" stroke="#0f766e" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Gross vs Discount vs Net by Week */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900">
            Weekly Gross, Discounts &amp; Net Sales (Full Scope)
          </h2>
          <p className="text-xs text-slate-500 mb-4">
            {isWeek2Empty
              ? 'Reporting period is 7 days or fewer — Week 2 has no dates in scope'
              : weekly.week2.metrics.completeness.missingCount > 0
                ? `Week 2 is observed-only (${weekly.week2.metrics.completeness.missingCount} missing report)`
                : 'Week 1 & Week 2 report completeness status tracked'}
          </p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeklyChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="week" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(val: unknown) => formatInr(Number(val) || 0)} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="grossInr" name="Gross (₹)" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="discountsInr" name="Discounts (₹)" fill="#d97706" radius={[4, 4, 0, 0]} />
                <Bar dataKey="netInr" name="Net (₹)" fill="#0f172a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Product Comparison */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900">Product Comparison</h2>
          <p className="text-xs text-slate-500 mb-4">Units sold &amp; Net Sales (₹)</p>
          <div className="h-64 w-full">
            {metrics.salesByProduct.length === 0 ? (
              <div className="h-full w-full flex items-center justify-center text-xs text-slate-500">
                No product sales in the selected scope.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.salesByProduct}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip
                    formatter={(val: unknown, name: unknown) => {
                      const num = Number(val) || 0;
                      const label = String(name ?? '');
                      return label.includes('Net Sales') ? formatInr(num) : `${num} units`;
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="netInr" name="Net Sales (₹)" fill="#0f766e" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="unitsSold" name="Units Sold" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Channel Split & Event vs Routine */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Sales by Channel</h2>
            <p className="text-xs text-slate-500 mb-3">Net sales by channel</p>
            <div className="h-56 w-full">
              {metrics.salesByChannel.length === 0 ? (
                <div className="h-full w-full flex items-center justify-center text-xs text-slate-500">
                  No channel sales in the selected scope.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.salesByChannel}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(val: unknown) => formatInr(Number(val) || 0)} />
                    <Bar dataKey="netInr" name="Net Sales (₹)" fill="#0f172a" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          <div>
            <h2 className="text-sm font-semibold text-slate-900">Routine vs Event Sales</h2>
            <p className="text-xs text-slate-500 mb-3">COLLEGE_EVENT separated</p>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={eventVsRoutineData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="segment" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(val: unknown) => formatInr(Number(val) || 0)} />
                  <Bar dataKey="netInr" name="Net Sales (₹)" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
