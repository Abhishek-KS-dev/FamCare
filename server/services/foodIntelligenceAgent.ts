/**
 * Public entry point for the Central Food Intelligence Agent.
 * Re-exports the unified Gemini runner, comparison agent, OCR agent, proactivity helpers,
 * tool executor, timeout helper, rule-based verifier, and input type from `server/services/agent/`.
 */
export type { RunAgentAnalysisInput } from './agent/types.ts';
export {
  getGeminiClient,
  runFoodComparisonAgent,
  runFoodIntelligenceAgent,
  runOcrLabelExtractionAgent,
  verifySummaryRuleBased,
  withTimeout,
} from './agent/geminiRunner.ts';
export { executeAgentTool } from './agent/toolExecutor.ts';
export {
  confirmPendingAction,
  evaluateBudgetWatch,
  rejectPendingAction,
  runWeeklyPlannerAgent,
} from './agent/proactivity.ts';
