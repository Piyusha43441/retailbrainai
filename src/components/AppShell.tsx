import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  CheckCircle2,
  ChevronDown,
  Circle,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  GitBranch,
  LayoutDashboard,
  Menu,
  MessageSquareText,
  RotateCcw,
  Settings,
  ShieldAlert,
  Store,
  Table2,
  Upload,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import type { AppRoute } from '../types/retail';
import { ASSIGNMENT_TASKS } from '../utils/assignmentTasks';
import { computeScopeCompleteness } from '../utils/calculations';
import { formatDateDisplay } from '../utils/validationEngine';
import { AskRetailBrainView } from './AskRetailBrainView';
import { DataQualityCentre } from './DataQualityCentre';
import { DataWorkspace } from './DataWorkspace';
import { FirstRunGate } from './FirstRunGate';
import { ImportWizardModal } from './ImportWizardModal';
import { L0AssignmentTasksView } from './L0AssignmentTasksView';
import { OverviewDashboard } from './OverviewDashboard';
import { ProjectLevelsView } from './ProjectLevelsView';
import { ReportsExportsView } from './ReportsExportsView';
import { SalesAnalyticsView } from './SalesAnalyticsView';
import { SettingsDiagnosticsView } from './SettingsDiagnosticsView';
import { StoresProductsView } from './StoresProductsView';

