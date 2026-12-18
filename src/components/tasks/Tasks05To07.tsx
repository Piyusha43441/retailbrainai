import React, { useEffect, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  exportEvidencePackagePdf,
  exportEvidencePackageZip,
  runIndependentWeeklyVerification,
} from '../../utils/assignmentTasks';
import {
  computeScopeCompleteness,
  computeSummaryMetrics,
  computeWeeklyVerification,
  deriveTwoWeekRanges,
} from '../../utils/calculations';
import {
  buildStructuredAssistantContext,
  normalizeAssistantAnswer,
  runDeterministicAssistant,
  type StructuredAssistantAnswer,
} from '../../utils/deterministicAssistant';
import { exportRowsToCsv, exportSheetsToExcel } from '../../utils/excelUtils';
import { formatDateDisplay, formatInr, round2 } from '../../utils/validationEngine';

export function Task05FinalVerifiedSummary() {
  const { state, updateAssignmentState, showToast } = useWorkspace();
  const [selectedStore, setSelectedStore] = useState<string>('ALL');

  useEffect(() => {
    if (selectedStore !== 'ALL' && !state.stores.some((s) => s.store_id === selectedStore)) {
      setSelectedStore('ALL');
    }
  }, [state.stores, selectedStore]);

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

  const renderWeekPanel = (wk: typeof weekly.week1) => {
    const comp = computeScopeCompleteness(
      state.dailyReports,
      state.stores,
      wk.startDate,
      wk.endDate,
      selectedStore
    );
    const storeRow =
      selectedStore === 'ALL'
        ? null
        : wk.metrics.salesByStore.find((s) => s.id === selectedStore);

    const net = storeRow ? storeRow.netInr : wk.metrics.netInr;
    const gross = storeRow ? storeRow.grossInr : wk.metrics.grossInr;
    const disc = storeRow ? storeRow.discountsInr : wk.metrics.discountsInr;
    const units = storeRow ? storeRow.unitsSold : wk.metrics.unitsSold;
    const scopedUnresolved = wk.includedRecords.length === 0 && wk.excludedRecords.length === 0
      ? 0
      : state.validatedSales.filter(
          (v) =>
            v.sale_date >= wk.startDate &&
            v.sale_date <= wk.endDate &&
            (selectedStore === 'ALL' || v.store_id === selectedStore) &&
            (v.validation_status === 'DUPLICATE_CANDIDATE' ||
              v.validation_status === 'UNRESOLVED' ||
              (v.validation_status === 'ERROR' && v.user_decision === 'PENDING'))
        ).length;

    const isEmptyWindow = wk.startDate > wk.endDate;
    const isComplete = !isEmptyWindow && comp.isComplete && scopedUnresolved === 0;
    const statusText = isEmptyWindow
      ? 'No Reporting Dates in Scope'
      : isComplete
        ? 'Verified Complete Total'
        : comp.missingCount > 0 && scopedUnresolved > 0
          ? 'Observed / Known Subtotal Only (Missing Reports & Unresolved Rows)'
          : comp.missingCount > 0
            ? 'Observed / Known Subtotal Only (Missing Reports Present)'
            : 'Partial Subtotal Only (Unresolved Quality Items Pending)';

    return (
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold text-slate-900">
              {wk.weekLabel} (
              {isEmptyWindow
                ? 'No dates in scope'
                : `${formatDateDisplay(wk.startDate)} – ${formatDateDisplay(wk.endDate)}`}
              )
            </h4>
            <p
              className={`text-xs font-semibold mt-0.5 ${
                isEmptyWindow
                  ? 'text-slate-500'
                  : isComplete
                    ? 'text-emerald-700'
                    : 'text-amber-700'
              }`}
            >
              {statusText}
            </p>
          </div>
          <div className="text-right">
            <span className="text-[11px] text-slate-500">
              {isComplete ? 'Final Net Sales' : 'Known Net Subtotal'}
            </span>
            <div className="text-xl font-bold text-slate-900 tabular-nums">{formatInr(net)}</div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-xs">
          <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
            <span className="text-slate-500">Gross</span>
            <div className="font-semibold tabular-nums mt-0.5">{formatInr(gross)}</div>
          </div>
          <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
            <span className="text-slate-500">Discounts</span>
            <div className="font-semibold tabular-nums mt-0.5">{formatInr(disc)}</div>
          </div>
          <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
            <span className="text-slate-500">Units</span>
            <div className="font-semibold tabular-nums mt-0.5">{units}</div>
          </div>
        </div>

        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
          <p>
            Reports: {comp.receivedCount} Received · {comp.lateCount} Late ·{' '}
            {comp.confirmedZeroCount} Confirmed Zero ·{' '}
            <strong className={comp.missingCount > 0 ? 'text-red-700' : 'text-emerald-700'}>
              {comp.missingCount} Missing (Unknown)
            </strong>{' '}
            · Unresolved Lines:{' '}
            <strong className={scopedUnresolved > 0 ? 'text-amber-700' : 'text-emerald-700'}>
              {scopedUnresolved}
            </strong>
          </p>
          {comp.missingCount > 0 && (
            <p className="text-amber-900">
              Missing report(s):{' '}
              {comp.missingReports
                .map((m) => `${m.store_id} on ${formatDateDisplay(m.business_date)}`)
                .join(', ')}
              . Missing reports are strictly UNKNOWN and never counted as ₹0.
            </p>
          )}
        </div>
      </div>
    );
  };

  const handleRunVerification = () => {
    const rec = runIndependentWeeklyVerification(state, selectedStore);
    updateAssignmentState((prev) => ({
      ...prev,
      task05Verification: rec,
    }));
    if (rec.reconciled) {
      showToast('success', 'Independent line-by-line verification passed and reconciled.');
    } else {
      showToast('error', 'Verification found a mismatch between formula sum and stored totals.');
    }
  };

  const verification = state.assignmentState.task05Verification;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Select Store Scope &amp; Independently Verify Weekly Totals
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Recomputes Net = (Qty × Price) − Discount across every included line to reconcile Week 1 and Week 2 totals.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select store for final summary verification"
            value={selectedStore}
            onChange={(e) => setSelectedStore(e.target.value)}
            className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
          >
            <option value="ALL">All Stores Combined</option>
            {state.stores.map((s) => (
              <option key={s.store_id} value={s.store_id}>
                {s.store_name} ({s.store_id})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleRunVerification}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Run Independent Verification
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {renderWeekPanel(weekly.week1)}
        {renderWeekPanel(weekly.week2)}
      </div>

      {verification && (
        <div
          className={`rounded-xl border p-5 space-y-2 text-xs ${
            verification.reconciled
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-red-50 border-red-200 text-red-950'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              Independent Verification Result ({verification.store_id})
            </span>
            <span className="font-mono">
              {new Date(verification.verified_at).toLocaleString('en-IN')}
            </span>
          </div>
          <p>{verification.notes}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 font-mono">
            <div>
              Week 1 Summary: {formatInr(verification.week1_net_inr)} | Line Formula Sum:{' '}
              {formatInr(verification.line_sum_week1_inr)} ({verification.week1_complete ? 'Complete' : 'Known Subtotal'})
            </div>
            <div>
              Week 2 Summary: {formatInr(verification.week2_net_inr)} | Line Formula Sum:{' '}
              {formatInr(verification.line_sum_week2_inr)} ({verification.week2_complete ? 'Complete' : 'Known Subtotal'})
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function Task06QuestionsScenarios() {
  const { state, health, updateAssignmentState, showToast } = useWorkspace();
  const isSample = state.businessProfile.isSampleData;
  const primaryProduct = state.products[0]?.product_name ?? 'our top product';
  const [wordingVariant, setWordingVariant] = useState<'standard' | 'owner_casual' | 'audit_formal'>('standard');
  const [question, setQuestion] = useState(
    isSample
      ? 'Did we actually sell less whole-wheat bread?'
      : `Which store performed better for ${primaryProduct}?`
  );
  const [excludeCollegeEvent, setExcludeCollegeEvent] = useState(false);
  const [hypotheticalMissingRecoveryInr, setHypotheticalMissingRecoveryInr] = useState<number>(0);
  const [enhancing, setEnhancing] = useState(false);
  const [latestAnswer, setLatestAnswer] = useState<{
    runId: string;
    question: string;
    mode: string;
    isGemini: boolean;
    answer: StructuredAssistantAnswer;
    fallbackNote?: string;
  } | null>(null);
  const cloudAvailable = health.checked && health.geminiConfigured;
  const [reproduceNotice, setReproduceNotice] = useState<string | null>(null);

  const baselineMetrics = computeSummaryMetrics(
    state.validatedSales,
    state.dailyReports,
    state.stores,
    state.products,
    {
      startDate: state.businessProfile.reportingPeriodStart,
      endDate: state.businessProfile.reportingPeriodEnd,
      storeId: 'ALL',
      productId: 'ALL',
      channel: 'ALL',
      orderType: 'ALL',
    }
  );

  // Isolated scenario computation (never touches real workspace records!)
  const isolatedSalesCopy = state.validatedSales.filter((v) => {
    if (!v.included_in_totals) return false;
    if (excludeCollegeEvent && v.order_type === 'COLLEGE_EVENT') return false;
    return true;
  });
  const scenarioSalesNet = round2(
    isolatedSalesCopy.reduce((acc, r) => acc + r.net_amount_inr, 0) +
      hypotheticalMissingRecoveryInr
  );

  const WORDING_PRESETS: Record<typeof wordingVariant, string> = isSample
    ? {
        standard: 'Did we actually sell less whole-wheat bread?',
        owner_casual: 'Whole wheat down this week or is data missing?',
        audit_formal: 'Compare verified Week 1 vs Week 2 Whole-Wheat Bread unit sales accounting for report completeness.',
      }
    : {
        standard: 'What were our net sales in Week 1 and Week 2?',
        owner_casual: 'Which store sold the most and is any report missing?',
        audit_formal: `Compare verified Week 1 vs Week 2 net sales and product totals for ${state.businessProfile.businessName}, accounting for report completeness.`,
      };

  useEffect(() => {
    setQuestion(WORDING_PRESETS[wordingVariant]);
    setLatestAnswer(null);
    setReproduceNotice(null);
    // Reset default preset only when dataset origin/business changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.datasetOrigin, state.businessProfile.businessId]);

  const handleRunQuestionAndScenario = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const qText = question.trim();
    if (!qText) {
      showToast('error', 'Enter a question to test.');
      return;
    }
    setReproduceNotice(null);

    const ctx = buildStructuredAssistantContext(state);
    const answer = runDeterministicAssistant(qText, state, ctx);
    const runId = `SCN-${Date.now().toString(36).toUpperCase()}-${state.assignmentState.task06ScenarioRuns.length + 1}`;
    const mode = 'Built-In Local Engine';

    setLatestAnswer({ runId, question: qText, mode, isGemini: false, answer });
    const missingLabel = isSample ? '9-Dec' : 'missing-report';
    const scenarioLabel = [
      excludeCollegeEvent ? 'Excl. COLLEGE_EVENT' : 'Incl. COLLEGE_EVENT',
      hypotheticalMissingRecoveryInr > 0
        ? `+₹${hypotheticalMissingRecoveryInr} ${missingLabel} test`
        : `${isSample ? '9-Dec' : 'Missing'} Unknown (Baseline)`,
    ].join(' · ');

    updateAssignmentState((prev) => ({
      ...prev,
      task06ScenarioRuns: [
        {
          run_id: runId,
          timestamp: new Date().toISOString(),
          label: `${wordingVariant} | ${scenarioLabel}`,
          question: qText,
          scenario_mode: scenarioLabel,
          baseline_net_inr: baselineMetrics.netInr,
          scenario_net_inr: scenarioSalesNet,
          answer_summary: answer.directAnswer,
        },
        ...prev.task06ScenarioRuns,
      ],
    }));
  };

  const handleEnhanceLatestWithGemini = async () => {
    if (!latestAnswer || !cloudAvailable || enhancing) return;
    setEnhancing(true);
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 18000);
    try {
      const res = await fetch('/api/assistant/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          question: latestAnswer.question,
          structuredContext: buildStructuredAssistantContext(state),
        }),
      });
      clearTimeout(tid);
      const contentType = res.headers.get('content-type') ?? '';
      const rawBody = await res.text();
      let data: { answer?: unknown; model?: string; message?: string } = {};
      if (contentType.includes('application/json') && rawBody) {
        try {
          data = JSON.parse(rawBody);
        } catch {
          data = {};
        }
      }
      if (res.ok && data.answer) {
        const enhanced = normalizeAssistantAnswer(data.answer, latestAnswer.answer);
        setLatestAnswer((prev) =>
          prev && prev.runId === latestAnswer.runId
            ? {
                ...prev,
                isGemini: true,
                mode: `Gemini (${data.model || health.primaryModel || 'gemini-3.5-flash-lite'})`,
                answer: enhanced,
                fallbackNote: undefined,
              }
            : prev
        );
        updateAssignmentState((prev) => ({
          ...prev,
          task06ScenarioRuns: prev.task06ScenarioRuns.map((r) =>
            r.run_id === latestAnswer.runId ? { ...r, answer_summary: enhanced.directAnswer } : r
          ),
        }));
      } else {
        setLatestAnswer((prev) =>
          prev && prev.runId === latestAnswer.runId
            ? {
                ...prev,
                fallbackNote:
                  data.message ||
                  `Optional Gemini narrative unavailable (HTTP ${res.status}); keeping verified local engine answer.`,
              }
            : prev
        );
      }
    } catch {
      clearTimeout(tid);
      setLatestAnswer((prev) =>
        prev && prev.runId === latestAnswer.runId
          ? {
              ...prev,
              fallbackNote: 'Optional Gemini request timed out; keeping verified local engine answer.',
            }
          : prev
      );
    } finally {
      setEnhancing(false);
    }
  };

  const handleRestoreBaseline = () => {
    setExcludeCollegeEvent(false);
    setHypotheticalMissingRecoveryInr(0);
    setWordingVariant('standard');
    setQuestion(WORDING_PRESETS.standard);
    updateAssignmentState((prev) => ({
      ...prev,
      task06BaselineRestoredCount: prev.task06BaselineRestoredCount + 1,
    }));
    showToast('info', 'Scenario sandbox restored to verified baseline figures.');
  };

  const handleReproduceResults = () => {
    const r1 = runDeterministicAssistant(question, state);
    const r2 = runDeterministicAssistant(question, state);
    const identical = JSON.stringify(r1) === JSON.stringify(r2);
    setLatestAnswer({
      runId: 'repro',
      question,
      mode: 'Deterministic Reproduction Check',
      isGemini: false,
      answer: r1,
    });
    if (identical) {
      updateAssignmentState((prev) => ({ ...prev, task06ReproducedVerified: true }));
      setReproduceNotice(
        `Reproduced identically: baseline net ${formatInr(baselineMetrics.netInr)}, ${r1.evidenceUsed.length} evidence citations.`
      );
      showToast('success', 'Deterministic results reproduced identically.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Isolated Scenario Sandbox */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">
            1. Shop-Owner Question &amp; Wording Sensitivity
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {(['standard', 'owner_casual', 'audit_formal'] as const).map((variant) => (
              <button
                key={variant}
                type="button"
                onClick={() => {
                  setWordingVariant(variant);
                  setQuestion(WORDING_PRESETS[variant]);
                }}
                className={`px-2.5 py-1 text-xs rounded border ${
                  wordingVariant === variant
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                {variant === 'standard'
                  ? 'Standard Wording'
                  : variant === 'owner_casual'
                    ? 'Casual Owner Wording'
                    : 'Formal Audit Wording'}
              </button>
            ))}
          </div>

          <form onSubmit={handleRunQuestionAndScenario} className="flex gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              className="flex-1 text-xs border border-slate-300 rounded-lg px-3 py-2"
            />
            <button
              type="submit"
              disabled={!question.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              Ask &amp; Log
            </button>
          </form>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              2. Isolated Scenario Sandbox (Baseline Protected)
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleRestoreBaseline}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50"
              >
                <RotateCcw className="w-3 h-3" />
                Restore Baseline
              </button>
              <button
                type="button"
                onClick={handleReproduceResults}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100"
              >
                <RefreshCw className="w-3 h-3" />
                Reproduce Results
              </button>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={excludeCollegeEvent}
                onChange={(e) => setExcludeCollegeEvent(e.target.checked)}
              />
              <span>Isolate Routine Demand Only (exclude COLLEGE_EVENT in sandbox copy)</span>
            </label>
            <div className="flex items-center gap-3">
              <span className="text-slate-600">
                {isSample
                  ? 'Hypothetical 9 Dec missing-report sensitivity:'
                  : 'Hypothetical missing-report sensitivity:'}
              </span>
              <select
                value={hypotheticalMissingRecoveryInr}
                onChange={(e) => setHypotheticalMissingRecoveryInr(Number(e.target.value))}
                className="text-xs border border-slate-300 rounded px-2 py-1 bg-white"
              >
                <option value={0}>Keep Missing = Unknown (Baseline ₹0 added)</option>
                <option value={900}>Hypothetical +₹900 recovered sales</option>
                <option value={1500}>Hypothetical +₹1,500 recovered sales</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs pt-1">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-slate-500">Verified Baseline Net</span>
              <div className="text-base font-bold tabular-nums mt-0.5">
                {formatInr(baselineMetrics.netInr)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-slate-500">Isolated Sandbox Net</span>
              <div className="text-base font-bold text-teal-700 tabular-nums mt-0.5">
                {formatInr(scenarioSalesNet)}
              </div>
            </div>
          </div>

          {reproduceNotice && (
            <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded p-2">
              {reproduceNotice}
            </p>
          )}
        </div>
      </div>

      {latestAnswer && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2 text-slate-500 font-mono">
            <span>{enhancing ? 'Refining with Gemini...' : latestAnswer.mode}</span>
            {cloudAvailable && !latestAnswer.isGemini && latestAnswer.runId !== 'repro' && (
              <button
                type="button"
                disabled={enhancing}
                onClick={() => void handleEnhanceLatestWithGemini()}
                className="font-sans text-[11px] font-medium text-teal-700 hover:underline disabled:opacity-50"
              >
                {enhancing ? 'Enhancing...' : 'Rephrase with Gemini'}
              </button>
            )}
          </div>
          {latestAnswer.fallbackNote && (
            <p className="text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">
              {latestAnswer.fallbackNote}
            </p>
          )}
          <p className="text-sm text-slate-900 font-medium">{latestAnswer.answer.directAnswer}</p>
          <p className="text-slate-600">
            <strong>Caveats:</strong> {latestAnswer.answer.caveatsUnknowns}
          </p>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">
          Logged Question &amp; Scenario Runs ({state.assignmentState.task06ScenarioRuns.length}) ·
          Baseline Restores: {state.assignmentState.task06BaselineRestoredCount}
        </h3>
        {state.assignmentState.task06ScenarioRuns.length === 0 ? (
          <p className="text-xs text-slate-500">
            Run a shop-owner question above, then click Restore Baseline and Reproduce Results.
          </p>
        ) : (
          <div className="space-y-2 text-xs">
            {state.assignmentState.task06ScenarioRuns.slice(0, 6).map((r) => (
              <div key={r.run_id} className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="flex justify-between font-mono text-[11px] text-slate-500">
                  <span>{r.label}</span>
                  <span>
                    Baseline {formatInr(r.baseline_net_inr)} vs Sandbox {formatInr(r.scenario_net_inr)}
                  </span>
                </div>
                <p className="font-semibold text-slate-900 mt-1">{r.question}</p>
                <p className="text-slate-700 mt-0.5">{r.answer_summary}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function Task07EvidencePackage() {
  const { state, updateAssignmentState, showToast } = useWorkspace();
  const [explanation, setExplanation] = useState(state.assignmentState.task07ProjectExplanation);
  const [zipBusy, setZipBusy] = useState(false);

  useEffect(() => {
    setExplanation(state.assignmentState.task07ProjectExplanation);
  }, [state.assignmentState.task07ProjectExplanation]);

  const recordExport = (format: 'CSV' | 'EXCEL' | 'PDF' | 'ZIP', filename: string) => {
    updateAssignmentState((prev) => ({
      ...prev,
      task07ProjectExplanation: explanation,
      task07ExportHistory: [
        { exported_at: new Date().toISOString(), format, filename },
        ...prev.task07ExportHistory,
      ],
    }));
    showToast('success', `Exported ${format} evidence package (${filename}).`);
  };

  const flattenValidatedRows = () =>
    state.validatedSales.map((v) => ({
      raw_record_id: v.raw_record_id,
      transaction_id: v.transaction_id,
      sale_date: v.sale_date,
      store_id: v.store_id,
      customer_id: v.customer_id,
      channel: v.channel,
      product_id: v.product_id,
      quantity: v.quantity,
      unit_price_inr: v.unit_price_inr,
      gross_amount_inr: v.gross_amount_inr,
      discount_inr: v.discount_inr,
      net_amount_inr: v.net_amount_inr,
      order_type: v.order_type,
      validation_status: v.validation_status,
      user_decision: v.user_decision,
      included_in_totals: v.included_in_totals ? 'YES' : 'NO',
      issues_summary: v.issues.map((i) => i.code).join('; '),
      source_file: v.source_file,
      row_number: v.row_number,
    }));

  const handleCsv = () => {
    const fn = 'RetailBrain_L0_Validated_Evidence.csv';
    exportRowsToCsv(flattenValidatedRows() as unknown as Record<string, unknown>[], fn);
    recordExport('CSV', fn);
  };

  const handleExcel = () => {
    const fn = 'RetailBrain_L0_Evidence_Workbook.xlsx';
    exportSheetsToExcel(
      [
        {
          name: 'Project_Overview',
          rows: [
            {
              Business: state.businessProfile.businessName,
              Period: `${state.businessProfile.reportingPeriodStart} to ${state.businessProfile.reportingPeriodEnd}`,
              Explanation: explanation,
            },
          ],
        },
        {
          name: 'Sales_Raw',
          rows: state.rawSales.map((r) => ({
            raw_record_id: r.raw_record_id,
            transaction_id: r.transaction_id,
            sale_date: r.raw_sale_date,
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
            source_file: r.source_file,
            row_number: r.row_number,
          })),
        },
        { name: 'Sales_Validated', rows: flattenValidatedRows() as unknown as Record<string, unknown>[] },
        { name: 'Cleaning_Audit', rows: state.correctionLog as unknown as Record<string, unknown>[] },
        { name: 'Daily_Reports', rows: state.dailyReports as unknown as Record<string, unknown>[] },
      ],
      fn
    );
    recordExport('EXCEL', fn);
  };

  const handlePdf = () => {
    const fn = exportEvidencePackagePdf({
      ...state,
      assignmentState: { ...state.assignmentState, task07ProjectExplanation: explanation },
    });
    recordExport('PDF', fn);
  };

  const handleZip = async () => {
    setZipBusy(true);
    try {
      const fn = await exportEvidencePackageZip({
        ...state,
        assignmentState: { ...state.assignmentState, task07ProjectExplanation: explanation },
      });
      recordExport('ZIP', fn);
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Failed to build ZIP package.');
    } finally {
      setZipBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900">
          Short Project Explanation &amp; Submission Notes
        </h3>
        <textarea
          rows={3}
          value={explanation}
          onChange={(e) => setExplanation(e.target.value)}
          className="w-full text-xs border border-slate-300 rounded-lg p-3"
          placeholder="Explain your L0 methodology, key data quality issues resolved, and missing-report caveats..."
        />
        <button
          type="button"
          onClick={() => {
            updateAssignmentState((prev) => ({
              ...prev,
              task07ProjectExplanation: explanation,
            }));
            showToast('success', 'Saved project explanation.');
          }}
          className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
        >
          Save Project Explanation
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900">
          Included in Your Reproducible Evidence Package
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <span className="font-semibold text-slate-900">Source &amp; Validated Records</span>
            <p className="text-slate-600 mt-0.5 tabular-nums">
              {state.rawSales.length} raw rows · {state.validatedSales.filter((v) => v.included_in_totals).length} included validated rows
            </p>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <span className="font-semibold text-slate-900">Cleaning &amp; Verification</span>
            <p className="text-slate-600 mt-0.5 tabular-nums">
              {state.correctionLog.length} audit log entries ·{' '}
              {state.assignmentState.task05Verification?.reconciled ? 'Reconciled' : 'Pending verification'}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <span className="font-semibold text-slate-900">Tests &amp; Instructions</span>
            <p className="text-slate-600 mt-0.5">
              README_INSTRUCTIONS.md + automated test verification summary
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5 pt-2">
          <button
            type="button"
            onClick={handleCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={handlePdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            <FileText className="w-3.5 h-3.5" />
            Export PDF Report
          </button>
          <button
            type="button"
            disabled={zipBusy}
            onClick={handleZip}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
          >
            <Archive className="w-3.5 h-3.5" />
            {zipBusy ? 'Building ZIP...' : 'Download Full ZIP Package'}
          </button>
        </div>

        {state.assignmentState.task07ExportHistory.length > 0 && (
          <div className="pt-3 border-t border-slate-100 text-xs text-slate-600 space-y-1">
            <p className="font-semibold text-slate-800">Export History</p>
            {state.assignmentState.task07ExportHistory.slice(0, 5).map((h, i) => (
              <div key={i} className="font-mono text-[11px]">
                [{new Date(h.exported_at).toLocaleString('en-IN')}] {h.format} — {h.filename}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
