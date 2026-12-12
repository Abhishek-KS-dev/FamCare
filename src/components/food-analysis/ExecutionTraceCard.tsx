/**
 * Expandable "How the agent decided" observability panel displaying the agent's execution plan,
 * step-by-step tool calls, reflections, verification checks, and latency/token statistics.
 * Rendered by `FoodAnalysisSection.tsx` and `ComparisonSection.tsx`; depends on `api.ts` types.
 */
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Cpu,
  ListChecks,
  MessageSquareQuote,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import type { AgentAnalysisReport } from '../../services/api.ts';

type DecisionTraceSource = Pick<
  AgentAnalysisReport,
  'executionLogs' | 'plan' | 'reflections' | 'verification' | 'agentStats'
>;

/**
 * Collapsible card showing how the Food Intelligence Agent reached its conclusion:
 * initial plan, ordered backend tool calls (`executionLogs`), reflections, verification checks,
 * and token/latency metrics (while keeping private family profiles strictly on the backend).
 *
 * @param props - Agent report or comparison report slice containing trace and reasoning metadata.
 * @returns JSX element for the expandable "How the agent decided" panel.
 */
export function ExecutionTraceCard({ report }: { report: DecisionTraceSource }) {
  const [open, setOpen] = useState(false);
  const plan = report.plan ?? [];
  const reflections = report.reflections ?? [];
  const verification = report.verification;
  const stats = report.agentStats;

  return (
    <div className="card overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full p-5 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-[var(--color-surface-50)] transition-colors cursor-pointer"
      >
        <div className="min-w-0">
          <h2 className="font-display text-base font-bold text-[var(--color-surface-900)] flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[var(--color-primary-700)] shrink-0" />
            <span>How the agent decided</span>
          </h2>
          <p className="text-xs text-[var(--color-surface-500)] mt-0.5">
            Plan, tool execution trace, reflections, and claim verification (private family profiles never leave the backend).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {verification && (
            <span className={`badge text-[10px] py-0.5 px-2 ${verification.passed ? 'badge-success' : 'badge-warning'}`}>
              {verification.passed ? 'Verified' : `${verification.issues.length} issue(s) flagged`}
            </span>
          )}
          <span className="badge font-mono tabular-nums">{report.executionLogs.length} tool(s)</span>
          {stats && (
            <span className="badge font-mono tabular-nums">
              {stats.totalDurationMs} ms{stats.totalTokens > 0 ? ` · ${stats.totalTokens} tok` : ''}
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 text-[var(--color-surface-500)] transition-transform duration-150 ${
              open ? 'rotate-180' : ''
            }`}
          />
        </div>
      </button>

      {open && (
        <div className="border-t border-[var(--color-surface-200)] divide-y divide-[var(--color-surface-200)]">
          {/* 1. Initial Plan */}
          {plan.length > 0 && (
            <div className="p-4 sm:p-5 space-y-2 bg-white">
              <p className="text-xs font-bold text-[var(--color-surface-900)] flex items-center gap-1.5">
                <ListChecks className="w-4 h-4 text-[var(--color-primary-700)]" />
                <span>1. Agent Execution Plan</span>
              </p>
              <ol className="list-decimal pl-5 text-xs text-[var(--color-surface-700)] space-y-1">
                {plan.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
          )}

          {/* 2. Tool Calls */}
          <div className="divide-y divide-[var(--color-surface-100)]">
            <div className="px-4 sm:px-5 py-2.5 bg-[var(--color-surface-50)] text-xs font-bold text-[var(--color-surface-900)]">
              2. Tool Calls & Observations ({report.executionLogs.length})
            </div>
            {report.executionLogs.map((log) => (
              <div
                key={log.step}
                className="p-4 sm:px-5 bg-[var(--color-surface-50)]/40 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono tabular-nums text-[var(--color-surface-500)]">
                      Step {log.step}
                    </span>
                    <span className="font-mono font-semibold text-[var(--color-surface-900)]">
                      {log.toolName}
                    </span>
                    <span
                      className={`badge text-[10px] py-0 px-2 ${
                        log.status === 'success'
                          ? 'badge-success'
                          : log.status === 'warning'
                            ? 'badge-warning'
                            : 'badge-danger'
                      }`}
                    >
                      {log.status === 'success' && <CheckCircle2 className="w-3 h-3" />}
                      {log.status === 'warning' && <AlertTriangle className="w-3 h-3" />}
                      {log.status === 'error' && <XCircle className="w-3 h-3" />}
                      <span>{log.status}</span>
                    </span>
                  </div>
                  <p className="text-[var(--color-surface-600)]">{log.reason}</p>
                </div>
                <span className="badge font-mono tabular-nums shrink-0">{log.durationMs} ms</span>
              </div>
            ))}
          </div>

          {/* 3. Reflections */}
          {reflections.length > 0 && (
            <div className="p-4 sm:p-5 space-y-2 bg-white">
              <p className="text-xs font-bold text-[var(--color-surface-900)] flex items-center gap-1.5">
                <MessageSquareQuote className="w-4 h-4 text-[var(--color-accent-700)]" />
                <span>3. Agent Reflections</span>
              </p>
              <ul className="list-disc pl-5 text-xs text-[var(--color-surface-700)] space-y-1">
                {reflections.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}

          {/* 4. Verification & Stats */}
          {(verification || stats) && (
            <div className="p-4 sm:p-5 bg-[var(--color-surface-50)]/60 space-y-3 text-xs">
              {verification && (
                <div className="space-y-1.5">
                  <p className="font-bold text-[var(--color-surface-900)] flex items-center gap-1.5">
                    <ShieldCheck
                      className={`w-4 h-4 ${
                        verification.passed ? 'text-[var(--color-success-700)]' : 'text-[var(--color-warning-700)]'
                      }`}
                    />
                    <span>
                      4. Claim Verification: {verification.passed ? 'Passed (all claims supported)' : 'Flagged & Grounded'}
                    </span>
                  </p>
                  {verification.issues.length > 0 && (
                    <ul className="list-disc pl-5 text-[var(--color-warning-800)] space-y-0.5">
                      {verification.issues.map((issue, idx) => (
                        <li key={idx}>{issue}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {stats && (
                <div className="flex flex-wrap gap-2 pt-1 text-[11px] font-mono tabular-nums text-[var(--color-surface-600)]">
                  <span className="badge">Total Latency: {stats.totalDurationMs} ms</span>
                  <span className="badge">Turns: {stats.turnsUsed}</span>
                  <span className="badge">Gemini Calls: {stats.geminiCallsCount}</span>
                  <span className="badge">Tool Calls: {stats.toolCallsCount}</span>
                  <span className="badge">
                    Tokens: {stats.totalTokens} ({stats.promptTokens} in / {stats.completionTokens} out)
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
