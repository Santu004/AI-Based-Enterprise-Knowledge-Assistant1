# Frontend Build Plan – Enterprise Knowledge Assistant

Nov 23, 2026 · @Sayan

## 1. Backend reality check

The plan below is built only on features that exist in the code today: cookie-based auth for two roles (admin, employee), employee onboarding, and RAG chat with source citations. The browser talks **only** to the Node backend (`/api`); the Python AI service is internal and is never called from the frontend.

| Area | Method + path | Who | Body / returns |
| --- | --- | --- | --- |
| Auth | POST `/api/auth/admin/signup` | public | `{company_name, name, email, password}` → `{message, adminId}` |
| Auth | POST `/api/auth/{admin\|employee}/login` | public | `{loginType, email, password}` → sets httpOnly cookies `accessToken` (15 min) and `refreshToken` (7 days); returns `{message, requiresPasswordReset}` |
| Auth | POST `/api/auth/{role}/refresh` | cookie | no body; rotates both cookies |
| Auth | POST `/api/auth/{role}/logout` | cookie | clears cookies |
| Auth | POST `/api/auth/{role}/forgot-password` | public | `{loginType, email}` → emails a 6-digit OTP (valid 10 min) |
| Auth | POST `/api/auth/{role}/verify-otp` | public | `{loginType, email, otp}` → `{resetToken}` (valid 10 min) |
| Auth | POST `/api/auth/{role}/reset-password` | public | `{loginType, email, newPassword}` plus **either** `currentPassword` (first login) **or** `resetToken` (forgot flow), never both |
| Employees | POST `/api/employees` | none (see gaps) | `{empId, department, name, email}` → `{employeeId, name, email, department, temporaryPassword}` |
| Employees | POST `/api/employees/import` | none (see gaps) | multipart field `file` (.xlsx/.xls, columns `empId, department, name, email`) → `{message, result}` with created and failed rows |
| Chat | POST `/api/chats` | logged in | `{title?, documentId?}` → `{chat}` |
| Chat | GET `/api/chats` | logged in | → `{chats[]}` newest first |
| Chat | GET `/api/chats/:chatId` | logged in | → `{chat, messages[]}` oldest first |
| Chat | POST `/api/chats/:chatId/message` | logged in | `{content}` → `{userMessage, assistantMessage}`; `assistantMessage.sources` is `[{document_id, filename, page}]`; can take up to 120 s |

Errors: chat endpoints return `{success:false, message}` with 400/401/404/500; auth and employee endpoints go through the global handler and return **status 500** with `{success:false, message}` for every failure (wrong password included), so the UI must show `message` and not rely on status codes there.

## 2. Backend gaps to close first (Phase 0)

The UI cannot be completed against the backend as it stands: admins have no way to upload documents, and the browser cannot learn who is logged in. These are small Node changes; the agent does them before building the screens that depend on them. Anything marked *optional* can be skipped without blocking the core product.

| # | Gap found in code | Why the UI needs it | Minimal change |
| --- | --- | --- | --- |
| 1 | No document routes in Node. The `Document` model and the Python `/ingest` and `DELETE /documents/:id` exist, but nothing exposes them. | Admin knowledge-base page. | `POST /api/documents` (multipart PDF → Cloudinary → save `Document` as `processing` → call AI `/ingest` → set `completed` or `failed`), `GET /api/documents` (return `_id, filename, status, createdAt, cloudinaryUrl`), `DELETE /api/documents/:id` (AI delete, Cloudinary, Mongo). Admin only; employees may call GET and only see `completed`. |
| 2 | No `GET /api/auth/me`; cookies are httpOnly and login returns no user. | The app must know role, name and `isFirstLogin` on every page load. | Add `GET /api/auth/me` → `{id, role, name, email, department?, isFirstLogin?}`. Also return `role` from login. |
| 3 | `/api/employees` and `/api/employees/import` have no auth. | Admin-only screens; anyone can currently create users. | Apply `authenticateUser` plus a small `requireAdmin` role check. |
| 4 | No CORS and no cookie settings for another origin. | Frontend on `localhost:5173`, API on the `PORT` in `.env`. | Dev: use the Vite proxy so cookies stay same-origin. Prod: serve behind one domain, or add `cors({origin, credentials:true})`. |
| 5 | Chat has no rename or delete; chat list has no last-message preview. | Sidebar history. *Optional.* | `PATCH /api/chats/:id {title}`, `DELETE /api/chats/:id`. Until then the UI hides rename and delete. |
| 6 | No list of employees. *Optional.* | Admin people table after import. | `GET /api/employees` and `PATCH /api/employees/:id {isActive}`. Until then show only the result of the last create or import. |
| 7 | Email sending of credentials is commented out in `employee.service.js`. | Admin must hand over the temporary password. | None; the UI shows `temporaryPassword` once with a copy button and a warning that it will not be shown again. |

