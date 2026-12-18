import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { computeScopeCompleteness, computeSummaryMetrics } from '../utils/calculations';
import { formatInr } from '../utils/validationEngine';

export function StoresProductsView() {
  const { state, filters, addOrUpdateStore, addOrUpdateProduct, showToast } = useWorkspace();
  const [storeId, setStoreId] = useState('');
  const [storeName, setStoreName] = useState('');
  const [storeLocation, setStoreLocation] = useState('');
  const [storeSegment, setStoreSegment] = useState('');

  const [prodId, setProdId] = useState('');
  const [prodName, setProdName] = useState('');
  const [prodUnit, setProdUnit] = useState('400g Loaf');
  const [prodPrice, setProdPrice] = useState('');
  const [priceNote, setPriceNote] = useState('');

  const metrics = computeSummaryMetrics(
    state.validatedSales,
    state.dailyReports,
    state.stores,
    state.products,
    { ...filters, storeId: 'ALL', productId: 'ALL' }
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Stores &amp; Products</h1>
        <p className="text-xs text-slate-600 mt-0.5">
          Manage store profiles and product catalogue · Updating a product price logs price history without altering historical transaction prices
        </p>
      </div>

      {/* Stores Section */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <h2 className="text-base font-semibold text-slate-900">Store Master &amp; Performance</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {state.stores.map((s) => {
            const agg = metrics.salesByStore.find((b) => b.id === s.store_id);
            const comp = computeScopeCompleteness(
              state.dailyReports,
              state.stores,
              filters.startDate,
              filters.endDate,
              s.store_id
            );
            return (
              <div key={s.store_id} className="p-4 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-mono text-slate-500">{s.store_id}</span>
                    <h3 className="text-sm font-semibold text-slate-900">{s.store_name}</h3>
                    <p className="text-xs text-slate-600">{s.location}</p>
                    <p className="text-xs text-slate-500 mt-0.5">Segment: {s.customer_segment}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setStoreId(s.store_id);
                      setStoreName(s.store_name);
                      setStoreLocation(s.location);
                      setStoreSegment(s.customer_segment);
                    }}
                    className="text-xs font-medium text-teal-700 hover:underline"
                  >
                    Edit
                  </button>
                </div>
                <div className="pt-2 border-t border-slate-200 grid grid-cols-3 gap-2 text-xs tabular-nums">
                  <div>
                    <span className="text-slate-500">Observed Net</span>
                    <div className="font-semibold text-slate-900">{formatInr(agg?.netInr ?? 0)}</div>
                  </div>
                  <div>
                    <span className="text-slate-500">Units Sold</span>
                    <div className="font-semibold text-slate-900">{agg?.unitsSold ?? 0}</div>
                  </div>
                  <div>
                    <span className="text-slate-500">Reports</span>
                    <div className={`font-semibold ${comp.missingCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {comp.expectedReports - comp.missingCount}/{comp.expectedReports}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="pt-4 border-t border-slate-200">
          <p className="text-xs font-semibold text-slate-800 mb-2">Add or Update Store</p>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            <input
              type="text"
              value={storeId}
              onChange={(e) => setStoreId(e.target.value)}
              placeholder="Store ID (e.g. STR_03)"
              className="text-xs border border-slate-300 rounded-lg px-2.5 py-2"
            />
            <input
              type="text"
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              placeholder="Store Name"
              className="text-xs border border-slate-300 rounded-lg px-2.5 py-2"
            />
            <input
              type="text"
              value={storeLocation}
              onChange={(e) => setStoreLocation(e.target.value)}
              placeholder="Location"
              className="text-xs border border-slate-300 rounded-lg px-2.5 py-2"
            />
            <input
              type="text"
              value={storeSegment}
              onChange={(e) => setStoreSegment(e.target.value)}
              placeholder="Customer Segment"
              className="text-xs border border-slate-300 rounded-lg px-2.5 py-2"
            />
            <button
              type="button"
              onClick={() => {
                if (!storeId.trim() || !storeName.trim()) {
                  showToast('error', 'Store ID and Store Name are required.');
                  return;
                }
                addOrUpdateStore({
                  store_id: storeId.trim(),
                  store_name: storeName.trim(),
                  location: storeLocation.trim() || 'Patna, Bihar',
                  customer_segment: storeSegment.trim() || 'General Retail',
                });
                setStoreId('');
                setStoreName('');
                setStoreLocation('');
                setStoreSegment('');
              }}
              className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
            >
              <Plus className="w-3.5 h-3.5" />
              Save Store
            </button>
          </div>
        </div>
      </div>

      {/* Products Section */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <h2 className="text-base font-semibold text-slate-900">Product Catalogue &amp; Price History</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {state.products.map((p) => {
            const agg = metrics.salesByProduct.find((b) => b.id === p.product_id);
            const totalUnits = metrics.unitsSold || 1;
            const share = Math.round(((agg?.unitsSold ?? 0) / totalUnits) * 1000) / 10;
            return (
              <div key={p.product_id} className="p-4 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-mono text-slate-500">{p.product_id} · {p.unit}</span>
                    <h3 className="text-sm font-semibold text-slate-900">{p.product_name}</h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Current Master Price: <strong className="tabular-nums">{formatInr(p.list_price_inr)}</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProdId(p.product_id);
                      setProdName(p.product_name);
                      setProdUnit(p.unit);
                      setProdPrice(String(p.list_price_inr));
                      setPriceNote('');
                    }}
                    className="text-xs font-medium text-teal-700 hover:underline"
                  >
                    Edit / Update Price
                  </button>
                </div>

                <div className="pt-2 border-t border-slate-200 grid grid-cols-3 gap-2 text-xs tabular-nums">
                  <div>
                    <span className="text-slate-500">Observed Net</span>
                    <div className="font-semibold text-slate-900">{formatInr(agg?.netInr ?? 0)}</div>
                  </div>
                  <div>
                    <span className="text-slate-500">Units Sold</span>
                    <div className="font-semibold text-slate-900">{agg?.unitsSold ?? 0}</div>
                  </div>
                  <div>
                    <span className="text-slate-500">Unit Mix</span>
                    <div className="font-semibold text-slate-900">{share}%</div>
                  </div>
                </div>

                {p.price_history.length > 0 && (
                  <div className="pt-2 border-t border-slate-200">
                    <p className="text-[11px] font-semibold text-slate-700 mb-1">Price History</p>
                    <ul className="space-y-0.5 text-[11px] text-slate-600 font-mono">
                      {p.price_history.map((h, i) => (
                        <li key={i}>
                          {h.effective_from}: ₹{h.price_inr} {h.note ? `(${h.note})` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="pt-4 border-t border-slate-200">
          <p className="text-xs font-semibold text-slate-800 mb-2">
            Add or Update Product (Historical Transaction Prices Remain Untouched)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
            <input
              type="text"
              value={prodId}
              onChange={(e) => setProdId(e.target.value)}
              placeholder="Product ID (PRD_03)"
              className="text-xs border border-slate-300 rounded-lg px-2.5 py-2"
            />
            <input
              type="text"
              value={prodName}
              onChange={(e) => setProdName(e.target.value)}
              placeholder="Product Name"
              className="text-xs border border-slate-300 rounded-lg px-2.5 py-2"
            />
            <input
              type="text"
              value={prodUnit}
              onChange={(e) => setProdUnit(e.target.value)}
              placeholder="Unit"
              className="text-xs border border-slate-300 rounded-lg px-2.5 py-2"
            />
            <input
              type="number"
              value={prodPrice}
              onChange={(e) => setProdPrice(e.target.value)}
              placeholder="List Price ₹"
              className="text-xs border border-slate-300 rounded-lg px-2.5 py-2"
            />
            <input
              type="text"
              value={priceNote}
              onChange={(e) => setPriceNote(e.target.value)}
              placeholder="Price change note"
              className="text-xs border border-slate-300 rounded-lg px-2.5 py-2"
            />
            <button
              type="button"
              onClick={() => {
                if (!prodId.trim() || !prodName.trim()) {
                  showToast('error', 'Product ID and Product Name are required.');
                  return;
                }
                const priceNum = Number(prodPrice);
                if (!Number.isFinite(priceNum) || priceNum <= 0) {
                  showToast('error', 'List price must be a positive number in INR.');
                  return;
                }
                const existing = state.products.find((p) => p.product_id === prodId.trim());
                addOrUpdateProduct(
                  {
                    product_id: prodId.trim(),
                    product_name: prodName.trim(),
                    unit: prodUnit.trim() || 'Unit',
                    list_price_inr: priceNum,
                    price_history: existing?.price_history ?? [
                      {
                        effective_from: new Date().toISOString().slice(0, 10),
                        price_inr: priceNum,
                        note: priceNote.trim() || 'Added to Product Master',
                      },
                    ],
                  },
                  priceNote.trim()
                );
                setProdId('');
                setProdName('');
                setProdPrice('');
                setPriceNote('');
              }}
              className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
            >
              <Plus className="w-3.5 h-3.5" />
              Save Product
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