const NAV_ITEMS: { id: AppRoute; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'l0_tasks', label: 'L0 Tasks', icon: ClipboardCheck },
  { id: 'workspace', label: 'Data Workspace', icon: Table2 },
  { id: 'quality', label: 'Data Quality', icon: ShieldAlert },
  { id: 'stores_products', label: 'Stores & Products', icon: Store },
  { id: 'analytics', label: 'Sales Analytics', icon: BarChart3 },
  { id: 'assistant', label: 'AI Assistant', icon: MessageSquareText },
  { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
  { id: 'levels', label: 'Project Levels', icon: GitBranch },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function AppShell() {
  const {
    state,
    loading,
    activeRoute,
    setActiveRoute,
    activeAssignmentTask,
    openAssignmentTask,
    resetWorkspaceData,
    filters,
    toast,
    clearToast,
  } = useWorkspace();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importInitialMode, setImportInitialMode] = useState<
    'REPLACE_WITH_USER' | 'APPEND_USER' | undefined
  >(undefined);
  const [notifOpen, setNotifOpen] = useState(false);
  const [l0NavExpanded, setL0NavExpanded] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeRoute === 'l0_tasks' && activeAssignmentTask) {
      setL0NavExpanded(true);
    }
  }, [activeRoute, activeAssignmentTask]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setResetConfirmOpen(false);
        setMobileNavOpen(false);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const openImport = (mode?: 'REPLACE_WITH_USER' | 'APPEND_USER') => {
    setImportInitialMode(mode);
    setImportModalOpen(true);
  };

  const handleResetAndUpload = async () => {
    await resetWorkspaceData();
    setResetConfirmOpen(false);
    setMobileNavOpen(false);
    setImportInitialMode('REPLACE_WITH_USER');
    setImportModalOpen(true);
  };

  const handleResetOnly = async () => {
    await resetWorkspaceData();
    setResetConfirmOpen(false);
    setMobileNavOpen(false);
  };

  const toastBanner = toast ? (
    <div
      role="status"
      className={`fixed bottom-4 right-4 z-50 max-w-sm px-4 py-3 rounded-lg border shadow-md text-xs flex items-center justify-between gap-3 ${
        toast.type === 'error'
          ? 'bg-red-50 border-red-200 text-red-900'
          : toast.type === 'success'
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
            : 'bg-white border-slate-200 text-slate-800'
      }`}
    >
      <span>{toast.message}</span>
      <button
        type="button"
        onClick={clearToast}
        aria-label="Dismiss message"
        className="text-slate-500 hover:text-slate-900 shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  ) : null;

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 p-6 max-w-6xl mx-auto space-y-4">
        <div className="h-10 w-64 bg-slate-200 rounded-lg animate-pulse" />
        <div className="grid grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (!state.initialized) {
    return (
      <>
        <FirstRunGate onOpenImportModal={() => openImport('REPLACE_WITH_USER')} />
        <ImportWizardModal
          isOpen={importModalOpen}
          initialMode={importInitialMode}
          onClose={() => {
            setImportModalOpen(false);
            setImportInitialMode(undefined);
          }}
        />
        {toastBanner}
      </>
    );
  }

  const completeness = computeScopeCompleteness(
    state.dailyReports,
    state.stores,
    filters.startDate,
    filters.endDate,
    'ALL'
  );
  const openHighAlerts = state.reviewItems.filter(
    (r) => r.severity === 'HIGH' && (r.status === 'PENDING' || r.status === 'NEEDS_INVESTIGATION')
  );
  const isCompleteScope = completeness.isComplete && openHighAlerts.length === 0;
  const completedTasksCount = ASSIGNMENT_TASKS.filter(
    (t) => state.assignmentState.taskStatuses[t.id] === 'Completed'
  ).length;

  const renderNavList = (isMobile: boolean) => (
    <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary navigation">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = activeRoute === item.id;

        if (item.id === 'l0_tasks') {
          return (
            <div key={item.id} className="space-y-0.5">
              <div
                className={`w-full flex items-center rounded-lg transition-colors ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveRoute('l0_tasks');
                    setL0NavExpanded((prev) => (active ? !prev : true));
                    if (isMobile) setMobileNavOpen(false);
                  }}
                  className={`flex-1 flex items-center gap-2.5 px-3 text-xs font-medium whitespace-nowrap text-left ${
                    isMobile ? 'py-2.5' : 'py-2'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
                <button
                  type="button"
                  aria-expanded={l0NavExpanded}
                  aria-label="Toggle L0 tasks submenu"
                  onClick={() => setL0NavExpanded((prev) => !prev)}
                  className={`flex items-center gap-1 pr-2.5 pl-1 ${isMobile ? 'py-2.5' : 'py-2'}`}
                >
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'text-teal-300' : 'text-teal-700'
                    }`}
                  >
                    {completedTasksCount}/7
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${
                      l0NavExpanded ? 'rotate-180' : ''
                    } ${active ? 'text-slate-300' : 'text-slate-400'}`}
                  />
                </button>
              </div>

              {l0NavExpanded && (
                <div className="pl-5 pr-1 py-1 space-y-0.5 border-l border-slate-200 ml-5">
                  {ASSIGNMENT_TASKS.map((task) => {
                    const taskActive = activeRoute === 'l0_tasks' && activeAssignmentTask === task.id;
                    const taskStatus = state.assignmentState.taskStatuses[task.id];
                    return (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => {
                          openAssignmentTask(task.id);
                          if (isMobile) setMobileNavOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] rounded-md transition-colors text-left ${
                          taskActive
                            ? 'bg-slate-100 text-slate-900 font-semibold'
                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                        }`}
                        title={task.fullTitle}
                      >
                        <span className="truncate">
                          <span className="font-mono text-slate-400 mr-1.5">
                            {task.numberLabel.replace('Task ', '')}
                          </span>
                          {task.shortTitle}
                        </span>
                        {taskStatus === 'Completed' ? (
                          <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                        ) : taskStatus === 'In Progress' ? (
                          <Clock className="w-3 h-3 text-blue-600 shrink-0" />
                        ) : (
                          <Circle className="w-3 h-3 text-slate-300 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        }

        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setActiveRoute(item.id);
              if (isMobile) setMobileNavOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              isMobile ? 'py-2.5' : 'py-2'
            } ${
              active
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </span>
            {item.id === 'quality' && openHighAlerts.length > 0 && (
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  active ? 'text-amber-300' : 'text-red-700'
                }`}
              >
                {openHighAlerts.length}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 bg-white border-r border-slate-200 shrink-0">
        <div className="px-5 py-5 border-b border-slate-200">
          <div className="text-lg font-bold tracking-tight text-slate-900 font-display">
            RetailBrain AI
          </div>
          <div className="mt-3">
            <span className="block text-[11px] text-slate-500 mb-1">Active Business</span>
            <button
              type="button"
              onClick={() => setActiveRoute('workspace')}
              className="w-full text-left text-xs font-medium border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-900 transition-colors truncate"
              title={state.businessProfile.businessName}
            >
              {state.businessProfile.businessName}
            </button>
          </div>
        </div>

        {renderNavList(false)}

        <div className="p-4 border-t border-slate-200 space-y-2.5 text-[11px] text-slate-500">
          <div>
            <p className="font-medium text-slate-700">
              {state.datasetOrigin === 'SAMPLE' ? 'Sample Project Data' : 'User Dataset Active'}
            </p>
            <p className="mt-0.5">Level 0 · Local Browser Session</p>
          </div>
          <button
            type="button"
            onClick={() => setResetConfirmOpen(true)}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-lg hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset &amp; Upload Data
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 max-w-[82vw] bg-white h-full border-r border-slate-200 flex flex-col z-10">
            <div className="px-4 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="text-base font-bold text-slate-900 font-display">RetailBrain AI</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900"
                aria-label="Close navigation menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderNavList(true)}
            <div className="p-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  setResetConfirmOpen(true);
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset &amp; Upload Data
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-700 hover:bg-slate-100 rounded-lg"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 truncate">
              <span className="font-semibold text-slate-900 whitespace-nowrap">
                {state.businessProfile.businessName}
              </span>
              {filters.startDate && filters.endDate && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="whitespace-nowrap tabular-nums">
                    {formatDateDisplay(filters.startDate)} – {formatDateDisplay(filters.endDate)}
                  </span>
                </>
              )}
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span
                className={`hidden sm:inline font-medium whitespace-nowrap ${
                  isCompleteScope ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {isCompleteScope
                  ? 'Verified Complete'
                  : `Incomplete (${completeness.missingCount} missing report · ${openHighAlerts.length} open alerts)`}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 relative" ref={notifRef}>
            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              aria-label="Toggle data-quality notifications"
              aria-expanded={notifOpen}
              className="relative p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
            >
              <Bell className="w-4 h-4" />
              {openHighAlerts.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 text-[10px] font-mono font-bold text-red-700 bg-red-50 border border-red-200 rounded px-1">
                  {openHighAlerts.length}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 top-11 z-40 w-80 bg-white border border-slate-200 rounded-xl shadow-lg p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="text-xs font-semibold text-slate-900">
                    Active Quality &amp; Report Alerts
                  </span>
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    className="text-slate-400 hover:text-slate-700"
                    aria-label="Close notifications"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {openHighAlerts.length === 0 ? (
                  <p className="text-xs text-slate-500">No open high-priority alerts.</p>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {openHighAlerts.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => {
                          setActiveRoute('quality');
                          setNotifOpen(false);
                        }}
                        className="w-full text-left p-2.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs"
                      >
                        <p className="font-semibold text-slate-900">{a.title}</p>
                        <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">{a.evidence}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="hidden md:flex items-center text-xs text-slate-600 border-l border-slate-200 pl-3 whitespace-nowrap">
              Local Workspace
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {activeRoute === 'overview' && <OverviewDashboard />}
          {activeRoute === 'l0_tasks' && (
            <L0AssignmentTasksView onOpenImportModal={() => openImport()} />
          )}
          {activeRoute === 'workspace' && (
            <DataWorkspace onOpenImportModal={() => openImport()} />
          )}
          {activeRoute === 'quality' && <DataQualityCentre />}
          {activeRoute === 'stores_products' && <StoresProductsView />}
          {activeRoute === 'analytics' && <SalesAnalyticsView />}
          {activeRoute === 'assistant' && <AskRetailBrainView />}
          {activeRoute === 'reports' && <ReportsExportsView />}
          {activeRoute === 'levels' && <ProjectLevelsView />}
          {activeRoute === 'settings' && (
            <SettingsDiagnosticsView onResetAndUpload={handleResetAndUpload} />
          )}
        </main>
      </div>

      {/* Reset & Upload Confirmation Dialog */}
      {resetConfirmOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="reset-dialog-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="reset-dialog-title" className="text-base font-semibold text-slate-900">
                  Reset Workspace Data?
                </h2>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  This clears all current sales rows, daily reports, review decisions, correction
                  logs, and L0 task progress from browser storage so you can load a clean custom
                  CSV/Excel dataset with zero sample leakage.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetConfirmOpen(false)}
                aria-label="Close reset dialog"
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <button
                type="button"
                onClick={handleResetAndUpload}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Clear &amp; Upload Dataset
              </button>
              <button
                type="button"
                onClick={handleResetOnly}
                className="px-3.5 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 whitespace-nowrap"
              >
                Clear Only
              </button>
              <button
                type="button"
                onClick={() => setResetConfirmOpen(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <ImportWizardModal
        isOpen={importModalOpen}
        initialMode={importInitialMode}
        onClose={() => {
          setImportModalOpen(false);
          setImportInitialMode(undefined);
        }}
      />

      {toastBanner}
    </div>
  );
}
