# AI-Based Enterprise Knowledge Assistant

A multi-tenant enterprise knowledge assistant that lets companies securely upload private PDF documents and allows admins and employees to ask plain-English questions to receive grounded, page-cited answers powered by LangGraph Retrieval-Augmented Generation (RAG).

All end-user traffic flows through an authenticated Express API gateway (`node-backend`) using `HttpOnly` cookies, while PDF parsing, vector indexing, reranking, and LLM orchestration run in a private FastAPI microservice (`ai-service`).

---

## System Architecture

```mermaid
flowchart LR
    Browser["Browser<br/>frontend (React + Vite :5173)"]
    Node["node-backend<br/>(Express API & BFF :5000)"]
    AI["ai-service<br/>(FastAPI + LangGraph :8000)<br/>Private Internal Network"]

    Mongo[("MongoDB")]
    Redis[("Redis<br/>(Local or Redis Cloud)")]
    Cloud["Cloudinary<br/>(Authenticated Private PDFs)"]
    SMTP["SMTP Server"]
    Pinecone[("Pinecone<br/>(Vector DB)")]
    Groq["Groq API<br/>(LLM + Rewrite)"]
    Gemini["Gemini Vision API<br/>(Optional Figures)"]

    Browser -- "Same-origin /api/*<br/>(HttpOnly Cookies)" --> Node
    Node --> Mongo
    Node --> Redis
    Node --> Cloud
    Node --> SMTP
    Node -- "X-Internal-Key + X-Request-ID<br/>(/ingest, /query, DELETE)" --> AI
    AI -- "X-Internal-Key callback<br/>(PATCH document status)" --> Node
    AI -- "Signed HTTPS stream" --> Cloud
    AI --> Pinecone
    AI --> Groq
    AI --> Gemini
```

---

## Key Capabilities

- **Multi-Tenancy & RBAC:** Strict `companyId` isolation enforced across MongoDB queries, Cloudinary downloads, and Pinecone vector filters/deletes. Separate **Admin** and **Employee** roles control access, with company bootstrapping protected by an owner-only `x-signup-key` header (excluded from the browser UI).
- **Security-First Auth:** `HttpOnly`, `SameSite=Lax` cookie JWTs (`15m` access / `7d` refresh) with single-use Redis Lua refresh rotation, single-flight frontend refresh queueing, `sessionVersion` instant revocation on password reset or deactivation, strict password policy (`12+` Unicode code points, `<= 72` UTF-8 bytes, blocklist check), forced first-login temp password reset, and rate-limited OTP password recovery.
- **Private Document Pipeline:** Authenticated `raw` Cloudinary storage (never exposing provider URLs or public IDs), pre-upload SHA-256 + normalized-filename duplicate blocking (`409 Conflict`), async background ingestion, automatic status polling in the UI, stale-job cleanup, and inline PDF previewing streamed securely through `node-backend`.
- **Grounded LangGraph RAG:** Zero-LLM greeting shortcuts, follow-up query rewriting, tenant-scoped vector retrieval with hybrid CrossEncoder + squared-IDF reranking, out-of-scope refusals, citation repair/validation, and clickable `[1]` chips and Source Cards that open the inline PDF viewer directly at the cited page.

---

## Repository Structure & Detailed Documentation

| Service / Folder | Responsibility | Default Local Port | Detailed Docs |
| --- | --- | --- | --- |
| `frontend/` | React 19 + Vite SPA (Auth, Dark/Light mode, Knowledge Base, inline PDF viewer, RAG Chat, Admin Employee console) | `5173` | [`frontend/README.md`](./frontend/README.md) |
| `node-backend/` | Express 5 API gateway & BFF (Auth, RBAC, multi-tenancy, MongoDB, Redis, Cloudinary proxy, `.xlsx` import, AI orchestration) | `5000` | [`node-backend/README.md`](./node-backend/README.md) |
| `ai-service/` | FastAPI + LangGraph RAG & PDF ingestion engine (SSRF-safe download, Unstructured/Markdown tables/Gemini Vision, BGE embeddings, CrossEncoder reranker, Pinecone) | `8000` *(private)* | [`ai-service/README.md`](./ai-service/README.md) |

---

## How It Works End-to-End

1. **Onboarding & Access**
   - The system owner bootstraps the first Company and Admin via `POST /api/auth/admin/signup` using `x-signup-key` (never exposed in the browser).
   - That Admin signs in, completes the forced first-login temporary password reset, and invites additional Co-Admins or Employees (or uses the feature-flagged `.xlsx` bulk importer).
   - Every invited user receives a 7-day temporary password by email and must set a permanent password before accessing the workspace.

