# Enterprise Knowledge Assistant — `node-backend`

The `node-backend` service is the **Express 5 BFF (Backend-for-Frontend) and API gateway** for the AI-Based Enterprise Knowledge Assistant.

It handles authentication, role-based access control (RBAC), strict multi-tenant company isolation, rate limiting, private authenticated PDF storage and proxy streaming, employee onboarding (single + feature-flagged `.xlsx` bulk import), chat persistence, and service-to-service orchestration with the Python `ai-service`.

---

## 1. Overview & Architecture

```mermaid
flowchart LR
    FE["React Frontend<br/>(Same-origin cookies + /api proxy)"]
    Node["node-backend<br/>(Express 5 Gateway)"]
    Mongo[("MongoDB<br/>(Mongoose 9)")]
    Redis[("Redis<br/>(Local or Redis Cloud)")]
    Cloud["Cloudinary<br/>(raw + authenticated PDFs)"]
    SMTP["SMTP Server<br/>(Nodemailer)"]
    AI["ai-service<br/>(FastAPI + LangGraph)"]

    FE -- "HTTPS + HttpOnly Cookies<br/>/api/auth, /api/employees,<br/>/api/documents, /api/chats" --> Node
    Node -- "Users, Companies, Docs,<br/>Chats, Messages" --> Mongo
    Node -- "Refresh Tokens, OTPs, Reset Grants,<br/>Rate Limits, Chat Locks (Lua)" --> Redis
    Node -- "Authenticated Upload / Signed URL<br/>(<= 600s) / Stream / Delete" --> Cloud
    Node -- "Temp Password Invites & OTP Emails" --> SMTP
    Node -- "POST /ingest, POST /query,<br/>DELETE /documents/:id<br/>Header: X-Internal-Key + X-Request-ID" --> AI
    AI -- "PATCH /api/internal/documents/:id/status<br/>Header: X-Internal-Key + X-Request-ID" --> Node
```

---

## 2. Tech Stack & Folder Structure

### Exact Dependencies (`package.json`)

| Package | Version | Role |
| --- | --- | --- |
| `express` | `^5.2.1` | HTTP server & routing (ESM `"type": "module"`) |
| `mongoose` | `^9.9.3` | MongoDB ODM, schemas, partial unique & compound indexes |
| `redis` | `^6.2.1` | Redis client for tokens, OTPs, rate limits, and chat locks (Lua `eval`) |
| `jsonwebtoken` | `^9.0.3` | Short-lived access JWT (`15m`) and rotating refresh JWT (`7d`) |
| `bcrypt` | `^6.0.0` | Password hashing (`SALT_ROUNDS = 12`) and constant-time comparison |
| `zod` | `^4.6.7` | Request `params` / `query` / `body` schema validation |
| `multer` | `^2.2.0` | PDF disk uploads (`20 MB`) and `.xlsx` memory uploads (`2 MiB`) |
| `cloudinary` | `^2.10.1` | Authenticated `raw` PDF upload, `private_download_url`, and destroy |
| `xlsx` | `0.20.3` (SheetJS CDN) | In-memory `.xlsx` parsing for bulk employee import (no legacy `.xls`) |
| `nodemailer` | `^9.0.5` | SMTP delivery for temporary credentials and OTP codes |
| `axios` | `^1.19.0` | `ai-service` requests (retries/timeouts) and private PDF stream proxy |
| `helmet` | `^8.3.0` | Security headers (incl. `frame-ancestors 'self'`) |
| `cors` | `^2.8.6` | Allow-listed origins with `credentials: true` |
| `cookie-parser` | `^1.4.7` | Reads `accessToken` and `refreshToken` cookies |
| `dotenv` | `^17.4.2` | Loads environment variables from `.env` |

