/**
 * Frontend HTTP API client and shared TypeScript interfaces for FamCare.
 * Stores the session JWT strictly in memory and sends authenticated requests to
 * the Express routes in `server/routes/api.ts`. Imported across React components and `src/App.tsx`.
 */
import type {
  AgentAnalysisReport,
  AgentChatMessage,
  AgentComparisonReport,
  AlternativeSearchResult,
  FamilyMemberRecord,
  FamilyRecord,
  GroupCompatibilitySummary,
  HealthConditionRecord,
  MonthlyBudgetRecord,
  PendingActionRecord,
  ProductData,
  ProductSource,
  PurchaseRecord,
  QuickParseItem,
  QuickParseMatchCandidate,
  QuickParseMatchedSource,
  QuickParseParsedItem,
  QuickParseResponse,
  ShoppingListItemRecord,
  WeeklyPlanReport,
} from '../../server/types.ts';

export type {
  AgentAnalysisReport,
  AgentChatMessage,
  AgentComparisonReport,
  AgentRunStats,
  AgentVerificationResult,
  AlternativeRecommendation,
  AlternativeSearchResult,
  AgentToolLog,
  BudgetWatchStatus,
  ClarificationRequest,
  CompatibilityConflict,
  FamilyCompatibilityResult,
  FamilyMemberRecord,
  FamilyRecord,
  GroupCompatibilitySummary,
  HealthConditionRecord,
  IngredientAnalysisResult,
  MonthlyBudgetRecord,
  NutrientObservation,
  NutritionalAnalysisResult,
  PendingActionRecord,
  ProductComparisonItem,
  ProductData,
  ProductNutriments,
  ProductSource,
  PurchaseRecord,
  QuickParseItem,
  QuickParseMatchCandidate,
  QuickParseMatchedSource,
  QuickParseParsedItem,
  QuickParseResponse,
  ShoppingListItemRecord,
  WeeklyPlanReport,
} from '../../server/types.ts';

export interface IFCTFoodItem {
  id: string;
  name: string;
  aliases: string[];
  group: string;
  dataset?: string;
  preparation?: string;
  reliability?: 'ok' | 'low';
  reliabilityFlags?: string[];
  per100g: {
    energyKcal: number | null;
    carbohydrates: number | null;
    sugars: number | null;
    protein: number | null;
    fat: number | null;
    saturatedFat: number | null;
    sodium: number | null;
    fiber: number | null;
  };
}

export interface IFCTSearchResult {
  item: IFCTFoodItem;
  score: number;
  product: ProductData;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  currency: string;
  createdAt?: string;
}

export interface LabelExtractionData {
  productName: string | null;
  brand: string | null;
  ingredientsText: string | null;
  allergensText: string | null;
  additivesText: string | null;
  servingSize: string | null;
  servingsPerPack: string | null;
  per100: {
    energyKcal: number | null;
    protein: number | null;
    carbohydrates: number | null;
    sugars: number | null;
    addedSugars: number | null;
    fat: number | null;
    saturatedFat: number | null;
    transFat: number | null;
    sodiumMg: number | null;
    fiber: number | null;
  };
  unitBasis: '100 g' | '100 ml' | null;
  unreadableParts: string[];
  confidence: 'high' | 'medium' | 'low';
}

export interface BudgetSummaryResponse {
  month: string;
  currency: string;
  budgetLimit: number | null;
  totalSpent: number;
  remainingBudget: number | null;
  purchaseCount: number;
  categoryBreakdown: Array<{ category: string; amount: number }>;
  monthlyTrend: Array<{ month: string; spent: number; budgetLimit: number | null }>;
  budgets: MonthlyBudgetRecord[];
}

export interface HealthResponse {
  ok: boolean;
  storageMode: 'mongodb' | 'local_fallback';
  storageNotice: string;
  geminiConfigured: boolean;
  externalFoodApi: string;
}

// Keep JWT strictly in memory (never localStorage or sessionStorage)
let inMemoryToken: string | null = null;

/**
 * Stores or clears the user's JWT session token in JavaScript memory (never in
 * `localStorage` or `sessionStorage`) so page reloads stay clean and safe from XSS storage reads.
 *
 * @param token - Signed JWT returned by login/register, or `null` on sign out.
 * @returns Nothing.
 */
