/**
 * Pure helper functions for deciding when `AlternativesSection` should auto-load
 * recommendations and formatting empty-state / relaxation explanations.
 */
import type { AgentAnalysisReport, AlternativeSearchResult } from '../services/api.ts';

/**
 * Returns `true` when `AlternativesSection` should automatically fetch alternatives on open
 * (e.g., a conflict or major nutrition concern exists and `report.alternatives` is still `null`).
 *
 * @param report - Latest food analysis report.
 * @returns Whether an automatic `/api/agent/alternatives` fetch should run.
 */
export function shouldAutoLoadAlternatives(report: AgentAnalysisReport | null): boolean {
  if (!report || !report.productFound || !report.product) return false;
  if (report.alternatives !== null) return false;

  const hasConflict =
    report.familyCompatibility?.status === 'CONFLICT' ||
    (report.groupSummary?.conflictCount ?? 0) > 0;
  const hasMajorConcerns = (report.nutritionalAnalysis?.concerns?.length ?? 0) >= 2;
  const agentAttempted = Array.isArray(report.executionLogs)
    ? report.executionLogs.some((log) => log.toolName === 'recommend_alternatives')
    : false;

  return hasConflict || hasMajorConcerns || agentAttempted;
}

/**
 * Builds a plain-language summary of why an alternatives search returned 0 recommendations
 * using the backend exclusion counters.
 *
 * @param alternatives - Evaluated `AlternativeSearchResult` with empty recommendations.
 * @returns Human-readable explanation string.
 */
export function formatEmptyAlternativesReason(alternatives: AlternativeSearchResult): string {
  const evaluated = alternatives.candidatesEvaluated ?? 0;
  const conflicts = alternatives.excludedDueToConflict ?? 0;
  const notHealthier = alternatives.excludedNotHealthier ?? 0;
  const incomplete = alternatives.flaggedIncompleteIngredients ?? 0;

  if (evaluated === 0) {
    return '0 candidates were returned for this search query. Try a shorter or different keyword.';
  }
  return `Out of ${evaluated} candidate(s) evaluated: ${conflicts} excluded due to allergy/dietary conflict, ${notHealthier} excluded as not healthier on key nutrients, and ${incomplete} had incomplete ingredients.`;
}
