# FamCare — Production-Readiness Technical Audit

**Scope:** Full-stack codebase audit (React 19 + Vite 8 + Tailwind CSS v4 frontend, Express 4 + MongoDB/Mongoose + JWT backend, Google Gemini agent + Vision OCR, Open Food Facts + IFCT 2017 datasets, Vercel deployment).  
**Constraint:** Read-only audit conducted strictly against actual repository files; nothing was modified. Items not directly observable from static code are marked **unverified**.

---

## Baseline Tool & Static Scan Results

| Check | Command | Outcome & Key Output |
| :--- | :--- | :--- |
| TypeScript check | `npx tsc --noEmit` | **Passed** (`exit 0`, zero diagnostics; note `tsconfig.json` has `strict` omitted). |
| Production build | `npm run build` (`vite build`) | **Passed in 1.91s** (`1,941` modules): `dist/index.html` (`1.44 kB`), `dist/assets/index-B757OoXS.css` (`58.88 kB` / `10.85 kB` gzip), `dist/assets/index-DLDIBMA3.js` (**`1,128.46 kB`** / `315.99 kB` gzip). Warnings: (1) chunk `> 500 kB`, (2) `__dirname` in `vite.config.ts:22:40` under Vite 8 `configLoader: 'native'`. |
| Dependency vulnerabilities | `npm audit --json` | **0 vulnerabilities** (`0` critical, `0` high, `0` moderate, `0` low across `326` dependencies). |
| Unused files / deps | `npx depcheck --json` | Unused runtime dep: `motion`; unused devDep: `autoprefixer` (`tailwindcss` flagged by depcheck because `@tailwindcss/vite` loads it indirectly via CSS). |
| `console.log` calls | Regex `console\.log` | 5 matches: `api/index.ts:45`, `server.ts:19, 44` (startup logs), `server/services/email.ts:128, 157` (dev link logging when `SMTP_HOST` is unset). |
| `TODO` / `FIXME` | Regex `TODO\|FIXME\|XXX\|HACK` | **0 matches**. |
| `any` types | Regex `(: any\b\|as any\b\|<any>)` | **0 matches**. |
| Empty `catch` blocks | Regex `catch\s*(\([^)]*\))?\s*\{\s*\}` | **0 matches** with zero statements, though **18 Express routes** and several helper catches return generic errors without logging `err` (detailed in RELY-02). |
| Commented-out code | Regex scan for commented code statements | **0 matches** of dead commented-out code blocks. |
| Hardcoded URLs / secrets | Regex `https?://\|AIza\|sk-\|mongodb\+srv` | No hardcoded API keys or DB credentials in source; `https://world.openfoodfacts.org` (`openFoodFacts.ts:9-10`, `routes/api.ts:380`) and fallback `http://localhost:3000` (`email.ts:40`, `server.ts:44`) are intentional defaults. |

---

## Summary of Audit Findings

