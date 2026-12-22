# Enterprise Knowledge Assistant — `frontend`

The `frontend` application is the **React 19 + Vite 8 Single-Page Application (SPA)** for the AI-Based Enterprise Knowledge Assistant.

It serves both roles from one cohesive interface:

- **Employees:** Sign in securely, manage their account/password, browse and preview completed company PDFs, and ask multi-turn questions in the RAG chat workspace with clickable source/page citations.
- **Admins:** Everything employees can do, plus upload and delete PDF documents, monitor async ingestion status with admin-only error codes, manage employee accounts (search, filter, activate/deactivate), invite co-admins, and optionally run feature-flagged `.xlsx` bulk employee imports.

---

## 1. Overview & Architecture

The SPA uses **relative `/api` requests with `HttpOnly` cookies** (`withCredentials: true`) — zero JWTs, `resetToken`s, or passwords are ever stored in `localStorage` or `sessionStorage`.

```mermaid
flowchart LR
    Browser["Browser<br/>(React 19 SPA)"]
    Proxy["Dev: Vite Proxy (:5173)<br/>Prod: Same-Origin Reverse Proxy"]
    Backend["node-backend (:5000)<br/>(Express 5 + HttpOnly Cookies)"]

    Browser -- "fetch / axios / iframe<br/>/api/*, /health, /ready" --> Proxy
    Proxy -- "Same-origin forwarding<br/>(preserves SameSite=Lax cookies)" --> Backend
    Backend -- "JSON + Set-Cookie +<br/>inline PDF byte stream" --> Proxy
    Proxy --> Browser
```

---

## 2. Tech Stack & Folder Structure

### Exact Dependencies (`package.json`)

**Runtime Dependencies:**

| Package | Version | Role |
| --- | --- | --- |
| `react` / `react-dom` | `^19.3.1` | UI library (JavaScript/JSX, no TypeScript) |
| `react-router-dom` | `^7.18.8` | Client-side routing, `Outlet` context, and role guards |
| `axios` | `^1.22.0` | HTTP client with `45s` default timeout & single-flight `401` refresh queue |
| `lucide-react` | `^1.95.0` | Crisp SVG UI icons |
| `react-markdown` | `^10.1.0` | Safe Markdown rendering (zero `dangerouslySetInnerHTML`) |
| `remark-gfm` | `^4.0.1` | GitHub-Flavored Markdown tables, lists, and code blocks |

**Key Dev / Styling / Tooling Dependencies:**

| Package | Version | Role |
| --- | --- | --- |
| `vite` / `@vitejs/plugin-react` | `^8.4.5` / `^6.4.0` | Dev server, `/api` proxy, and production bundler |
| `tailwindcss` / `@tailwindcss/vite` | `^4.3.5` | Tailwind CSS v4 (class-based dark mode via `@custom-variant dark`) |
| `eslint` (+ `react-hooks`, `react-refresh`) | `^10.17.0` | Linting with React Compiler hook rules |
| `vitest`, `@testing-library/*`, `jsdom`, `msw` | `^5.1.2` / `^16.3.3` / `^29.1.1` / `^3.0.13` | Offline unit & component test runner configured in `vite.config.js` |

### Tracked Source Structure

