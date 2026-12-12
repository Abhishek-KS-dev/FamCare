/**
 * Shared TypeScript interfaces for the Food Intelligence Agent (`RunAgentAnalysisInput` and `AgentExecutionState`).
 * Imported by `geminiRunner.ts`, `toolExecutor.ts`, `deterministicFallback.ts`, `verifier.ts`, and `foodIntelligenceAgent.ts`.
 * Depends on core server domain types in `server/types.ts` and `ocrVision.ts`.
 */
import type {
  AgentChatMessage,
  AgentToolLog,
  AgentVerificationResult,
  AlternativeSearchResult,
  BudgetWatchStatus,
  ClarificationRequest,
  FamilyCompatibilityResult,
  FamilyMemberRecord,
  GroupCompatibilitySummary,
  IngredientAnalysisResult,
  NutritionalAnalysisResult,
  PendingActionRecord,
  ProductComparisonItem,
  ProductData,
} from '../../types.ts';
import type { OcrExtractionResult } from '../ocrVision.ts';

export interface MockableGeminiClient {
  models: {
    generateContent: (params: unknown) => Promise<{
      text?: string;
      candidates?: Array<{ content?: unknown }>;
      functionCalls?: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
    }>;
  };
}

export interface RunAgentAnalysisInput {
  taskType: 'barcode_analysis' | 'ocr_analysis' | 'manual_analysis' | 'compare_products' | 'chat';
  barcode?: string | null;
  providedProduct?: ProductData | null;
  comparisonProducts?: ProductData[] | null;
  familyMember: FamilyMemberRecord | null;
  familyMembers?: FamilyMemberRecord[];
  userId?: string | null;
  familyId?: string | null;
  requestAlternatives?: boolean;
  rawEntryText?: string | null;
  chatMessage?: string | null;
  history?: AgentChatMessage[];
  labelImage?: {
    imageBase64: string;
    mimeType: string;
  } | null;
  /** Optional dependency injection override used in automated tests instead of live Gemini network calls. */
  aiClient?: MockableGeminiClient | null;
}

export interface ComparisonDraftItem {
  product: ProductData;
  ingredientAnalysis: IngredientAnalysisResult | null;
  nutritionalAnalysis: NutritionalAnalysisResult | null;
  familyCompatibility: FamilyCompatibilityResult | null;
  memberCompatibility?: FamilyCompatibilityResult[];
  groupSummary?: GroupCompatibilitySummary | null;
}

export interface AgentExecutionState {
  product: ProductData | null;
  productFound: boolean;
  ingredientAnalysis: IngredientAnalysisResult | null;
  nutritionalAnalysis: NutritionalAnalysisResult | null;
  familyCompatibility: FamilyCompatibilityResult | null;
  memberCompatibility?: FamilyCompatibilityResult[];
  groupSummary?: GroupCompatibilitySummary | null;
  alternatives: AlternativeSearchResult | null;
  comparisonDrafts: ComparisonDraftItem[];
  comparisonItems: ProductComparisonItem[];
  keyDifferences: string[];
  comparisonWinnerIndex?: number | null;
  comparisonWinnerReason?: string | null;
  ocrExtraction?: OcrExtractionResult | null;
  ocrError?: { statusCode: 400 | 500 | 503; error: string } | null;
  recalledMemoriesCount?: number;
  pendingActions: PendingActionRecord[];
  budgetWatch?: BudgetWatchStatus | null;
  stats: {
    turnsUsed: number;
    geminiCallsCount: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  executionLogs: AgentToolLog[];
  ifctMatchNote: string | null;
  plan: string[];
  reflections: string[];
  verification?: AgentVerificationResult;
  pausedForUser?: boolean;
  clarificationRequest?: ClarificationRequest | null;
}

/**
 * Resolves the effective list of selected family members from `input.familyMembers`
 * (preferred) or legacy single `input.familyMember`.
 *
 * @param input - Agent run input parameters.
 * @returns Non-null array of authorized `FamilyMemberRecord` entries.
 */
export function getSelectedMembers(input: Pick<RunAgentAnalysisInput, 'familyMember' | 'familyMembers'>): FamilyMemberRecord[] {
  if (Array.isArray(input.familyMembers) && input.familyMembers.length > 0) {
    return input.familyMembers;
  }
  if (input.familyMember) {
    return [input.familyMember];
  }
  return [];
}