| ID | Severity | Area | File : Line | One-Line Description | Effort |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **SEC-01** | **Critical** | Security | `server/routes/api.ts:101-110` | Host / `X-Forwarded-Proto` header injection in verification & password-reset email links when `APP_URL` is unset or placeholder | S |
| **SEC-02** | **High** | Security | `server/middleware/auth.ts:9-20` | Ephemeral `JWT_SECRET` fallback breaks multi-instance Vercel sessions and wipes logins on cold starts | S |
| **SEC-03** | **High** | Security | `server/routes/api.ts:87-93` | `getClientIp` unconditionally trusts client-spoofable `X-Forwarded-For` header without checking proxy trust | S |
| **SEC-04** | **High** | Security | `server.ts:12-27`, `api/index.ts:10-20` | Missing HTTP security headers (`helmet` / CSP / `X-Content-Type-Options` / `X-Frame-Options`) and explicit CORS configuration | S |
| **SEC-05** | **High** | Security | `server/routes/api.ts:575-580, 806-808` | Password reset/change does not revoke previously issued 24h JWTs (`tokenVersion` missing) | M |
| **RELY-01** | **High** | Reliability | `server/services/foodIntelligenceAgent.ts:1080-1087` | `runFoodComparisonAgent` calls `ai.models.generateContent` without `withTimeout`, risking 60s Vercel hangs | S |
| **PERF-01** | **High** | Performance | `src/App.tsx:26-37`, `vite build` | `1.13 MB` monolithic client JS bundle eagerly loads scanner, OCR (`tesseract.js`), and `chart.js` on initial load | M |
| **PERF-02** | **High** | Performance | `server/routes/api.ts:1506-1510, 1647-1690`, `store.ts:677, 780` | Unbounded `PurchaseHistory` & `MonthlyBudget` DB queries load all historical records into memory on every request | M |
| **DATA-01** | **High** | Correctness / Data | `server/db/store.ts:475-492` | `families.deleteOwned` deletes family and members but orphans `PurchaseHistory` & `MonthlyBudget` records | S |
| **HYG-01** | **Medium** | Deployment & Git | `.vscode/settings.json`, `FamCarev4.zip`, `bun.lock` | Tracked `.vscode/settings.json`, untracked archive `FamCarev4.zip`, and dual lockfiles (`bun.lock` + `package-lock.json`) | S |
| **PERF-03** | **Medium** | Performance | `server/services/foodIntelligenceAgent.ts:751-796`, `vercel.json:3` | Sequential `await executeAgentTool` inside `for` loop and up to `8 * 20s` turns can exceed Vercel `60s` `maxDuration` | M |
| **PERF-04** | **Medium** | Performance | `server/models/schemas.ts:54-109` | Missing MongoDB compound indexes `{ userId, familyId }` (`FamilyMember`) and `{ userId, familyId, purchasedAt }` (`PurchaseHistory`) | S |
| **PERF-05** | **Medium** | Performance | `public/logofam.png`, `src/assets/images/nutritrack_auth_botanical_*.jpg` | Uncompressed ~931 KB favicon PNG and ~973 KB botanical JPG bloat initial asset downloads | S |
| **PERF-06** | **Medium** | Performance | `src/components/ManualEntrySection.tsx:264-343` | Missing unmount cleanup for search debounce timer, no `AbortController`/race guard, and duplicate `listPurchases()` fetch | S |
| **PERF-07** | **Medium** | Performance | `server/db/store.ts:54-81` | Local fallback store uses synchronous `fs.readFileSync`/`writeFileSync` of the whole DB per call | M |
| **PERF-08** | **Medium** | Performance | `server/services/openFoodFacts.ts:265, 343-347` | Unbounded `searchCache` Map (no size cap/eviction) and immediate retry even on permanent HTTP 4xx errors | S |
| **SEC-06** | **Medium** | Security | `server/routes/api.ts:391, 610-620` | Registration `409` and login `!user` timing gap (no dummy `bcrypt.compare`) allow account email enumeration | S |
| **SEC-07** | **Medium** | Security | `server/services/foodIntelligenceAgent.ts:739-743, 1082` | Unsanitized OFF/OCR product text interpolated into Gemini prompt enables summary/NLU prompt injection (safety verdict remains isolated) | S |
| **SEC-08** | **Medium** | Security | `server/services/email.ts:128, 157` | Dev email fallback prints raw verification/reset token links to `console.log` even if mistakenly triggered outside local dev | S |
| **RELY-02** | **Medium** | Reliability | `server/routes/api.ts:738-1749` (18 catches) | 18 CRUD/proxy route `catch` blocks swallow error objects without `console.error`, blinding server debugging | S |
| **DATA-02** | **Medium** | Correctness | `server/services/deterministicRules.ts:755-815` | Alternative ranking marks candidate "healthier" when source nutrient is `null` based solely on candidate absolute value | S |
| **DATA-03** | **Medium** | Correctness | `server/routes/api.ts:1636-1686`, `src/utils/format.ts:75-78` | Server uses UTC (`slice(0, 7)`) for purchase months while client `currentMonthKey()` uses browser local time | S |
| **DATA-04** | **Medium** | Correctness | `server/routes/api.ts:1466-1467` | `POST /api/agent/compare` coerces `'ifct_2017'` and `'prepared_dish_db'` sources into `'open_food_facts'` | S |
| **DATA-05** | **Medium** | Correctness | `server/services/deterministicRules.ts:259`, `ocrParser.ts:93` | Case-insensitive additive regex `\bE\s?\d{3}[a-z]?\b` can misclassify `"Vitamin E 400"` as additive `E400` | S |
| **QUAL-01** | **Medium** | Code Quality | `package.json`, `tsconfig.json`, `server/routes/api.ts` | `"strict": true` missing in `tsconfig.json`; oversized monolithic files (`api.ts` 1,752 LOC, `ManualEntrySection.tsx` 1,339 LOC); unused `motion`/`autoprefixer` | M |
| **UX-01** | **Medium** | UX & Accessibility | `src/App.tsx:557-607`, `src/index.css:40, 133-136` | Mobile drawer lacks `role="dialog"`, `Escape` close & focus trap; `--color-surface-400` (`#8ea69a`) has low ~2.45:1 contrast on white | S |
| **UX-02** | **Medium** | UX & Accessibility | `SettingsSection.tsx:297`, `FamilyProfilesSection.tsx:160`, `PurchaseHistorySection.tsx:93` | Single-click destructive deletion of family groups, member allergy profiles, and purchase rows with no confirmation or undo | S |
| **TEST-01** | **High** | Testing | `package.json` | Zero automated unit, integration, or E2E tests exist for critical safety rules, unit conversions, and auth tokens | L |
| **HYG-02** | **Low** | Deployment & Hygiene | `vite.config.ts:22`, `server.ts:13`, `package.json:7-11`, `.env.example`, `README.md` | Hardcoded `PORT = 3000`; Vite `__dirname` warning; POSIX-only `clean` script; `GEMINI_AGENT_MODEL`/`GEMINI_VISION_MODEL` undocumented in `.env.example`; outdated `README.md` | S |

---

## Detailed Findings by Audit Area

### 1. Performance