Two behaviours the UI must design around rather than change: there is **no streaming** (the answer arrives whole after up to 120 s), and source `page` values appear to be zero-based (the code's own examples show `page: 0`), so display `page + 1`.

### Phase 0 implementation spec (all inside `node-backend`)

The Python AI service needs no change; keep it bound to `127.0.0.1` because only Node calls it.

| File | Change |
| --- | --- |
| `package.json` | Add the `cors` package. |
| `src/config/envConfig.js` and `.env` | Add `AI_SERVICE_URL` (default `http://127.0.0.1:8000`, currently hard-coded in `ai.service.js`) and `CLIENT_ORIGIN` (default `http://localhost:5173`). |
| `src/server.js` | `app.use(cors({ origin: CLIENT_ORIGIN, credentials: true }))` before the routes; add `GET /health`; mount `app.use("/api/documents", documentRoutes)`. |
| `src/middleware/role.middleware.js` (new) | `requireRole(...roles)`: respond 403 `{success:false, message:"Forbidden"}` unless `req.user.role` is allowed (the access token already carries `role`). |
| `src/middleware/upload.middleware.js` | Add `uploadPdf`: memory storage, field `file`, accept only `.pdf` with `application/pdf`, 20 MB limit. |
| `src/routes/employee.route.js` | Put `router.use(authenticateUser, requireRole("admin"))` before both routes. |
| `src/routes/auth.route.js`, `auth.controller.js`, `auth.service.js` | Add `GET /api/auth/me` (behind `authenticateUser`): load `Admin` or `Employee` by `req.user.userId` and `role`; return `{id, role, name, email, company_name?, empId?, department?, isFirstLogin?}` and never `passwordHash`. Also add `role` to the login response. |
| `src/models/document.schema.js` | Add `cloudinaryPublicId` and `errorMessage`; fix `uploadedBy` to reference `"admin"` (it says `"AdminUser"`, which is not a registered model). |
| `src/services/cloudinary.service.js` | Add `uploadPdfToCloudinary(buffer)` (resource type `raw`, folder `knowledge-documents`) and `deletePdfFromCloudinary(publicId)`, reusing the Excel versions' pattern. |
| `src/services/ai.service.js` | Add `ingestDocument({fileUrl, documentId, filename})` → `POST {AI_SERVICE_URL}/ingest` with `{file_url, document_id, filename}` (10-minute timeout), and `deleteDocumentVectors(documentId)` → `DELETE {AI_SERVICE_URL}/documents/:id`. |
| `src/services/document.service.js`, `controllers/document.controller.js`, `routes/document.route.js` (new) | The three routes below. |
| `src/services/chat.service.js` | In `createChat`, when `documentId` is given, check the document exists and is `completed`; otherwise return 400. |

| Route | Access | Behaviour |
| --- | --- | --- |
| `POST /api/documents` | admin | `uploadPdf`, upload to Cloudinary, create the `Document` as `processing` with `uploadedBy = req.user.userId`, reply **202** `{success, document}` immediately, then run `ingestDocument` in the background. On success set `completed`; on error set `failed` and store `errorMessage`. It does not wait because ingestion can take minutes. |
| `GET /api/documents` | any logged-in user | `{success, documents[]}` newest first with `_id, filename, status, cloudinaryUrl, errorMessage, createdAt`. Employees receive only `completed` documents and no `errorMessage`. |
| `DELETE /api/documents/:id` | admin | Delete the vectors through the AI service first; if that fails return 502 and keep the record. Then delete the Cloudinary file and the Mongo record and return `{success, message}`. |

Two safeguards: on server start, mark any document still `processing` for more than 15 minutes as `failed` (a restart kills the background job); and validate `:id` with `mongoose.isValidObjectId`.

**Recommended, not blocking:** add a small `AppError(message, status)` class so wrong passwords return 401 and bad input 400 instead of 500. The UI already works with either because it only reads `message`. **Optional later:** `PATCH /api/chats/:id {title}`, `DELETE /api/chats/:id` (also delete its messages), `GET /api/employees`, `PATCH /api/employees/:id {isActive}`.

**Phase 0 check:** log in as admin; upload a PDF and watch `GET /api/documents` go from `processing` to `completed`; ask a question through a chat; delete the document and confirm the AI service no longer cites it; confirm an employee cookie gets 403 on `POST /api/employees`.

## 3. Stack and tools for a cool UI

The plan keeps what the old frontend already used (Vite, React 19, Tailwind v4, axios, react-router, lucide) and rebuilds it in plain JavaScript (JSX, no TypeScript). The old `src` is deleted; only config files worth keeping (Vite, Tailwind, `.env.example`) are carried over.

| Purpose | Choice | Role in this app |
| --- | --- | --- |
| Build / language | Vite + React 19 + JavaScript (JSX) | JSDoc typedefs for API shapes; oxlint + Prettier |
| Routing | react-router v7 | Role-guarded routes |
| Server state | TanStack Query | Chats, messages, documents; cache, retries, optimistic updates |
| UI state | Zustand | Theme, sidebar, sources panel, current user |
| Forms + validation | React Hook Form + Zod | Login, OTP, reset, employee forms |
| HTTP | axios (`withCredentials`) | One client with a single-flight refresh interceptor |
| Components | shadcn/ui (Radix + Tailwind v4, initialised in JS mode with tsx set to false so components are .jsx) | Accessible primitives that the project owns and can restyle |
| Animation | Motion (formerly Framer Motion) | Message entrance, page transitions, panels |
| Toasts | Sonner | Success and error feedback |
| Markdown answers | react-markdown + remark-gfm + rehype-highlight | Tables, lists and code in answers |
| File upload | react-dropzone | PDF and Excel drag-and-drop with progress |
| Tables | TanStack Table | Documents and import results |
| Command palette | cmdk | `Ctrl/Cmd+K`: jump to chats, start new chat, switch theme |
| Mobile sheets | Vaul | Sources and sidebar as drawers on phones |
| PDF preview | react-pdf or an iframe with `#page=N` | Open the cited page from a source chip |
| Tests | Vitest, Testing Library, MSW, Playwright | Unit, mocked-API and end-to-end checks |

**Tools to make it look special** (inspiration and copy-paste parts, not dependencies):

| Tool | Use it for |
| --- | --- |
| Claude Design (Design artifact) or Figma | Mock the login, chat and admin screens before coding |
| v0 by Vercel | Prompt-to-component drafts in shadcn style |
| Magic UI, Aceternity UI, React Bits | Animated gradient text, border beams, shimmer, aurora backgrounds, marquee |
| 21st.dev | Community shadcn components to adapt |
| Realtime Colors, Coolors | Test the palette on a live mock before committing |
| LottieFiles with lottie-react | Small animated empty states and success moments |
| unDraw, Storyset | Flat illustrations for empty states |
| Haikei, Mesh gradient generators | Aurora background for the login page |
| canvas-confetti | One celebratory burst when an Excel import finishes cleanly |

Choose at most one animated-effects source (for example Magic UI) so the look stays consistent.

## 4. Design direction

A calm, modern AI workspace in the spirit of Linear and Perplexity: quiet neutral surfaces, one confident accent, and motion used only where it explains something.

- **Themes:** light and dark, defaulting to the system setting, switchable from the top bar. All colors are CSS variables declared in Tailwind v4 `@theme`; no hard-coded hex in components.
- **Palette:** neutral slate surfaces; accent indigo-to-violet (about `#6366F1` → `#8B5CF6`); success emerald, warning amber, danger rose. Text and controls meet WCAG AA contrast in both themes.
- **Type:** Inter Variable for UI, JetBrains Mono for IDs, citations and code. Body 15–16 px, generous line height in chat (1.6).
- **Shape and depth:** 12 px radius on cards, 8 px on controls, 1 px hairline borders, soft low shadows. Glass blur only on the top bar and command palette.
- **Motion:** 150–250 ms ease-out. Messages fade and rise 8 px; lists stagger; page changes cross-fade. Everything honours `prefers-reduced-motion`.
- **Signature moments:** an animated aurora gradient behind the login card; a shimmering "thinking" line with staged labels; source chips that preview on hover; the command palette; a confetti burst on a clean employee import.
- **Layout:** left sidebar (chats), center content, optional right sources panel on desktop. On phones the sidebar and sources become drawers.
- **Voice:** short, friendly microcopy; every empty, loading and error state is designed, never a blank area or raw error text.

## 5. Project structure and API layer

Organise by feature so each screen's components, hooks and API calls live together.

```
frontend/
  vite.config.js          proxy /api -> http://localhost:<node PORT>
  jsconfig.json           path alias @ -> src
  components.json         shadcn config with tsx: false
  .env.example            VITE_API_BASE_URL=/api
  src/
    main.jsx
    app/                  router.jsx, providers.jsx, guards (RequireAuth.jsx, RequireRole.jsx)
    api/                  client.js, types.js (JSDoc typedefs), auth.api.js, chats.api.js,
                          documents.api.js, employees.api.js
    features/
      auth/               Login, ForgotPassword, VerifyOtp, ResetPassword,
                          FirstLoginReset, AdminSignup, useAuth.js, authStore.js
      chat/               ChatPage, ChatSidebar, MessageList, MessageBubble,
                          Composer, ThinkingIndicator, SourceChip, SourcesPanel,
                          DocumentScopePicker, hooks.js
      documents/          DocumentsPage, UploadDropzone, DocumentTable,
                          StatusBadge, PdfPreviewSheet
      employees/          EmployeesPage, AddEmployeeDialog, ImportExcelDialog,
                          ImportResultTable, CredentialReveal
      admin/              AdminOverviewPage
      settings/           SettingsPage
    components/ui/        shadcn primitives (.jsx)
    components/           AppShell, Sidebar, TopBar, CommandPalette,
                          EmptyState, ThemeToggle, Logo
    lib/                  cn.js, format.js, motion.js
    styles/globals.css    design tokens
    test/                 MSW handlers, fixtures
```

API layer rules:

- One axios instance: `baseURL` from `VITE_API_BASE_URL` (default `/api`), `withCredentials: true`, 130 s timeout (the AI call can take 120 s).
- Response interceptor: on a 401 from any non-auth endpoint, call `/auth/{role}/refresh` once (a single shared promise so parallel requests do not each refresh), then retry the original request. If refresh fails for any reason (the backend returns 500 for an invalid token) treat the user as logged out: clear the cache, go to `/login`.
- Errors are normalised into one `ApiError {message, status}` read from `response.data.message`. Components never read raw axios errors.
- Shapes mirror the backend exactly and are documented as JSDoc typedefs in api/types.js: `Chat {_id, employeeId, title, documentId?, createdAt, updatedAt}`, `Message {_id, chatId, role: 'user'|'assistant', content, sources: Source[], createdAt}`, `Source {document_id, filename, page}`, `DocumentItem {_id, filename, status: 'processing'|'completed'|'failed', cloudinaryUrl, createdAt}`.
- TanStack Query keys: `['me']`, `['chats']`, `['chat', id]`, `['documents']`. No mock data and no "is backend online" fallbacks in production code; tests use MSW instead.

## 6. Auth and routing rules

| Route | Access | Purpose |
| --- | --- | --- |
| `/login` | public | One page with an Employee / Admin switch that sets `loginType` |
| `/admin/signup` | public | Create the company admin (linked quietly from the login page) |
| `/forgot-password`, `/verify-otp`, `/reset-password` | public | OTP password recovery |
| `/first-login` | employee with `isFirstLogin` | Forced password change |
| `/app`, `/app/chat/:chatId`, `/app/settings` | employee | Assistant |
| `/admin`, `/admin/documents`, `/admin/employees` | admin | Management |

Behaviour:

1. **Boot:** call `GET /auth/me` (Phase 0). Show a branded splash skeleton meanwhile. 401 means logged out; otherwise store the user and route by role. A user opening a route of the other role is redirected to their own home.
2. **Login:** send `{loginType, email, password}`. On success fetch `me`. If login returned `requiresPasswordReset: true`, go to `/first-login` before anything else.
3. **First-login reset:** call reset-password with `currentPassword` (the temporary password just typed, held in memory only, never in storage) and `newPassword`. Then continue to `/app`.
4. **Forgot password:** email → `forgot-password`; OTP screen (six separate digit boxes, 10-minute countdown, resend) → `verify-otp` returns `resetToken` held in memory → `reset-password` with `resetToken` and `newPassword` → back to login with a success toast. Never send `currentPassword` and `resetToken` together.
5. **Logout:** POST logout, clear the query cache and stores, go to `/login`.
6. **Session expiry mid-chat:** refresh silently; if that fails, show a toast and keep the unsent text in the composer so nothing is lost.
7. **Password rule:** the backend enforces none, so the UI requires at least 8 characters with a strength meter, as a client-side guard only.
8. **Admins and chat:** chats are owned by employees in the backend, so admins do not get a chat screen in v1.

## 7. Screens

Every screen needs loading (skeleton), empty, error and success states. Chat is detailed in section 8.

| Screen | Route | What it shows | API |
| --- | --- | --- | --- |
| Login | `/login` | Aurora background, centered glass card, Employee / Admin segmented switch, show-password toggle, "Forgot password?" link, inline error from `message` | `POST login`, then `GET me` |
| Recovery | `/forgot-password` → `/verify-otp` → `/reset-password` | Three-step stepper, OTP boxes with countdown and resend, password strength meter | `forgot-password`, `verify-otp`, `reset-password` |
| First login | `/first-login` | Welcome message, explains the password was temporary, new + confirm password | `reset-password` with `currentPassword` |
| Admin sign-up | `/admin/signup` | Company name, name, email, password | `POST admin/signup` |
| Chat | `/app`, `/app/chat/:chatId` | See section 8 | `chats` endpoints |
| Admin overview | `/admin` | Four stat cards computed from the documents list (total, ready, processing, failed), quick actions "Upload document" and "Add employees", and a list of the latest uploads. No invented analytics. | `GET documents` |
| Admin documents | `/admin/documents` | Drag-and-drop PDF zone with progress; table of filename, status badge, uploaded date, actions (preview, delete with confirm). While any row is `processing`, refetch every 3 s; a failed row offers delete. | `GET/POST/DELETE documents` |
| Admin employees | `/admin/employees` | "Add employee" dialog (empId, name, email, department) and "Import Excel" dialog. After a single add, show the `temporaryPassword` **once** with copy and a clear warning. After an import, show a result table: created rows with `emailStatus` (`sent` / `pending` / `failed`, plus `emailReason`) and failed rows with `row` and `reason`. Import does not return passwords, so for `failed` email status tell the admin to contact the employee. Confetti only when there are no failed rows. | `POST employees`, `POST employees/import` |
| Settings | `/app/settings`, `/admin/settings` | Profile card (from `me`), theme choice, change password (reset-password with `currentPassword`), log out | `me`, `reset-password`, `logout` |

Upload rules: documents accept PDF only (the pipeline loads PDFs); employee import accepts `.xlsx` and `.xls` only, with the expected column header `empId, department, name, email` shown above the dropzone.

## 8. Chat experience

This is the product's main screen, so it gets the most polish. Layout on desktop: chat list on the left, conversation in the middle, sources panel on the right (collapsible).

**Sidebar**

- "New chat" button, then chats from `GET /chats` grouped by Today, Yesterday, Previous 7 days, Older (by `updatedAt`), with a search box that filters by title.
- A chat created without a title is called "New Chat"; after the first answer, the UI shows the first 40 characters of the first question as its display title (until a rename endpoint exists).
- A small chip marks chats scoped to one document.

**Starting a chat**

- Empty state: greeting with the employee's first name, four suggested prompts, and a **document scope picker** ("All company documents" or one document, from `GET /documents`). The choice becomes `documentId` in `POST /chats`.
- The chat is created lazily on the first send, then the message is posted to it; the URL changes to `/app/chat/:chatId`.

**Sending and waiting** (no streaming exists, so the UI fakes nothing about the backend)

1. Show the user's bubble immediately (optimistic), clear the composer, disable send.
2. Show an assistant placeholder with a shimmering "thinking" line whose labels rotate on a timer: "Searching your documents…", "Reading the best matches…", "Writing the answer…". Label these as timed hints, not real progress.
3. When `assistantMessage` arrives, reveal the text with a fast typewriter or word-fade effect (skippable by click), then fade in source chips.
4. On failure, mark the user bubble with a retry button and keep the text; show the server `message`. After 60 s show "Still working…"; the request times out at 120 s.

**Answer rendering**

- Render Markdown (lists, tables, code) safely; copy button on each answer; thumbs up/down are **not** included because the backend cannot store them.
- If the answer says the information is not in the company documents (the fallback case), show a muted "Not found in documents" note and no source chips.

**Sources**

- Chips under each answer: file icon, filename, `Page N` where N = `page + 1`. Duplicates by document and page are already removed by the backend.
- Hover shows a small card; click opens the right-hand sources panel (a bottom sheet on phones) listing all sources of that answer, with "Open PDF at page N" using the document's `cloudinaryUrl` and `#page=N`. If the document no longer exists, show the chip as disabled with "Document removed".

**Composer**

- Auto-growing textarea, Enter to send, Shift+Enter for a new line, character counter near a sensible limit, disabled state while waiting, focus restored after each answer.
- Scroll behaviour: stick to the bottom unless the user has scrolled up, then show a "Jump to latest" pill.

**Command palette (`Ctrl/Cmd+K`):** search chats, start a new chat, toggle theme, open settings, log out.

## 9. Build phases

The agent works top to bottom and does not start a phase until the previous one passes its check.

1. **Phase 0: backend gaps.** Implement gaps 1–4 from section 2 (follow its file-by-file spec) in `node-backend` (documents routes, `/auth/me`, `requireAdmin`, dev proxy or CORS). Check: with curl or a REST client, admin can upload a PDF and see it become `completed`, and `me` returns the role.
2. **Phase 1: foundation.** Delete the old `frontend/src`. Remove the TypeScript config (tsconfig\*.json) and rename vite.config.ts to vite.config.js. Scaffold Vite + React (JavaScript), Tailwind v4 tokens, shadcn/ui, theme toggle, router with guards, axios client with refresh, MSW setup. Check: app builds, dark/light switch works, guards redirect correctly.
3. **Phase 2: authentication.** Login (both roles), logout, boot via `me`, first-login reset, forgot/OTP/reset, admin sign-up. Check: every flow works against the real backend and shows server error messages.
4. **Phase 3: employee chat.** Sidebar, empty state with scope picker, composer, send/wait/reveal flow, Markdown answers, source chips, sources panel, history loading, retry. Check: ask a question about an uploaded PDF, see the answer with the right filename and page; reload and see the same history.
5. **Phase 4: admin.** Overview, documents (upload, polling status, delete, preview), employees (add, import with result tables, credential reveal). Check: upload and delete a PDF; import `employees_10.xlsx` from the repo and see created and failed rows.
6. **Phase 5: polish.** Aurora login, motion pass, command palette, skeletons and empty states everywhere, responsive drawers, keyboard and focus review, `prefers-reduced-motion`, favicon and metadata.
7. **Phase 6: quality.** Vitest tests for the API client (refresh single-flight) and forms; Playwright flows for login, chat and upload; fix lint and type errors; short README with run instructions.

Optional later: chat rename/delete, employee list with activate/deactivate, streaming answers (needs Python and Node changes), admin chat preview.

## 10. Rules and acceptance checklist for the agent

**Rules**

- Read `node-backend/src/routes`, `controllers` and `services` before coding any API call; the table in section 1 is a summary, the code is the truth.
- Never call the Python AI service from the browser. Never store tokens or passwords in `localStorage`; auth lives only in httpOnly cookies.
- Do not invent features the backend lacks (ratings, analytics, streaming, rename). If a screen needs one, hide it and list it under "Optional later".
- Use design tokens and shadcn primitives; no inline hex colors, no one-off CSS files.
- JavaScript only (`.js` and `.jsx`, no TypeScript files). Describe every API shape with a JSDoc `@typedef` and validate form input with Zod. Keep `.env` secrets out of the frontend; only `VITE_API_BASE_URL` is read.
- Commit after each phase with a clear message.

**Done means**

- [ ] Admin can sign up, log in, upload a PDF and see it move from processing to completed.
- [ ] Admin can add one employee (temporary password shown once) and import an Excel file with a clear created/failed report.
- [ ] Employee logs in, is forced through first-login reset, then reaches chat.
- [ ] Forgot-password with OTP works end to end.
- [ ] Employee can start a chat (all documents or one document), get an answer with sources, reload, and see the full history.
- [ ] Expired access token refreshes silently; a dead session returns to login without losing the draft.
- [ ] Every screen has loading, empty and error states and works at 375 px width.
- [ ] Light and dark themes both pass contrast checks; keyboard-only use works; reduced motion is respected.
- [ ] `npm run build`, lint and tests pass with no warnings.
