import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  RefreshCw,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { runWorkspaceDiagnostics, type DiagnosticCheckResult } from '../utils/diagnostics';

interface SettingsDiagnosticsViewProps {
  onResetAndUpload?: () => Promise<void> | void;
}

export function SettingsDiagnosticsView({ onResetAndUpload }: SettingsDiagnosticsViewProps) {
  const {
    state,
    storageEngine,
    health,
    refreshHealth,
    loadSampleDataset,
    resetWorkspaceData,
  } = useWorkspace();

  const [confirmAction, setConfirmAction] = useState<
    'RESET' | 'RESET_AND_UPLOAD' | 'RELOAD_SAMPLE' | null
  >(null);
  const [diagResults, setDiagResults] = useState<DiagnosticCheckResult[] | null>(null);
  const [diagRanAt, setDiagRanAt] = useState<string | null>(null);
  const [diagRunning, setDiagRunning] = useState(false);

  const rawCount = state.rawSales.length;
  const validatedIncludedCount = state.validatedSales.filter((v) => v.included_in_totals).length;
  const unresolvedCount = state.validatedSales.filter(
    (v) =>
      v.validation_status === 'DUPLICATE_CANDIDATE' ||
      v.validation_status === 'UNRESOLVED' ||
      (v.validation_status === 'ERROR' && v.user_decision === 'PENDING')
  ).length;
  const missingReportCount = state.dailyReports.filter(
    (r) => r.report_status === 'Missing' || r.sales_status === 'Unknown'
  ).length;
  const lastImport = state.importBatches[state.importBatches.length - 1];

  const handleRunDiagnostics = async () => {
    setDiagRunning(true);
    let latestHealth = { ...health, ok: false, geminiConfigured: false };
    if (import.meta.env.VITE_STATIC_ONLY !== 'true') {
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 2000);
      try {
        const res = await fetch('/api/health', {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        clearTimeout(tid);
        const contentType = res.headers.get('content-type') ?? '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          latestHealth = {
            checked: true,
            ok: Boolean(data.ok),
            geminiConfigured: Boolean(data.geminiConfigured),
            primaryModel: typeof data.primaryModel === 'string' ? data.primaryModel : undefined,
            fallbackModel: typeof data.fallbackModel === 'string' ? data.fallbackModel : undefined,
            firebaseConfigured: Boolean(data.firebaseConfigured),
            timestamp: data.timestamp || new Date().toISOString(),
          };
        }
      } catch {
        clearTimeout(tid);
      }
    }
    await refreshHealth();
    const checks = runWorkspaceDiagnostics(state, storageEngine, latestHealth);
    setDiagResults(checks);
    setDiagRanAt(new Date().toISOString());
    setDiagRunning(false);
  };

  const passCount = diagResults?.filter((c) => c.status === 'PASS').length ?? 0;
  const warnCount = diagResults?.filter((c) => c.status === 'WARN').length ?? 0;
  const failCount = diagResults?.filter((c) => c.status === 'FAIL').length ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Settings &amp; Diagnostics</h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Storage, data integrity checks, AI connection details, and workspace reset controls
          </p>
        </div>
        <button
          type="button"
          onClick={handleRunDiagnostics}
          disabled={diagRunning}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 w-fit whitespace-nowrap"
        >
          <Activity className="w-3.5 h-3.5" />
          {diagRunning ? 'Validating...' : 'Run Diagnostic Validation'}
        </button>
      </div>

      {/* Diagnostic Validation Runner Results */}
      {diagResults && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-900">
              Diagnostic Validation Report
              {diagRanAt && (
                <span className="font-normal text-slate-500 ml-2 tabular-nums">
                  ({new Date(diagRanAt).toLocaleTimeString('en-IN')})
                </span>
              )}
            </span>
            <span className="font-mono text-[11px] tabular-nums space-x-3">
              <span className="text-emerald-700 font-semibold">{passCount} PASS</span>
              <span className="text-amber-700 font-semibold">{warnCount} WARN</span>
              <span className="text-red-700 font-semibold">{failCount} FAIL</span>
            </span>
          </div>
          <div className="divide-y divide-slate-200">
            {diagResults.map((check) => (
              <div key={check.id} className="px-5 py-3 flex items-start justify-between gap-4 text-xs">
                <div className="flex items-start gap-2.5 min-w-0">
                  {check.status === 'PASS' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : check.status === 'WARN' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="font-semibold text-slate-900">{check.label}</p>
                    <p className="text-slate-600 mt-0.5">{check.detail}</p>
                  </div>
                </div>
                <span
                  className={`font-mono text-[11px] font-semibold shrink-0 ${
                    check.status === 'PASS'
                      ? 'text-emerald-700'
                      : check.status === 'WARN'
                        ? 'text-amber-700'
                        : 'text-red-700'
                  }`}
                >
                  {check.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Environment Overview */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <DiagnosticCard
          title="Application Runtime"
          status={
            !health.checked
              ? 'Checking Runtime...'
              : health.ok
                ? 'Online (Full-Stack Server)'
                : 'Static / Browser-Only Mode'
          }
          healthy={health.checked}
          detail={
            health.ok
              ? `Optional backend API online · Last checked: ${health.timestamp ? new Date(health.timestamp).toLocaleTimeString('en-IN') : 'Just now'}`
              : 'Runs directly in your browser (EdgeOne Pages compatible, no backend server required).'
          }
        />
        <DiagnosticCard
          title="Browser Persistence Engine"
          status={storageEngine !== 'None' ? `Active (${storageEngine})` : 'Not Persisted Yet'}
          healthy={storageEngine !== 'None'}
          detail="Single-user L0 records persist locally across browser refreshes."
        />
        <DiagnosticCard
          title="Dataset Import Status"
          status={
            state.datasetOrigin === 'SAMPLE'
              ? 'Fictional Sample Dataset Loaded'
              : state.datasetOrigin === 'USER_UPLOAD'
                ? 'User Imported Dataset Active'
                : 'No Dataset Loaded'
          }
          healthy={state.initialized}
          detail={
            lastImport
              ? `Last import: ${new Date(lastImport.imported_at).toLocaleString('en-IN')} (${lastImport.filename})`
              : 'No import batches recorded.'
          }
        />
        <DiagnosticCard
          title="AI Assistant Engine"
          status={
            health.geminiConfigured
              ? `Local + Optional Gemini (${health.primaryModel ?? 'gemini-3.5-flash-lite'})`
              : 'Built-In Local Engine (Ready)'
          }
          healthy
          detail={
            health.geminiConfigured
              ? `Instant local engine answers in milliseconds with optional Gemini narrative enhancement${health.fallbackModel ? ` (${health.fallbackModel} fallback)` : ''}.`
              : 'Instant client-side evidence engine runs natively with zero tokens or API keys required.'
          }
        />
        <DiagnosticCard
          title="Firebase Cloud Sync & Auth"
          status={health.firebaseConfigured ? 'Configured' : 'Not Configured (Local-Only L0 Mode)'}
          healthy={health.firebaseConfigured}
          detail={
            health.firebaseConfigured
              ? 'Firebase configuration detected.'
              : 'Workspace runs in single-user browser storage without cloud sync or authentication.'
          }
        />
      </div>

      {/* Dataset Counts */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-slate-900">Record &amp; Quality Counters</h2>
          <button
            type="button"
            onClick={refreshHealth}
            className="inline-flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Status
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-500">Raw Imported Rows</span>
            <div className="text-xl font-bold text-slate-900 tabular-nums mt-1">{rawCount}</div>
          </div>
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-500">Included Validated Rows</span>
            <div className="text-xl font-bold text-teal-700 tabular-nums mt-1">
              {validatedIncludedCount}
            </div>
          </div>
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-500">Unresolved Rows</span>
            <div className="text-xl font-bold text-amber-700 tabular-nums mt-1">
              {unresolvedCount}
            </div>
          </div>
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-500">Missing Daily Reports</span>
            <div className="text-xl font-bold text-red-700 tabular-nums mt-1">
              {missingReportCount}
            </div>
          </div>
        </div>
      </div>

      {/* Data Reset & Custom Dataset Upload Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Workspace Data Reset &amp; Upload</h2>
        <p className="text-xs text-slate-600">
          Resetting clears all stored records, review decisions, and task progress cleanly before
          uploading a custom CSV/Excel test dataset—sample data is never mixed into uploaded files.
        </p>

        <div className="flex flex-wrap gap-3">
          {onResetAndUpload && (
            <button
              type="button"
              onClick={() => setConfirmAction('RESET_AND_UPLOAD')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Clear Records &amp; Upload Custom Dataset
            </button>
          )}
          <button
            type="button"
            onClick={() => setConfirmAction('RELOAD_SAMPLE')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 whitespace-nowrap"
          >
            <Database className="w-3.5 h-3.5" />
            Reset to FreshLoaf Sample Dataset
          </button>
          <button
            type="button"
            onClick={() => setConfirmAction('RESET')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear All Workspace Data
          </button>
        </div>

        {confirmAction && (
          <div
            role="alertdialog"
            aria-modal="true"
            className="p-4 rounded-lg bg-amber-50 border border-amber-300 space-y-3"
          >
            <p className="text-xs font-semibold text-amber-950">
              {confirmAction === 'RESET_AND_UPLOAD'
                ? 'Confirm clearing all current records, review decisions, and correction logs, then opening the upload wizard for a custom dataset?'
                : confirmAction === 'RESET'
                  ? 'Confirm clearing all imported records, review decisions, and correction logs from browser storage?'
                  : 'Confirm replacing current workspace data with the fictional FreshLoaf Bakery sample dataset?'}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  const action = confirmAction;
                  setConfirmAction(null);
                  setDiagResults(null);
                  if (action === 'RESET_AND_UPLOAD' && onResetAndUpload) {
                    await onResetAndUpload();
                  } else if (action === 'RESET') {
                    await resetWorkspaceData();
                  } else {
                    await loadSampleDataset();
                  }
                }}
                className="px-3.5 py-1.5 text-xs font-medium text-white bg-red-700 rounded-lg hover:bg-red-800"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function DiagnosticCard({
  title,
  status,
  healthy,
  detail,
}: {
  title: string;
  status: string;
  healthy: boolean;
  detail: string;
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700">{title}</span>
        {healthy ? (
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
        ) : (
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
        )}
      </div>
      <p className={`text-sm font-semibold ${healthy ? 'text-slate-900' : 'text-amber-800'}`}>
        {status}
      </p>
      <p className="text-[11px] text-slate-500">{detail}</p>
    </div>
  );
}
