import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, Send, ShieldCheck, Sparkles, Trash2, Zap } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  buildStructuredAssistantContext,
  getSuggestedQuestions,
  normalizeAssistantAnswer,
  runDeterministicAssistant,
  type StructuredAssistantAnswer,
} from '../utils/deterministicAssistant';

interface ConversationTurn {
  id: string;
  question: string;
  mode: 'gemini' | 'local';
  modelName?: string;
  fallbackFromModel?: string;
  refining?: boolean;
  answer: StructuredAssistantAnswer;
  localAnswer: StructuredAssistantAnswer;
  errorNote?: string;
}

export function AskRetailBrainView() {
  const { state, health, refreshHealth } = useWorkspace();
  const [question, setQuestion] = useState('');
  const [assistantMode, setAssistantMode] = useState<'instant' | 'cloud'>('instant');
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const cloudAvailable = health.checked && health.geminiConfigured;
  const datasetKey = `${state.datasetOrigin}:${state.importBatches[0]?.batch_id ?? 'none'}:${state.businessProfile.businessId}`;

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setTurns([]);
    setQuestion('');
  }, [datasetKey]);

  useEffect(() => {
    if (!cloudAvailable && assistantMode === 'cloud') {
      setAssistantMode('instant');
    }
  }, [cloudAvailable, assistantMode]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const structuredContext = useMemo(() => buildStructuredAssistantContext(state), [state]);
  const suggestedQuestions = useMemo(() => getSuggestedQuestions(state), [state]);

  const enhanceTurnWithGemini = async (
    turnId: string,
    qText: string,
    localFallback: StructuredAssistantAnswer
  ) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = setTimeout(() => controller.abort(), 18000);

    setTurns((prev) =>
      prev.map((t) =>
        t.id === turnId ? { ...t, refining: true, errorNote: undefined } : t
      )
    );

    try {
      const res = await fetch('/api/assistant/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ question: qText, structuredContext }),
      });
      clearTimeout(timeoutId);

      const contentType = res.headers.get('content-type') ?? '';
      const rawBody = await res.text();
      let data: {
        answer?: unknown;
        model?: string;
        fallbackFromModel?: string;
        error?: string;
        message?: string;
      } = {};
      if (contentType.includes('application/json') && rawBody) {
        try {
          data = JSON.parse(rawBody);
        } catch {
          data = {};
        }
      }

      if (res.ok && data.answer) {
        setTurns((prev) =>
          prev.map((t) =>
            t.id === turnId
              ? {
                  ...t,
                  mode: 'gemini',
                  modelName: data.model || health.primaryModel || 'gemini-3.5-flash-lite',
                  fallbackFromModel: data.fallbackFromModel,
                  refining: false,
                  errorNote: undefined,
                  answer: normalizeAssistantAnswer(data.answer, localFallback),
                }
              : t
          )
        );
        return;
      }

      if (data.error === 'GEMINI_NOT_CONFIGURED' || !contentType.includes('application/json')) {
        refreshHealth();
      }

      setTurns((prev) =>
        prev.map((t) =>
          t.id === turnId
            ? {
                ...t,
                mode: 'local',
                refining: false,
                answer: localFallback,
                errorNote:
                  data.message ||
                  `Optional Gemini narrative unavailable (HTTP ${res.status}); displaying verified local engine answer.`,
              }
            : t
        )
      );
    } catch (err: unknown) {
      clearTimeout(timeoutId);
      if (controller.signal.aborted && abortRef.current !== controller) {
        return;
      }
      const aborted = err instanceof Error && err.name === 'AbortError';
      setTurns((prev) =>
        prev.map((t) =>
          t.id === turnId
            ? {
                ...t,
                mode: 'local',
                refining: false,
                answer: localFallback,
                errorNote: aborted
                  ? 'Optional Gemini request timed out; displaying verified local engine answer.'
                  : 'Optional Gemini endpoint unreachable; displaying verified local engine answer.',
              }
            : t
        )
      );
    }
  };

  const handleAsk = (qText: string) => {
    const trimmed = qText.trim();
    if (!trimmed) return;
    setQuestion('');

    const localAnswer = runDeterministicAssistant(trimmed, state, structuredContext);
    const turnId = `turn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const willRefine = assistantMode === 'cloud' && cloudAvailable;

    setTurns((prev) => [
      {
        id: turnId,
        question: trimmed,
        mode: 'local',
        refining: willRefine,
        answer: localAnswer,
        localAnswer,
      },
      ...prev,
    ]);

    if (willRefine) {
      void enhanceTurnWithGemini(turnId, trimmed, localAnswer);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleAsk(question);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Ask RetailBrain</h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Instant evidence-backed retail Q&amp;A for {state.businessProfile.businessName} · Runs locally in your browser with no API keys or tokens required
          </p>
        </div>
        <div className="text-xs text-slate-600 flex flex-wrap items-center gap-3 shrink-0">
          {cloudAvailable ? (
            <div
              role="group"
              aria-label="Assistant engine mode"
              className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-lg"
            >
              <button
                type="button"
                onClick={() => setAssistantMode('instant')}
                aria-pressed={assistantMode === 'instant'}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                  assistantMode === 'instant'
                    ? 'bg-white text-slate-900 border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Zap className="w-3.5 h-3.5 text-teal-700" />
                Instant Local
              </button>
              <button
                type="button"
                onClick={() => setAssistantMode('cloud')}
                aria-pressed={assistantMode === 'cloud'}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                  assistantMode === 'cloud'
                    ? 'bg-white text-slate-900 border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-teal-700" />
                Local + Gemini
              </button>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-teal-800 font-medium whitespace-nowrap">
              <ShieldCheck className="w-4 h-4 text-teal-700" />
              Built-In Local Engine · No API key required
            </span>
          )}
          {turns.length > 0 && (
            <button
              type="button"
              onClick={() => {
                abortRef.current?.abort();
                setTurns([]);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear History
            </button>
          )}
        </div>
      </div>

      {/* Question Input & Suggestions */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <form onSubmit={handleSubmit} className="flex gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about stores, products, channels, weekly trends, best day, discounts, AOV, customers, dates, or a transaction ID..."
            className="flex-1 text-sm border border-slate-300 rounded-lg px-3.5 py-2.5 bg-white"
          />
          <button
            type="submit"
            disabled={!question.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            Ask
          </button>
        </form>

        <div>
          <p className="text-xs font-medium text-slate-500 mb-2">Suggested L0 Verification Questions</p>
          <div className="flex flex-wrap gap-2">
            {suggestedQuestions.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => handleAsk(q)}
                className="px-3 py-1.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 hover:border-slate-300 text-left"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Answer History */}
      <div className="space-y-4">
        {turns.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
            Select a suggested question above or type your own question for an instant, evidence-backed answer—works offline and on static hosting without API keys or tokens.
          </div>
        ) : (
          turns.map((turn) => (
            <div key={turn.id} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <h2 className="text-sm font-semibold text-slate-900">{turn.question}</h2>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="text-[11px] font-mono text-slate-500">
                    {turn.refining
                      ? 'Built-In Local Engine · refining with Gemini...'
                      : turn.mode === 'gemini'
                        ? `Gemini (${turn.modelName})${turn.fallbackFromModel ? ' · fallback' : ''}`
                        : 'Built-In Local Engine'}
                  </span>
                  {cloudAvailable && !turn.refining && turn.mode === 'local' && !turn.errorNote && (
                    <button
                      type="button"
                      onClick={() =>
                        void enhanceTurnWithGemini(turn.id, turn.question, turn.localAnswer)
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:underline whitespace-nowrap"
                    >
                      <Sparkles className="w-3 h-3" />
                      Rephrase with Gemini
                    </button>
                  )}
                  {turn.errorNote && cloudAvailable && !turn.refining && (
                    <button
                      type="button"
                      onClick={() =>
                        void enhanceTurnWithGemini(turn.id, turn.question, turn.localAnswer)
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:underline whitespace-nowrap"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Retry Gemini
                    </button>
                  )}
                </div>
              </div>

              {turn.errorNote && (
                <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                  {turn.errorNote}
                </p>
              )}

              <div className="space-y-4 text-xs">
                <div>
                  <p className="font-semibold text-slate-900 mb-1">Direct Answer</p>
                  <p className="text-slate-700 leading-relaxed text-sm">{turn.answer.directAnswer}</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="font-semibold text-slate-900 mb-1.5">Evidence Used</p>
                    <ul className="list-disc pl-4 space-y-1 text-slate-700 font-mono text-[11px]">
                      {turn.answer.evidenceUsed.length > 0 ? (
                        turn.answer.evidenceUsed.map((ev, i) => <li key={i}>{ev}</li>)
                      ) : (
                        <li>No specific record citations returned.</li>
                      )}
                    </ul>
                  </div>

                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                    <div>
                      <p className="font-semibold text-slate-900 mb-1">Calculation / Method</p>
                      <p className="text-slate-700">{turn.answer.calculationMethod}</p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-lg bg-amber-50/70 border border-amber-200">
                    <p className="font-semibold text-amber-950 mb-1">Caveats / Unknowns</p>
                    <p className="text-amber-900">{turn.answer.caveatsUnknowns}</p>
                  </div>
                  <div className="p-3.5 rounded-lg bg-teal-50/60 border border-teal-200">
                    <p className="font-semibold text-teal-950 mb-1">Suggested Next Step</p>
                    <p className="text-teal-900">{turn.answer.suggestedNextStep}</p>
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
