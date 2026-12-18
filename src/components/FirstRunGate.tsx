import { Database, Download, FileSpreadsheet, ShieldCheck, Upload } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { downloadCustomCsvTemplate, downloadSampleWorkbook } from '../utils/excelUtils';

interface FirstRunGateProps {
  onOpenImportModal: () => void;
}

export function FirstRunGate({ onOpenImportModal }: FirstRunGateProps) {
  const { loadSampleDataset } = useWorkspace();

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="max-w-3xl w-full bg-white border border-slate-200 rounded-xl p-8 md:p-10">
        <div className="flex items-center justify-between gap-4 pb-6 border-b border-slate-200">
          <div>
            <p className="text-xs font-medium text-teal-700 tracking-wide">
              RetailBrain AI · Level 0 Dataset Preparation
            </p>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-900 mt-1 text-balance">
              Retail intelligence, backed by evidence.
            </h1>
            <p className="text-sm text-slate-600 mt-2 max-w-2xl">
              Understand your sales records before making your next decision. Choose how you want
              to begin your workspace session.
            </p>
          </div>
        </div>

        <div className="mt-6 bg-slate-50 border border-slate-200 rounded-lg p-4">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
            <div className="text-sm text-slate-700 space-y-1">
              <p className="font-semibold text-slate-900">
                Educational Sample Notice — FreshLoaf Bakery (Patna, Bihar)
              </p>
              <p>
                The included FreshLoaf Bakery dataset (FreshLoaf Campus &amp; FreshLoaf Family,
                30 Nov – 13 Dec 2026) is a fictional educational project dataset designed to
                demonstrate duplicate review, missing vs. confirmed zero-sales reports, and event
                segmentation. User-uploaded files remain strictly isolated from sample data.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6">
          <button
            type="button"
            onClick={loadSampleDataset}
            className="text-left p-5 rounded-lg border border-slate-200 hover:border-teal-600 hover:bg-teal-50/30 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 group"
          >
            <div className="flex items-center justify-between">
              <Database className="w-5 h-5 text-teal-700" />
              <span className="text-xs font-medium text-teal-700">Recommended Demo</span>
            </div>
            <h2 className="text-base font-semibold text-slate-900 mt-3">
              Load included FreshLoaf sample dataset
            </h2>
            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              Loads 43 raw transaction lines, 28 daily store reports (including 1 missing report and
              1 confirmed zero-sales day), and a pre-configured L0 validation queue.
            </p>
            <div className="mt-4 inline-flex items-center text-xs font-semibold text-teal-700 group-hover:underline">
              Load Sample Dataset
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenImportModal}
            className="text-left p-5 rounded-lg border border-slate-200 hover:border-blue-600 hover:bg-blue-50/30 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 group"
          >
            <div className="flex items-center justify-between">
              <Upload className="w-5 h-5 text-blue-700" />
              <span className="text-xs font-medium text-blue-700">Bring Your Own Data</span>
            </div>
            <h2 className="text-base font-semibold text-slate-900 mt-3">
              Upload my own Excel or CSV files
            </h2>
            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              Import .xlsx, .xls, or .csv files, inspect workbook sheets, map columns to the L0
              schema, preview validation issues, and persist safely in your browser.
            </p>
            <div className="mt-4 inline-flex items-center text-xs font-semibold text-blue-700 group-hover:underline">
              Open Import Wizard
            </div>
          </button>
        </div>

        <div className="mt-6 pt-5 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <FileSpreadsheet className="w-4 h-4 text-slate-500 shrink-0" />
            <span>
              Looking for the multi-sheet workbook format? Download a template with Read_Me,
              Store_Master, Product_Master, Sales_Raw, Daily_Report_Log, and Source_Register.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={downloadCustomCsvTemplate}
              className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              CSV Template (.csv)
            </button>
            <button
              type="button"
              onClick={downloadSampleWorkbook}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Sample Workbook (.xlsx)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
