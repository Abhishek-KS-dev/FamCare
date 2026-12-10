# Software Requirements Specification (SRS)
## FamCare: An Agentic AI-Powered Food Intelligence and Family Health Recommendation System

**Document Standard:** IEEE Std 830-1998 Structure  
**Project Version:** 0.0.0 (`package.json`)  
**Prepared From:** Verified Repository Source Code (`server/`, `src/`, `api/`, `server.ts`, `package.json`, `vercel.json`)  
**Date:** December 8, 2026

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [Overall Description](#2-overall-description)
3. [Specific Requirements](#3-specific-requirements)
4. [Hardware and Software Requirements](#4-hardware-and-software-requirements)
5. [Appendices](#5-appendices)

---

## 1. Introduction

### 1.1 Purpose
This Software Requirements Specification (SRS) defines the functional, non-functional, and external interface requirements for **FamCare**, a full-stack web application designed to help households evaluate packaged and unpackaged food products against individual family members' dietary needs, discover healthier product alternatives, compare nutrition facts side by side, and manage monthly grocery spending. This document is written for academic evaluation, developer onboarding, and verification against the actual implementation. Every requirement stated herein maps directly to implemented code unless explicitly marked **Planned**.

### 1.2 Scope
**FamCare** (`metadata.json`, `index.html`) integrates multi-modal food intake (live webcam/image barcode scanning, optical character recognition on nutrition labels, and manual food entry backed by Indian food composition tables) with a backend Food Intelligence Agent (`server/services/foodIntelligenceAgent.ts`), deterministic allergy and nutrition screening rules (`server/services/deterministicRules.ts`), household purchase tracking, and monthly budget analytics.

Key capabilities within scope:
- Email-verified user registration, password reset workflows, and JWT-authenticated session access (`server/routes/api.ts`, `src/components/AuthScreen.tsx`).
- Multi-household family group and member dietary profile management (`FamilyProfilesSection.tsx`).
- Live barcode lookup via Open Food Facts (`BarcodeScannerSection.tsx`, `server/services/openFoodFacts.ts`).
- Two-stage label OCR using Google Gemini Vision with automatic client-side Tesseract.js fallback (`OcrScannerSection.tsx`, `src/utils/ocrParser.ts`).
- Guided and natural-language manual food entry supported by fuzzy matching across IFCT 2017 and Indian dishes datasets (`ManualEntrySection.tsx`, `server/services/ifct.ts`).
- Privacy-preserving compatibility checks, healthier alternative discovery, multi-product comparison, purchase ledger management, and 6-month budget tracking.

Out of scope (marked **Planned** where applicable in Section 5.3): medical diagnosis or prescription nutrition therapy, automated unit/integration test suites, persistent browser token storage across page reloads, and third-party supermarket receipt sync.

### 1.3 Definitions, Acronyms, and Abbreviations

| Term / Acronym | Definition in FamCare |
| :--- | :--- |
| **SRS** | Software Requirements Specification |
| **SPA** | Single-Page Application (React 19 + Vite client rendered in `src/App.tsx`) |
| **JWT** | JSON Web Token signed with HS256 for 24-hour API authentication (`server/middleware/auth.ts`) |
| **OFF** | Open Food Facts (`https://world.openfoodfacts.org`), public food product REST API |
| **IFCT 2017** | Indian Food Composition Tables 2017 (`server/data/ifct2017.json`, 50 raw food items) |
| **OCR** | Optical Character Recognition (`@google/genai` Vision or `tesseract.js` fallback) |
| **Privacy Barrier** | Architectural constraint (`foodIntelligenceAgent.ts`) keeping raw family health profile text exclusively on the backend and sharing only anonymized conflict flags/counts with Gemini |
| **Deterministic Fallback** | Server workflow (`runDeterministicWorkflow`) that evaluates ingredients, nutrition thresholds, and compatibility without an LLM when `GEMINI_API_KEY` is absent, times out, or fails |
| **Nutri-Score** | Grade A–E nutritional quality rating normalized from Open Food Facts |
| **Planned** | Feature or capability not currently implemented in this codebase |

### 1.4 References
1. IEEE Std 830-1998, *IEEE Recommended Practice for Software Requirements Specifications*.
2. FamCare Repository Files: `package.json`, `server.ts`, `api/index.ts`, `vercel.json`, `server/routes/api.ts`, `server/models/schemas.ts`, `server/db/store.ts`, `server/middleware/auth.ts`, `server/services/*.ts`, `src/App.tsx`, `src/services/api.ts`, `src/components/*.tsx`, and `src/utils/*.ts`.
3. Open Food Facts REST API v2 & Search API Documentation (`https://world.openfoodfacts.org`).
4. Google Gemini API SDK (`@google/genai`) Function Calling and Multimodal Documentation.
5. UK/WHO Traffic-Light Nutritional Reference Thresholds referenced in `server/services/deterministicRules.ts`.

### 1.5 Overview
Section 2 describes the system context, major functions, user classes, operating environment, and design constraints. Section 3 details all external interfaces, numbered functional requirements grouped by module, and non-functional requirements. Section 4 specifies hardware and software requirements for development and deployment. Section 5 provides appendices covering API endpoints, the database ER diagram, nutrient/compatibility rules, and Planned items.

---

## 2. Overall Description

### 2.1 Product Perspective
FamCare is a self-contained three-tier web application:
1. **Presentation Layer (`src/`):** A React 19 SPA compiled with Vite 8 and Tailwind CSS v4. It uses lazy-loaded section modules, `lucide-react` icons, `Chart.js` visualizations, `@zxing/browser` barcode decoding, and `tesseract.js` offline OCR.
2. **Application & Intelligence Layer (`server/`, `server.ts`, `api/index.ts`):** An Express 4 REST API mounted under `/api` (via local `server.ts` + Vite middleware or Vercel serverless handler `api/index.ts`). It orchestrates Gemini tool calls, Open Food Facts queries, IFCT fuzzy matching, Nodemailer emails, and deterministic health screening.
3. **Persistence Layer (`server/db/store.ts`, `server/models/schemas.ts`):** MongoDB Atlas/local via Mongoose 9 when `MONGODB_URI` is provided, with an automatic local JSON file store (`.nutritrack-local-db.json`) fallback for non-serverless local execution.

```mermaid
flowchart TD
    Browser["React 19 SPA Client (src/)"] -->|"HTTPS JSON + Bearer JWT"| ApiRouter["Express REST Router (/api/*)"]
    ApiRouter -->|"requireAuth + sanitizers"| AuthSvc["Auth, Rate Limiter & Nodemailer (api.ts, email.ts)"]
    ApiRouter -->|"analyze / compare"| Agent["Food Intelligence Agent (foodIntelligenceAgent.ts)"]
    Agent -->|"Local privacy barrier"| Rules["Deterministic Rules (deterministicRules.ts)"]
    Agent -->|"Tool calls / Vision OCR"| Gemini["Google Gemini API (@google/genai)"]
    Agent -->|"Barcode & Search"| OFF["Open Food Facts API"]
    Agent -->|"IFCT Fallback & Search"| IFCT["Fuse.js over ifct2017.json & indianDishes.json"]
    ApiRouter -->|"Unified CRUD API"| Store["Persistence Layer (store.ts)"]
    Store -->|"MONGODB_URI configured"| Mongo["MongoDB (Mongoose Schemas)"]
    Store -->|"Local dev fallback"| JsonDB[".nutritrack-local-db.json"]
```

### 2.2 Product Functions
At a high level, FamCare performs the following core functions:
1. **Account Security & Email Verification:** Registers households with email verification links, enforces failed-login rate limiting, supports password reset tokens, and invalidates JWTs across password changes via `tokenVersion`.
2. **Family Health Profiling:** Maintains multiple household groups per user and per-member allergies, dietary restrictions, foods to avoid, and nutritional preferences.
3. **Multi-Modal Food Identification:** Accepts packaged food barcodes (live camera, uploaded image, or manual entry), nutrition label photos (AI Vision + local OCR with mandatory user verification), and manual/IFCT unpackaged food entries.
4. **Autonomous & Deterministic Food Analysis:** Evaluates ingredients, standard allergens, E-number additives, per-100g traffic-light nutrient levels, and family member compatibility while explicitly flagging missing fields.
5. **Healthier Alternative Discovery & Side-by-Side Comparison:** Searches Open Food Facts for candidate swaps, filters out member conflicts and non-healthier options, scores and ranks up to 6 candidates, and compares 2–4 selected items visually.
6. **Grocery Ledger & Budget Analytics:** Logs purchases linked to households/members and computes monthly utilization, category spending breakdowns, and 6-month expenditure trends.

### 2.3 User Classes and Characteristics

| User Class | Description | Access Level | Primary Workflows |
| :--- | :--- | :--- | :--- |
| **Unauthenticated Visitor** | First-time or signed-out user opening the web app | Public (`AuthScreen`) | Register account, verify email via `?verify=`, resend verification email, request password reset (`?reset=`), sign in |
| **Registered Household Manager** | Authenticated user (`requireAuth`) managing one or more households | Full workspace owner (`families`, `familyMembers`, `purchases`, `budgets`) | Create/edit family groups and health profiles, scan/enter foods, run agent reports, record purchases, set monthly budgets |
| **Screened Family Member (Data Entity)** | Profile modeled inside `FamilyMemberModel` (no separate login credentials) | Selected via header Screening selector | Used as target rule set during compatibility screening, alternative filtering, and comparison |

### 2.4 Operating Environment
- **Client Browsers:** Modern desktop and mobile web browsers supporting ES2022 JavaScript, HTML5 Canvas, WebAssembly (`tesseract.js`), and `MediaDevices.getUserMedia` (required for live camera scanning on HTTPS or `localhost`).
- **Node Runtime Server (`server.ts`):** Node.js with ESM module support (`"type": "module"`) running `tsx server.ts` in development on port `3000`, or serving built `dist/` static files when `NODE_ENV=production`.
- **Serverless Production (`api/index.ts`, `vercel.json`):** Vercel Serverless Function runtime (`maxDuration: 60` seconds) routing `/api/(.*)` to Express, requiring external MongoDB (`MONGODB_URI`), `JWT_SECRET`, and `APP_URL`.

### 2.5 Design and Implementation Constraints
1. **Light-Only Interface (`src/index.css`):** CSS explicitly enforces `color-scheme: light` with no dark theme or `dark:` utility rules.
2. **Strict No-Hallucination & Missing-Data Policy:** Missing nutrient fields remain `null` (`unavailable`) rather than defaulting to `0`; manual/OCR submissions require user input or explicit checkbox verification (`verifiedByUser`).
3. **Privacy Barrier Constraint:** Raw family member health attributes (`allergies`, `dietaryRestrictions`, `foodsToAvoid`, `nutritionalPreferences`) must never be sent to Google Gemini APIs (`foodIntelligenceAgent.ts:456-468`).
4. **In-Memory Client Token Constraint:** `src/services/api.ts:120` stores the JWT strictly in a JavaScript variable (`inMemoryToken`), never in `localStorage` or `sessionStorage`. Consequently, refreshing the browser page terminates the active UI session.
5. **Global Deadline & Serverless Constraints:** Agent loops enforce a 45-second global deadline (`AGENT_GLOBAL_DEADLINE_MS = 45000`), 4-turn cap (`MAX_GEMINI_TURNS = 4`), and 10-second per-turn timeout (`GEMINI_TURN_TIMEOUT_MS = 10000`) to fit within Vercel's 60-second `maxDuration`. Production serverless execution rejects local JSON storage and requires `MONGODB_URI`, `JWT_SECRET`, and `APP_URL`.

### 2.6 Assumptions and Dependencies
- Users possess internet connectivity for live Open Food Facts queries, Google Fonts loading (`index.html`), and optional Google Gemini Vision/Agent orchestration.
- Physical product labels remain the final source of truth for cross-contamination warnings ("may contain") not present in Open Food Facts metadata.
- Outbound email verification and password reset delivery assumes valid `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, and `APP_URL` environment variables in production; in local development without `SMTP_HOST`, the developer inspects the server terminal for `[FamCare][DEV EMAIL]` links.

---

## 3. Specific Requirements

### 3.1 External Interface Requirements

#### 3.1.1 User Interfaces
The application delivers a responsive, light-themed interface (`Plus Jakarta Sans` headings, `Inter` body text, `IBM Plex Mono` numeric tabular figures) rendered across two top-level shells:
- **Authentication Shell (`AuthScreen.tsx`):** Split-screen layout featuring a left editorial summary panel and a right card container supporting five sub-views: `Sign In`, `Create Account`, `Check your email` (with 30s resend cooldown), `Forgot Password`, and `Set a New Password` (`?reset=`), plus inline URL token verification banners (`?verify=`).
- **Workspace Shell (`App.tsx`):** Sticky translucent top header (`backdrop-blur-md`) showing active household/section breadcrumb and a Screening member dropdown with avatar initials; collapsible left desktop sidebar grouped into `Main`, `Identification`, `Intelligence`, and `Household & Budget`; mobile slide-out drawer + fixed bottom quick-tab bar; and code-split `Suspense` content area loading 11 feature views with `.skeleton` placeholders.
- **Safety Modals (`ConfirmDialog.tsx`):** Accessible confirmation dialog (`role="dialog"`, `aria-modal="true"`, `Escape`-key close) protecting destructive deletions in Family Profiles, Purchase History, and Settings.

#### 3.1.2 Hardware Interfaces
- **Camera Input (`BarcodeScannerSection.tsx`, `metadata.json`):** Requests browser camera permission (`requestFramePermissions: ["camera"]`) through `@zxing/browser` (`BrowserMultiFormatReader.decodeFromConstraints` with `facingMode: 'environment'`) to scan product barcodes in real time.
- **Image Capture / File Picker (`BarcodeScannerSection.tsx`, `OcrScannerSection.tsx`):** Accepts uploaded or mobile-camera-captured JPEG, PNG, or WebP images via `<input type="file">`, downscaling label images on an HTML5 `<canvas>` to maximum `1280px` side length and JPEG quality `0.8`.

#### 3.1.3 Software and Communication Interfaces

| External System / Library | Protocol / Interface | Direction & Purpose in FamCare | Source File(s) |
| :--- | :--- | :--- | :--- |
| **Open Food Facts API** | HTTPS REST JSON (`/api/v2/product/:barcode.json`, `/cgi/search.pl`) | Outbound GET with custom `FamCare-Academic-Project/1.0` `User-Agent`; fetches product metadata, converts `kJ` to `kcal` (`/ 4.184`), derives `salt <-> sodium` (`2.5x`); 12s barcode timeout, 5s search timeout with 1 retry and 10-min cache | `server/services/openFoodFacts.ts` |
| **Google Gemini API** | HTTPS SDK (`@google/genai`, default `gemini-4-hydrogen`) | Outbound requests for (a) strict JSON label OCR transcription in `/api/ocr/extract` (`25s` timeout) and (b) 5-tool Food Intelligence Agent & comparison summaries (`10s` per-turn, `45s` run limit) | `server/routes/api.ts`, `server/services/foodIntelligenceAgent.ts` |
| **MongoDB** | Mongoose 9 ODM (`MONGODB_URI`, 5s selection timeout) | Persistent storage for users, families, members, purchases, and budgets; mandatory on `api/index.ts`, optional with `.nutritrack-local-db.json` fallback locally | `server/models/schemas.ts`, `server/db/store.ts` |
| **SMTP Server** | SMTP (`nodemailer` 10, ports 587/465 TLS) | Sends HTML/plain-text account verification and password reset emails; prints links to `console.log` when `SMTP_HOST` is blank | `server/services/email.ts` |
| **Local Nutrition JSON + Fuse.js** | In-process JSON import + Fuse.js fuzzy index | Searches 50 IFCT 2017 raw ingredients and 1,014 Indian prepared dishes (`threshold: 0.45`, name weight `0.6`, aliases `0.4`) | `server/services/ifct.ts`, `server/data/*.json` |
| **Tesseract.js Worker** | Client WebAssembly OCR (`createWorker('eng')`) | Offline browser fallback when `/api/ocr/extract` fails or Gemini is unavailable | `src/components/OcrScannerSection.tsx`, `src/utils/ocrParser.ts` |

---

### 3.2 Functional Requirements

#### Module 1: Authentication, Email Verification & Password Reset (`AuthScreen.tsx`, `api.ts`, `auth.ts`, `email.ts`)
- **FR-AUTH-01 (Registration & Unverified Hold):** `POST /api/auth/register` shall validate full name (>= 2 chars), email syntax, and password (>= 8 chars), reject duplicate emails with HTTP `409`, hash the password with `bcryptjs` cost `12`, create an unverified user (`emailVerified: false`, `tokenVersion: 0`) and a default family group, generate a 32-byte hex token stored as a SHA-256 hash (`verificationTokenHash`) with 24-hour expiry, email `<APP_URL>/?verify=<token>`, and return HTTP `201` without issuing a JWT.
- **FR-AUTH-02 (Email Verification):** `GET` and `POST /api/auth/verify-email` shall hash the incoming token with SHA-256, reject missing/unknown/expired tokens with HTTP `400`, mark `emailVerified: true`, and clear the single-use verification fields. `AuthScreen` shall detect `?verify=<token>` on mount, call `/api/auth/verify-email` once, clean the URL via `window.history.replaceState`, and display success or error alerts.
- **FR-AUTH-03 (Verification Resend & Cooldown):** `POST /api/auth/resend-verification` shall issue a fresh 24-hour verification token only when an unverified account exists and return a generic confirmation message to prevent enumeration. The UI shall enforce a 30-second client cooldown button after registration and on unverified login errors.
- **FR-AUTH-04 (Verified Login Gate):** `POST /api/auth/login` shall verify password hash, return HTTP `403` with `code: 'EMAIL_NOT_VERIFIED'` if `emailVerified` is `false`, and otherwise return a 24-hour HS256 JWT containing `{ userId, email, tokenVersion }`. Existing database accounts lacking an `emailVerified` field shall default to verified (`true`) during mapping (`store.ts`).
- **FR-AUTH-05 (Forgot & Reset Password):** `POST /api/auth/forgot-password` shall generate a 1-hour SHA-256 hashed reset token if the account exists, email `<APP_URL>/?reset=<token>`, and always respond `"If that email exists, a reset link has been sent."`. `POST /api/auth/reset-password` shall verify token validity/expiry, enforce >= 8 characters, update `passwordHash` (cost `12`), clear reset token fields, and increment `tokenVersion`.
- **FR-AUTH-06 (Two-Phase Rate Limiting):** `checkAuthRateLimit` shall apply a 5-request per 15-minute sliding-window limit per IP and per email across `login`, `forgot-password`, and `resend-verification`. Phase 1 checks all buckets before mutating any bucket (`429` + `Retry-After` on block). For `login`, attempts are recorded only on failed logins and the email bucket resets on valid credentials.
- **FR-AUTH-07 (JWT Revocation):** `requireAuth` shall verify JWT signature, fetch the user record, and reject requests (`401`) if `decoded.tokenVersion` does not match the stored `user.tokenVersion` (defaulting missing values to `0`).

#### Module 2: Family Health Profiles (`FamilyProfilesSection.tsx`, `api.ts`, `store.ts`)
- **FR-FAM-01 (Group Creation & Switching):** Authenticated users shall list (`GET /api/families`), create (`POST /api/families`), and switch between household family groups. If a user owns zero families, `GET /api/families` creates a default household automatically.
- **FR-FAM-02 (Member Dietary Profile CRUD):** Users shall create, edit, and delete member profiles (`GET/POST/PUT/DELETE /api/family-members`) storing name, optional age (`0–130`), and deduplicated lists of `allergies`, `dietaryRestrictions`, `foodsToAvoid`, and `nutritionalPreferences`, assisted by quick-toggle preset chips in the UI.
- **FR-FAM-03 (Active Screening Context):** Selecting a member updates `selectedMemberId` globally in `App.tsx` (persisting in the top header dropdown) for automatic inclusion in food analyses, alternative filtering, and comparisons.
- **FR-FAM-04 (Delete Confirmation & Ownership Guard):** Every family/member mutation verifies `userId === req.user.userId`; member deletion in UI requires `ConfirmDialog` approval. Deleting a family group deletes its members via `families.deleteOwned` *(Note: cascading removal of orphaned purchases/budgets is marked Planned — see Section 5.3)*.

#### Module 3: Barcode Scanner (`BarcodeScannerSection.tsx`, `openFoodFacts.ts`)
- **FR-BAR-01 (Multi-Input Barcode Capture):** Users shall scan barcodes via live webcam (`BrowserMultiFormatReader`), decode barcodes from uploaded image files (`decodeFromImageUrl`), type a 4–20 digit numeric barcode manually, or pick from 4 real sample Open Food Facts demo barcodes.
- **FR-BAR-02 (Agent Barcode Dispatch & Missing-Item Recovery):** Submitting a valid 4–20 digit barcode calls `POST /api/agent/analyze` with `taskType: 'barcode_analysis'` and optional `requestAlternatives`. If Open Food Facts returns not found (`productFound: false`), the UI offers direct buttons to switch to OCR Label Scanner or Manual Food Entry.

#### Module 4: OCR Label Scanner (`OcrScannerSection.tsx`, `api.ts`, `ocrParser.ts`)
- **FR-OCR-01 (Image Preprocessing & Size Limits):** Uploaded images shall be resized client-side (`maxDim = 1280px`, JPEG quality `0.8`); `/api/ocr/extract` shall validate MIME types (`image/jpeg`, `image/png`, `image/webp`) and reject decoded payloads over ~1.5 MB (`1.6 * 1024 * 1024` bytes).
- **FR-OCR-02 (AI Extraction & Automatic Offline Fallback):** The system shall extract label fields (`productName`, `brand`, `ingredientsText`, `allergensText`, `additivesText`, per-100g/100ml nutrients, `unreadableParts`, `confidence`) via Gemini Vision (`/api/ocr/extract`), converting `sodiumMg` to grams (`/ 1000`). If Gemini fails or is unconfigured (`503`), the client automatically runs `tesseract.js` + `parseOcrLabelText`.
- **FR-OCR-03 (Mandatory User Verification Gate):** Both the UI form (`OcrScannerSection`) and backend (`POST /api/agent/analyze` lines 1267–1272) shall reject OCR analysis unless `verifiedByUser` is `true`, displaying unreadable warnings and an editable draft beforehand.

#### Module 5: Manual Food Entry (`ManualEntrySection.tsx`, `ifct.ts`)
- **FR-MAN-01 (Guided & Quick Modes):** Users shall choose between a 2-step **Guided Entry** form (Step 1: food name, unpackaged category, quantity/unit, ingredients; Step 2: optional per-100g nutrition + common presets/recent manual items) and **Quick Text** natural-language entry parsed locally via `parseNaturalLanguageInput`.
- **FR-MAN-02 (Live Unified Search Suggestions):** Typing >= 2 characters triggers a 300ms debounced parallel query across `GET /api/products/ifct-search` (IFCT 2017 raw items + Indian dishes) and `GET /api/products/search` (Open Food Facts), displaying source-badged suggestions that pre-fill nutrition fields cleanly while leaving Common Templates nutrition blank so unverified values are never invented.
- **FR-MAN-03 (Server-Side IFCT Auto-Match):** During `manual_analysis`, if all 8 nutrition fields submitted are `null`, `applyIfctFallback` searches `ifct2017.json` and populates per-100g nutrients only when Fuse.js score `<= 0.3`, adding a verification note to `missingInformationWarnings`.

#### Module 6: Food Analysis Agent & Deterministic Screening (`foodIntelligenceAgent.ts`, `deterministicRules.ts`, `FoodAnalysisSection.tsx`)

```mermaid
sequenceDiagram
    participant U as User / React UI
    participant API as Express (/api/agent/analyze)
    participant Agent as foodIntelligenceAgent.ts
    participant Rules as deterministicRules.ts
    participant OFF as Open Food Facts / IFCT
    participant LLM as Google Gemini

    U->>API: POST /api/agent/analyze (product or barcode, familyMemberId)
    API->>API: Verify JWT + familyMember ownership
    API->>Agent: runFoodIntelligenceAgent(input)
    alt GEMINI_API_KEY configured
        Agent->>LLM: Task brief (no private family allergies, 4-turn & 45s cap)
        LLM-->>Agent: Tool call(s)
        Agent->>OFF: retrieve_product_info / recommend_alternatives (if requested)
        Agent->>Rules: analyze_ingredients_and_allergens & analyze_nutrition
        Agent->>Rules: check_family_compatibility (runs strictly on backend)
        Rules-->>Agent: Anonymized status + conflictCount -> sent back to LLM
        LLM-->>Agent: Concise grounded agentSummary
    else No API key, error, timeout, or 45s deadline
        Agent->>OFF: Retrieve product / IFCT fallback (within budget)
        Agent->>Rules: runDeterministicWorkflow() + buildDeterministicSummary()
    end
    Agent-->>API: AgentAnalysisReport + executionLogs
    API-->>U: Render FoodAnalysisSection (Verdict, Bars, Chart, Trace)
```

- **FR-ANA-01 (5-Tool Orchestration & Guardrails):** `runFoodIntelligenceAgent` shall coordinate up to 4 Gemini turns (10s timeout per turn, parallel `Promise.all` per turn, 45s global deadline). Post-loop guardrails ensure ingredient, nutrition, and (if a member is selected) family compatibility tools always execute deterministically even if omitted by the LLM.
- **FR-ANA-02 (Ingredient & Additive Detection):** `analyzeIngredientsAndAllergens` shall parse comma/semicolon ingredient lists, detect allergens against `ALLERGEN_SYNONYMS` using token boundaries (`containsTerm`), extract `E\d{3}` additives, and flag missing/short (<12 chars) ingredient text.
- **FR-ANA-03 (Traffic-Light Nutritional Evaluation):** `analyzeNutrition` shall classify per-100g metrics as `low`, `moderate`, `high`, or `unavailable` (Section 5.3 thresholds) without treating missing fields as zero.
- **FR-ANA-04 (Privacy-Preserving Compatibility Screening):** `checkFamilyCompatibilityDeterministic` shall check selected member allergies (`high` severity), `DIETARY_RESTRICTION_FORBIDDEN` lists (`high`), avoided foods (`moderate`), and numeric nutritional preferences (`moderate`), returning `CONFLICT`, `CAUTION_INCOMPLETE_DATA`, or `NO_KNOWN_CONFLICTS_FOUND` alongside member-reanalysis and inline purchase recording in `FoodAnalysisSection`.
- **FR-ANA-05 (Execution Trace):** All tool steps (`step`, `toolName`, `reason`, `durationMs`, `status`) shall be returned in `executionLogs` and displayed in a collapsible **Agent Execution Trace** panel.

#### Module 7: Alternative Product Recommendations (`AlternativesSection.tsx`, `deterministicRules.ts`, `openFoodFacts.ts`)
- **FR-ALT-01 (Category-Aware Candidate Search):** `POST /api/agent/alternatives` shall derive search terms using cleaned food name tokens (for `ifct_2017`, `manual_entry`, `prepared_dish_db`) or category keywords (for packaged items), or accept custom user refinement queries, querying Open Food Facts with `search_terms` combined with `categories` tag filters (`tagtype_0=categories`).
- **FR-ALT-02 (Conflict & Healthier Filtering):** `evaluateAlternativeCandidates` shall exclude duplicate/source products, exclude any candidate failing `checkFamilyCompatibilityDeterministic` (`excludedDueToConflict`), and drop candidates (`excludedNotHealthier`) that neither improve >= 1 key metric (less sugar, saturated fat, or sodium; higher protein or fiber) nor avoid excessive energy (`> 1.25x` source AND `> +100 kcal`).
- **FR-ALT-03 (Scoring & Telemetry Display):** Passing candidates shall be scored (`0–100` incorporating nutrient deltas, ingredient availability `+/-20`, and Nutri-Score `A..E` weights), capped at top 6, and rendered with explicit empty, error ("Try again"), and exclusion-count breakdown UI states.

#### Module 8: Product Comparison (`ComparisonSection.tsx`, `foodIntelligenceAgent.ts`)
- **FR-CMP-01 (Queue Management):** Users shall add 2–4 products via Open Food Facts keyword/barcode search or "Add to Compare" actions from Analysis/Alternatives, with editable optional store prices.
- **FR-CMP-02 (Side-by-Side Matrix & Chart):** `POST /api/agent/compare` runs `runFoodComparisonAgent`, checking ingredients, nutrition, and optional member compatibility per item, extracting metric winners (`keyDifferences`), generating a summary (10s Gemini timeout with deterministic fallback), and rendering a Chart.js grouped macronutrient `<Bar>` chart.

#### Module 9: Purchase History (`PurchaseHistorySection.tsx`, `api.ts`, `store.ts`)
- **FR-PUR-01 (Ledger Operations):** Users shall view family purchases (`GET /api/purchases`), filter by keyword and member scope (`all`, `household`, or specific member ID), add manual purchases (`POST /api/purchases` computing `totalPrice = Math.round(quantity * unitPrice * 100) / 100`), and delete rows (`DELETE /api/purchases/:id`) after `ConfirmDialog` approval.

#### Module 10: Monthly Budget Management (`BudgetManagementSection.tsx`, `OverviewSection.tsx`, `api.ts`)
- **FR-BUD-01 (Target Upsert):** Users shall select a `YYYY-MM` month and save a non-negative budget limit (`POST /api/budgets`), persisted uniquely per `{ userId, familyId, month }`.
- **FR-BUD-02 (Utilization & Trend Analytics):** `GET /api/budgets/summary` shall compute monthly total spent, remaining budget, category totals (rendered as a `Doughnut` chart), and a rolling 6-month `Bar` trend ending in the selected month, showing warning highlights at `>= 80%` utilization and danger highlights when over budget.

#### Module 11: Settings (`SettingsSection.tsx`, `api.ts`)
- **FR-SET-01 (Profile, Password & Family Administration):** Authenticated users shall update display name and currency (`USD`, `EUR`, `GBP`, `INR`, `CAD`, `AUD` via `PUT /api/auth/profile`), change passwords (`PUT /api/auth/password`), rename/delete extra family groups (preserving >= 1 group, using `ConfirmDialog` for deletion), and view `/api/health` integration status (`storageMode`, `geminiConfigured`).

---

### 3.3 Non-Functional Requirements

| Category | Verified Requirement & Implementation Grounding |
| :--- | :--- |
| **Performance** | External OFF barcode lookups abort at `12s`; OFF search requests abort at `5s` with 1 retry and a 10-minute in-memory `searchCache`; Gemini Vision aborts at `25s`; Agent runs enforce `4` max turns, `10s` per turn, and a `45s` global deadline within Vercel's `60s` `maxDuration`. Frontend section modules code-split via `React.lazy` + `Suspense` (entry chunk ~`457.34 kB`). |
| **Security** | Passwords hashed with `bcryptjs` cost `12`; 24h HS256 JWTs signed via required production `JWT_SECRET` (dev ephemeral warning fallback) and revocable via `tokenVersion`; single-use SHA-256 verification (24h) and password reset (1h) tokens; `APP_URL` required in production without `Host` header trust; 5 req/15m sliding-window rate limits; strict `userId` ownership checks on all family/member/purchase/budget resources; zero `dangerouslySetInnerHTML`. |
| **Usability & Accessibility** | Light-only high-legibility theme (`color-scheme: light`); responsive layout across mobile bottom bar/drawer, tablet, and collapsible desktop sidebar; `aria-label` attributes on icon/toolbar controls; `role="alert"` banners; `ConfirmDialog` (`role="dialog"`, `Escape` support) on destructive deletions; `prefers-reduced-motion` CSS media query support. |
| **Reliability** | Multi-tier graceful degradation: MongoDB unavailable falls back locally to `.nutritrack-local-db.json` (and returns retryable HTTP `503` in serverless mode); Gemini failure/timeout/deadline falls back to deterministic workflow and deterministic summaries; Vision OCR failure falls back to client Tesseract.js; unset `SMTP_HOST` prints dev email links safely to console. |
| **Portability** | Standard Node.js ESM TypeScript codebase runnable on Windows/macOS/Linux locally via `tsx server.ts` (`http://localhost:3000`) and deployable to Vercel Serverless (`api/index.ts`, `vercel.json`) with MongoDB Atlas. |

---

## 4. Hardware and Software Requirements

> **Note:** Hardware specifications below represent a **recommended baseline** for running a modern browser and Node.js Vite/Express stack; the repository code does not enforce fixed CPU/RAM minimums beyond the ~1.5 MB image upload cap and camera requirement for live scanning.

### 4.1 Software Requirements (Verified from `package.json` & Configs)

| Layer | Requirement / Package | Purpose |
| :--- | :--- | :--- |
| **Runtime** | Node.js (v18+ / v22 LTS recommended, matching `@types/node: ^22.14.0`) + npm | Runs server, Vite bundler, and package management (`package-lock.json`) |
| **Frontend Core** | `react` `^19.0.1`, `react-dom` `^19.0.1`, `vite` `^8.3.8`, `@vitejs/plugin-react` `^6.1.1` | SPA runtime and production bundler |
| **UI, Icons & Charts** | `tailwindcss` `^4.3.3`, `@tailwindcss/vite` `^4.3.3`, `lucide-react` `^0.546.0`, `chart.js` `^4.6.1`, `react-chartjs-2` `^5.3.1` | Design system styling, SVG icons, and Bar/Doughnut charts |
| **Client Scanners** | `@zxing/browser` `^0.2.1`, `@zxing/library` `^0.23.0`, `tesseract.js` `^7.0.0` | Live camera/image barcode decoding and fallback OCR worker |
| **Backend & Security** | `express` `^4.21.2`, `dotenv` `^17.2.3`, `bcryptjs` `^3.0.3`, `jsonwebtoken` `^9.0.3`, `nodemailer` `^10.6.3` | REST routing, env loading, hashing, JWT sessions, SMTP mail |
| **Data, Search & AI** | `mongoose` `^9.12.3`, `fuse.js` `^7.5.0`, `@google/genai` `^3.6.1` | MongoDB persistence, IFCT fuzzy search, Gemini orchestration |
| **Dev & Type Tooling** | `typescript` `^7.0.2`, `tsx` `^4.21.0`, `@types/*` | Static type checking (`tsc --noEmit`) and dev TS execution |

### 4.2 Hardware Requirements (Recommended Baseline)
- **Client Device:** Modern smartphone, tablet, or PC/laptop with 4+ GB RAM (helpful when executing in-browser `tesseract.js` WebAssembly OCR), display resolution >= 375px width, and an integrated or USB camera for live barcode scanning (image upload and manual entry work without a camera).
- **Development / Hosting Environment:** Dual-core CPU, 4+ GB RAM (for Vite production bundling and Node dev server), stable network access to `world.openfoodfacts.org`, Google Gemini endpoints, MongoDB Atlas, and SMTP relay.

---

## 5. Appendices

### Appendix A: Complete REST API Endpoint Inventory (`server/routes/api.ts`)

| Method & Path | Auth Required | Request Payload / Params | Primary Response |
| :--- | :--- | :--- | :--- |
| `GET /api/health` | No | None | `{ ok, storageMode, storageNotice, geminiConfigured, externalFoodApi }` |
| `POST /api/auth/register` | No | `{ name, email, password, familyName?, currency? }` | `201 { requiresVerification, email, message }` |
| `GET /api/auth/verify-email` | No | `?token=` | `{ ok, message }` or `400` |
| `POST /api/auth/verify-email` | No | `{ token }` | `{ ok, message }` or `400` |
| `POST /api/auth/resend-verification` | No (Rate-ltd) | `{ email }` | `{ ok, message }` |
| `POST /api/auth/forgot-password` | No (Rate-ltd) | `{ email }` | `{ ok, message }` |
| `POST /api/auth/reset-password` | No | `{ token, newPassword }` | `{ ok, message }` |
| `POST /api/auth/login` | No (Rate-ltd) | `{ email, password }` | `{ token, user }` or `403 EMAIL_NOT_VERIFIED` |
| `GET /api/auth/me` | Bearer JWT | None | `{ user }` |
| `PUT /api/auth/profile` | Bearer JWT | `{ name?, currency? }` | `{ user }` |
| `PUT /api/auth/password` | Bearer JWT | `{ currentPassword, newPassword }` | `{ ok, message }` |
| `GET /api/families` | Bearer JWT | None | `{ families }` |
| `POST /api/families` | Bearer JWT | `{ name }` | `201 { family }` |
| `PUT /api/families/:id` | Bearer JWT | `:id`, `{ name }` | `{ family }` |
| `DELETE /api/families/:id` | Bearer JWT | `:id` | `{ ok: true }` |
| `GET /api/family-members` | Bearer JWT | `?familyId=` | `{ members }` |
| `POST /api/family-members` | Bearer JWT | `{ familyId, name, age?, allergies?, ... }` | `201 { member }` |
| `PUT /api/family-members/:id` | Bearer JWT | `:id`, member profile fields | `{ member }` |
| `DELETE /api/family-members/:id` | Bearer JWT | `:id` | `{ ok: true }` |
| `GET /api/products/barcode/:barcode` | Bearer JWT | `:barcode` (4–20 digits) | `{ found, product, error? }` |
| `GET /api/products/search` | Bearer JWT | `?q=`, `?categoryTag=` | `{ products, queryUsed, error? }` |
| `GET /api/products/ifct-search` | Bearer JWT | `?q=`, `?datasets=`, `?excludeLowReliability=` | `{ results }` |
| `POST /api/ocr/extract` | Bearer JWT | `{ imageBase64, mimeType }` | `{ extraction }` |
| `POST /api/agent/analyze` | Bearer JWT | `{ taskType, barcode?, product?, familyMemberId?, ... }` | `{ report }` |
| `POST /api/agent/alternatives` | Bearer JWT | `{ product, familyMemberId?, query? }` | `{ alternatives, error }` |
| `POST /api/agent/compare` | Bearer JWT | `{ products (2-4), familyMemberId? }` | `{ comparison }` |
| `GET /api/purchases` | Bearer JWT | `?familyId=` | `{ purchases }` |
| `POST /api/purchases` | Bearer JWT | `{ familyId, productName, quantity, unitPrice, ... }` | `201 { purchase }` |
| `DELETE /api/purchases/:id` | Bearer JWT | `:id` | `{ ok: true }` |
| `GET /api/budgets/summary` | Bearer JWT | `?familyId=`, `?month=YYYY-MM` | Summary KPIs, category breakdown, 6-month trend |
| `POST /api/budgets` | Bearer JWT | `{ familyId, month, budgetLimit, currency? }` | `{ budget }` |

### Appendix B: Database Entity-Relationship Model (`server/models/schemas.ts`)

```mermaid
erDiagram
    USER ||--o{ FAMILY : owns
    USER ||--o{ FAMILY_MEMBER : owns
    FAMILY ||--o{ FAMILY_MEMBER : contains
    FAMILY ||--o{ PURCHASE_HISTORY : tracks
    FAMILY_MEMBER ||--o{ PURCHASE_HISTORY : optional_assignee
    FAMILY ||--o{ MONTHLY_BUDGET : caps

    USER {
        ObjectId _id PK
        string name
        string email UK
        string passwordHash
        string currency
        boolean emailVerified
        string verificationTokenHash
        date verificationExpires
        string resetTokenHash
        date resetExpires
        number tokenVersion
    }

    FAMILY {
        ObjectId _id PK
        ObjectId userId FK
        string name
    }

    FAMILY_MEMBER {
        ObjectId _id PK
        ObjectId familyId FK
        ObjectId userId FK
        string name
        number age
        string_array allergies
        string_array dietaryRestrictions
        string_array foodsToAvoid
        string_array nutritionalPreferences
    }

    PURCHASE_HISTORY {
        ObjectId _id PK
        ObjectId userId FK
        ObjectId familyId FK
        ObjectId familyMemberId FK
        string productName
        string category
        string source
        number quantity
        number unitPrice
        number totalPrice
        date purchasedAt
    }

    MONTHLY_BUDGET {
        ObjectId _id PK
        ObjectId userId FK
        ObjectId familyId FK
        string month
        number budgetLimit
        string currency
    }
```

### Appendix C: Deterministic Thresholds & Planned Items

**1. Per-100g Nutritional Thresholds (`server/services/deterministicRules.ts`):**
- **Energy:** `>= 400 kcal` (`high` / concern), `>= 200 kcal` (`moderate`), `< 200 kcal` (`low`)
- **Sugars:** `> 22.5 g` (`high` / concern), `> 5 g` (`moderate`), `<= 5 g` (`low`)
- **Total Fat:** `> 17.5 g` (`high` / concern), `> 3 g` (`moderate`), `<= 3 g` (`low`)
- **Saturated Fat:** `> 5 g` (`high` / concern), `> 1.5 g` (`moderate`), `<= 1.5 g` (`low`)
- **Sodium:** `> 0.6 g` (`high` / concern; equivalent to `1.5 g` salt), `> 0.12 g` (`moderate`), `<= 0.12 g` (`low`)
- **Nutritional Preferences:** `Low-Sugar` (`<= 12.5 g`), `Low-Sodium` (`<= 0.4 g`), `Low-Fat` (`<= 10 g`), `Low-Calorie` (`<= 250 kcal`), `High-Protein` (`>= 8 g`), `High-Fiber` (`>= 4 g`)

**2. Features Explicitly Marked "Planned" (Not Currently Implemented):**
- **Planned:** Automated unit, integration, and end-to-end test suite (no test files or runner exist in `package.json`).
- **Planned:** Cascading deletion of `PurchaseHistory` and `MonthlyBudget` records when deleting a family group (`server/db/store.ts:475-492` currently removes only `Family` and `FamilyMember`).
- **Planned:** Persistent `httpOnly` cookie sessions or refresh tokens across page reloads (`src/services/api.ts` intentionally uses memory-only JWTs).
- **Planned:** Distributed rate-limiting and Open Food Facts search cache backed by Redis or MongoDB across multiple serverless instances.
- **Planned:** CORS allowlist and Helmet HTTP security-header middleware, plus TypeScript `"strict": true` compiler enforcement and purchase list pagination.
