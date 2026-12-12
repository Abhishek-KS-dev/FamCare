/**
 * Shared TypeScript data structures (interfaces and union types) used across the
 * server routes, services, database layer, and frontend API client.
 */
export type ProductSource = 'open_food_facts' | 'ocr_verified' | 'manual_entry' | 'ifct_2017' | 'prepared_dish_db';

export interface ProductNutriments {
  energyKcal: number | null;
  carbohydrates: number | null;
  sugars: number | null;
  protein: number | null;
  fat: number | null;
  saturatedFat: number | null;
  sodium: number | null; // grams per 100g
  salt: number | null; // grams per 100g
  fiber: number | null;
}

export interface ProductData {
  id: string;
  barcode: string | null;
  name: string;
  brand: string | null;
  category: string | null;
  categoriesTags: string[];
  ingredientsText: string | null;
  allergensTags: string[];
  additivesTags: string[];
  nutriScore: string | null;
  imageUrl: string | null;
  quantity: string | null;
  nutriments: ProductNutriments;
  source: ProductSource;
  verifiedByUser?: boolean;
  selectedFromDropdown?: boolean;
  userPrice?: number | null;
  missingFields: string[];
  offUrl?: string | null;
}

export interface IngredientAnalysisResult {
  ingredientsAvailable: boolean;
  parsedIngredients: string[];
  detectedAllergens: string[];
  detectedAdditives: string[];
  incompleteWarning: string | null;
  notes: string[];
}

export interface NutrientObservation {
  nutrient: string;
  value: number | null;
  unit: string;
  level: 'low' | 'moderate' | 'high' | 'unavailable';
  observation: string;
}

export interface NutritionalAnalysisResult {
  hasAnyNutritionData: boolean;
  observations: NutrientObservation[];
  concerns: string[];
  missingNutrients: string[];
  disclaimer: string;
}

export interface CompatibilityConflict {
  type: 'allergy' | 'dietary_restriction' | 'food_to_avoid' | 'nutritional_preference';
  severity: 'high' | 'moderate';
  ruleTriggered: string;
  matchedEvidence: string;
  explanation: string;
}

export interface FamilyCompatibilityResult {
  memberId: string;
  memberName: string;
  status: 'CONFLICT' | 'CAUTION_INCOMPLETE_DATA' | 'NO_KNOWN_CONFLICTS_FOUND';
  compatible: boolean;
  conflicts: CompatibilityConflict[];
  warnings: string[];
  checkedAgainst: {
    allergiesCount: number;
    restrictionsCount: number;
    avoidedFoodsCount: number;
    preferencesCount: number;
  };
  safetyNotice: string;
}

export interface GroupCompatibilitySummary {
  totalMembers: number;
  conflictCount: number;
  cautionCount: number;
  clearCount: number;
  worstStatus: FamilyCompatibilityResult['status'];
  membersWithConflicts: string[];
}

export interface AlternativeRecommendation {
  barcode: string | null;
  name: string;
  brand: string | null;
  category: string | null;
  imageUrl: string | null;
  nutriScore: string | null;
  ingredientsText: string | null;
  ingredientsAvailable: boolean;
  nutriments: ProductNutriments;
  userPrice?: number | null;
  rankScore: number;
  reasons: string[];
  missingDataWarnings: string[];
  compatibilityNote: string;
  compatibleMemberCount?: number;
  totalMembersChecked?: number;
  conflictingMemberNames?: string[];
  offUrl?: string | null;
}

export interface AlternativeSearchResult {
  queryUsed: string;
  candidatesEvaluated: number;
  excludedDueToConflict: number;
  excludedNotHealthier: number;
  flaggedIncompleteIngredients: number;
  hasFullGroupMatch?: boolean;
  selectedMemberCount?: number;
  healthComparisonRelaxed?: boolean;
  profileScreeningSkipped?: boolean;
  recommendations: AlternativeRecommendation[];
  safetyDisclaimer: string;
}

export interface AgentToolLog {
  step: number;
  toolName: string;
  reason: string;
  inputSummary: Record<string, unknown>;
  outputSummary: Record<string, unknown>;
  durationMs: number;
  status: 'success' | 'warning' | 'error';
}

export interface ClarificationRequest {
  question: string;
  options: string[];
  missingInfo?: string | null;
  reason: string;
}

export interface AgentVerificationResult {
  passed: boolean;
  issues: string[];
}