export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

/**
 * Returns the currently stored in-memory JWT session token, if signed in.
 *
 * @returns Active JWT string, or `null` if unauthenticated.
 */
export function getAuthToken(): string | null {
  return inMemoryToken;
}

/**
 * Typed HTTP error thrown by `apiRequest`, carrying the HTTP status code and optional
 * machine-readable error code (for example `'EMAIL_NOT_VERIFIED'`).
 */
export class ApiError extends Error {
  status: number;
  code?: string;

  /**
   * Constructs an `ApiError` from a failed backend response.
   *
   * @param message - Human-readable error message from the server.
   * @param status - HTTP status code (e.g. 401, 403, 429).
   * @param code - Optional server error code string.
   */
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Shared `fetch` wrapper that attaches JSON headers and the `Bearer` auth token,
 * parses JSON or plain-text responses, and throws an `ApiError` with the server's message on HTTP errors.
 *
 * @param path - Backend API endpoint path (e.g. `'/api/families'`).
 * @param options - Standard `fetch` request options (method, body, custom headers).
 * @returns Typed JSON response payload from the server.
 */
async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (inMemoryToken) {
    headers['Authorization'] = `Bearer ${inMemoryToken}`;
  }

  const res = await fetch(path, { ...options, headers });
  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data !== null && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed with status ${res.status}`;
    const errCode =
      typeof data === 'object' && data !== null && 'code' in data && typeof (data as { code: unknown }).code === 'string'
        ? (data as { code: string }).code
        : undefined;
    throw new ApiError(errMsg, res.status, errCode);
  }

  return data as T;
}

export const api = {
  /**
   * Fetches backend health status (database mode, Gemini availability, external API info).
   * @returns Health status payload.
   */
  health: () => apiRequest<HealthResponse>('/api/health'),

  /**
   * Registers a new unverified user account and triggers a verification email.
   * @param payload - Registration form fields (`name`, `email`, `password`, optional `familyName` and `currency`).
   * @returns Verification notice payload (`requiresVerification`, `email`, `message`).
   */
  register: (payload: {
    name: string;
    email: string;
    password: string;
    familyName?: string;
    currency?: string;
  }) =>
    apiRequest<{ requiresVerification: boolean; email: string; message: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  /**
   * Signs an existing user in with email and password.
   * @param payload - Login credentials (`email` and `password`).
   * @returns Auth token and user profile.
   */
  login: (payload: { email: string; password: string }) =>
    apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  /**
   * Confirms a user's email address using the single-use token from their verification link.
   * @param token - Raw verification token extracted from `?verify=<token>`.
   * @returns Confirmation status and message.
   */
  verifyEmail: (token: string) =>
    apiRequest<{ ok: boolean; message: string }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),

  /**
   * Requests a fresh verification email for an unverified account (rate-limited).
   * @param email - Target user's email address.
   * @returns Generic confirmation response.
   */
  resendVerification: (email: string) =>
    apiRequest<{ ok: boolean; message: string }>('/api/auth/resend-verification', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  /**
   * Requests a 1-hour password reset email if an account matches the supplied email.
   * @param email - User's email address.
   * @returns Generic confirmation message (`If that email exists, a reset link has been sent.`).
   */
  forgotPassword: (email: string) =>
    apiRequest<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  /**
   * Completes a password reset using the single-use `?reset=<token>` value and a new password.
   * @param payload - Reset `token` and `newPassword` (minimum 8 characters).
   * @returns Confirmation status and message.
   */
  resetPassword: (payload: { token: string; newPassword: string }) =>
    apiRequest<{ ok: boolean; message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  /**
   * Loads the currently authenticated user's profile.
   * @returns Current `AuthUser` wrapped in `{ user }`.
   */
  getMe: () => apiRequest<{ user: AuthUser }>('/api/auth/me'),

  /**
   * Updates the signed-in user's display name and/or preferred currency.
   * @param payload - Optional `name` and `currency` code.
   * @returns Updated `{ user }`.
   */
  updateProfile: (payload: { name?: string; currency?: string }) =>
    apiRequest<{ user: AuthUser }>('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  /**
   * Changes the signed-in user's password after checking their current password.
   * @param payload - `currentPassword` and `newPassword`.
   * @returns Confirmation `{ ok, message }`.
   */
  updatePassword: (payload: { currentPassword: string; newPassword: string }) =>
    apiRequest<{ ok: boolean; message: string }>('/api/auth/password', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  /**
   * Lists all family groups owned by the current user.
   * @returns Array of `FamilyRecord` items.
   */
  listFamilies: () => apiRequest<{ families: FamilyRecord[] }>('/api/families'),

  /**
   * Creates a new household family group.
   * @param name - Name of the new family group.
   * @returns Created `{ family }`.
   */
  createFamily: (name: string) =>
    apiRequest<{ family: FamilyRecord }>('/api/families', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  /**
   * Renames an existing family group.
   * @param id - Family group ID.
   * @param name - Updated family group name.
   * @returns Updated `{ family }`.
   */
  updateFamily: (id: string, name: string) =>
    apiRequest<{ family: FamilyRecord }>(`/api/families/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ name }),
    }),

  /**
   * Deletes an owned family group (provided at least one remains).
   * @param id - Family group ID to delete.
   * @returns `{ ok: true }` on success.
   */
  deleteFamily: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/families/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  /**
   * Lists curated health condition definitions (`GET /api/conditions`), optionally filtered by search query.
   * @param query - Optional English, Malayalam, or Manglish condition query.
   * @returns Curated `{ conditions }` array.
   */
  listConditions: (query?: string) =>
    apiRequest<{ conditions: HealthConditionRecord[] }>(
      `/api/conditions${query ? `?q=${encodeURIComponent(query)}` : ''}`
    ),

  /**
   * Lists family member dietary profiles, optionally filtered to one family group.
   * @param familyId - Optional family group ID filter.
   * @returns Array of `FamilyMemberRecord` items.
   */
  listMembers: (familyId?: string) =>
    apiRequest<{ members: FamilyMemberRecord[] }>(
      `/api/family-members${familyId ? `?familyId=${encodeURIComponent(familyId)}` : ''}`
    ),

  /**
   * Adds a new family member health/dietary profile.
   * @param payload - Member name, age, allergies, dietary restrictions, avoided foods, preferences, conditions, autoAdded, and notes.
   * @returns Created `{ member }`.
   */
  createMember: (payload: {
    familyId: string;
    name: string;
    age: number | null;
    allergies: string[];
    dietaryRestrictions: string[];
    foodsToAvoid: string[];
    nutritionalPreferences: string[];
    conditions?: string[];
    autoAdded?: Record<string, string[]>;
    notes?: string;
  }) =>
    apiRequest<{ member: FamilyMemberRecord }>('/api/family-members', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  /**
   * Updates an existing family member profile.
   * @param id - Target member ID.
   * @param payload - Updated dietary/allergy/condition fields.
   * @returns Updated `{ member }`.
   */
  updateMember: (
    id: string,
    payload: {
      name: string;
      age: number | null;
      allergies: string[];
      dietaryRestrictions: string[];
      foodsToAvoid: string[];
      nutritionalPreferences: string[];
      conditions?: string[];
      autoAdded?: Record<string, string[]>;
      notes?: string;
    }
  ) =>
    apiRequest<{ member: FamilyMemberRecord }>(`/api/family-members/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  /**
   * Removes a family member profile.
   * @param id - Family member ID to delete.
   * @returns `{ ok: true }` on success.
   */
  deleteMember: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/family-members/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  /**
   * Looks up a single packaged product by barcode in Open Food Facts.
   * @param barcode - Numeric barcode string (4–20 digits).
   * @returns Lookup result `{ found, product, error? }`.
   */
  lookupBarcode: (barcode: string) =>
    apiRequest<{ found: boolean; product: ProductData | null; error?: string }>(
      `/api/products/barcode/${encodeURIComponent(barcode)}`
    ),

  /**
   * Searches Open Food Facts products by keyword query.
   * @param query - Product search keywords (>= 2 chars).
   * @returns Matching `{ products, queryUsed, error? }`.
   */
  searchProducts: (query: string) =>
    apiRequest<{ products: ProductData[]; queryUsed: string; error?: string }>(
      `/api/products/search?q=${encodeURIComponent(query)}`
    ),

  /**
   * Fuzzy-searches the local IFCT 2017 and Indian dishes databases.
   * @param query - Food name or alias query (>= 2 chars).
   * @returns Matched `{ results, queryUsed, error? }`.
   */
  searchIFCT: (query: string) =>
    apiRequest<{ results: IFCTSearchResult[]; queryUsed: string; error?: string }>(
      `/api/products/ifct-search?q=${encodeURIComponent(query)}`
    ),

  /**
   * Splits a multi-item grocery string (typed or dictated) into normalized grocery items
   * via `/api/products/quick-parse`.
   * @param text - Natural-language list such as `"2 kg basmati rice, half a litre milk"`.
   * @returns Parsed `{ items, rawText, truncated, orchestrationMode }`.
   */
  quickParse: (text: string) =>
    apiRequest<QuickParseResponse>('/api/products/quick-parse', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  /**
   * Transcribes a recorded grocery-list audio clip via Gemini when browser speech recognition
   * is unavailable or blocked (e.g., Brave).
   */
  transcribeVoice: (payload: {
    audioBase64: string;
    mimeType: string;
    language: 'en-IN' | 'ml-IN';
    durationSeconds?: number;
  }) =>
    apiRequest<{ transcript: string; language: 'en-IN' | 'ml-IN' }>('/api/voice/transcribe', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  /**
   * Sends a downscaled package label image to Gemini Vision OCR extraction on the server.
   * @param payload - Base64-encoded image string and image MIME type.
   * @returns Structured `{ extraction }` with visible label text, per-100g nutrients, and confidence.
   */
  extractLabel: (payload: {
    imageBase64: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  }) =>
    apiRequest<{ extraction: LabelExtractionData }>('/api/ocr/extract', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  /**
   * Runs the central Food Intelligence Agent for barcode, OCR, or manual food analysis.
   * @param payload - Task type, barcode or product fields, optional member ID, and flags.
   * @returns Full `{ report }` with safety verdict, nutritional observations, and execution trace.
   */
  analyzeWithAgent: (payload: {
    taskType: 'barcode_analysis' | 'ocr_analysis' | 'manual_analysis';
    barcode?: string;
    product?: Partial<ProductData>;
    familyMemberId?: string | null;
    memberIds?: string[];
    familyId?: string | null;
    requestAlternatives?: boolean;
    rawEntryText?: string | null;
  }) =>
    apiRequest<{ report: AgentAnalysisReport }>('/api/agent/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  /**
   * Searches for healthier, allergy-safe Open Food Facts alternatives for a given product.
   * @param payload - Base product, optional family member IDs, and optional refined query.
   * @returns Ranked `{ alternatives, error }`.
   */
  getAlternatives: (payload: {
    product: ProductData;
    familyMemberId?: string | null;
    memberIds?: string[];
    familyId?: string | null;
    query?: string;
    relaxHealthComparison?: boolean;
    ignoreProfileFilters?: boolean;
  }) =>
    apiRequest<{ alternatives: AlternativeSearchResult; error: string | null }>('/api/agent/alternatives', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  /**
   * Compares 2 to 4 products side by side for nutrition, price, and family compatibility.
   * @param payload - Array of products and optional family member IDs.
   * @returns Side-by-side `{ comparison }` report.
   */
  compareProducts: (payload: {
    products: ProductData[];
    familyMemberId?: string | null;
    memberIds?: string[];
    familyId?: string | null;
  }) =>
    apiRequest<{ comparison: AgentComparisonReport }>('/api/agent/compare', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  /**
   * Sends a conversational follow-up question to the Food Intelligence Agent with prior turns.
   * @param payload - Message, optional history, optional active product/member/family context.
   * @returns Updated `{ report }` from the central agent.
   */
  chatWithAgent: (payload: {
    message: string;
    history?: AgentChatMessage[];
    product?: Partial<ProductData> | null;
    familyMemberId?: string | null;
    memberIds?: string[];
    familyId?: string | null;
    requestAlternatives?: boolean;
  }) =>
    apiRequest<{ report: AgentAnalysisReport }>('/api/agent/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  /**
   * Confirms and executes a pending write action (`log_purchase` or `add_to_shopping_list`).
   * @param actionId - Pending action ID returned by an agent report or weekly plan.
   * @returns Resolved `{ action, executed }`.
   */
  confirmAgentAction: (actionId: string) =>
    apiRequest<{
      action: PendingActionRecord;
      executed: { purchase?: PurchaseRecord; shoppingListItem?: ShoppingListItemRecord };
    }>(`/api/agent/actions/${encodeURIComponent(actionId)}/confirm`, {
      method: 'POST',
    }),

  /**
   * Rejects and cancels a pending agent action so no database write occurs.
   * @param actionId - Pending action ID.
   * @returns Resolved `{ action }` marked `'rejected'`.
   */
  rejectAgentAction: (actionId: string) =>
    apiRequest<{ action: PendingActionRecord }>(
      `/api/agent/actions/${encodeURIComponent(actionId)}/reject`,
      { method: 'POST' }
    ),

  /**
   * Generates a budget-conscious weekly meal and shopping plan screened against family restrictions.
   * @param familyId - Optional owned family group ID.
   * @returns `{ plan }` WeeklyPlanReport with budget watch and pending shopping actions.
   */
  planWeek: (familyId?: string) =>
    apiRequest<{ plan: WeeklyPlanReport }>('/api/agent/plan-week', {
      method: 'POST',
      body: JSON.stringify(familyId ? { familyId } : {}),
    }),

  /**
   * Lists confirmed items in the household shopping list.
   * @param familyId - Optional family group ID filter.
   * @returns `{ items }` ShoppingListItemRecord array.
   */
  getShoppingList: (familyId?: string) =>
    apiRequest<{ items: ShoppingListItemRecord[] }>(
      `/api/agent/shopping-list${familyId ? `?familyId=${encodeURIComponent(familyId)}` : ''}`
    ),

  /**
   * Lists saved food purchases for the user, optionally scoped to one family group.
   * @param familyId - Optional family group ID filter.
   * @returns `{ purchases }` list.
   */
  listPurchases: (familyId?: string) =>
    apiRequest<{ purchases: PurchaseRecord[] }>(
      `/api/purchases${familyId ? `?familyId=${encodeURIComponent(familyId)}` : ''}`
    ),

  /**
   * Saves a new purchase entry to the household ledger.
   * @param payload - Product info, quantity, unit price, source, and optional member/date.
   * @returns Created `{ purchase }` record.
   */
  createPurchase: (payload: {
    familyId: string;
    familyMemberId?: string | null;
    familyMemberName?: string | null;
    barcode?: string | null;
    productName: string;
    brand?: string | null;
    category?: string | null;
    source: ProductSource;
    quantity: number;
    unitPrice: number;
    nutriScore?: string | null;
    purchasedAt?: string;
  }) =>
    apiRequest<{ purchase: PurchaseRecord }>('/api/purchases', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  /**
   * Deletes a saved purchase record by ID.
   * @param id - Purchase record ID.
   * @returns `{ ok: true }` on success.
   */
  deletePurchase: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/purchases/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  /**
   * Fetches monthly spending totals, remaining budget, category breakdown, and 6-month trend.
   * @param familyId - Target family group ID.
   * @param month - Target month formatted as `YYYY-MM`.
   * @returns Aggregated `BudgetSummaryResponse`.
   */
  getBudgetSummary: (familyId: string, month: string) =>
    apiRequest<BudgetSummaryResponse>(
      `/api/budgets/summary?familyId=${encodeURIComponent(familyId)}&month=${encodeURIComponent(month)}`
    ),

  /**
   * Creates or updates the spending budget limit for a given family and month.
   * @param payload - `familyId`, `month` (`YYYY-MM`), numeric `budgetLimit`, and optional `currency`.
   * @returns Saved `{ budget }` record.
   */
  upsertBudget: (payload: { familyId: string; month: string; budgetLimit: number; currency?: string }) =>
    apiRequest<{ budget: MonthlyBudgetRecord }>('/api/budgets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
