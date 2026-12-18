import { Lock, ShieldAlert } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

export function ProjectLevelsView() {
  const { health } = useWorkspace();

  const levels = [
    {
      level: 'L0',
      title: 'Dataset Preparation',
      status: 'Functional',
      description:
        'Business setup, multi-sheet Excel/CSV import, schema validation, duplicate candidate review, missing vs zero report distinction, source lineage, and two-week verified ledger.',
      modules: [
        'Store & Product Master',
        'Immutable Raw + Validated Layer',
        'Duplicate & Event Review Queue',
        'Reproducible Weekly Calculation Ledger',
      ],
    },
    {
      level: 'L1',
      title: 'Data Cleaning & Engineering',
      status: 'Planned',
      description:
        'Automated normalization pipelines, unit-conversion rules, schema drift detection, and scheduled batch transformation jobs.',
      modules: ['Scheduled Report Ingestion', 'Automated Cleaning Pipelines', 'Schema Version Registry'],
    },
    {
      level: 'L2',
      title: 'Business Intelligence & Analytics',
      status: 'Planned (Core L0 charts active)',
      description:
        'Multi-period cohort analysis, store-by-hour heatmaps, margin & basket-affinity analytics once cost and POS timestamp feeds are added.',
      modules: ['Margin & Gross Profit Views', 'Basket Affinity Analysis', 'Multi-Period Store Benchmarks'],
    },
    {
      level: 'L3',
      title: 'AI-Powered Natural Language Q&A',
      status: health.geminiConfigured ? 'Active (Local + Optional Gemini)' : 'Active (Built-In Local Engine)',
      description:
        'Natural-language retail question answering grounded in precomputed deterministic figures, evidence IDs, and strict missing-data caveats.',
      modules: ['Server-side Gemini Proxy', 'Deterministic Calculation Guardrail', 'Citation Enforcement'],
    },
    {
      level: 'L4',
      title: 'Automation & Reporting',
      status: 'Planned',
      description:
        'Scheduled daily ingestion checks, automated 10:00 AM missing-report alerts, and scheduled email/PDF executive summaries.',
      modules: ['Scheduled Ingestion Workers', 'Automated Validation Rules', 'Email & Alert Notifications'],
    },
    {
      level: 'L5',
      title: 'Forecasting & Cost Optimisation',
      status: 'Planned',
      description:
        'Demand forecasting separating routine seasonality from college events, perishable waste tracking, and inventory reorder recommendations.',
      modules: ['Demand Forecasting Engine', 'Inventory Reorder Suggestions', 'Cost & Waste Optimisation'],
    },
    {
      level: 'L6',
      title: 'Advanced AI Agents & Retail Transformation',
      status: 'Planned',
      description:
        'Multi-store and multi-business autonomous workflows with strict human-in-the-loop approval gates before any financial or operational commitment.',
      modules: [
        'Agent Workflows with Human Approval',
        'Multi-Store & Multi-Business Isolation',
        'Supplier Draft PO Proposals',
      ],
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Seven-Level Project Roadmap (L0 – L6)</h1>
        <p className="text-xs text-slate-600 mt-0.5">
          Honest implementation status across all seven levels · Planned features remain clearly locked until built and tested
        </p>
      </div>

      <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3 text-xs text-amber-950">
        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold">Human-Approval Governance Rule (L4–L6)</p>
          <p className="mt-0.5">
            RetailBrain AI never allows an automated workflow or AI agent to place supplier purchases,
            modify historical financial records, or delete raw datasets without explicit human confirmation.
          </p>
        </div>
      </div>

      <div className="space-y-3">
        {levels.map((lvl) => {
          const isFunctional = lvl.status.startsWith('Functional');
          const isPartial = lvl.status.startsWith('Partial');
          return (
            <div
              key={lvl.level}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 max-w-3xl">
                <div className="flex items-center gap-2.5 text-xs">
                  <span className="font-mono font-bold text-slate-900">{lvl.level}</span>
                  <span>·</span>
                  <span
                    className={`font-semibold ${
                      isFunctional
                        ? 'text-emerald-700'
                        : isPartial
                          ? 'text-teal-700'
                          : 'text-slate-500'
                    }`}
                  >
                    {lvl.status}
                  </span>
                </div>
                <h2 className="text-base font-semibold text-slate-900">{lvl.title}</h2>
                <p className="text-xs text-slate-600">{lvl.description}</p>
                <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-slate-500 font-mono">
                  {lvl.modules.map((m) => (
                    <span key={m}>• {m}</span>
                  ))}
                </div>
              </div>

              {!isFunctional && !isPartial && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg shrink-0">
                  <Lock className="w-3.5 h-3.5" />
                  Planned Architecture
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