export interface AgentRunStats {
  totalDurationMs: number;
  turnsUsed: number;
  geminiCallsCount: number;
  toolCallsCount: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export type AgentMemoryKind = 'preference' | 'rejection' | 'note';

export interface AgentMemoryRecord {
  id: string;
  userId: string;
  familyId: string;
  kind: AgentMemoryKind;
  content: string;
  productRef: string | null;
  createdAt: string;
}

export interface AgentChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type PendingActionType = 'log_purchase' | 'add_to_shopping_list';
export type PendingActionStatus = 'pending' | 'confirmed' | 'rejected';

export interface PendingActionRecord {
  id: string;
  userId: string;
  familyId: string;
  type: PendingActionType;
  status: PendingActionStatus;
  title: string;
  description: string;
  payload: Record<string, unknown>;
  createdAt: string;
  resolvedAt: string | null;
}

export interface ShoppingListItemRecord {
  id: string;
  userId: string;
  familyId: string;
  name: string;
  category: string;
  quantity: string;
  estimatedPrice: number | null;
  barcode: string | null;
  notes: string | null;
  checked: boolean;
  createdAt: string;
}

export interface BudgetWatchStatus {
  month: string;
  currency: string;
  budgetLimit: number | null;
  totalSpent: number;
  remainingBudget: number | null;
  projectedSpend: number | null;
  percentUsed: number | null;
  warningLevel: 'ok' | 'projected_over' | 'exceeded' | 'no_limit';
  message: string | null;
}

export interface WeeklyPlanReport {
  orchestrationMode: 'gemini_agent' | 'deterministic_fallback';
  modelUsed: string | null;
  geminiUnavailableReason?: string | null;
  familyId: string;
  budgetWatch: BudgetWatchStatus;
  excludedForSafetyCount: number;
  meals: Array<{ day: string; suggestions: string[] }>;
  shoppingSuggestions: Array<{
    name: string;
    category: string;
    quantity: string;
    estimatedCost: number | null;
    reason: string;
  }>;
  pendingActions: PendingActionRecord[];
  summary: string;
  executionLogs: AgentToolLog[];
  timestamp: string;
}

export interface AgentAnalysisReport {
  taskType: 'barcode_analysis' | 'ocr_analysis' | 'manual_analysis' | 'compare_products' | 'chat';
  orchestrationMode: 'gemini_agent' | 'deterministic_fallback';
  modelUsed: string | null;
  geminiUnavailableReason?: string | null;
  productFound: boolean;
  product: ProductData | null;
  ingredientAnalysis: IngredientAnalysisResult | null;
  nutritionalAnalysis: NutritionalAnalysisResult | null;
  familyCompatibility: FamilyCompatibilityResult | null;
  memberCompatibility?: FamilyCompatibilityResult[];
  groupSummary?: GroupCompatibilitySummary | null;
  alternatives: AlternativeSearchResult | null;
  comparisonItems?: ProductComparisonItem[];
  keyDifferences?: string[];
  needsOcrOrManualFallback: boolean;
  needsManualCorrection: boolean;
  clarificationRequest?: ClarificationRequest | null;
  plan?: string[];
  reflections?: string[];
  verification?: AgentVerificationResult;
  pendingActions?: PendingActionRecord[];
  budgetWatch?: BudgetWatchStatus | null;
  agentStats?: AgentRunStats;
  missingInformationWarnings: string[];
  agentSummary: string;
  executionLogs: AgentToolLog[];
  timestamp: string;
}

export interface ProductComparisonItem {
  product: ProductData;
  ingredientAnalysis: IngredientAnalysisResult;
  nutritionalAnalysis: NutritionalAnalysisResult;
  familyCompatibility: FamilyCompatibilityResult | null;
  memberCompatibility?: FamilyCompatibilityResult[];
  groupSummary?: GroupCompatibilitySummary | null;
}

export interface AgentComparisonReport {
  orchestrationMode: 'gemini_agent' | 'deterministic_fallback';
  modelUsed: string | null;
  geminiUnavailableReason?: string | null;
  memberId: string | null;
  memberName: string | null;
  memberIds?: string[];
  memberNames?: string[];
  winnerIndex?: number | null;
  winnerReason?: string | null;
  items: ProductComparisonItem[];
  keyDifferences: string[];
  plan?: string[];
  reflections?: string[];
  verification?: AgentVerificationResult;
  agentStats?: AgentRunStats;
  agentSummary: string;
  executionLogs: AgentToolLog[];
  timestamp: string;
}

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  currency: string;
  emailVerified: boolean;
  verificationTokenHash: string | null;
  verificationExpires: string | null;
  resetTokenHash: string | null;
  resetExpires: string | null;
  tokenVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface FamilyRecord {
  id: string;
  userId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface FamilyMemberRecord {
  id: string;
  familyId: string;
  userId: string;
  name: string;
  age: number | null;
  allergies: string[];
  dietaryRestrictions: string[];
  foodsToAvoid: string[];
  nutritionalPreferences: string[];
  conditions?: string[];
  autoAdded?: Record<string, string[]>;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseRecord {
  id: string;
  userId: string;
  familyId: string;
  familyMemberId: string | null;
  familyMemberName: string | null;
  barcode: string | null;
  productName: string;
  brand: string | null;
  category: string;
  source: ProductSource;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  nutriScore: string | null;
  purchasedAt: string;
  createdAt: string;
}

export interface MonthlyBudgetRecord {
  id: string;
  userId: string;
  familyId: string;
  month: string; // YYYY-MM
  budgetLimit: number;
  currency: string;
  createdAt: string;
  updatedAt: string;
}

export type QuickParseMatchedSource = 'ifct_2017' | 'prepared_dish_db' | 'open_food_facts' | 'none';

export interface QuickParseParsedItem {
  name: string;
  englishName: string;
  quantityValue: string;
  unit: string;
  category: string;
  isPackagedLikely: boolean;
  confidence: number;
}

export interface QuickParseMatchCandidate {
  source: Exclude<QuickParseMatchedSource, 'none'>;
  product: ProductData;
  confidence: number;
}

export interface QuickParseItem {
  id: string;
  rawText: string;
  parsed: QuickParseParsedItem;
  match: {
    source: QuickParseMatchedSource;
    product: ProductData | null;
    confidence: number;
  };
  alternatives: QuickParseMatchCandidate[];
  needsReview: boolean;
}

export interface QuickParseResponse {
  items: QuickParseItem[];
  rawText: string;
  truncated: boolean;
  orchestrationMode: 'gemini_agent' | 'deterministic_fallback';
}

export interface HealthConditionRecord {
  id: string;
  name: string;
  aliases: string[];
  category: string;
  dietaryRestrictions: string[];
  foodsToAvoid: string[];
  nutritionalPreferences: string[];
  valueChecks?: Record<string, { checked: boolean }>;
  notes: string;
  sources: string[];
}