2. **Document Upload & Indexing**
   - An Admin uploads a PDF (`<= 20 MB`) from the Knowledge Base; `node-backend` validates magic bytes and blocks duplicate filenames or identical SHA-256 content (`409`).
   - The PDF is uploaded to Cloudinary as a private `raw/authenticated` asset, and `node-backend` responds `202 Accepted` while calling `ai-service` `POST /ingest` with a short-lived signed URL.
   - `ai-service` downloads, parses (text, Markdown tables, and optional figures), chunks, embeds, and upserts tenant-stamped vectors into Pinecone, then notifies `node-backend` via `PATCH /api/internal/documents/:id/status`.
   - The frontend polls automatically until status switches to `completed` (or `failed` with admin-only error details).

3. **Cited Q&A**
   - Any authenticated Admin or Employee asks a question in Chat (across all completed company PDFs or scoped to a single PDF).
   - `node-backend` acquires a per-chat Redis lock, persists the user turn, and forwards the tenant-scoped query and recent completed history to `ai-service` `POST /query`.
   - LangGraph bypasses trivial greetings, rewrites follow-ups, retrieves and reranks company-scoped chunks, generates a grounded answer with inline `[N]` citations (retrying/falling back if unsupported), and returns deduplicated `sources`.
   - The UI renders GFM Markdown tables, `[1]` citation chips, and clickable Source Cards that open the inline PDF viewer via `/api/documents/:id/download#page=N`.

---

## Tech Stack Summary

| Layer | Core Technologies |
| --- | --- |
| **Frontend** | React 19, Vite 8, React Router v7, Tailwind CSS v4, Axios, `lucide-react`, `react-markdown`, `remark-gfm`, ESLint, Vitest / RTL / MSW |
| **Backend API** | Node.js (20+), Express 5 (ESM), Mongoose 9, `redis` v6, JWT, `bcrypt`, Zod v4, Multer, Cloudinary SDK, SheetJS `xlsx`, Nodemailer, Helmet, CORS |
| **AI / RAG Service** | Python 3.11+, FastAPI, LangGraph, LangChain Core, `unstructured[pdf]`, `BAAI/bge-small-en-v1.5`, `cross-encoder/ms-marco-MiniLM-L-6-v2`, `httpx` |
| **Data & Cloud Services** | MongoDB, Redis (local or Redis Cloud), Cloudinary (`raw/authenticated`), SMTP, Pinecone, Groq (`openai/gpt-oss-120b` & `openai/gpt-oss-20b`), Gemini Vision (`gemini-3.5-flash-lite`) |

---

## Quick Start (Run Locally)

### Prerequisites

- **Python 3.11+** and **Node.js 20+**
- **MongoDB** (local or Atlas) and **Redis** (local or Redis Cloud)
- **Cloudinary** account, **SMTP** credentials, **Pinecone** index (`384`-dim for `BAAI/bge-small-en-v1.5`), and **Groq** API key *(plus **Gemini** API key if enabling `hi_res` figure descriptions)*

### Startup Order

1. **Start `ai-service` (`http://127.0.0.1:8000`):** Configure `.env` (including a shared `INTERNAL_API_KEY`) and start `uvicorn`. Full setup & env reference: [`ai-service/README.md`](./ai-service/README.md).
2. **Start `node-backend` (`http://127.0.0.1:5000`):** Configure `.env` (matching `INTERNAL_API_KEY`, plus MongoDB, Redis host/port/auth, JWT secrets, Cloudinary, SMTP, and owner-only `ADMIN_SIGNUP_KEY`) and run `npm run dev`. Full setup & env reference: [`node-backend/README.md`](./node-backend/README.md).
3. **Start `frontend` (`http://localhost:5173`):** Run `npm install` and `npm run dev` (Vite proxies `/api`, `/health`, and `/ready` to `http://127.0.0.1:5000`). Full setup & feature flags: [`frontend/README.md`](./frontend/README.md).
4. **Bootstrap the first Company & Admin:** Call `POST http://127.0.0.1:5000/api/auth/admin/signup` with header `x-signup-key: <ADMIN_SIGNUP_KEY>` (example commands in [`node-backend/README.md`](./node-backend/README.md)), retrieve the emailed 7-day temporary password, and sign in at `http://localhost:5173/login`.

---

## Production Deployment Notes

- **Serve `frontend/dist` and `/api` on the exact same origin** behind your reverse proxy (not sibling subdomains) so `HttpOnly` `SameSite=Lax` cookies work and Helmet's `frame-ancestors 'self'` permits inline PDF `<iframe>` previews.
- **Block `/api/internal/*` at the public reverse proxy** — only expose public user routes (`/api/auth`, `/api/employees`, `/api/documents`, `/api/chats`, and `/ready` if monitored).
- **Keep `ai-service` on a private internal network** — never expose port `8000` directly to the public internet.
- **Configure production secrets & flags** (`NODE_ENV=production`, HTTPS-only `CORS_ORIGIN`, `TRUST_PROXY_HOPS`, matching `INTERNAL_API_KEY`, strong `ADMIN_SIGNUP_KEY`, `ALLOWED_FILE_HOSTS`, and `ENABLE_EMPLOYEE_IMPORT=false` unless needed) per each service README.
