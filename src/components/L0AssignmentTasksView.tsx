import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  FolderOpen,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { ASSIGNMENT_TASKS, evaluateTaskReadiness } from '../utils/assignmentTasks';
import {
  Task01BusinessReports,
  Task02PreliminarySummary,
  Task03InspectCopy,
  Task04EvidenceCleaning,
} from './tasks/Tasks01To04';
import {
  Task05FinalVerifiedSummary,
  Task06QuestionsScenarios,
  Task07EvidencePackage,
} from './tasks/Tasks05To07';

interface L0AssignmentTasksViewProps {
  onOpenImportModal: () => void;
}

export function L0AssignmentTasksView({ onOpenImportModal }: L0AssignmentTasksViewProps) {
  const {
    state,
    activeAssignmentTask,
    setActiveAssignmentTask,
    openAssignmentTask,
    completeAssignmentTask,
    reopenAssignmentTask,
  } = useWorkspace();

  const [menuOpen, setMenuOpen] = useState(true);

  useEffect(() => {
    if (activeAssignmentTask) {
      setMenuOpen(true);
    }
  }, [activeAssignmentTask]);

  const statuses = state.assignmentState.taskStatuses;
  const completedCount = ASSIGNMENT_TASKS.filter(
    (t) => statuses[t.id] === 'Completed'
  ).length;
  const progressPct = Math.round((completedCount / ASSIGNMENT_TASKS.length) * 100);
  const activeTaskMeta = activeAssignmentTask
    ? ASSIGNMENT_TASKS.find((t) => t.id === activeAssignmentTask) ?? null
    : null;

  const handleToggleTask = (taskId: (typeof ASSIGNMENT_TASKS)[number]['id']) => {
    if (activeAssignmentTask === taskId) {
      setActiveAssignmentTask(null);
    } else {
      openAssignmentTask(taskId);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Progress */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-teal-700">L0 — Assignment Tasks</p>
            <h1 className="text-2xl font-bold text-slate-900 mt-0.5">L0 — Tasks</h1>
            <p className="text-xs text-slate-600 mt-1">
              7 tasks in this level · Select a task below to expand its workspace; all other tasks stay collapsed
            </p>
          </div>
          <div className="flex items-end gap-4 shrink-0">
            {activeAssignmentTask && (
              <button
                type="button"
                onClick={() => setActiveAssignmentTask(null)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                Collapse Active
              </button>
            )}
            <div className="text-right">
              <div className="text-sm font-bold text-slate-900 tabular-nums">
                {completedCount}/7 tasks completed
              </div>
              <p className="text-xs text-slate-500 tabular-nums">{progressPct}% complete</p>
            </div>
          </div>
        </div>

        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-teal-700 transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Collapsible Dropdown Menu Grouping Tasks 01–07 */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          aria-controls="l0-tasks-dropdown-list"
          className="w-full px-5 py-3.5 bg-slate-50 hover:bg-slate-100/80 transition-colors flex items-center justify-between gap-3 text-left border-b border-slate-200"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <FolderOpen className="w-4 h-4 text-teal-700 shrink-0" />
            <span className="text-xs font-semibold text-slate-900 whitespace-nowrap">
              Level 0 Workflow Menu (Tasks 01–07)
            </span>
            <span className="text-xs text-slate-500 truncate hidden sm:inline">
              · {activeTaskMeta ? `Expanded: ${activeTaskMeta.numberLabel} — ${activeTaskMeta.shortTitle}` : 'Click any task to expand'}
            </span>
          </span>
          <span className="flex items-center gap-3 shrink-0">
            <span className="text-[11px] font-mono text-slate-500 tabular-nums whitespace-nowrap">
              {completedCount}/7 done
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-500 transition-transform duration-150 ${
                menuOpen ? 'rotate-180' : ''
              }`}
            />
          </span>
        </button>

        {menuOpen && (
          <div id="l0-tasks-dropdown-list" className="divide-y divide-slate-200">
            {ASSIGNMENT_TASKS.map((task, idx) => {
              const isOpen = activeAssignmentTask === task.id;
              const status = statuses[task.id];
              const readiness = evaluateTaskReadiness(task.id, state);
              const passedCount = readiness.checks.filter((c) => c.passed).length;
              const panelId = `l0-task-panel-${task.id}`;
              const prevTask = idx > 0 ? ASSIGNMENT_TASKS[idx - 1] : null;
              const nextTask = idx < ASSIGNMENT_TASKS.length - 1 ? ASSIGNMENT_TASKS[idx + 1] : null;

              return (
                <div key={task.id}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => handleToggleTask(task.id)}
                    className={`w-full px-5 py-4 flex items-center justify-between gap-4 text-left transition-colors ${
                      isOpen ? 'bg-slate-900 text-white' : 'bg-white text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                      <span
                        className={`font-mono text-xs font-semibold w-16 shrink-0 tabular-nums ${
                          isOpen ? 'text-teal-300' : 'text-slate-500'
                        }`}
                      >
                        {task.numberLabel}
                      </span>
                      <div className="min-w-0 flex-1">
                        <h2
                          className={`text-sm font-semibold leading-snug ${
                            isOpen ? 'text-white' : 'text-slate-900'
                          }`}
                        >
                          {task.fullTitle.replace(/^Task \d+\s+—\s+/, '')}
                        </h2>
                        {!isOpen && (
                          <p className="text-xs text-slate-500 truncate mt-0.5 hidden md:block">
                            {task.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-4 shrink-0 text-xs">
                      <span
                        className={`hidden sm:inline font-mono text-[11px] tabular-nums whitespace-nowrap ${
                          isOpen ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {passedCount}/{readiness.checks.length} checks
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 font-medium whitespace-nowrap ${
                          isOpen
                            ? status === 'Completed'
                              ? 'text-emerald-300'
                              : status === 'In Progress'
                                ? 'text-sky-300'
                                : 'text-slate-300'
                            : status === 'Completed'
                              ? 'text-emerald-700'
                              : status === 'In Progress'
                                ? 'text-blue-700'
                                : 'text-slate-500'
                        }`}
                      >
                        {status === 'Completed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : status === 'In Progress' ? (
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Circle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="hidden xs:inline">{status}</span>
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
                          isOpen ? 'rotate-180 text-white' : 'text-slate-400'
                        }`}
                      />
                    </div>
                  </button>

                  {isOpen && (
                    <div
                      id={panelId}
                      role="region"
                      aria-label={task.fullTitle}
                      className="bg-slate-50 border-t border-slate-200 px-5 py-5 space-y-5"
                    >
                      {/* Task Summary & Completion Action */}
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-slate-200">
                        <p className="text-xs text-slate-700 leading-relaxed max-w-3xl">
                          {task.description}
                        </p>
                        <div className="flex items-center gap-2 shrink-0">
                          {status === 'Completed' ? (
                            <button
                              type="button"
                              onClick={() => reopenAssignmentTask(task.id)}
                              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 whitespace-nowrap"
                            >
                              Reopen Task
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => completeAssignmentTask(task.id)}
                              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg whitespace-nowrap ${
                                readiness.canComplete
                                  ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                                  : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                              }`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Mark Task Completed
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Completion Verification Checks (unboxed) */}
                      <div className="pb-4 border-b border-slate-200">
                        <p className="text-xs font-semibold text-slate-900 mb-2">
                          Completion Verification Checks ({passedCount}/{readiness.checks.length} passed)
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {readiness.checks.map((c, cIdx) => (
                            <div key={cIdx} className="flex items-center gap-2 text-xs">
                              {c.passed ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                              ) : (
                                <Circle className="w-4 h-4 text-slate-300 shrink-0" />
                              )}
                              <span className={c.passed ? 'text-slate-900' : 'text-slate-500'}>
                                {c.label}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Dedicated Task Workspace */}
                      <div>
                        {task.id === 'task_01' && (
                          <Task01BusinessReports onOpenImportModal={onOpenImportModal} />
                        )}
                        {task.id === 'task_02' && <Task02PreliminarySummary />}
                        {task.id === 'task_03' && <Task03InspectCopy />}
                        {task.id === 'task_04' && <Task04EvidenceCleaning />}
                        {task.id === 'task_05' && <Task05FinalVerifiedSummary />}
                        {task.id === 'task_06' && <Task06QuestionsScenarios />}
                        {task.id === 'task_07' && <Task07EvidencePackage />}
                      </div>

                      {/* Step Navigation */}
                      <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-2">
                        {prevTask ? (
                          <button
                            type="button"
                            onClick={() => openAssignmentTask(prevTask.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 whitespace-nowrap"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                            {prevTask.numberLabel}: {prevTask.shortTitle}
                          </button>
                        ) : (
                          <span />
                        )}
                        {nextTask ? (
                          <button
                            type="button"
                            onClick={() => openAssignmentTask(nextTask.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
                          >
                            {nextTask.numberLabel}: {nextTask.shortTitle}
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setActiveAssignmentTask(null)}
                            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 whitespace-nowrap"
                          >
                            Collapse Task
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