```text
frontend/
├── .env.example                            # Public feature-flag template (no secrets)
├── index.html                              # SPA entry + anti-FOUC inline theme script
├── package.json                            # Scripts & dependencies (ESM)
├── vite.config.js                          # Vite dev proxy (/api, /health, /ready) + Vitest config
├── eslint.config.js                        # Flat ESLint config for JS/JSX & React Hooks
├── README.md                               # This documentation
└── src/
    ├── main.jsx                            # Root mount (BrowserRouter -> Theme -> Toast -> Auth)
    ├── App.jsx                             # ErrorBoundary, React.lazy route table & guards
    ├── index.css                           # Tailwind v4 import + class-based dark variant
    ├── api/
    │   ├── client.js                       # Shared Axios instance + single-flight 401 refresh queue
    │   ├── auth.api.js                     # /api/auth/* wrappers (no admin/signup wrapper)
    │   ├── chats.api.js                    # /api/chats/* wrappers
    │   ├── documents.api.js                # /api/documents/* wrappers (180s upload) + download URL helper
    │   └── employees.api.js                # /api/employees/* wrappers (120s import) + feature flag
    ├── context/
    │   ├── AuthContext.jsx                 # Session hydration (/auth/me), login/logout, role refs
    │   ├── ChatContext.jsx                 # Shared sidebar chat list state & cursor pagination
    │   └── ThemeContext.jsx                # Light/dark theme state (persists only "theme" in localStorage)
    ├── hooks/
    │   ├── useDebounce.js                  # 300ms input debounce hook (employee search)
    │   └── useDocumentPolling.js           # 5s polling while processing (pauses when tab hidden)
    ├── pages/
    │   ├── LoginPage.jsx                   # Unified Employee/Admin sign-in + expired temp-pw link
    │   ├── ForgotPasswordPage.jsx          # 3-step OTP reset (Email -> OTP -> New Password)
    │   ├── ResetPasswordPage.jsx           # Forced first-login & manual current-password reset
    │   ├── ChatPage.jsx                    # /chat landing hero & /chat/:chatId thread workspace
    │   ├── DocumentsPage.jsx               # Knowledge Base (upload, poll, error codes, delete)
    │   ├── EmployeesPage.jsx               # Admin console (search, filter, paginate, modals)
    │   ├── AccountPage.jsx                 # Profile details, role badge, Change Password, Sign Out
    │   └── NotFoundPage.jsx                # Clean 404 fallback
    ├── components/
    │   ├── layout/
    │   │   ├── AppShell.jsx                # 260px sidebar, header, mobile drawer, shared PDF viewer host
    │   │   ├── Sidebar.jsx                 # Brand, New Chat, role nav, live Recent Chats, user footer
    │   │   └── ProtectedRoute.jsx          # RequireAuth, RequireAdmin, PublicOnlyRoute, loading screen
    │   ├── chat/
    │   │   ├── ChatComposer.jsx            # Auto-grow textarea (4000 cap), doc scope, 409 lock
    │   │   ├── MessageList.jsx             # Scroll-preserving load-earlier pagination + retry pairing
    │   │   ├── MessageBubble.jsx           # GFM Markdown, inline [N] chips (skips code), Retry bubble
    │   │   ├── SourceCards.jsx             # Deduplicated citation cards (hides empty, handles page: null)
    │   │   └── RenameChatModal.jsx         # Validated 1–120 char rename dialog
    │   ├── documents/
    │   │   ├── DocumentUploadZone.jsx      # Admin drag-drop/browse PDF uploader w/ progress bar
    │   │   ├── DocumentTable.jsx           # Responsive table/cards, admin error codes, delete modal
    │   │   └── PdfViewerDrawer.jsx         # Desktop slide-over / mobile modal + metadata pre-check
    │   ├── employees/
    │   │   ├── EmployeeTable.jsx           # Responsive table/cards, onboarding/expiry, revoke modal
    │   │   ├── CreateEmployeeModal.jsx     # Single employee invite (handles 502 created-email-failed)
    │   │   ├── CreateAdminModal.jsx        # In-app co-admin creation (no password/signup key)
    │   │   └── ImportEmployeesModal.jsx    # Flag-gated .xlsx importer + summary/row tables + 404 hide
    │   └── common/
    │       ├── AuthLayout.jsx              # Centered auth card + Employee/Admin RoleToggle
    │       ├── Badge.jsx                   # Status pill variants (light + dark)
    │       ├── Button.jsx                  # Primary/secondary/danger/ghost button w/ loading spinner
    │       ├── EmptyState.jsx              # Consistent empty/error placeholder card
    │       ├── ErrorBoundary.jsx           # Class ErrorBoundary w/ safe Reload & Go to Chat fallback
    │       ├── Modal.jsx                   # Accessible scrollable dialog (Esc & backdrop close)
    │       ├── PasswordInput.jsx           # Show/hide toggle + live code-point / UTF-8 byte meter
    │       ├── ThemeToggle.jsx             # Accessible Sun/Moon dark-mode toggle button
    │       └── Toast.jsx                   # ToastProvider & useToast() notification stack
    └── utils/
        ├── validation.js                   # Password (12 code pts / 72 bytes), name, email, PDF, .xlsx
        ├── parseApiError.js                # Parses "field: message; ..." into { fieldErrors, message, ... }
        ├── errors.js                       # Maps admin document error codes to friendly messages
        └── format.js                       # formatBytes, formatDate, formatDateTime, formatCitationLabel
```

