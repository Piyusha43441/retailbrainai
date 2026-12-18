import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Info, Upload, X } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  autoSuggestColumnMapping,
  downloadCustomCsvTemplate,
  EXPECTED_SALES_FIELDS,
  mapRowsToRawSales,
  parseDailyReportSheet,
  parseProductMasterSheet,
  parseSourceRegisterSheet,
  parseSpreadsheetFile,
  parseStoreMasterSheet,
  type ParsedWorkbookResult,
} from '../utils/excelUtils';
import type { DailyReport, Product, SourceRegisterEntry, Store } from '../types/retail';

interface ImportWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: 'REPLACE_WITH_USER' | 'APPEND_USER';
}

function buildValidMapping(
  headers: string[],
  saved: Record<string, string>
): Record<string, string> {
  const headerSet = new Set(headers);
  const filteredSaved: Record<string, string> = {};
  for (const [k, v] of Object.entries(saved)) {
    if (v && headerSet.has(v)) {
      filteredSaved[k] = v;
    }
  }
  return { ...filteredSaved, ...autoSuggestColumnMapping(headers) };
}

export function ImportWizardModal({ isOpen, onClose, initialMode }: ImportWizardModalProps) {
  const { state, commitImportedRecords, showToast } = useWorkspace();
  const [step, setStep] = useState<'UPLOAD' | 'MAP' | 'PREVIEW'>('UPLOAD');
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workbook, setWorkbook] = useState<ParsedWorkbookResult | null>(null);
  const [selectedSalesSheet, setSelectedSalesSheet] = useState<string>('');
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [importMode, setImportMode] = useState<'REPLACE_WITH_USER' | 'APPEND_USER'>(
    initialMode ?? (state.datasetOrigin === 'USER_UPLOAD' ? 'APPEND_USER' : 'REPLACE_WITH_USER')
  );
  const [confirmedReplace, setConfirmedReplace] = useState(false);
  const [previewBatchId, setPreviewBatchId] = useState<string>('');

  useEffect(() => {
    if (isOpen && step === 'UPLOAD') {
      setImportMode(
        initialMode ?? (state.datasetOrigin === 'USER_UPLOAD' ? 'APPEND_USER' : 'REPLACE_WITH_USER')
      );
      setConfirmedReplace(false);
      setError(null);
    }
  }, [isOpen, step, state.datasetOrigin, initialMode]);

  if (!isOpen) return null;

  const resetModal = () => {
    setStep('UPLOAD');
    setWorkbook(null);
    setSelectedSalesSheet('');
    setColumnMapping({});
    setError(null);
    setConfirmedReplace(false);
    onClose();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setParsing(true);
    try {
      const parsed = await parseSpreadsheetFile(file);
      setWorkbook(parsed);
      // Pick Sales_Raw if present, else first non-Read_Me sheet
      const salesSheet =
        parsed.sheets.find((s) => s.name.toLowerCase().includes('sales')) ??
        parsed.sheets.find((s) => !s.name.toLowerCase().includes('read_me')) ??
        parsed.sheets[0];
      setSelectedSalesSheet(salesSheet.name);
      setColumnMapping(buildValidMapping(salesSheet.headers, state.savedColumnMappings));
      setStep('MAP');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to parse spreadsheet.');
    } finally {
      setParsing(false);
      e.target.value = '';
    }
  };

  const activeSheet = workbook?.sheets.find((s) => s.name === selectedSalesSheet) ?? null;

  const missingRequiredMappings = EXPECTED_SALES_FIELDS.filter(
    (f) => f.required && !columnMapping[f.key]
  );

  // Preview calculation using stable batch ID for the previewed session
  const previewMapped =
    activeSheet && step === 'PREVIEW' && previewBatchId
      ? mapRowsToRawSales(
          activeSheet.rows,
          columnMapping,
          workbook?.filename ?? 'upload',
          activeSheet.name,
          previewBatchId,
          importMode === 'REPLACE_WITH_USER' ? 0 : state.rawSales.length
        )
      : null;

  const handleCommit = () => {
    if (!workbook || !activeSheet || !previewMapped) return;
    if (previewMapped.rawRecords.length === 0) {
      setError('No sales rows were parsed from the selected sheet. Choose a valid sheet before committing.');
      return;
    }
    if (
      importMode === 'REPLACE_WITH_USER' &&
      state.initialized &&
      !confirmedReplace
    ) {
      setError('Please confirm replacing the existing workspace dataset before committing.');
      return;
    }

    // Also inspect auxiliary sheets if present
    const storeSheet = workbook.sheets.find((s) => s.name.toLowerCase().includes('store_master'));
    const prodSheet = workbook.sheets.find((s) => s.name.toLowerCase().includes('product_master'));
    const reportSheet = workbook.sheets.find((s) => s.name.toLowerCase().includes('daily_report'));
    const sourceSheet = workbook.sheets.find((s) => s.name.toLowerCase().includes('source_register'));

    const newStores: Store[] | undefined = storeSheet
      ? parseStoreMasterSheet(storeSheet.rows)
      : undefined;
    const newProducts: Product[] | undefined = prodSheet
      ? parseProductMasterSheet(prodSheet.rows)
      : undefined;
    const newDailyReports: DailyReport[] | undefined = reportSheet
      ? parseDailyReportSheet(reportSheet.rows, workbook.filename, reportSheet.name, previewBatchId)
      : undefined;
    const newSourceEntries: SourceRegisterEntry[] | undefined = sourceSheet
      ? parseSourceRegisterSheet(sourceSheet.rows)
      : undefined;

    const acceptedCount =
      previewMapped.rawRecords.length - previewMapped.rowErrors.length;

    commitImportedRecords({
      mode: importMode,
      batch: {
        batch_id: previewBatchId,
        filename: workbook.filename,
        imported_at: new Date().toISOString(),
        dataset_origin: 'USER_UPLOAD',
        sheets: workbook.sheets.map((s) => ({ name: s.name, rowCount: s.rowCount })),
        accepted_count: Math.max(0, acceptedCount),
        rejected_count: previewMapped.rowErrors.length,
        warning_count: previewMapped.rowWarnings.length,
        column_mappings: { [activeSheet.name]: columnMapping },
        file_size_bytes: workbook.fileSizeBytes,
      },
      newRawSales: previewMapped.rawRecords,
      newStores,
      newProducts,
      newDailyReports,
      newSourceEntries,
      columnMappingUsed: columnMapping,
    });

    resetModal();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-wizard-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 id="import-wizard-title" className="text-lg font-semibold text-slate-900">
              Import &amp; Inspect Sales Records
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Supports .xlsx, .xls, and .csv · Formulas are disabled during import · Raw rows remain immutable
            </p>
          </div>
          <button
            type="button"
            onClick={resetModal}
            aria-label="Close import modal"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {error && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {step === 'UPLOAD' && (
            <div className="space-y-4">
              {state.initialized && (
                <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                  <p className="text-xs font-semibold text-slate-900">
                    Dataset Isolation Mode
                  </p>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="radio"
                        name="importMode"
                        checked={importMode === 'REPLACE_WITH_USER'}
                        onChange={() => setImportMode('REPLACE_WITH_USER')}
                        className="mt-0.5"
                      />
                      <span>
                        <strong>Start clean user dataset</strong> (recommended when switching from
                        sample data; keeps sample data separate)
                      </span>
                    </label>
                    {state.datasetOrigin === 'USER_UPLOAD' && (
                      <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="radio"
                          name="importMode"
                          checked={importMode === 'APPEND_USER'}
                          onChange={() => setImportMode('APPEND_USER')}
                          className="mt-0.5"
                        />
                        <span>
                          <strong>Append to current user dataset</strong> (for additional daily/store
                          files)
                        </span>
                      </label>
                    )}
                  </div>
                </div>
              )}

              <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 rounded-xl p-10 cursor-pointer hover:border-teal-600 hover:bg-teal-50/20 transition-colors">
                <Upload className="w-8 h-8 text-slate-400 mb-3" />
                <span className="text-sm font-medium text-slate-900">
                  {parsing ? 'Parsing workbook safely...' : 'Select an Excel (.xlsx / .xls) or CSV file'}
                </span>
                <span className="text-xs text-slate-500 mt-1">
                  Maximum file size: 15 MB · Multi-sheet workbooks automatically inspect Store_Master,
                  Product_Master, Daily_Report_Log, and Source_Register
                </span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileChange}
                  disabled={parsing}
                  className="hidden"
                />
              </label>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600 pt-1">
                <span>Need a quick test dataset? Download a clean CSV starter template.</span>
                <button
                  type="button"
                  onClick={downloadCustomCsvTemplate}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 w-fit whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download CSV Template
                </button>
              </div>
            </div>
          )}

          {step === 'MAP' && workbook && activeSheet && (
            <div className="space-y-5">
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-teal-700" />
                    <span className="text-sm font-semibold text-slate-900">{workbook.filename}</span>
                  </div>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {(workbook.fileSizeBytes / 1024).toFixed(1)} KB · {workbook.sheets.length} sheet(s)
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {workbook.sheets.map((s) => (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => {
                        setSelectedSalesSheet(s.name);
                        setColumnMapping(buildValidMapping(s.headers, state.savedColumnMappings));
                      }}
                      className={`px-3 py-1.5 text-xs rounded-md border transition-colors ${
                        selectedSalesSheet === s.name
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {s.name} ({s.rowCount} rows)
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-2">
                  Map Columns from &ldquo;{activeSheet.name}&rdquo; to L0 Sales Schema
                </h3>
                {missingRequiredMappings.length > 0 && (
                  <p className="text-xs text-amber-700 mb-3">
                    Required fields not yet mapped:{' '}
                    {missingRequiredMappings.map((m) => m.label).join(', ')}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {EXPECTED_SALES_FIELDS.map((field) => (
                    <div
                      key={field.key}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 bg-white"
                    >
                      <label
                        htmlFor={`map-${field.key}`}
                        className="text-xs font-medium text-slate-800"
                      >
                        {field.label}
                        {field.required && <span className="text-red-600 ml-0.5">*</span>}
                      </label>
                      <select
                        id={`map-${field.key}`}
                        value={columnMapping[field.key] ?? ''}
                        onChange={(e) =>
                          setColumnMapping((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        className="text-xs border border-slate-300 rounded px-2 py-1.5 bg-white text-slate-900 max-w-[180px]"
                      >
                        <option value="">-- Not mapped --</option>
                        {activeSheet.headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 'PREVIEW' && previewMapped && workbook && activeSheet && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                  <p className="text-xs text-slate-500">Rows Parsed</p>
                  <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
                    {previewMapped.rawRecords.length}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                  <p className="text-xs text-slate-500">Warnings</p>
                  <p className="text-xl font-semibold text-amber-700 tabular-nums mt-0.5">
                    {previewMapped.rowWarnings.length}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                  <p className="text-xs text-slate-500">Row-Level Errors</p>
                  <p className="text-xl font-semibold text-red-700 tabular-nums mt-0.5">
                    {previewMapped.rowErrors.length}
                  </p>
                </div>
              </div>

              {importMode === 'REPLACE_WITH_USER' &&
                (!workbook.sheets.some((s) => s.name.toLowerCase().includes('store_master')) ||
                  !workbook.sheets.some((s) => s.name.toLowerCase().includes('product_master'))) && (
                  <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-700 flex items-start gap-2">
                    <Info className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                    <span>
                      No <code className="font-mono">Store_Master</code> or{' '}
                      <code className="font-mono">Product_Master</code> sheet detected. Unique store
                      and product IDs from your uploaded rows will be registered automatically so
                      sample data is never mixed in.
                    </span>
                  </div>
                )}

              {previewMapped.rowErrors.length > 0 && (
                <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 space-y-1.5 max-h-40 overflow-y-auto">
                  <p className="text-xs font-semibold text-red-900">
                    Row-Level Issues Detected (rows will be flagged, not silently discarded):
                  </p>
                  {previewMapped.rowErrors.slice(0, 15).map((errItem, idx) => (
                    <p key={idx} className="text-xs text-red-800 font-mono">
                      [{errItem.sheet} row {errItem.rowNumber}] {errItem.message}
                    </p>
                  ))}
                </div>
              )}

              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="bg-slate-50 px-3 py-2 border-b border-slate-200 text-xs font-medium text-slate-700">
                  Preview (first 8 mapped rows from {activeSheet.name})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2">Row</th>
                        <th className="px-3 py-2">Txn ID</th>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Store</th>
                        <th className="px-3 py-2">Product</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Net (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {previewMapped.rawRecords.slice(0, 8).map((r) => (
                        <tr key={r.raw_record_id}>
                          <td className="px-3 py-2 font-mono text-slate-500">{r.row_number}</td>
                          <td className="px-3 py-2 font-mono">{r.transaction_id || '—'}</td>
                          <td className="px-3 py-2 font-mono">{r.sale_date || '—'}</td>
                          <td className="px-3 py-2 font-mono">{r.store_id || '—'}</td>
                          <td className="px-3 py-2 font-mono">{r.product_id || '—'}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{String(r.quantity)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{String(r.net_amount_inr)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {importMode === 'REPLACE_WITH_USER' && state.initialized && (
                <label className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmedReplace}
                    onChange={(e) => setConfirmedReplace(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    I understand this import will replace the current{' '}
                    {state.datasetOrigin === 'SAMPLE' ? 'sample dataset' : 'workspace dataset'} and
                    start a fresh user-uploaded dataset.
                  </span>
                </label>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-between bg-slate-50 rounded-b-xl">
          <button
            type="button"
            onClick={() => {
              showToast('info', 'Import cancelled. No records were modified.');
              resetModal();
            }}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
          >
            Cancel
          </button>

          <div className="flex items-center gap-2">
            {step === 'MAP' && (
              <button
                type="button"
                onClick={() => {
                  if (missingRequiredMappings.length > 0) {
                    setError('Please map all required columns marked with * before previewing.');
                    return;
                  }
                  setError(null);
                  setPreviewBatchId(`BATCH_${Date.now().toString(36).toUpperCase()}`);
                  setStep('PREVIEW');
                }}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                Preview Records
              </button>
            )}
            {step === 'PREVIEW' && (
              <>
                <button
                  type="button"
                  onClick={() => setStep('MAP')}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                >
                  Back to Mapping
                </button>
                <button
                  type="button"
                  disabled={!previewMapped || previewMapped.rawRecords.length === 0}
                  onClick={handleCommit}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Commit Import
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