*(Also lists `crypto` `^1.0.1` in `package.json`; runtime security helpers import Node's built-in `node:crypto` / `crypto`.)*

### Tracked Source Structure

```text
node-backend/
├── package.json                        # Scripts (start, dev, test) & ESM dependencies
├── .env.example                        # Environment variable template (no real secrets)
├── README.md                           # This documentation
├── scripts/
│   ├── migrate_company.js              # One-off multi-company backfill & optional --reingest
│   └── backfill_temp_expiry.js         # One-time tempPasswordExpiresAt backfill (dry-run default)
└── src/
    ├── server.js                       # Express app bootstrap, middleware, /health, /ready, error handler
    ├── config/
    │   ├── envConfig.js                # Parsed env config + validateStartupConfig()
    │   ├── mongoDB.js                  # Mongoose connection helper
    │   ├── redisDB.js                  # Redis client setup (host/port/username/password)
    │   ├── cloudinary.js               # Cloudinary v2 SDK config
    │   └── mail.js                     # Nodemailer transporter & buildMailTransportOptions()
    ├── models/
    │   ├── company.schema.js           # Company tenant model
    │   ├── admin.schema.js             # Admin user model (company-scoped, global unique email)
    │   ├── employee.schema.js          # Employee user model (unique {companyId, empId}, global email)
    │   ├── document.schema.js          # Document model + partial unique filename/hash indexes
    │   ├── chat.schema.js              # Chat thread model (optional pinned documentId)
    │   └── messages.schema.js          # Message model (role, content, sources, status)
    ├── routes/
    │   ├── auth.route.js               # /api/auth/* (15 endpoints)
    │   ├── employee.route.js           # /api/employees/* (4 endpoints, admin-only + flagged /import)
    │   ├── document.route.js           # /api/documents/* (5 endpoints)
    │   ├── chat.route.js               # /api/chats/* (6 endpoints)
    │   └── internal.route.js           # /api/internal/documents/:id/status (1 endpoint)
    ├── controllers/
    │   ├── auth.controller.js          # Server-bound loginType, HttpOnly cookies, auth responses
    │   ├── employee.controller.js      # Employee CRUD + in-memory .xlsx magic-byte check
    │   ├── document.controller.js      # Upload, list/detail, inline PDF stream proxy, delete, callback
    │   └── chat.controller.js          # Chat CRUD, per-message doc scope, sendMessage status mapping
    ├── services/
    │   ├── auth.service.js             # Company bootstrap, login, Lua refresh/OTP/reset, anti-enum
    │   ├── employee.service.js         # Pagination/search/filter, deactivation, .xlsx bulk import
    │   ├── document.service.js         # D13 duplicate guard, serialization, stale sweep, proxy stream
    │   ├── chat.service.js             # Cursor pagination, Redis lock, history pairing, auto-title
    │   ├── ai.service.js               # X-Internal-Key, X-Request-ID, timeouts, retry rules
    │   ├── cloudinary.service.js       # Authenticated raw PDF upload, signed URL (<= 600s), destroy
    │   ├── email.service.js            # HTML-escaped credential invite emails
    │   └── admin.service.js            # Commented-out legacy stub (no active code)
    ├── middleware/
    │   ├── auth.middleware.js          # authenticateUser (live DB + sv check), requireAdmin, signup key
    │   ├── internalAuth.middleware.js  # verifyInternalKey (constant-time X-Internal-Key)
    │   ├── rateLimit.middleware.js     # Atomic Lua INCR+EXPIRE rate limiters
    │   ├── requestId.middleware.js     # X-Request-ID validation/generation + 1-line access log
    │   ├── upload.middleware.js        # Multer PDF (disk, 20 MB) & Excel (memory, 2 MiB) + magic bytes
    │   ├── validate.middleware.js      # Zod validator ("field: message; ..." 400 errors, Express 5 safe)
    │   └── role.middleware.js          # Generic requireRole(...roles) helper (unused by current routes)
    ├── validators/
    │   ├── auth.validator.js           # Zod schemas for signup, create admin, login, OTP, reset
    │   ├── employee.validator.js       # Zod schemas for employee create/list/params/status
    │   ├── document.validator.js       # Zod schemas for document ID params & list pagination
    │   └── chat.validator.js           # Zod schemas for chat create/message/rename/pagination
    └── utils/
        ├── AppError.js                 # Operational HTTP error class (statusCode, isOperational=true)
        ├── jwt.js                      # Access (15m) / Refresh (7d) sign & verify + isValidSessionVersion
        ├── hash.js                     # bcrypt hash & compare (12 rounds)
        ├── generatePassword.js         # 12-char crypto temp password + 7-day TEMP_PASSWORD_TTL_MS
        ├── passwordPolicy.js           # >= 12 code points, <= 72 UTF-8 bytes, common blocklist
        └── commonPasswords.js          # Bundled offline lowercase Set (common password blocklist)
```

---

## 3. Authentication, RBAC & Multi-Tenancy Architecture

### Roles & Permission Boundaries

| Capability | `admin` | `employee` |
| --- | --- | --- |
| Sign in, refresh, logout, forgot/reset password, `GET /api/auth/me` | Yes | Yes |
| Create co-admin (`POST /api/auth/admin/create`) | Yes (own company) | No (`403`) |
| List/create/activate/deactivate/import employees (`/api/employees*`) | Yes (own company) | No (`403`) |
| Upload or delete PDF documents (`POST`/`DELETE /api/documents*`) | Yes (own company) | No (`403`) |
| List/view/download documents | All statuses (incl. `error` code) | `completed` only (no `error`; `403` on non-completed download, `404` on list/detail) |
| Create/list/view/rename/delete chats & send messages | Own chats in own company | Own chats in own company |

### Company Bootstrap vs. In-App Creation

- **First Company + First Admin (Owner-Only):** `POST /api/auth/admin/signup` requires the `x-signup-key` header matching `ADMIN_SIGNUP_KEY` (checked via SHA-256 + `crypto.timingSafeEqual`, failing closed with `403`). It finds or creates the `Company` from `company_name`, creates an admin with an emailed 7-day temporary password, and is intentionally **never** exposed in browser UI flows.
- **Additional Co-Admins & Employees:** Authenticated admins call `POST /api/auth/admin/create` or `POST /api/employees`. Both derive `companyId` strictly from `req.user.companyId` (never from `req.body`, `req.query`, or `req.params`), auto-generate a 12-character temporary password with a 7-day expiry, and email it via SMTP.

### Cookie-Based JWT Session Lifecycle

- **Cookies (`auth.controller.js`):**
  - `accessToken`: `HttpOnly`, `SameSite=Lax`, `Secure` when `NODE_ENV === "production"`, `maxAge: 15m` (JWT expires in `15m`).
  - `refreshToken`: `HttpOnly`, `SameSite=Lax`, `Secure` when `NODE_ENV === "production"`, `maxAge: 7d` (JWT expires in `7d`, carries random `jti`).
- **Live DB Validation (`authenticateUser`):** Every protected request verifies the JWT signature and claims (`userId`, `companyId`, `role`, integer `sv >= 0`), then fetches **both** the user (`Admin`/`Employee`) and `Company` from MongoDB. Requests are rejected with `401` if the user is missing, `isActive === false`, `isFirstLogin === true`, `decoded.sv !== user.sessionVersion`, or the company is missing/inactive.
- **Atomic Refresh Rotation (`POST /api/auth/*/refresh`):** Consumes `refresh:{jti}` atomically via Redis Lua `GET_DEL_SCRIPT` (single-use — concurrent refreshes race safely and only one succeeds), re-checks live user + company state, and issues fresh rotated `accessToken` + `refreshToken` cookies. *(Frontend clients must serialize concurrent `401`s through a single-flight refresh queue.)*
- **Logout (`POST /api/auth/*/logout`):** Validates `refreshToken` cookie, deletes `refresh:{jti}` from Redis, and clears both cookies.
- **Instant Revocation:** Resetting a password or deactivating an employee (`isActive: false`) atomically increments `sessionVersion` (`$inc: { sessionVersion: 1 }`), immediately invalidating all existing access and refresh tokens across every device. Reactivating later does **not** restore old sessions.

### Password Policy, First-Login Reset & Forgot-Password OTP

- **Password Policy (`src/utils/passwordPolicy.js`):**
  - Minimum **12 Unicode code points** (`Array.from(password).length >= 12`).
  - Maximum **72 UTF-8 bytes** (`Buffer.byteLength(password, "utf8") <= 72`, bcrypt safe for emojis/multibyte scripts).
  - Checked against the bundled offline lowercase blocklist (`src/utils/commonPasswords.js`).
  - Cannot reuse the current password (`400`).
- **First-Login Forced Reset:** Both admins and employees start with `isFirstLogin: true` and `tempPasswordExpiresAt = now + 7 days`. Logging in with valid, unexpired temp credentials returns HTTP `200` `{ requiresPasswordReset: true, role }` with **zero cookies and zero Redis entries**. Expired or missing `tempPasswordExpiresAt` returns `403 "Temporary password has expired. Use Forgot password to set a new password."`.
- **Forgot-Password OTP Flow:**
  1. `forgot-password`: Acquires atomic 60s Redis cooldown (`SET ... NX EX 60`) **before** querying MongoDB; returns uniform `200 { message: "OTP sent successfully" }` for active, inactive, and unknown accounts (with dummy work + jitter) to prevent enumeration.
  2. `verify-otp`: Stores OTP hashed with a random `challengeId`; Lua `VERIFY_OTP_SCRIPT` locks out after **5 wrong attempts** (`429 "Too many attempts. Request a new OTP."`), deleting both OTP and attempt keys. Returns a 10-minute `resetToken`.
  3. `reset-password`: Consumes `password-reset:{sha256(resetToken)}` atomically via `GET_DEL_SCRIPT` **before** checking email/role, updates password, clears `isFirstLogin`/`tempPasswordExpiresAt`, and increments `sessionVersion`.

### Strict Multi-Tenancy (`companyId`)

- Every JWT includes `companyId` (string); `authenticateUser` rejects tokens lacking `companyId` with `401`.
- All queries, updates, deletes, and AI calls filter by `req.user.companyId` — cross-company resource IDs return `404` (never leaking existence).
- `POST /api/auth/admin/login` and `POST /api/auth/employee/login` bind `loginType` server-side per route (ignoring any client-supplied `loginType`).

---

## 4. Complete API Routes Reference

All operational errors return `{ "success": false, "message": "..." }` (except fail-closed rate-limit `503`, which returns `{ "message": "..." }`). Zod validation failures from `validate.middleware.js` return `400` with `message` formatted as `field: message; field2: message2` (path-less issues use `"field"`). Every response echoes `X-Request-ID`.

### Endpoint Summary Table (33 Endpoints)

| Domain | Method | Path | Auth / Role | Rate Limit | Purpose |
| --- | --- | --- | --- | --- | --- |
| **Health** | `GET` | `/health` | Public | None | Liveness probe |
| **Health** | `GET` | `/ready` | Public | None | Readiness probe (MongoDB + Redis) |
| **Auth** | `GET` | `/api/auth/me` | Cookie (`admin`/`employee`) | None | Current user profile |
| **Auth** | `POST` | `/api/auth/admin/signup` | `x-signup-key` | `login` (10/15m IP, fail-closed) | Bootstrap company + first admin |
| **Auth** | `POST` | `/api/auth/admin/create` | Cookie (`admin`) | None | Create co-admin in caller's company |
| **Auth** | `POST` | `/api/auth/admin/login` | Public | `login` (10/15m IP, fail-closed) | Admin sign-in |
| **Auth** | `POST` | `/api/auth/admin/reset-password` | Public (currentPassword or resetToken) | `otp-reset` (5/15m IP, fail-closed) | Admin first-login/change/OTP reset |
| **Auth** | `POST` | `/api/auth/admin/refresh` | `refreshToken` cookie | None | Rotate access + refresh cookies |
| **Auth** | `POST` | `/api/auth/admin/logout` | `refreshToken` cookie | None | Revoke refresh key & clear cookies |
| **Auth** | `POST` | `/api/auth/admin/forgot-password` | Public | `otp-reset` (5/15m IP, fail-closed) | Request admin password-reset OTP |
| **Auth** | `POST` | `/api/auth/admin/verify-otp` | Public | `otp-reset` (5/15m IP, fail-closed) | Verify OTP & receive `resetToken` |
| **Auth** | `POST` | `/api/auth/employee/login` | Public | `login` (10/15m IP, fail-closed) | Employee sign-in |
| **Auth** | `POST` | `/api/auth/employee/reset-password` | Public (currentPassword or resetToken) | `otp-reset` (5/15m IP, fail-closed) | Employee first-login/change/OTP reset |
| **Auth** | `POST` | `/api/auth/employee/refresh` | `refreshToken` cookie | None | Rotate access + refresh cookies |
| **Auth** | `POST` | `/api/auth/employee/logout` | `refreshToken` cookie | None | Revoke refresh key & clear cookies |
| **Auth** | `POST` | `/api/auth/employee/forgot-password` | Public | `otp-reset` (5/15m IP, fail-closed) | Request employee password-reset OTP |
| **Auth** | `POST` | `/api/auth/employee/verify-otp` | Public | `otp-reset` (5/15m IP, fail-closed) | Verify OTP & receive `resetToken` |
| **Employees** | `POST` | `/api/employees/import` | Flag `ENABLE_EMPLOYEE_IMPORT=true` + `admin` | None | Bulk `.xlsx` employee import |
| **Employees** | `GET` | `/api/employees` | Cookie (`admin`) | None | List/search/filter/paginate employees |
| **Employees** | `POST` | `/api/employees` | Cookie (`admin`) | None | Create single employee + email invite |
| **Employees** | `PATCH` | `/api/employees/:id/status` | Cookie (`admin`) | None | Activate or deactivate (+ revoke sessions) |
| **Documents** | `POST` | `/api/documents` | Cookie (`admin`) | None | Upload PDF, dup guard, async ingest |
| **Documents** | `GET` | `/api/documents` | Cookie (`admin`/`employee`) | None | Paginated company document list |
| **Documents** | `GET` | `/api/documents/:id/download` | Cookie (`admin`/`employee`) | None | Authenticated inline PDF stream proxy |
| **Documents** | `GET` | `/api/documents/:id` | Cookie (`admin`/`employee`) | None | Document detail metadata |
| **Documents** | `DELETE` | `/api/documents/:id` | Cookie (`admin`) | None | Delete vectors + Cloudinary + DB row |
| **Chats** | `POST` | `/api/chats` | Cookie (`admin`/`employee`) | None | Create chat (optional pinned PDF) |
| **Chats** | `GET` | `/api/chats` | Cookie (`admin`/`employee`) | None | Cursor-paginated user chat list |
| **Chats** | `POST` | `/api/chats/:chatId/message` | Cookie (`admin`/`employee`) | `chat-message` (30/min user, fail-open) | Send prompt & persist RAG reply |
| **Chats** | `PATCH` | `/api/chats/:chatId` | Cookie (`admin`/`employee`) | None | Rename own chat (`1..120` chars) |
| **Chats** | `DELETE` | `/api/chats/:chatId` | Cookie (`admin`/`employee`) | None | Delete own chat + cascade messages |
| **Chats** | `GET` | `/api/chats/:chatId` | Cookie (`admin`/`employee`) | None | Chat metadata + cursor-paginated messages |
| **Internal** | `PATCH` | `/api/internal/documents/:id/status` | `X-Internal-Key` *(private only!)* | None | `ai-service` ingestion status callback |

---

### Health Endpoints

- **`GET /health`** — Public liveness check. Returns `200 { "status": "ok" }`.
- **`GET /ready`** — Public readiness check. Verifies `mongoose.connection.readyState === 1` and `Boolean(redisClient.isReady)`. Returns `200 { "status": "ready" }` or `503 { "status": "not_ready" }`.

---

### Auth Endpoints (`/api/auth`)

#### `GET /api/auth/me`
- **Auth:** `accessToken` cookie (`admin` or `employee`).
- **Response (`200`):**
  - Admin: `{ "id": "...", "role": "admin", "companyId": "...", "name": "Jane", "email": "jane@co.com" }`
  - Employee: `{ "id": "...", "role": "employee", "companyId": "...", "name": "Sam", "email": "sam@co.com", "empId": "EMP-101", "department": "Ops", "isFirstLogin": false }` *(omits `empId`/`department` if absent)*.
- **Errors:** `401`, `404`, `503`.

#### `POST /api/auth/admin/signup` *(Owner-Only Bootstrap)*
- **Auth / Header:** `x-signup-key: <ADMIN_SIGNUP_KEY>` (never expose in frontend!).
- **Rate Limit:** `loginRateLimiter` (10 req / 15 min per IP, fail-closed `503`).
- **Body (`adminSignupSchema`):** `{ "company_name": "Acme Corp", "name": "Jane Admin", "email": "jane@acme.com" }` (`company_name`: 1–120 chars; `name`: 2–100 chars; `email`: trimmed lowercased email). **No `password` accepted.**
- **Success (`201`):** `{ "message": "Admin created successfully", "adminId": "...", "companyId": "..." }`.
- **Errors:** `400`, `403` (missing/bad `x-signup-key`), `409` (admin already exists), `429`, `502` (email failed; admin rolled back), `503`.

#### `POST /api/auth/admin/create`
- **Auth:** `accessToken` cookie (`admin` only).
- **Body (`adminCreateSchema`):** `{ "name": "Alex Rivera", "email": "alex@acme.com" }` (`name`: 2–100 chars; valid email). **No `password` or `company_name` accepted.**
- **Success (`201`):** `{ "message": "Admin created successfully", "adminId": "...", "companyId": "..." }` (always caller's `companyId`).
- **Errors:** `400`, `401`, `403`, `409`, `502` (email failed; admin rolled back), `503`.

#### `POST /api/auth/admin/login` & `POST /api/auth/employee/login`
- **Rate Limit:** `loginRateLimiter` (10 req / 15 min per IP, fail-closed `503`).
- **Body (`loginSchema`):** `{ "email": "user@acme.com", "password": "..." }`. (`loginType` is bound server-side per route.)
- **Success (`200`):**
  - Normal user (sets `accessToken` + `refreshToken` cookies): `{ "message": "Login Successfully...", "requiresPasswordReset": false, "role": "admin" | "employee" }`.
  - First-login user (NO cookies set, NO Redis entry): `{ "message": "Password reset required before continuing.", "requiresPasswordReset": true, "role": "admin" | "employee" }`.
- **Errors:** `400`, `401` (`"Invalid credentials"` — uniform for unknown, wrong password, and inactive account), `403` (expired/missing temp password or missing `companyId`), `429`, `503`.

#### `POST /api/auth/admin/forgot-password` & `POST /api/auth/employee/forgot-password`
- **Rate Limit:** `otpAndResetRateLimiter` (5 req / 15 min per IP, fail-closed `503`) + per-email **60s Redis cooldown**.
- **Body (`forgotPasswordSchema`):** `{ "email": "user@acme.com" }`.
- **Success (`200`):** `{ "message": "OTP sent successfully" }` (generic anti-enumeration).
- **Errors:** `400`, `429` (cooldown or IP limit), `503`.

#### `POST /api/auth/admin/verify-otp` & `POST /api/auth/employee/verify-otp`
- **Rate Limit:** `otpAndResetRateLimiter` (5 req / 15 min per IP, fail-closed `503`) + **5 wrong-attempt lockout**.
- **Body (`verifyOtpSchema`):** `{ "email": "user@acme.com", "otp": "123456" }` (`otp`: trimmed 1–20 chars; optional `challengeId` supported in service).
- **Success (`200`):** `{ "message": "OTP verified successfully", "resetToken": "<64-hex-token>" }` (10-minute single-use token).
- **Errors:** `400` (`"OTP expired or not found"` / `"Invalid OTP"`), `429` (`"Too many attempts. Request a new OTP."` or IP limit), `503`.

#### `POST /api/auth/admin/reset-password` & `POST /api/auth/employee/reset-password`
- **Rate Limit:** `otpAndResetRateLimiter` (5 req / 15 min per IP, fail-closed `503`).
- **Body (`resetPasswordSchema`):** `{ "email": "user@acme.com", "newPassword": "..." }` plus **exactly one of** `"currentPassword"` OR `"resetToken"`. `newPassword` must pass `passwordPolicy.js`.
- **Success (`200`):** `{ "isFirstLogin": false, "message": "Password reset successfully" }` (atomically increments `sessionVersion`, revoking all active sessions).
- **Errors:** `400` (policy/reuse/both-or-neither), `401` (`"Invalid email or current password"` / `"Invalid or expired reset token"`), `403` (expired/missing temp password on `currentPassword` path), `429`, `503`.

#### `POST /api/auth/admin/refresh` & `POST /api/auth/employee/refresh`
- **Auth:** `refreshToken` cookie.
- **Success (`200`):** Rotates both `accessToken` and `refreshToken` cookies; returns `{ "message": "Access token refreshed" }`.
- **Errors:** `401` (missing/invalid/expired/replayed/revoked `sv`/inactive user or company), `503`.

#### `POST /api/auth/admin/logout` & `POST /api/auth/employee/logout`
- **Auth:** `refreshToken` cookie.
- **Success (`200`):** Deletes `refresh:{jti}` from Redis, clears both cookies, returns `{ "message": "Logged out successfully" }`.
- **Errors:** `401` (missing/invalid/expired `refreshToken`).

---

### Employees Endpoints (`/api/employees`) — Admin Only

#### `GET /api/employees`
- **Query (`listEmployeesQuerySchema`):** `page?` (int >= 1, default `1`), `limit?` (int 1–100, default `20`), `search?` (`<= 100`, regex-escaped match on `name`, `email`, `empId`), `status?` (`"active"` | `"inactive"`).
- **Success (`200`):** `{ "success": true, "employees": [...], "pagination": { "page": 1, "limit": 20, "total": 42, "totalPages": 3 } }` (`passwordHash`/`password` excluded).
- **Errors:** `400`, `401`, `403`.

#### `POST /api/employees`
- **Body (`createEmployeeSchema`):** `{ "empId": "EMP-101", "department": "Engineering", "name": "Sam Lee", "email": "sam@acme.com" }` (`empId`: string 1–64 or finite number; `department`: optional `<= 100`; `name`: 2–100; valid email). Duplicate check enforces `{ companyId, empId }` and globally unique `email`.
- **Success (`201`):** `{ "message": "Employee created successfully", "employeeId": "...", "department": "Engineering", "name": "Sam Lee", "email": "sam@acme.com", "credentialsEmailStatus": "sent" }` (never returns temp password; `department` defaults to `"NA"` in response if unset).
- **Errors:** `400`, `401`, `403`, `409` (duplicate `empId` in company or global `email`), `502` (**employee WAS created**, `credentialsEmailStatus` saved as `"failed"`).

#### `PATCH /api/employees/:id/status`
- **Params / Body:** `:id` (24-hex ObjectId) · `{ "isActive": true | false }`.
- **Success (`200`):** `{ "success": true, "message": "Employee status updated successfully", "employee": { ... } }` (`passwordHash` excluded). Setting `isActive: false` atomically increments `sessionVersion`.
- **Errors:** `400`, `401`, `403`, `404` (missing or cross-company).

#### `POST /api/employees/import` *(Feature-Flagged `.xlsx` Import — NOT CSV)*
- **Gate:** Returns **`404`** **before Multer reads the request** unless `ENABLE_EMPLOYEE_IMPORT=true`. When enabled, requires `authenticateUser` + `requireAdmin` before Multer runs.
- **Content-Type:** `multipart/form-data`, field **`file`**:
  - **`.xlsx` only** (legacy `.xls` and `.csv` are rejected with `400`).
  - Magic bytes verified as `PK\x03\x04` (`50 4B 03 04`).
  - Max file size: **2 MiB** (`413` on overflow), **1 file**, max **1,000 data rows** (`413` if exceeded).
  - Parsed **directly in memory** via SheetJS `xlsx@0.20.3` (`cellFormula: false`, `cellHTML: false`, `cellStyles: false`; no Cloudinary round-trip).
  - Expected column headers on sheet 1: `empId`, `department` (optional), `name`, `email`.
- **Success (`201`):**

```json
{
  "message": "Employees imported successfully",
  "result": {
    "message": "Employee import completed",
    "total": 3,
    "created": 2,
    "failed": 1,
    "emailFailed": 0,
    "createdEmployees": [
      { "row": 2, "employeeId": "...", "empId": "EMP-201", "name": "Asha", "email": "asha@acme.com", "emailStatus": "sent" }
    ],
    "failedEmployees": [
      { "row": 3, "empId": "EMP-202", "department": "HR", "name": "R", "email": "bad", "reason": "Name must be at least 2 characters; Invalid email address" }
    ]
  }
}
```

- **Errors:** `400` (empty/spoofed/`.xls`/no sheet), `401`, `403`, `404` (flag off), `413` (`> 2 MiB` or `> 1,000` rows), `503` (DB outage mid-import; message reports created/failed counts so far and attaches `importSummary` on the error).

---

### Documents Endpoints (`/api/documents`)

All JSON document responses use `serializeDocument(doc, { role })` — **`fileUrl`, `publicId`, `normalizedFilename`, `fileHash`, and `companyId` are never returned.** `error` is returned to `admin` only (normalized to allow-list: `NO_USABLE_CONTENT`, `INGEST_FAILED`, `INGEST_TIMEOUT`, `PROCESSING_TIMEOUT`, or `null`).

#### `POST /api/documents` (`admin` only)
- **Content-Type:** `multipart/form-data`, field **`file`** — `.pdf` extension, `mimetype === "application/pdf"`, `%PDF-` magic bytes, max **20 MB**.
- **Pre-Upload Duplicate Guard (D13):** Computes `normalizedFilename = originalname.trim().toLowerCase()` and SHA-256 hex `fileHash` (streaming disk file or hashing buffer) and checks MongoDB for `{ companyId, status: { $in: ["processing", "completed"] }, $or: [{ normalizedFilename }, { fileHash }] }` **before** uploading to Cloudinary. Duplicate filename or identical bytes return `409` with **0** Cloudinary and **0** AI calls (temp disk file always deleted in `finally`). Re-uploading after `failed` or deletion—or across a different company—succeeds. If concurrent uploads trigger MongoDB `11000`, the orphan Cloudinary asset is deleted and `409` is returned.
- **Success:**
  - `202 Accepted` (async `ai-service` queue): `{ "success": true, "document": { "_id": "...", "filename": "Policy.pdf", "size": 102400, "status": "processing", "pages": 0, "chunks": 0, "error": null, "uploadedBy": "...", "createdAt": "...", "updatedAt": "..." } }`.
  - `201 Created` (sync fallback when `ai-service` returns non-`202` with integer `chunks >= 1`).
- **Errors:** `400` (missing/non-PDF/oversized), `401`, `403`, **`409`** (duplicate filename or identical PDF bytes), `422` (sync fallback `NO_USABLE_CONTENT`), `429`, `502` (AI ingest request failed; doc saved as `failed`), `504`.

#### `GET /api/documents` (`admin` or `employee`)
- **Query (`listDocumentsQuerySchema`):** `page?` (default `1`), `limit?` (1–100, default `20`).
- **Visibility:** Admins see all company docs (incl. `error`); employees see `status: "completed"` only (no `error`).
- **Success (`200`):** `{ "success": true, "documents": [...], "pagination": { "page": 1, "limit": 20, "total": 12, "totalPages": 1 } }`.

#### `GET /api/documents/:id/download` (`admin` or `employee`)
- **Auth / Scoping:** Registered before `GET /:id`. Scoped by `{ _id, companyId }`; returns `403` to employees for `processing`/`failed` docs; returns `404` if missing, foreign, or no `publicId`.
- **Behavior:** Generates a short-lived signed Cloudinary `raw/authenticated` download URL (`<= 600s` TTL), fetches it via `axios.get(..., { responseType: "stream", maxRedirects: 0, timeout: 30000 })`, sanitizes the filename (`sanitizeDownloadFilename`), and streams bytes directly to the client without redirects or leaking provider URLs.
- **Response Headers (`200`):**
  - `Cache-Control: private, no-store`
  - `Content-Type: application/pdf`
  - `Content-Disposition: inline; filename="<sanitized>.pdf"`
  - `X-Content-Type-Options: nosniff`
- **Errors:** `400`, `401`, `403`, `404`, `502`, `504`.

#### `GET /api/documents/:id` (`admin` or `employee`)
- **Success (`200`):** `{ "success": true, "document": { ... } }` (employees receive `404` for non-`completed` docs).
- **Errors:** `400`, `401`, `404`.

#### `DELETE /api/documents/:id` (`admin` only)
- **Behavior:** Rejects `processing` docs with `409 "Document is still processing"`. Deletes Pinecone vectors via `ai-service` first (using `document.companyId`), then deletes the authenticated Cloudinary PDF, then deletes the MongoDB document.
- **Success (`200`):** `{ "success": true, "message": "Document deleted successfully" }`.
- **Errors:** `400`, `401`, `403`, `404`, **`409`**, `502` (AI vector deletion failed; file & DB record kept intact).

---

### Chats Endpoints (`/api/chats`) — Admin & Employee (Own User + Company Scoped)

#### `POST /api/chats`
- **Body (`createChatSchema`):** `{ "title"?: "Leave Questions", "documentId"?: "<24-hex>" | null }` (`title`: max 120, defaults to `"New Chat"`). If `documentId` is supplied, validates ObjectId (`400`) and `assertDocumentReadable` (`404` foreign/missing, `400 "Document is not ready for chat"` if not `completed`).
- **Success (`201`):** `{ "success": true, "message": "Chat created successfully", "chat": { ... } }`.

#### `GET /api/chats`
- **Query (`chatPaginationQuerySchema`):** `limit?` (1–100, default `20`), `before?` (cursor `<= 64` chars, ObjectId or timestamp).
- **Success (`200`):** `{ "success": true, "chats": [...], "pagination": { "limit": 20, "hasMore": true, "nextCursor": "<chatId>" } }` (newest `updatedAt` first).

#### `GET /api/chats/:chatId`
- **Params / Query:** `:chatId` (24-hex) · `limit?` (1–100, default `20`), `before?` (cursor `<= 64` chars).
- **Success (`200`):** `{ "success": true, "chat": { ... }, "messages": [...], "pagination": { "limit": 20, "hasMore": false, "nextCursor": null } }` (messages returned oldest → newest within page).
- **Errors:** `400`, `401`, `404`.

#### `POST /api/chats/:chatId/message`
- **Rate Limit:** `chatRateLimiter` (30 req / min per user, fail-open).
- **Body (`sendMessageSchema`):** `{ "content": "What is annual leave?", "documentId"?: "<24-hex>" | null }` (`content`: trimmed 1–4000 chars). Optional per-message `documentId` overrides `chat.documentId` (validated via `assertDocumentReadable` **before** locking/saving/querying).
- **Success (`200`):** Always returns HTTP `200` once the turn finishes — **clients must inspect `assistantMessage.status` (`"ok"` vs `"failed"`)**:

```json
{
  "success": true,
  "message": "Message sent successfully",
  "userMessage": { "_id": "...", "chatId": "...", "role": "user", "content": "...", "sources": [], "status": "ok" },
  "assistantMessage": {
    "_id": "...",
    "chatId": "...",
    "role": "assistant",
    "content": "Employees receive 15 days of annual leave [1].",
    "sources": [{ "document_id": "...", "filename": "Policy.pdf", "page": 3 }],
    "status": "ok"
  }
}
```

- **Errors:** `400` (bad body / `"Document is not ready for chat"`), `401`, `404` (foreign/missing chat or doc), **`409` (`"A reply is already being generated"`)**, `429`, `503` (Redis chat lock unavailable).

#### `PATCH /api/chats/:chatId`
- **Body (`renameChatSchema`):** `{ "title": "Updated Title" }` (trimmed 1–120 chars).
- **Success (`200`):** `{ "success": true, "message": "Chat updated successfully", "chat": { ... } }`.
- **Errors:** `400`, `401`, `404`.

#### `DELETE /api/chats/:chatId`
- **Behavior:** Deletes the owned chat (`{ _id, employeeId, companyId }`) and cascades `Message.deleteMany({ chatId })`.
- **Success (`200`):** `{ "success": true, "message": "Chat deleted successfully", "chatId": "..." }`.
- **Errors:** `400`, `401`, `404`.

---

### Internal Callback Endpoint (`/api/internal`)

> **Network Isolation Warning:** `/api/internal/*` is strictly for private service-to-service traffic between `ai-service` and `node-backend`. Configure your reverse proxy/ingress to **never** expose `/api/internal/*` publicly.

#### `PATCH /api/internal/documents/:id/status`
- **Auth:** `X-Internal-Key: <INTERNAL_API_KEY>` (constant-time `crypto.timingSafeEqual`).
- **Body:** `{ "status": "processing" | "completed" | "failed", "pages"?: 12, "chunks"?: 48, "error"?: "NO_USABLE_CONTENT" | "INGEST_FAILED" | "INGEST_TIMEOUT" | "PROCESSING_TIMEOUT" | null }`.
  - When `status === "completed"`, `chunks` **must** be an integer `>= 1` (`400` otherwise).
  - Conditional transition updates only from `status: "processing"` (replays/late conflicting callbacks return `200` with the unchanged document).
  - Transitioning to `"failed"` triggers best-effort `deleteDocumentVectors(documentId, companyId)`.
- **Success (`200`):** `{ "success": true, "document": { ... } }`.
- **Errors:** `400`, `401` (missing/bad `X-Internal-Key`), `404` (document deleted/missing — signals `ai-service` to clean up orphan vectors), `500` (`INTERNAL_API_KEY` unset).

---

## 5. Key System Workflows

### Document Ingestion & Private Viewing Flow

```mermaid
sequenceDiagram
    participant Admin as Admin / Employee
    participant Node as node-backend
    participant Mongo as MongoDB
    participant Cloud as Cloudinary (raw/authenticated)
    participant AI as ai-service

    Admin->>Node: POST /api/documents (PDF, <= 20 MB)
    Node->>Node: Validate ext/MIME/%PDF- + compute normalizedFilename & SHA-256 fileHash
    Node->>Mongo: Check duplicate (companyId, processing|completed, filename|hash)
    alt Duplicate found
        Node-->>Admin: 409 Conflict (0 Cloudinary & 0 AI calls; temp file deleted)
    else Unique
        Node->>Cloud: Upload raw + authenticated (return public_id only)
        Node->>Mongo: Document.create (on 11000 race -> delete Cloudinary asset & 409)
        Node->>AI: POST /ingest (fresh signed URL <= 600s, callback_url, X-Internal-Key)
        AI-->>Node: 202 Accepted
        Node-->>Admin: 202 Accepted (serialized allowlist)
        AI-->>Node: PATCH /api/internal/documents/:id/status (completed|failed)
        Node->>Mongo: Conditional transition from processing (+ vector cleanup on failed)
    end
    Note over Node,Mongo: Timer every 5m marks docs stuck > 15m (updatedAt) as failed/PROCESSING_TIMEOUT
    Admin->>Node: GET /api/documents/:id/download
    Node->>Mongo: Verify companyId (+ completed if employee)
    Node->>Cloud: Fetch via fresh signed URL (<= 600s, maxRedirects=0, timeout=30s)
    Node-->>Admin: 200 application/pdf inline stream (private, no-store, nosniff)
```

### RAG Chat & Q&A Flow

```mermaid
sequenceDiagram
    participant User as Admin / Employee
    participant Node as node-backend
    participant Redis as Redis
    participant Mongo as MongoDB
    participant AI as ai-service

    User->>Node: POST /api/chats/:chatId/message { content, documentId? }
    Node->>Node: chatRateLimiter (30/min, fail-open) + Zod validate
    Node->>Mongo: Verify chat ownership (employeeId, companyId) & readable documentId
    Node->>Redis: SET chat-lock:{chatId} <ownerToken> NX EX 90
    alt Already locked
        Node-->>User: 409 "A reply is already being generated"
    else Acquired
        Node->>Mongo: Fetch last 20 msgs -> keep last 6 completed (ok) turns
        Node->>Mongo: Save userMessage (+ auto-title chat if first msg & default title)
        Node->>AI: POST /query (company_id, document_id, chat_history; no retry on timeout)
        alt Valid answer
            Node->>Mongo: Save assistantMessage (status: "ok", sources)
        else AI error / invalid answer
            Node->>Mongo: Save assistantMessage (status: "failed", sources: [])
        end
        Node->>Mongo: Update chat updatedAt (separate try/catch)
        Node->>Redis: Lua compare-and-delete chat-lock:{chatId} (in finally)
        Node-->>User: 200 { userMessage, assistantMessage }
    end
```

---

## 6. Database Models, Indexes & Response Serialization

| Model (`Collection`) | Key Fields & Relationships | Important Indexes | Serialization / Safety |
| --- | --- | --- | --- |
| **`Company`** (`company`) | `name` (trimmed), `isActive` (default `true`), timestamps | `name` unique | Internal tenant anchor |
| **`Admin`** (`admin`) | `companyId` (`ref: "company"`), `name` (2–100), `email` (lowercase), `passwordHash`, `role: "admin"`, `isFirstLogin` (default `true`), `tempPasswordExpiresAt`, `isActive`, `sessionVersion` (`min: 0`), timestamps | `companyId` index; `email` unique (global) | `GET /api/auth/me` returns allowlist (`id`, `role`, `companyId`, `name`, `email`) — never `passwordHash` |
| **`Employee`** (`employee`) | `companyId` (`ref: "company"`), `empId`, `department`, `name` (2–100), `email` (lowercase), `passwordHash`, `role: "employee"`, `isFirstLogin`, `tempPasswordExpiresAt`, `isActive`, `sessionVersion`, `credentialsEmailStatus` (`pending`/`sent`/`failed`), timestamps | `companyId` index; `email` unique (global); **compound unique `{ companyId: 1, empId: 1 }`** | Lists/updates select `-passwordHash -password`; never returns temp password |
| **`Document`** (`document`) | `companyId` (`ref: "company"`), `filename`, `normalizedFilename`, `fileHash`, `fileUrl` (optional, default `null`), `publicId`, `size`, `status` (`processing`/`completed`/`failed`), `pages`, `chunks`, `error`, `uploadedBy` (`ref: "admin"`), timestamps | `companyId` index; **partial unique `{ companyId: 1, normalizedFilename: 1 }`** & **`{ companyId: 1, fileHash: 1 }`** (`$type: "string"`, `status: ["processing", "completed"]`) | `serializeDocument()` returns only `_id, filename, size, status, pages, chunks, uploadedBy, createdAt, updatedAt` (+ `error` for `admin` only); **never** `fileUrl`, `publicId`, `normalizedFilename`, `fileHash`, or `companyId` |
| **`Chat`** (`chat`) | `companyId` (`ref: "company"`), `employeeId`, `title`, `documentId` (optional), timestamps *(legacy Mongoose `ref` strings `"empUser"` / `"Document"` are present but unpopulated)* | `companyId` index | Always filtered by `{ employeeId, companyId }` |
| **`Message`** (`message`) | `chatId`, `role` (`user`/`assistant`), `content`, `sources` (array, default `[]`), `status` (`ok`/`failed`), timestamps *(legacy `ref: "Chat"` string)* | — | Scoped transitively after `getChatById(chatId, employeeId, companyId)` |

---

## 7. Redis Usage & Rate Limiting

> **Connection note (`src/config/redisDB.js`):** `node-backend` currently connects via **`REDIS_USERNAME`** (default `"default"`), **`REDIS_PASSWORD`**, **`REDIS_HOST`**, and **`REDIS_PORT`** — **not** a `REDIS_URL` string. Both **Redis Cloud** and a **local Redis** instance work directly by filling in those four variables.

| Redis Key Pattern | Value Stored | TTL | Atomicity / Failure Mode |
| --- | --- | --- | --- |
| `refresh:{jti}` | `userId` string | `7 days` (`604800s`) | Consumed via Lua `GET_DEL_SCRIPT` on refresh; deleted on logout; `503` on Redis error |
| `otp:{loginType}:{email}` | `<challengeId>:<sha256(otp)>` | `10 min` (`600s`) | Verified & deleted via Lua `VERIFY_OTP_SCRIPT`; `503` on Redis error |
| `otp-attempts:{loginType}:{email}` | Failed attempt count (locks at `5`) | `10 min` (`600s`) | Incremented & TTL-repaired inside `VERIFY_OTP_SCRIPT`; cleared on success/lockout/resend |
| `otp-cooldown:{loginType}:{email}` | `"1"` | `60s` | Acquired via `SET NX EX 60` before DB lookup; `429` if active |
| `password-reset:{sha256(resetToken)}` | JSON `{ loginType, email }` | `10 min` (`600s`) | Consumed via Lua `GET_DEL_SCRIPT` before email/role check; `503` on Redis error |
| `chat-lock:{chatId}` | Random UUID `ownerToken` | `90s` | Acquired via `SET NX EX 90` (`409` if held, `503` if down); released via Lua compare-and-delete |
| `ratelimit:login:{ip}` | Request count (`max 10`) | `15 min` (`900s`) | Lua `INCR_WITH_EXPIRE_SCRIPT`; **fail-closed (`503`)** |
| `ratelimit:otp-reset:{ip}` | Request count (`max 5`) | `15 min` (`900s`) | Lua `INCR_WITH_EXPIRE_SCRIPT`; **fail-closed (`503`)** |
| `ratelimit:chat-message:{userId\|ip}` | Request count (`max 30`) | `1 min` (`60s`) | Lua `INCR_WITH_EXPIRE_SCRIPT`; **fail-open** (availability) |

---

## 8. Operational Scripts (`node-backend/scripts/`)

| Script | Purpose | Usage (from `node-backend/`) |
| --- | --- | --- |
| `migrate_company.js` | One-off multi-tenancy migration: creates/reuses default `Company` from legacy `company_name`, backfills `companyId` on `Admin`/`Employee`/`Document`/`Chat`, unsets `company_name`, drops legacy global `empId` unique index, and runs `Employee.syncIndexes()`. Optional `--reingest` queues re-ingestion for all `completed` documents using fresh signed URLs (`<= 600s`; only run after D07 `NO_USABLE_CONTENT` guard is active). | `node scripts/migrate_company.js`<br/>`node scripts/migrate_company.js --reingest` |
| `backfill_temp_expiry.js` | One-time D03 backfill setting `tempPasswordExpiresAt = now + 7 days` on `isFirstLogin: true` admins/employees missing an expiry date. **Dry-run by default.** | `node scripts/backfill_temp_expiry.js`<br/>`node scripts/backfill_temp_expiry.js --apply` |

---

## 9. Environment Variables

### Variables in `node-backend/.env.example`

| Variable | Required | Default / Example | Description |
| --- | --- | --- | --- |
| `PORT` | No | `5000` | HTTP server listen port |
| `NODE_ENV` | No | `development` | Set to `production` to enforce HTTPS cookies, `ADMIN_SIGNUP_KEY`, and HTTPS `CORS_ORIGIN` |
| `MONGODB_URI` | Yes | *(empty)* | MongoDB connection string |
| `REDIS_USERNAME` | No | `default` | Redis ACL username |
| `REDIS_PASSWORD` | Yes (for auth'd Redis / Cloud) | *(empty)* | Redis password |
| `REDIS_HOST` | Yes | *(empty)* | Redis hostname (e.g., `127.0.0.1` or Redis Cloud endpoint) |
| `REDIS_PORT` | Yes (in practice) | *(empty, e.g., `6379`)* | Redis TCP port |
| `JWT_ACCESS_SECRET` | Yes | *(empty)* | Secret signing 15-minute access JWTs |
| `JWT_REFRESH_SECRET` | Yes | *(empty)* | Secret signing 7-day refresh JWTs |
| `CLOUDINARY_CLOUD_NAME` | Yes | *(empty)* | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | Yes | *(empty)* | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Yes | *(empty)* | Cloudinary API secret |
| `SMTP_HOST` | Yes | *(empty)* | SMTP server host |
| `SMTP_PORT` | Yes | *(empty; `1..65535`)* | Integer SMTP port (`secure: true` automatically when `465`) |
| `SMTP_USER` | Yes | *(empty)* | SMTP username / sender email |
| `SMTP_PASS` | Yes | *(empty)* | SMTP password or app password |
| `AI_SERVICE_URL` | No | `http://127.0.0.1:8000` | Base URL for `ai-service` (private network in prod) |
| `AI_QUERY_TIMEOUT_MS` | No | `35000` | Timeout (ms) for `POST /query` (no retry on timeout) |
| `AI_INGEST_TIMEOUT_MS` | No | `15000` | Timeout (ms) for `POST /ingest` |
| `AI_DELETE_TIMEOUT_MS` | No | `15000` | Timeout (ms) for `DELETE /documents/:id` |
| `BACKEND_INTERNAL_URL` | No | `http://127.0.0.1:<PORT>` | Internal callback origin passed to `ai-service` |
| `INTERNAL_API_KEY` | Yes | *(empty)* | Shared secret for `X-Internal-Key`; must match `ai-service` |
| `ADMIN_SIGNUP_KEY` | Yes in `production` (and for `/admin/signup`) | *(empty)* | Owner-only key for `x-signup-key` — never expose in frontend |
| `TRUST_PROXY_HOPS` | No | `0` | Express `trust proxy` hop count (`1` behind one reverse proxy) |
| `ENABLE_EMPLOYEE_IMPORT` | No | `false` | Strictly `'true'` enables `POST /api/employees/import` (`.xlsx` only) |
| `CORS_ORIGIN` | Yes in `production` (`https://`) | `http://localhost:5173` | Comma-separated allowed origins (no wildcards in prod) |

### Additional Optional Variable Read in `envConfig.js`

- **`CLIENT_ORIGIN`**: Fallback used if `CORS_ORIGIN` is unset (defaults to `http://localhost:5173`).

> **Never** commit real keys, passwords, or tokens into `.env.example`, READMEs, or git history.

---

## 10. Local Development Setup & Verification

### Prerequisites

- **Node.js 20+** (repo uses ES modules and `node:test`; tested on Node 24)
- MongoDB database (local or Atlas)
- Redis instance (local Redis or Redis Cloud — configured with `REDIS_HOST`, `REDIS_PORT`, `REDIS_USERNAME`, `REDIS_PASSWORD`)
- Cloudinary account, SMTP credentials, and running `ai-service` on `http://127.0.0.1:8000`

### Windows (PowerShell)

```powershell
cd node-backend
npm install
Copy-Item .env.example .env
# Edit .env with your MongoDB, Redis, JWT, Cloudinary, SMTP, INTERNAL_API_KEY, and ADMIN_SIGNUP_KEY

npm run dev     # or: npm start
```

### Linux / macOS

```bash
cd node-backend
npm install
cp .env.example .env
# Edit .env with your MongoDB, Redis, JWT, Cloudinary, SMTP, INTERNAL_API_KEY, and ADMIN_SIGNUP_KEY

npm run dev     # or: npm start
```

### Quick Verification & Bootstrapping First Company + Admin

**Health & Readiness (PowerShell):**

```powershell
curl.exe -i http://127.0.0.1:5000/health
curl.exe -i http://127.0.0.1:5000/ready
```

**Health & Readiness (Linux / macOS):**

```bash
curl -i http://127.0.0.1:5000/health
curl -i http://127.0.0.1:5000/ready
```

**Bootstrap First Company & Admin (Owner-Only — PowerShell):**

```powershell
Invoke-RestMethod -Method Post `
  -Uri "http://127.0.0.1:5000/api/auth/admin/signup" `
  -Headers @{ "x-signup-key" = "<YOUR_ADMIN_SIGNUP_KEY>" } `
  -ContentType "application/json" `
  -Body '{"company_name":"Acme Corp","name":"Jane Admin","email":"jane@acme.com"}'
```

**Bootstrap First Company & Admin (Linux / macOS):**

```bash
curl -i -X POST http://127.0.0.1:5000/api/auth/admin/signup \
  -H "Content-Type: application/json" \
  -H "x-signup-key: <YOUR_ADMIN_SIGNUP_KEY>" \
  -d '{"company_name":"Acme Corp","name":"Jane Admin","email":"jane@acme.com"}'
```

Expected: `201 Created` with `{ "message": "Admin created successfully", "adminId": "...", "companyId": "..." }`. Check the configured email inbox for the 7-day temporary password, then sign in and complete the forced first-login password reset.

*(Note: After deploying D13 duplicate-PDF protection against an existing MongoDB database, ensure Mongoose auto-index or `Document.syncIndexes()` builds the two partial unique indexes on `documents`.)*