---

## 3. Routes & Role-Based Access Control (RBAC)

All routes are declared in `src/App.jsx`, wrapped inside `<ErrorBoundary>` and `<Suspense>` (all pages except eager `LoginPage` are code-split via `React.lazy`).

| Path | Page Component | Access / Role | Behavior / Notes |
| --- | --- | --- | --- |
| `/login` | `LoginPage` | `PublicOnlyRoute` | Employee/Admin toggle; redirects authenticated users to `/chat`. Routes `requiresPasswordReset: true` straight to `/reset-password`; `403` expired temp password offers 1-click link to `/forgot-password`. |
| `/forgot-password` | `ForgotPasswordPage` | Public | 3-step OTP flow (`Email` -> `Verify OTP` -> `New Password`), 60s resend cooldown, in-memory `resetToken`, `429` lockout & `401` expiry recovery. |
| `/reset-password` | `ResetPasswordPage` | Public | Handles both forced `first-login` reset (temp password from email) and authenticated `change-password` mode. On `200`, calls `clearAuth()` and returns to `/login`. |
| `/` | Redirect | `RequireAuth` | Redirects to `/chat` (`replace`). |
| `/chat` | `ChatPage` | `RequireAuth` (`admin` + `employee`) | New-chat landing hero with starter prompts, optional pinned completed PDF, and create-then-send flow. |
| `/chat/:chatId` | `ChatPage` | `RequireAuth` (`admin` + `employee`) | Active thread with cursor pagination, per-message doc scope, Markdown tables, clickable citations, and inline Rename/Delete. |
| `/documents` | `DocumentsPage` | `RequireAuth` (`admin` + `employee`) | Shared Knowledge Base. Employees see `completed` docs only (no upload, no delete, no `error` codes). |
| `/account` | `AccountPage` | `RequireAuth` (`admin` + `employee`) | Profile summary (`id`, `name`, `email`, `role`, `companyId`, optional `empId`/`department`), Change Password, and Sign Out. |
| `/admin/employees` | `EmployeesPage` | `RequireAuth` + `RequireAdmin` | Non-admins are silently redirected to `/chat`. Hidden from employee sidebar navigation. |
| `*` | `NotFoundPage` | Any | 404 screen linking to `/chat` (signed in) or `/login` (signed out). |

### How `ProtectedRoute.jsx` & First-Login Reset Work

- **`RequireAuth`:** Renders `AuthLoadingScreen` while `AuthContext` hydrates via `GET /api/auth/me`; redirects anonymous visitors to `/login` (preserving `location` in router state).
- **`RequireAdmin`:** Same loading/auth checks, then redirects non-admin users (`!isAdmin`) to `/chat`.
- **`PublicOnlyRoute`:** Redirects already-authenticated users away from `/login` to `/chat`.
- **First-Login Forced Password Reset:** When login returns HTTP `200` with `{ requiresPasswordReset: true, role }` (zero cookies set), `LoginPage` navigates directly to `/reset-password` with `{ email, role, mode: "first-login" }` held strictly in React Router state (never in URL params or storage).
- **No Owner Bootstrap UI:** Initial Company + Admin signup (`POST /api/auth/admin/signup` with `x-signup-key`) is **intentionally excluded** from `frontend/` routes, forms, and API wrappers for security. Only authenticated in-app co-admin creation (`POST /api/auth/admin/create`) lives in the browser app.

---

## 4. Authentication, Session & API Client Layer

### Cookie-Only Sessions (`src/context/AuthContext.jsx`)