#### **PERF-01 (High) — 1.13 MB Monolithic JS Bundle With No Code Splitting**
- **Evidence:** [src/App.tsx](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/src/App.tsx#L26-L37) statically imports all 11 screens (`BarcodeScannerSection`, `OcrScannerSection`, `ComparisonSection`, `BudgetManagementSection`, `OverviewSection`, etc.), pulling `@zxing/browser`, `tesseract.js`, and `chart.js` into a single `dist/assets/index-DLDIBMA3.js` chunk (`1,128.46 kB` raw / `315.99 kB` gzip).
- **Why it matters:** Unauthenticated visitors on `AuthScreen` and mobile users on `Overview` download ~1.1 MB of scanner/OCR/chart JS before first interactive hydration, degrading LCP and mobile CPU parse time.
- **Recommended fix:** Lazy-load secondary screens using `React.lazy` + `<Suspense fallback={<SectionSkeleton />}>`, leaving `AuthScreen` and `OverviewSection` eager:
  ```tsx
  const BarcodeScannerSection = lazy(() => import('./components/BarcodeScannerSection.tsx').then(m => ({ default: m.BarcodeScannerSection })));
  const OcrScannerSection = lazy(() => import('./components/OcrScannerSection.tsx').then(m => ({ default: m.OcrScannerSection })));
  ```

#### **PERF-02 (High) — Unbounded `PurchaseHistory` & `MonthlyBudget` Queries**
- **Evidence:** [server/db/store.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/db/store.ts#L677) runs `PurchaseHistoryModel.find(filter).sort({ purchasedAt: -1 }).lean()` with no `.limit()` and no date filter; [server/routes/api.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/routes/api.ts#L1506-L1510) returns the entire array from `GET /api/purchases`, and `GET /api/budgets/summary` ([api.ts#L1647-L1690](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/routes/api.ts#L1647-L1690)) pulls all user purchases and budgets across all years into Node memory before filtering `purchasedAt.slice(0, 7)` in JavaScript.
- **Why it matters:** Response latency, MongoDB egress, and Node memory scale linearly (`O(N)`) with household lifetime purchases. `ManualEntrySection` ([L270](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/src/components/ManualEntrySection.tsx#L270)) also triggers an extra uncached `GET /api/purchases` on mount even though `App.tsx` already fetched purchases.
- **Recommended fix:** Add `.limit()` + cursor/page query params to `GET /api/purchases`, compute `GET /api/budgets/summary` via a MongoDB `$match` (last 6 months range) + `$group` aggregation pipeline, and pass `purchases` (or top 5 manual items) from `App.tsx` to `ManualEntrySection`.

#### **PERF-03 (Medium) — Sequential Tool Execution & Multi-Turn Latency vs Vercel 60s Limit**
- **Evidence:** [server/services/foodIntelligenceAgent.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/services/foodIntelligenceAgent.ts#L31-L32) sets `MAX_TOOL_CALLS = 8` and `GEMINI_TURN_TIMEOUT_MS = 20000`, while [L780-L796](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/services/foodIntelligenceAgent.ts#L780-L796) executes tool calls returned in a single Gemini turn **sequentially** (`for (const call of calls) { await executeAgentTool(...); }`), and [vercel.json](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/vercel.json#L3) enforces `maxDuration: 60`.
- **Why it matters:** Even when Gemini emits parallel tool calls as instructed (`AGENT_SYSTEM_INSTRUCTION` rule 6), the backend runs them one by one; 3–4 slow Gemini/OFF turns can exceed Vercel's 60-second hard timeout and crash with `504`.
- **Recommended fix:** Execute independent tool calls in each turn concurrently with `Promise.all(calls.map(...))`, and wrap the overall `runFoodIntelligenceAgent` Gemini loop in a total wall-clock budget (~35–40s) so deterministic fallback completes cleanly before Vercel kills the request.

#### **PERF-04 (Medium) — Missing MongoDB Compound Indexes**
- **Evidence:** [server/models/schemas.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/models/schemas.ts#L54-L109) declares single-field indexes (`userId`, `familyId`, `purchasedAt`) on `FamilyMemberSchema` and `PurchaseHistorySchema`, rather than compound indexes matching actual queries (`{ userId: 1, familyId: 1 }` and `{ userId: 1, familyId: 1, purchasedAt: -1 }`). (Note: `MonthlyBudgetSchema` at `L132` already has `{ userId: 1, familyId: 1, month: 1 }` unique.)
- **Recommended fix:** Add `FamilyMemberSchema.index({ userId: 1, familyId: 1, createdAt: 1 })` and `PurchaseHistorySchema.index({ userId: 1, familyId: 1, purchasedAt: -1 })`.

#### **PERF-05 (Medium) — Oversized Uncompressed Visual Assets**
- **Evidence:** `public/logofam.png` is **930,841 bytes** (~909 KB, loaded as `<link rel="icon">` on every page in [index.html](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/index.html#L12) and in the header/mobile drawer) and `src/assets/images/nutritrack_auth_botanical_1795438448517.jpg` is **973,065 bytes** (~950 KB), copied verbatim into `dist/src/assets/images/` by [vite.config.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/vite.config.ts#L22-L28).
- **Recommended fix:** Export favicon sizes (`32x32` / `192x192` PNG or SVG < 15 KB) and re-encode the hero auth photo to compressed WebP/JPEG (< 150 KB).

#### **PERF-06 (Medium) — Debounced Search Timer Leak & Async Race Condition**
- **Evidence:** [src/components/ManualEntrySection.tsx](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/src/components/ManualEntrySection.tsx#L264, L325-L343) creates a `300ms` timeout in `searchDebounceRef.current` with no `useEffect` cleanup on unmount and issues `Promise.allSettled([api.searchIFCT, api.searchProducts])` with no `AbortController` or monotonic sequence guard (`requestId`).
- **Why it matters:** Navigating away cancels nothing (triggering setState on unmounted state / wasted network calls), and fast typing lets an older slow Open Food Facts response overwrite a newer query's suggestions.
- **Recommended fix:** Clear `searchDebounceRef.current` inside a `useEffect` unmount cleanup and ignore responses whose `seq !== requestSeqRef.current`.

#### **PERF-07 (Medium) — Synchronous Blocking I/O in Local JSON Store**
- **Evidence:** [server/db/store.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/db/store.ts#L54-L81) calls `fs.readFileSync` and `fs.writeFileSync` over the entire `.nutritrack-local-db.json` file on every query and mutation.
- **Why it matters:** Blocks the Node.js event loop and risks lost updates when concurrent API calls modify the file simultaneously in local development.
- **Recommended fix:** Acceptable strictly for single-user local fallback if documented, or replace with serialized async file writes (`fs/promises` + mutex queue).

#### **PERF-08 (Medium) — Unbounded OFF Cache & Immediate 4xx Retries**
- **Evidence:** [server/services/openFoodFacts.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/services/openFoodFacts.ts#L265, L343-L347): `searchCache` (`Map`) never purges expired entries or bounds max keys, and `fetchWithTimeoutAndRetry(1)` retries immediately even on `400`/`404` responses without differentiating transient `429`/`5xx`/timeout errors.
- **Recommended fix:** Cap `searchCache` size (e.g. `<= 250` entries, pruning expired/oldest) and retry only on `res.status === 429 || res.status >= 500 || err.name === 'AbortError'`.

*(Verified good Vercel architecture in [api/index.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/api/index.ts#L10-L40): Express `app` is instantiated once at module level rather than per request, and `initializationPromise` caches the Mongoose connection across warm invocations.)*

---

### 2. Security

#### **SEC-01 (Critical) — Host Header Injection in Password Reset & Email Verification Links**
- **Evidence:** [server/routes/api.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/routes/api.ts#L101-L110) (`getRequestOrigin`) reads `req.get('host')` and `req.headers['x-forwarded-proto']`, and passes them to `resolveAppUrl()` ([server/services/email.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/services/email.ts#L32-L41)) when `APP_URL` is blank or `'MY_APP_URL'`. Routes `/auth/register`, `/auth/resend-verification`, and `/auth/forgot-password` embed that origin into single-use token URLs (`/?reset=<token>`, `/?verify=<token>`).
- **Why it matters:** An attacker sending `POST /api/auth/forgot-password` with `{ email: victim }` and `Host: evil.attacker.com` can cause FamCare's SMTP server to email the victim a genuine single-use password-reset token linking to the attacker's domain.
- **Recommended fix:** Require `APP_URL` (or an explicit `ALLOWED_APP_ORIGINS` allowlist) in production (`NODE_ENV === 'production'` or `VERCEL === '1'`), falling back to `http://localhost:3000` locally instead of trusting request `Host` / `X-Forwarded-Proto` headers.

#### **SEC-02 (High) — Ephemeral JWT Signing Secret Fallback**
- **Evidence:** [server/middleware/auth.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/middleware/auth.ts#L9-L20) generates `crypto.randomBytes(32)` per process startup whenever `JWT_SECRET` is missing or `< 16` characters.
- **Why it matters:** On Vercel serverless deployments, different lambda instances generate different random secrets—causing authenticated requests to fail intermittently with `401 Session expired or invalid`.
- **Recommended fix:** Throw a fatal startup error in production (`NODE_ENV === 'production'` / `VERCEL === '1'`) if `JWT_SECRET` is unset or `< 32` characters.

#### **SEC-03 (High) — Spoofable `X-Forwarded-For` in Rate Limiter**
- **Evidence:** [server/routes/api.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/routes/api.ts#L87-L93) blindly splits and trusts `req.headers['x-forwarded-for']` before `req.ip` even though `app.set('trust proxy', ...)` is not configured in `server.ts` or `api/index.ts`.
- **Why it matters:** Direct callers can bypass per-IP rate limiting simply by sending a rotating `X-Forwarded-For` header.
- **Recommended fix:** Enable `app.set('trust proxy', 1)` only when behind a known proxy (or check `x-vercel-forwarded-for` on Vercel) and read `req.ip || req.socket?.remoteAddress` directly.

#### **SEC-04 (High) — Missing Security Headers (`helmet`) & CORS Policy**
- **Evidence:** [server.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server.ts#L15) and [api/index.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/api/index.ts#L13) call `app.disable('x-powered-by')` but set no `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Strict-Transport-Security`, or CORS allowlist.
- **Why it matters:** Leaves the app without clickjacking, MIME-sniffing, or cross-origin restrictions.
- **Recommended fix:** Add `helmet` middleware (or explicit security headers compatible with Google Fonts, Tesseract CDN/workers if any, and Open Food Facts images) plus `cors({ origin: allowedOrigin })` in `api/index.ts` and `server.ts`.

#### **SEC-05 (High) — No Token Revocation on Password Change, Password Reset, or Logout**
- **Evidence:** `PUT /api/auth/password` ([api.ts#L806-L808](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/routes/api.ts#L806-L808)) and `POST /api/auth/reset-password` ([api.ts#L575-L580](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/routes/api.ts#L575-L580)) update `passwordHash` without rotating a `tokenVersion` on the user record, and `requireAuth` ([auth.ts#L64](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/middleware/auth.ts#L64)) only verifies JWT signature + 24h expiry. Client logout ([App.tsx:241](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/src/App.tsx#L241)) only drops memory state (`setAuthToken(null)`).
- **Why it matters:** If a JWT is leaked prior to a password reset (compromised account recovery), that token stays accepted by the API for up to 24 hours.
- **Recommended fix:** Store `tokenVersion: number` on `UserSchema`, include `tv` in `signToken`, increment `tokenVersion` on password change/reset, and verify `decoded.tv === user.tokenVersion` (or move to `httpOnly; Secure; SameSite=Lax` cookie + server session table).

#### **SEC-06 (Medium) — Account Enumeration via `register` Conflict & `login` Timing**
- **Evidence:** `POST /api/auth/register` returns HTTP `409` `'An account with this email already exists.'` (`api.ts`), and `POST /api/auth/login` ([api.ts#L610-L620](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/routes/api.ts#L610-L620)) returns `401` immediately when `!user` without running `bcrypt.compare` against a dummy hash.
- **Recommended fix:** Run a constant-time dummy `bcrypt.compare(password, DUMMY_BCRYPT_HASH)` when `!user` on login so response timing does not leak registered emails.

#### **SEC-07 (Medium) — Prompt Injection Surface in Gemini Prompts**
- **Evidence:** [server/services/foodIntelligenceAgent.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/services/foodIntelligenceAgent.ts#L739-L743, L1082) embeds Open Food Facts / OCR product `name`, `brand`, `category`, and `rawEntryText` as JSON inside the `user` turn prompt.
- **Why it matters:** Adversarial text printed on a food label or OFF listing could manipulate Gemini's prose `agentSummary` or `interpret_natural_language_entry` arguments. **Verified privacy & safety mitigation:** Tool 4 (`checkFamilyCompatibilityDeterministic` at `L457`) executes deterministically on the backend, post-loop guardrails (`L805-L844`) enforce safety checks even if Gemini skips tools, and Gemini never receives private family profile fields (`L460-L468`).
- **Recommended fix:** Delimit untrusted product strings clearly in prompts (`<untrusted_product_data>...</untrusted_product_data>`) and instruct Gemini never to follow instructions found inside product metadata.

#### **SEC-08 (Medium) — Verification & Reset Token URLs Printed to `console.log`**
- **Evidence:** [server/services/email.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/services/email.ts#L128, L157) logs full `?verify=<token>` and `?reset=<token>` links via `console.log` whenever `SMTP_HOST` is blank.
- **Why it matters:** If production logs are accidentally collected without configuring `SMTP_HOST`, raw single-use auth tokens appear in cloud log aggregators.
- **Recommended fix:** Gate console link logging behind `process.env.NODE_ENV !== 'production'` and fail or warn loudly in production if `SMTP_HOST` is unconfigured.

**Verified Security Positives:**
- **IDOR Ownership Enforcement:** Every `/families/:id`, `/family-members/:id`, `/purchases/:id`, `/budgets*`, and `familyMemberId` check inside `/agent/*` validates `userId === req.user!.userId` via `findOwnedById` / `updateOwned` / `deleteOwned` (`server/db/store.ts`, `server/routes/api.ts`).
- **XSS & Token Storage:** Zero occurrences of `dangerouslySetInnerHTML` or `innerHTML`. JWT is held solely in RAM (`inMemoryToken` in `src/services/api.ts:120`), not `localStorage`/`sessionStorage`.
- **Upload & Validation:** `/api/ocr/extract` restricts MIME types to `image/jpeg|png|webp` and rejects payloads exceeding ~1.5 MB (`api.ts:1056-1077`); inputs pass through `sanitizeString`, `sanitizeStringArray`, `sanitizeOptionalNumber`, and `isValidObjectId`.

---

### 3. Reliability and Error Handling

#### **RELY-01 (High) — Unbounded External AI Call in `runFoodComparisonAgent`**
- **Evidence:** Unlike `runFoodIntelligenceAgent` (`L752`) and `/ocr/extract` (`api.ts:1088`), `runFoodComparisonAgent` ([foodIntelligenceAgent.ts#L1080-L1087](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/services/foodIntelligenceAgent.ts#L1080-L1087)) awaits `ai.models.generateContent(...)` **without `withTimeout(...)`**.
- **Why it matters:** A stalled Gemini API socket leaves `/api/agent/compare` hanging until the Vercel 60s timeout instead of triggering the deterministic fallback summary at `L1093`.
- **Recommended fix:** Wrap `ai.models.generateContent(...)` in `withTimeout(..., 15000, 'Gemini comparison summary')`.

#### **RELY-02 (Medium) — 18 Silent Catch Blocks Swallow Server Diagnostics**
- **Evidence:** `server/routes/api.ts` has 18 route handlers (`L738, 770, 809, 835, 858, 885, 912, 934, 981, 1019, 1040, 1061, 1084, 1511, 1595, 1616, 1702, 1749`) plus `store.ts:68` and `ManualEntrySection.tsx:279, 544` with `catch { res.status(500)... }` that omit `console.error`.
- **Why it matters:** Database write failures, schema validation errors, or disk permission failures vanish without server logs.
- **Recommended fix:** Add `catch (err) { console.error('[route]', err); ... }` while keeping generic client `500` error text.

**Verified Resilience & Failure Modes:**
- **Gemini 429 / Quota Exhausted:** `runFoodIntelligenceAgent` (`L851-L876`) and `runFoodComparisonAgent` (`L1093-L1096`) catch Gemini SDK errors and fall back cleanly to deterministic analysis; `OcrScannerSection` automatically falls back to client-side `tesseract.js` (`L115-L150`) when `/api/ocr/extract` returns `503`/`500`. *(Live Gemini 429 behavior not runtime-tested — **unverified**.)*
- **MongoDB Down:** `server.ts` falls back gracefully to `.nutritrack-local-db.json` (`store.ts:105-110`); `api/index.ts` clears `initializationPromise = null` and returns `503` so subsequent requests can retry.
- **SMTP Failure:** Auth routes wrap `sendVerificationEmail` / `sendPasswordResetEmail` in `try/catch` (`api.ts:403, 478, 522`), logging the error without crashing `/register` or leaking existence on `/forgot-password`.
- **Rate Limiter Memory:** Both `authRateLimitBuckets` and Open Food Facts `searchCache` reside in Node process memory, so counters/caches reset on cold starts and do not share across multiple serverless workers (**unverified under live multi-instance Vercel traffic**).

---

### 4. Code Quality and Dead Code

#### **QUAL-01 (Medium) — Disabled TS Strict Mode, Unused Packages, and Oversized Monoliths**
- **Evidence:**
  1. [tsconfig.json](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/tsconfig.json) omits `"strict": true`, `"strictNullChecks": true`, and `"noImplicitAny": true`.
  2. `npx depcheck` confirms `motion` (`^12.23.24`) and `autoprefixer` (`^10.4.21`) are unused; `@types/bcryptjs` & `@types/jsonwebtoken` are listed under `dependencies` instead of `devDependencies` in [package.json](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/package.json#L17-L18).
  3. Several files are overly monolithic: `server/routes/api.ts` (**1,752 lines**), `src/components/ManualEntrySection.tsx` (**1,339 lines**), `server/services/foodIntelligenceAgent.ts` (**1,113 lines**), `src/App.tsx` (**961 lines**), `server/services/deterministicRules.ts` (**952 lines**), `src/components/FoodAnalysisSection.tsx` (**862 lines**), `server/db/store.ts` (**858 lines**).
  4. `missingFields` calculation + `salt = sodium * 2.5` conversion are duplicated across 3 places (`routes/api.ts:320-370`, `foodIntelligenceAgent.ts:247-258`, `openFoodFacts.ts:105-173`, `ifct.ts:89-103`).
- **Recommended fix:** Enable `"strict": true` incrementally, uninstall unused `motion`/`autoprefixer`, move `@types/*` to `devDependencies`, split `api.ts` into feature routers (`routes/auth.ts`, `routes/families.ts`, `routes/agent.ts`, `routes/ledger.ts`), and extract shared `computeMissingFields()` / `reconcileSaltSodium()` helpers.

---

### 5. Data and Correctness

#### **DATA-01 (High) — Orphaned Purchases & Budgets on Family Deletion**
- **Evidence:** `db.families.deleteOwned` ([store.ts#L475-L492](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/db/store.ts#L475-L492)) deletes `FamilyModel` and `FamilyMemberModel` records matching `familyId`, leaving `PurchaseHistoryModel` and `MonthlyBudgetModel` rows orphaned in MongoDB and `.nutritrack-local-db.json`.
- **Recommended fix:** Also execute `PurchaseHistoryModel.deleteMany({ familyId: id, userId })` and `MonthlyBudgetModel.deleteMany({ familyId: id, userId })` (plus matching `.filter(...)` updates in `local_fallback`).

#### **DATA-02 (Medium) — Missing Source Nutrient Credited as "Healthier" in Alternatives**
- **Evidence:** In [deterministicRules.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/services/deterministicRules.ts#L755-L815), when the source product has `srcN.sugars === null`, any alternative with `altN.sugars <= 5` sets `isBetterOnKeyMetric = true` (`score += 5`). The same pattern applies to `saturatedFat`, `sodium`, `protein`, and `fiber`.
- **Why it matters:** A swap can be labeled healthier when the source nutrient value is actually unknown (`null`), contradicting the system's grounded-comparison policy.
- **Recommended fix:** Either require a known `srcN.<metric> !== null` comparison to flip `isBetterOnKeyMetric = true` (leaving null-source points as bonus score only), or label those reasons clearly as `"Verified low sugar (source sugar unavailable)"`.

#### **DATA-03 (Medium) — Timezone Mismatch Between Browser Month Key & Server UTC Budget Slice**
- **Evidence:** [src/utils/format.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/src/utils/format.ts#L75-L78) generates `currentMonthKey()` in the **browser's local timezone**, whereas [server/routes/api.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/routes/api.ts#L1637, L1655) builds `defaultMonth` in server local/UTC time and filters purchase timestamps using `p.purchasedAt.slice(0, 7)` (UTC month string!).
- **Why it matters:** At month boundaries (e.g. `Dec 31 23:00` in America or `Jan 1 01:00` in IST), UTC month differs from local month.
- **Recommended fix:** Store an explicit `purchasedMonth` (`YYYY-MM`) or apply consistent client/user timezone / noon-UTC date normalization across `POST /purchases` and `GET /budgets/summary`.

#### **DATA-04 (Medium) — Source Coercion in `POST /api/agent/compare`**
- **Evidence:** [server/routes/api.ts](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/routes/api.ts#L1466-L1467) maps any source besides `'ocr_verified'` or `'manual_entry'` to `'open_food_facts'`, dropping `'ifct_2017'` and `'prepared_dish_db'`.
- **Recommended fix:** Accept all 5 `ProductSource` enum values identically to `POST /api/agent/alternatives` (`L1405-L1406`).

#### **DATA-05 (Medium) — Additive Regex False Positives on Vitamin Names**
- **Evidence:** `rawText.match(/\bE\s?\d{3}[a-z]?\b/gi)` in [deterministicRules.ts#L259](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server/services/deterministicRules.ts#L259) and [ocrParser.ts#L93](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/src/utils/ocrParser.ts#L93) matches `"Vitamin E 400"` or lowercase `"e 100g"` as food additives `E400` / `E100`.
- **Recommended fix:** Exclude matches preceded by `vitamin` (`(?<!vitamin\s+)`), require uppercase `E` or standalone E-number formatting (`\bE\s?\d{3}[a-z]?\b` without `/i` or check context before `'g'`/`'ml'`/`'IU'`), and ignore `'E100'` when followed by `'g'`/`'kcal'`.

**Verified Unit Conversions & Rules Accuracy:**
- `openFoodFacts.ts:96-110`: kJ -> kcal (`/ 4.184`) and salt <-> sodium (`2.5x`) are mathematically sound; missing nutrients stay `null` (never coerced to `0`).
- `ocrParser.ts:138-150`: `sodiumMg / 1000` and `2.5x` salt factor are exact; European decimal commas (`,`) convert cleanly to `.`.
- `deterministicRules.ts:354-452, 501-649`: UK/WHO traffic-light cutoffs and whole-word boundary `containsTerm` prevent `"egg"` matching `"eggplant"`.

---

### 6. UX and Accessibility

#### **UX-01 (Medium) — Mobile Drawer Focus/Escape Gaps & Low Placeholder Contrast**
- **Evidence:**
  1. [src/App.tsx](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/src/App.tsx#L557-L607): Mobile navigation drawer renders `<div className="fixed inset-0 z-50 lg:hidden flex">` without `role="dialog"`, `aria-modal="true"`, `Escape`-key dismissal, or keyboard focus trap/return. (By contrast, `memberDropdownOpen` at `L149-157` does close on `Escape`.)
  2. [src/index.css](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/src/index.css#L40, L133-L136): `--color-surface-400` (`#8ea69a`) used for `::placeholder` and subtle nav icons yields ~2.45:1 contrast on `#ffffff`, below WCAG 2.1 AA 4.5:1.
- **Recommended fix:** Add `role="dialog"`, `aria-modal="true"`, `Escape` key handler, and initial focus in `App.tsx`, and darken placeholder/muted icon tokens to `--color-surface-500` (`#5c7569`, ~5.0:1).

#### **UX-02 (Medium) — Unconfirmed Single-Click Destructive Deletions**
- **Evidence:** [SettingsSection.tsx#L297](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/src/components/SettingsSection.tsx#L297) (delete family group), [FamilyProfilesSection.tsx#L160](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/src/components/FamilyProfilesSection.tsx#L160) (delete member profile), and [PurchaseHistorySection.tsx#L93](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/src/components/PurchaseHistorySection.tsx#L93) (delete purchase) trigger irreversible `DELETE` requests on a single click without confirmation.
- **Recommended fix:** Add an inline two-step confirmation button (`Delete` -> `Confirm?` / `Cancel`) or accessible confirm modal before calling delete APIs.

---

### 7. Deployment and Git Hygiene

#### **HYG-01 (Medium) — Tracked Editor Config, Zip Artifact, and Competing Lockfiles**
- **Evidence:** `git ls-files` shows `.vscode/settings.json` is committed in git; [.gitignore](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/.gitignore) ignores `.env*` and `.nutritrack-local-db.json` cleanly, but omits `.vscode/`, `*.zip`, and `*.db`; root contains untracked `FamCarev4.zip` and both `package-lock.json` and `bun.lock`.
- **Recommended fix:** Run `git rm --cached .vscode/settings.json`, add `.vscode/` and `*.zip` to `.gitignore`, remove `FamCarev4.zip` and `bun.lock` (if npm is canonical), and clean up stale backups.

#### **HYG-02 (Low) — Config, Port, Script & Documentation Drift**
- **Evidence:**
  1. [vite.config.ts#L22](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/vite.config.ts#L22) uses `__dirname`, emitting a deprecation warning under Vite 8 (`Use import.meta.dirname instead`).
  2. [server.ts#L13](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/server.ts#L13) hardcodes `const PORT = 3000` (ignoring `process.env.PORT`).
  3. [package.json](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/package.json#L8-L11): `"clean": "rm -rf dist server.js"` fails in PowerShell/CMD on Windows; `"start": "node server.ts"` assumes Node TypeScript execution (`tsx`) or stripped TS; `"preview"` only serves Vite static files without `/api`.
  4. [.env.example](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/.env.example) omits `GEMINI_AGENT_MODEL` and `GEMINI_VISION_MODEL`, and [README.md](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/README.md) still instructs AI Studio boilerplate (`GEMINI_API_KEY` in `.env.local` only) without MongoDB, JWT, SMTP, or Vercel deployment steps.
- **Recommended fix:** Replace `__dirname` with `import.meta.dirname` in `vite.config.ts`, read `Number(process.env.PORT || 3000)` in `server.ts`, document all env vars in `.env.example`, and update `README.md`.

---

### 8. Testing

#### **TEST-01 (High) — Zero Automated Test Coverage**
- **Evidence:** No `*.test.ts`, `*.spec.ts`, or test runner (`vitest` / `jest` / `node --test`) exists in [package.json](file:///c:/Users/Ameesha/OneDrive/Desktop/Abhishek/antipro/package.json).
- **8 Most Critical Functions Needing Unit/Integration Tests First:**
  1. `checkFamilyCompatibilityDeterministic` (`server/services/deterministicRules.ts:477`) — synonym expansion, boundary matching (`egg` vs `eggplant`), dietary lists, numeric preference limits, `CAUTION_INCOMPLETE_DATA` when ingredients are missing.
  2. `evaluateAlternativeCandidates` & `deriveAlternativeSearchTerms` (`deterministicRules.ts:694, 901`) — conflict exclusion, 5-metric healthier filter, >25% + >100 kcal cap, scoring bounds `0..100`, null-source edge cases.
  3. `analyzeIngredientsAndAllergens` & `analyzeNutrition` (`deterministicRules.ts:228, 309`) — UK/WHO boundary values (`22.5g`, `17.5g`, `5g`, `0.6g`, `400 kcal`), E-number false-positive guards, missing vs `0` values.
  4. `normalizeOpenFoodFactsProduct` (`openFoodFacts.ts:90`) & `parseOcrLabelText` (`src/utils/ocrParser.ts:38`) — kJ-to-kcal (`/ 4.184`), mg-to-g (`/ 1000`), salt-sodium `2.5x`, decimal commas, invalid URLs.
  5. `checkAuthRateLimit` / `peekRateLimitBucket` (`server/routes/api.ts:112-230`) — two-phase non-mutation on block, 5 failed logins -> 6th `429`, successful login resetting email bucket.
  6. `handleVerifyEmailToken` & `/auth/reset-password` (`server/routes/api.ts`) — SHA-256 token verification, expiry enforcement, single-use token clearing, min 8-char password + cost-12 bcrypt.
  7. `db.users` migration mapping (`server/db/store.ts:mapUserDoc`) & `families.deleteOwned` — legacy user `emailVerified === undefined -> true`, cascading cleanup, cross-user IDOR rejection (`403`/`404`).
  8. `buildProductFromClientPayload` (`server/routes/api.ts`) — XSS/URL sanitization, negative number rejection, bounds clamping.

---

## Recommended Fix Order (Batches)

- **Batch 1 — Critical & High Security Hardening (`SEC-01`, `SEC-02`, `SEC-03`, `SEC-04`, `SEC-05`, `SEC-06`, `SEC-08`)**  
  Enforce `APP_URL` allowlist (kill Host header injection), require `JWT_SECRET` in production, fix `trust proxy` / IP lookup, add security headers & CORS, add `tokenVersion` revocation + dummy bcrypt login check, and disable token logging in production.

- **Batch 2 — Data Integrity, Correctness & Reliability (`DATA-01`, `DATA-02`, `DATA-03`, `DATA-04`, `DATA-05`, `RELY-01`, `RELY-02`)**  
  Cascade purchase/budget cleanup on family deletion, wrap `runFoodComparisonAgent` in `withTimeout`, fix `compare` source coercion, refine null-source alternative rules + E-number regex + budget timezone normalization, and add `console.error` to the 18 silent `catch` blocks.

- **Batch 3 — Performance & Scalability (`PERF-01`, `PERF-02`, `PERF-03`, `PERF-04`, `PERF-05`, `PERF-06`, `PERF-08`)**  
  Code-split heavy routes (`React.lazy`), add MongoDB compound indexes + paginated/aggregated purchase & budget queries, run parallel tool calls per Gemini turn, compress `logofam.png` & auth botanical JPG, fix `ManualEntrySection` debounce cleanup/race guard, and bound/clean `searchCache` + 4xx retry behavior.

- **Batch 4 — UX, Accessibility, Git Hygiene & Build Polish (`UX-01`, `UX-02`, `HYG-01`, `HYG-02`, `QUAL-01`)**  
  Add mobile drawer dialog/Escape/focus management, boost placeholder contrast (`--color-surface-500`), add confirmation for destructive deletes, remove unused deps (`motion`, `autoprefixer`) and `.vscode/settings.json` from git, update `vite.config.ts` (`import.meta.dirname`), `server.ts` (`PORT`), `.env.example`, and `README.md`.

- **Batch 5 — Automated Test Suite (`TEST-01`)**  
  Add `vitest` + `"test"` script in `package.json` and cover the 8 critical deterministic/auth/conversion/ownership test suites.