- Tracks `{ user, isLoading, isAuthenticated, isAdmin, sessionNotice, clearSessionNotice, login, logout, refreshUser, clearAuth }`.
- Uses `roleRef` and `wasAuthenticatedRef` refs so Axios interceptors never read stale closures and never display `"Your session ended"` to first-time anonymous visitors.
- Hydrates session state on mount via `GET /api/auth/me` (if the 15-minute access cookie expired while the 7-day refresh cookie is still valid, `client.js` silently refreshes and replays `/auth/me`).
- `logout()` calls `POST /api/auth/${role}/logout` and clears client auth state inside `finally` even if the backend returns `401` (expired refresh cookie).

### Single-Flight `401` Refresh Queue (`src/api/client.js`)

Because `node-backend` rotates refresh tokens atomically (single-use!), parallel `401` requests would revoke each other if they refreshed independently. `client.js` prevents that using a **module-level `refreshPromise`**:

1. Axios uses `baseURL: "/api"`, `withCredentials: true`, and `timeout: 45000` (above Node's `35s` query timeout).
2. Auth action endpoints (`/auth/(admin|employee)/(login|refresh|logout|forgot-password|verify-otp|reset-password)`) are **excluded** from refresh.
3. On a `401` from any other endpoint (including `/auth/me`):
   - First failing request starts a single `POST /api/auth/${role}/refresh` stored in `refreshPromise`.
   - Concurrent `401`s await that exact same `refreshPromise`.
   - On success, each caller replays its original request once (`_retry = true`).
   - On failure, `onAuthFailure` fires **once**, clears auth state, sets `sessionNotice`, and redirects to `/login`.

### API Modules Summary

| Module | Functions & Backend Endpoints | Notable Options |
| --- | --- | --- |
| `auth.api.js` | `getMe` (`GET /auth/me`), `login` (`POST /auth/:role/login`), `logout` (`POST /auth/:role/logout`), `refresh` (`POST /auth/:role/refresh`), `forgotPassword` (`POST /auth/:role/forgot-password`), `verifyOtp` (`POST /auth/:role/verify-otp`), `resetPassword` (`POST /auth/:role/reset-password`), `createAdmin` (`POST /auth/admin/create`) | Strict role guard (`"admin"` \| `"employee"`); **no** `admin/signup` wrapper |
| `documents.api.js` | `listDocuments` (`GET /documents`), `getDocument` (`GET /documents/:id`), `uploadDocument` (`POST /documents`), `deleteDocument` (`DELETE /documents/:id`), `getDocumentDownloadUrl(id, page)` | `PDF_UPLOAD_TIMEOUT_MS = 180000` on uploads; omits `#page=N` when `page` is `null`/invalid |
| `chats.api.js` | `createChat` (`POST /chats`), `listChats` (`GET /chats`), `getChat` (`GET /chats/:chatId`), `sendMessage` (`POST /chats/:chatId/message`), `renameChat` (`PATCH /chats/:chatId`), `deleteChat` (`DELETE /chats/:chatId`) | Default `45s` timeout |
| `employees.api.js` | `isEmployeeImportFlagEnabled()`, `listEmployees` (`GET /employees`), `createEmployee` (`POST /employees`), `updateEmployeeStatus` (`PATCH /employees/:id/status`), `importEmployees` (`POST /employees/import`) | `EXCEL_IMPORT_TIMEOUT_MS = 120000` on bulk import |

### Error Normalization (`src/utils/parseApiError.js` & `src/utils/errors.js`)

- **`parseApiError(error)`:** Returns `{ message, fieldErrors, status, requestId }`. Splits Zod errors formatted as `"field: message; field2: message2"` into `fieldErrors[field]` (joining duplicate fields cleanly) while keeping unprefixed messages in top-level `message`, and captures the `x-request-id` response header for debugging `5xx` errors.
- **`getDocumentErrorMessage(code)`:** Translates admin-only codes (`NO_USABLE_CONTENT`, `INGEST_FAILED`, `INGEST_TIMEOUT`, `PROCESSING_TIMEOUT`) into plain-English explanations.

---

## 5. Core Features & Component Walkthrough

### RAG Chat & Interactive Citations

- **`ChatContext.jsx` + `Sidebar.jsx`:** Loads `GET /api/chats?limit=20`, highlights the active `/chat/:chatId`, offers hover/focus **Rename** (`RenameChatModal`, `1..120` chars) and **Delete** (confirmation modal redirecting to `/chat` if currently open), and supports cursor **"Load more"** pagination.
- **`ChatPage.jsx`:** Handles `/chat` (welcome hero + 4 starter prompts + create-then-send flow that skips a redundant empty reload) and `/chat/:chatId` (per-chat draft & scope maps so switching chats preserves drafts cleanly, clickable pinned-PDF badge, `404` recovery screen, auto-title refresh).
- **`ChatComposer.jsx`:** Auto-growing textarea (`40px`–`180px`, `1..4000` trimmed char counter), `Enter` to send / `Shift+Enter` for newline, `completed`-only document scope selector (clearly distinguishing chat-pinned doc vs. single-message override with **Reset**), in-flight send lock, and **draft preservation** on `409`, `400`, `404`, `429`, and `503`.
- **`MessageList.jsx`:** Auto-scrolls on new tail messages, pairs each failed assistant turn with its preceding user prompt, shows `ThinkingBubble` while sending, and preserves scroll offset via `useLayoutEffect` when **"Load earlier messages"** prepends history.
- **`MessageBubble.jsx` & `SourceCards.jsx`:**
  - Renders assistant Markdown safely via `react-markdown` + `remark-gfm` (scrollable light/dark tables, never `dangerouslySetInnerHTML`).
  - Converts valid `[N]` markers in prose/lists/tables/headings/blockquotes into clickable chips opening `PdfViewerDrawer` at the matching source & page. Module-level `InlineCode` / `PreBlock` guards ensure `[1]` inside inline code or fenced blocks stays plain text, and out-of-range markers like `[99]` are ignored.
  - `SourceCards` deduplicates by `document_id:page`, omits the `Page N` badge (and `#page=N` URL hash) when `source.page == null`, and renders **nothing** when `sources` is empty (`[]`).
  - HTTP `200` responses with `assistantMessage.status === "failed"` render an amber/red bubble with a one-click **Retry** button.

### Knowledge Base & Private PDF Viewer

- **`DocumentsPage.jsx`:** Paginated (`limit=20`) list with total count badge, manual Refresh, skeleton/error/role-specific empty states, and `"Auto-updating..."` indicator while any document is `processing`.
- **`useDocumentPolling.js`:** Polls every `5000` ms while `hasProcessing` is `true`, automatically pauses when `document.hidden`, polls immediately when the tab becomes visible again, and cleans up on unmount or when polling completes.
- **`DocumentUploadZone.jsx` (Admin Only):** Drag-and-drop or browse picker validated by `validatePdfFile()` (`.pdf`, `application/pdf`, `<= 20 MB`), `180s` Axios timeout override, live `0%–100%` progress bar, duplicate-upload lock, `202`/`201` toasts + refresh, and inline `parseApiError` alerts (cleanly surfacing **`409`** duplicate filename/content errors, `422` `NO_USABLE_CONTENT`, `429`, `502`, and `504`).
- **`DocumentTable.jsx`:** Responsive table (`md+`) / cards (mobile) showing `filename`, `status` badge, `size`, `pages`, `chunks`, `uploadedBy`, `createdAt`. Admin-only mapped error details render under `failed` filenames (never for employees). Admin-only **Delete** is disabled with tooltip while `processing`, uses a confirmation modal warning about chunk removal, and handles `409`/`404`/`502`.
- **`PdfViewerDrawer.jsx`:** Hosted once in `AppShell` and opened via `usePdfViewer()` from both `DocumentsPage` and chat citations. Desktop right slide-over (`520px`/`560px`, non-blocking so users can jump between citations) and mobile full-screen modal. Runs a lightweight `getDocument(documentId)` pre-check through `apiClient` (so expired tokens refresh silently and `403`/`404`/`502`/`504` show friendly error UI + Retry instead of raw JSON in an iframe), streams strictly from `/api/documents/:id/download` (never referencing `fileUrl` or `publicId`), appends `#page=N` only for valid integer `page >= 1`, includes **"Open in new tab"** fallback, and closes on `Esc`.

### Employee & Co-Admin Management (Admin Only)

- **`EmployeesPage.jsx`:** Debounced `300ms` search (`useDebounce`), `All` / `Active` / `Inactive` filter, `pageByQuery` pagination (auto-resets to page `1` on filter changes), skeleton/error/empty states, and action buttons for **Add Employee**, **Add Co-Admin**, and feature-flagged **Import Excel (`.xlsx`)**.
- **`EmployeeTable.jsx`:** Shows `empId`, `name`, `email`, `department`, `Active`/`Inactive` badge, `isFirstLogin` pending onboarding (+ expired temp-password notice using a pure `useState(() => Date.now())` snapshot), `credentialsEmailStatus` badge (`sent`/`pending`/`failed`), `createdAt`, direct **Activate**, and **Deactivate** confirmation modal warning that deactivation immediately ends all active sessions.
- **`CreateEmployeeModal.jsx`:** `empId`, optional `department`, `name`, `email` (no password field). On **`502`**, warns that the account **was created** even though email delivery failed, refreshes the list, and closes the modal.
- **`CreateAdminModal.jsx`:** `name` and `email` calling `POST /api/auth/admin/create` (no `company_name`, `password`, or signup key). Handles `409` and rolled-back `502` inline.
- **`ImportEmployeesModal.jsx`:** Rendered only when `VITE_ENABLE_EMPLOYEE_IMPORT === "true"`. Accepts **`.xlsx` only** (explicitly rejects legacy `.xls`, checks `<= 2 MiB`, notes `1,000` row max and expected columns `empId`, `department`, `name`, `email`). On **`201`**, shows 4 summary cards (`Total`, `Created`, `Failed`, `Email Failed`) plus failed/created row tables and refreshes the list. On **`503`**, displays the partial-import warning and refreshes. On **`404`**, calls `onImportDisabled()` to hide the Import UI immediately.

### Account, Theme & Resilience

- **`AccountPage.jsx`:** Shows profile details, role badge, `companyId`, optional `empId`/`department`, Change Password (routes to `/reset-password` with revocation warning), and Sign Out.
- **`ThemeContext.jsx` + `ThemeToggle.jsx` + `index.html`:** Class-based Tailwind v4 dark mode (`@custom-variant dark (&:where(.dark, .dark *));`), defaulting to `prefers-color-scheme`. Stores **only `"theme"`** (`"light"` \| `"dark"`) in `localStorage`; inline pre-paint script in `index.html` eliminates white flash on dark reloads.
- **`ErrorBoundary.jsx`:** Class-based top-level boundary with light/dark fallback (`"Something went wrong"`), **"Reload page"**, and **"Go to Chat"** recovery buttons without exposing raw stack traces.
- **`AppShell.jsx` + `Sidebar.jsx`:** Fixed `260px` desktop sidebar, slim sticky header with mobile hamburger & `ThemeToggle`, mobile drawer auto-closing on navigation (`drawerOpenPath`) / backdrop / `Esc`, and `overflow-x-clip` preventing horizontal overflow.
- **`Toast.jsx`:** `ToastProvider` + `useToast()` (`success`/`error`/`warning`/`info`) with auto-dismiss and accessible dismiss button.
- **`utils/validation.js`:** Mirrors backend rules — passwords `>= 12` Unicode code points (`Array.from`) & `<= 72` UTF-8 bytes (`TextEncoder`, shown live in `PasswordInput`), names `2..100`, email format, `empId` `1..64`, `department` `<= 100`, PDF `.pdf`/`application/pdf`/`<= 20 MB`, Excel `.xlsx` only/`<= 2 MiB`.

---

## 6. Vite Dev Proxy & Production Build / Reverse Proxy

### Vite Dev Proxy (`vite.config.js`)

The dev server listens on port `5173` and proxies three paths to `http://127.0.0.1:5000` with `changeOrigin: true`:

| Prefix | Target | Purpose |
| --- | --- | --- |
| `/api` | `http://127.0.0.1:5000` | All REST API requests & inline PDF streaming |
| `/health` | `http://127.0.0.1:5000` | Backend liveness check |
| `/ready` | `http://127.0.0.1:5000` | Backend readiness check |

### Production Build & Same-Origin Requirement

- `npm run build` outputs static assets to `frontend/dist/`.
- Code-splitting is achieved via **route-level `React.lazy` + `<Suspense>`** in `src/App.jsx` (no custom `manualChunks` / `codeSplitting` config in `vite.config.js`), keeping every chunk comfortably below Vite's `500 kB` threshold (`ChatPage` + Markdown libraries load on demand).
- **Exact Same-Origin Requirement (Production):** Serve `frontend/dist/` and proxy `/api` (plus `/ready` if monitored externally; **never** `/api/internal/*`) from the **exact same origin** (e.g., `https://app.example.com` and `https://app.example.com/api`, **not** sibling subdomains like `app.example.com` and `api.example.com`). This is required both for `HttpOnly` `SameSite=Lax` cookies **and** because `node-backend`'s Helmet sets `frame-ancestors 'self'`, which blocks embedded inline PDF `<iframe>` previews across sibling subdomains.

---

## 7. Environment Variables & NPM Scripts

### Environment Variables (`frontend/.env.example`)

| Variable | Required | Default / Example | Description |
| --- | --- | --- | --- |
| `VITE_ENABLE_EMPLOYEE_IMPORT` | No | `false` | Set to `"true"` to show the bulk `.xlsx` employee import button & modal (mirrors backend `ENABLE_EMPLOYEE_IMPORT`). Even when `"true"`, a backend `404` automatically hides the UI at runtime. |

> **Security rule:** Never place `ADMIN_SIGNUP_KEY`, `INTERNAL_API_KEY`, or any backend secret in `VITE_*` variables — Vite embeds `VITE_*` values directly into public client bundles.

### NPM Scripts (`frontend/package.json`)

| Script | Command | Purpose |
| --- | --- | --- |
| `npm run dev` | `vite` | Starts local dev server on `http://localhost:5173` with `/api` proxy |
| `npm run build` | `vite build` | Builds optimized production bundle into `dist/` |
| `npm run preview` | `vite preview` | Previews the built `dist/` bundle locally |
| `npm run lint` | `eslint .` | Runs ESLint across all JS/JSX files |
| `npm test` | `vitest run` | Runs the Vitest + React Testing Library + MSW offline test suite |

---

## 8. Local Development Setup & Verification

### Prerequisites

- **Node.js 20+** (tested on Node 24)
- Running **`node-backend`** on `http://127.0.0.1:5000` (with `CORS_ORIGIN=http://localhost:5173` and `NODE_ENV=development`)
- Running **`ai-service`** on `http://127.0.0.1:8000` (needed for PDF ingestion and RAG chat)

### Windows (PowerShell)

```powershell
cd frontend
npm install
Copy-Item .env.example .env
# Optional: set VITE_ENABLE_EMPLOYEE_IMPORT=true only if backend ENABLE_EMPLOYEE_IMPORT=true

npm run dev      # http://localhost:5173
npm run lint     # ESLint check
npm run build    # Production build -> dist/
```

### Linux / macOS

```bash
cd frontend
npm install
cp .env.example .env
# Optional: set VITE_ENABLE_EMPLOYEE_IMPORT=true only if backend ENABLE_EMPLOYEE_IMPORT=true

npm run dev      # http://localhost:5173
npm run lint     # ESLint check
npm run build    # Production build -> dist/
```

### Quick Verification Checklist

1. **Dev server & proxy:** With `node-backend` running, open `http://localhost:5173/health` and `http://localhost:5173/ready` (or run `curl http://localhost:5173/health` and `curl http://localhost:5173/ready`) and confirm `200` JSON responses (`ok` and `ready`).
2. **Sign-in screen:** Visit `http://localhost:5173/login`, confirm the **Employee / Admin** toggle renders cleanly, test the **Dark / Light** toggle (top-right), and confirm there is no signup page.
3. **Production build & lint:** Confirm `npm run lint` reports 0 errors/warnings and `npm run build` exits `0` cleanly.
