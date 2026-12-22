# Enterprise Knowledge Assistant — `ai-service`

The `ai-service` microservice is the FastAPI-based **document ingestion and Retrieval-Augmented Generation (RAG) engine** behind the AI-Based Enterprise Knowledge Assistant.

End users never call `ai-service` directly. All user traffic passes through `node-backend`, which authenticates users, enforces roles, stores documents/chats in MongoDB, and forwards trusted service-to-service requests to `ai-service` using the shared `X-Internal-Key` header.

---

## 1. Overview & Architecture

`ai-service` owns two core jobs:

1. **Asynchronous PDF Ingestion (`POST /ingest`):** Validates an expiring HTTPS PDF URL, streams the file safely to disk, parses text/tables/figures with Unstructured (plus optional Gemini Vision descriptions), splits content into context-enriched chunks, generates dense embeddings locally, upserts vectors into Pinecone stamped with `company_id`, cleans up temp files, and notifies `node-backend` via an internal `PATCH` callback.
2. **Multi-Tenant RAG Question Answering (`POST /query`):** Runs a compiled LangGraph workflow supporting instant greeting shortcuts, follow-up query rewriting, tenant-scoped Pinecone retrieval, hybrid CrossEncoder + lexical-IDF reranking, grounded answer generation with inline `[N]` citations, citation repair/validation, and deduplicated source metadata.

```mermaid
flowchart LR
    Node["node-backend<br/>(Express Gateway)"]
    AI["ai-service<br/>(FastAPI + LangGraph)"]
    Cloud["Cloudinary<br/>(api.cloudinary.com / res.cloudinary.com)"]
    Pinecone["Pinecone<br/>(Vector Database)"]
    Groq["Groq API<br/>(Generation + Query Rewrite)"]
    Gemini["Gemini Vision API<br/>(Optional Figure Descriptions)"]

    Node -- "POST /ingest, POST /query, DELETE /documents/:id<br/>Header: X-Internal-Key + X-Request-ID" --> AI
    Node -- "GET /health, GET /ready<br/>(No auth)" --> AI
    AI -- "1. Stream authenticated PDF<br/>(HTTPS, no redirects, no X-Internal-Key)" --> Cloud
    AI -- "2. Optional figure description<br/>(when PDF_PARSE_STRATEGY=hi_res)" --> Gemini
    AI -- "3. Delete stale & upsert / query / delete vectors<br/>(filtered by company_id)" --> Pinecone
    AI -- "4. Query rewrite & grounded answer generation" --> Groq
    AI -- "5. PATCH /api/internal/documents/:id/status<br/>Header: X-Internal-Key + X-Request-ID" --> Node
```

---

## 2. Tech Stack & Folder Structure

### Core Stack (from `requirements.txt` & source code)

| Layer | Technology / Model |
| --- | --- |
| **API Framework** | FastAPI (`fastapi`), Pydantic v2 (`BaseModel`, validators), `httpx` (async HTTP client) |
| **Workflow Orchestration** | LangGraph (`langgraph` `StateGraph`), LangChain Core (`langchain_core`), `langchain_text_splitters` |
| **PDF Parsing** | `unstructured[pdf]` + `unstructured-inference` (`PDF_PARSE_STRATEGY=fast` default, or `hi_res` for tables/images) |
| **Table & Figure Processing** | Stdlib `html.parser` HTML-to-Markdown table converter + Gemini Vision (`google-genai`, default `gemini-3.5-flash-lite`) |
| **Embeddings** | Local `HuggingFaceEmbeddings` (`langchain_huggingface`) — default `BAAI/bge-small-en-v1.5` (384-dim, 512-token context, normalized) |
| **Reranker** | Local CPU `sentence-transformers` `CrossEncoder` — default `cross-encoder/ms-marco-MiniLM-L-6-v2` + squared-IDF lexical fusion |
| **Vector Database** | Pinecone via `langchain_pinecone` (`PineconeVectorStore`) and `pinecone` (`NotFoundException`) |
| **LLMs** | Groq via `langchain_groq` (`ChatGroq`): `openai/gpt-oss-120b` (answer generation, `temperature=0`) and `openai/gpt-oss-20b` (query rewrite, `temperature=0`, `max_tokens=300`) |
| **Config & Logging** | `python-dotenv`, stdlib `logging` + `contextvars.ContextVar` for `X-Request-ID` propagation |

### Tracked Source Structure (`ai-service/app/`)

```text
ai-service/
├── .env.example                       # Environment variable template (no real secrets)
├── requirements.txt                   # Python dependencies
├── README.md                          # This documentation
└── app/
    ├── main.py                        # FastAPI app, startup env validation, X-Request-ID middleware, routers
    ├── config/
    │   ├── pinecone.py                # Loads & validates PINECONE_API_KEY and PINECONE_INDEX_NAME
    │   └── rag.py                     # Retrieval, reranking, history, rewrite, and vision constants from env
    ├── core/
    │   ├── logger.py                  # Structured stdout logger with req=<request_id> ContextVar filter
    │   ├── resilience.py              # retry_async() with exponential backoff & map_upstream_exception()
    │   └── security.py                # verify_internal_key() constant-time X-Internal-Key dependency
    ├── routes/
    │   ├── health.py                  # GET /health (liveness) & GET /ready (Pinecone/store readiness)
    │   ├── ingest.py                  # POST /ingest (202 async background task + status PATCH callback)
    │   ├── query.py                   # POST /query (tenant-scoped LangGraph RAG execution)
    │   └── documents.py               # DELETE /documents/{document_id}?company_id=...
    ├── graph/
    │   ├── state.py                   # RAGState TypedDict schema
    │   ├── graph.py                   # Compiled StateGraph (7 nodes & conditional routing)
    │   └── nodes.py                   # Node implementations, citation parser, greeting shortcut, fallback
    ├── rag/
    │   ├── pipeline.py                # High-level ingest_document(), delete_document(), answer_question()
    │   ├── loader.py                  # PDF extension check & delegation to parse_pdf()
    │   ├── chunker.py                 # Same-page grouping, heading preservation, table/image handling
    │   ├── table_utils.py             # HTML->Markdown table conversion, row-preserving splits, prefixes
    │   ├── embeddings.py              # LRU-cached BAAI/bge-small-en-v1.5 loader (local cache first)
    │   ├── vector_store.py            # LRU-cached PineconeVectorStore, company-scoped delete & upsert
    │   ├── retriever.py               # Async tenant-filtered similarity search with relevance scores
    │   └── reranker.py                # Numeric-stub filter, IDF^2 lexical fusion, cached CrossEncoder
    ├── document_parser/
    │   ├── parser.py                  # Orchestrates element parsing, Markdown tables & VLM enrichment
    │   ├── unstructured_parser.py     # partition_pdf() wrapper, nearest heading & caption helpers
    │   ├── image_filter.py            # Heuristics deciding which images need Gemini Vision
    │   └── vision.py                  # Async Gemini Vision image description wrapper
    ├── llm/
    │   ├── model.py                   # Groq answer/rewrite LLM factories & lazy Gemini client factory
    │   └── prompts.py                 # FALLBACK_ANSWER, RAG/retry/rewrite/keyword/VLM prompts
    ├── service/
    │   └── file_service.py            # URL allowlists, SSRF/origin validation, streaming PDF download
    └── utils/
        └── formatting.py              # Integer page normalization, context headers, chat history formatting
```

---

## 3. Complete API Routes Reference

All requests pass through `request_id_middleware` in `app/main.py`:

- Reads incoming `X-Request-ID` if it matches `^[A-Za-z0-9._-]{1,64}$`; otherwise generates a new UUID hex string.
- Echoes `X-Request-ID` on every HTTP response.
- Logs a single line per request: `METHOD /path STATUS DURATIONms` (with `req=<id>`).

### Endpoint Summary Table

| Method | Path | Auth Required | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | None | Liveness probe (checks process is alive) |
| `GET` | `/ready` | None | Readiness probe (initializes cached vector store) |
| `POST` | `/ingest` | `X-Internal-Key` | Queue asynchronous PDF download, parsing, embedding, and Pinecone indexing |
| `POST` | `/query` | `X-Internal-Key` | Answer a question using the tenant-scoped LangGraph RAG workflow |
| `DELETE` | `/documents/{document_id}` | `X-Internal-Key` | Delete all Pinecone vectors for `(document_id, company_id)` |

### Common Auth & Error Responses

Protected routes (`/ingest`, `/query`, `/documents/{document_id}`) enforce `verify_internal_key`:

| Status | Body | When |
| --- | --- | --- |
| `401` | `{ "detail": "Invalid or missing internal API key" }` | `X-Internal-Key` header is missing or fails constant-time comparison |
| `500` | `{ "detail": "Internal authentication is not configured" }` | `INTERNAL_API_KEY` env var is missing or empty |

Upstream/provider exceptions mapped by `map_upstream_exception()` in `app/core/resilience.py`:

| Status | Body | When |
| --- | --- | --- |
| `429` | `{ "detail": "Upstream service rate limit exceeded. Please try again shortly." }` | Rate limit / quota / HTTP `429` from Groq, Gemini, Pinecone, or HTTP upstream |
| `504` | `{ "detail": "Upstream service request timed out. Please try again." }` | `TimeoutError`, `httpx.TimeoutException`, HTTP `408`/`504`, or deadline exceeded |
| `502` | `{ "detail": "Upstream provider error. Please try again later." }` | `httpx.HTTPError`, connection failure, upstream `5xx`, or provider SDK error |
| `500` | `{ "detail": "Internal server error" }` | Unhandled server exception (full traceback logged server-side) |

---

### `GET /health`

- **Auth:** None
- **Purpose:** Lightweight liveness check used by orchestrators and local checks.
- **Success Response (`200 OK`):**

```json
{
  "status": "ok",
  "service": "ai-service"
}
```

- **Internals:** Returns immediately without calling Pinecone, embeddings, or LLMs.

---

### `GET /ready`

- **Auth:** None
- **Purpose:** Readiness probe confirming embeddings + Pinecone vector store initialization succeeds.
- **Success Response (`200 OK`):**

```json
{
  "status": "ready"
}
```

- **Error Response (`503 Service Unavailable`):**

```json
{
  "status": "not_ready"
}
```

- **Internals:** Calls `await asyncio.to_thread(get_vector_store)`. On any exception, logs only the exception class name (no secret details) and returns `503`.

---

### `POST /ingest`

- **Auth:** `X-Internal-Key` (required)
- **Optional Header:** `X-Request-ID` (propagated into background task logs and outgoing callback)
- **Request Body (`IngestRequest`):**

| Field | Type | Required | Validation |
| --- | --- | --- | --- |
| `file_url` | `string` | Yes | Non-empty; must pass `validate_file_url()` (`https://`, port `443`/default, no credentials, hostname in `ALLOWED_FILE_HOSTS`) |
| `document_id` | `string` | Yes | Non-empty; must be a 24-character hex string if `callback_url` is provided |
| `company_id` | `string` | Yes | Non-empty after `.strip()` |
| `filename` | `string` | Yes | Non-empty original filename stored in vector metadata & chunk prefixes |
| `callback_url` | `string \| null` | No | When provided, must match `BACKEND_INTERNAL_URL` exact origin and path `/api/internal/documents/{document_id}/status` with no query/fragment/credentials |

Example request:

```json
{
  "file_url": "https://api.cloudinary.com/v1_1/example-cloud/raw/download?public_id=knowledge-documents%2Fdoc123&type=authenticated&expires_at=1766400600&signature=abc123",
  "document_id": "6765b4c2e1f9a01234567890",
  "company_id": "6765b400e1f9a01234567801",
  "filename": "Company-Leave-Policy.pdf",
  "callback_url": "http://127.0.0.1:5000/api/internal/documents/6765b4c2e1f9a01234567890/status"
}
```

- **Success Response (`202 Accepted`):**

```json
{
  "document_id": "6765b4c2e1f9a01234567890",
  "status": "processing"
}
```

- **Error Statuses:** `401` (bad/missing `X-Internal-Key`), `422` (Pydantic validation failure: missing/blank fields, disallowed `file_url` host/scheme, unset/invalid `BACKEND_INTERNAL_URL`, mismatched `callback_url`), `500` (unconfigured internal auth or unexpected scheduling error).
- **Internals:**
  1. Validates the full `IngestRequest` **before** scheduling any background work.
  2. Captures `X-Request-ID` from `request_id_var` (falling back to the request header).
  3. Adds `_run_ingest_background(...)` to FastAPI `BackgroundTasks` and immediately returns `202 Accepted` so the event loop stays responsive to `/query` and `/health`.
  4. Inside the background task, binds `request_id_var` (reset in `finally`), runs `ingest_document(...)`, computes the outcome payload in its own `try/except`, and then delivers `PATCH <callback_url>` in a separate `try/except` with `X-Internal-Key` + `X-Request-ID` (up to `CALLBACK_MAX_RETRIES = 3` retries / 4 total attempts, rejecting `3xx` redirects).
  5. If the callback returns HTTP `404` (document already deleted in `node-backend`), stops retrying immediately and invokes best-effort `delete_document_vectors(document_id, company_id)`.

Callback JSON payloads sent to `node-backend`:

```json
// Success
{
  "status": "completed",
  "pages": 12,
  "chunks": 48,
  "error": null
}

// Failure
{
  "status": "failed",
  "error": "NO_USABLE_CONTENT"
}
```

---

### `POST /query`

- **Auth:** `X-Internal-Key` (required)
- **Optional Header:** `X-Request-ID`
- **Request Body (`QueryRequest`):**

| Field | Type | Required | Validation |
| --- | --- | --- | --- |
| `question` | `string` | Yes | `min_length=1` |
| `company_id` | `string` | Yes | Non-empty after `.strip()` |
| `document_id` | `string \| null` | No | Optional filter to restrict retrieval to a single document ID |
| `chat_history` | `list[dict]` | No | Defaults to `[]`; expects items like `{"role": "user" \| "assistant", "content": "..."}` |

Example request:

```json
{
  "question": "How many days of carryover are allowed?",
  "company_id": "6765b400e1f9a01234567801",
  "document_id": "6765b4c2e1f9a01234567890",
  "chat_history": [
    { "role": "user", "content": "What is the annual leave policy?" },
    { "role": "assistant", "content": "Employees receive 15 days of annual leave [1]." }
  ]
}
```

- **Success Response (`200 OK`):**

```json
{
  "answer": "Up to 5 unused annual leave days may be carried over into the next calendar year [1].",
  "sources": [
    {
      "document_id": "6765b4c2e1f9a01234567890",
      "filename": "Company-Leave-Policy.pdf",
      "page": 3
    }
  ]
}
```

*(Note: `sources` is `[]` for greetings, fallbacks, refusals, or uncited answers; `page` is an integer or `null` if page metadata is unavailable.)*

- **Error Statuses:** `401` (bad/missing `X-Internal-Key`), `422` (missing/blank `question` or `company_id`), `429` (upstream rate limit), `502` (upstream provider error), `504` (upstream timeout), `500` (internal error).
- **Internals:** Calls `answer_question(...)`, initializes `RAGState`, and invokes `await rag_graph.ainvoke(initial_state)`.

---

### `DELETE /documents/{document_id}`

- **Auth:** `X-Internal-Key` (required)
- **Optional Header:** `X-Request-ID`
- **Path Parameter:** `document_id` (`string`, required)
- **Query Parameter:** `company_id` (`string`, required, non-blank after `.strip()`)

Example request:

```http
DELETE /documents/6765b4c2e1f9a01234567890?company_id=6765b400e1f9a01234567801
X-Internal-Key: <shared-secret>
```

- **Success Response (`200 OK`):**

```json
{
  "deleted": true,
  "document_id": "6765b4c2e1f9a01234567890"
}
```

- **Error Statuses:** `401` (bad/missing `X-Internal-Key`), `422` (missing/blank `company_id` — note: `app/routes/documents.py` explicitly returns HTTP `422` with `{"detail": "company_id must not be blank"}` on whitespace-only input), `429`, `502`, `504`, `500`.
- **Internals:** Calls `delete_document_vectors(document_id, normalized_company_id)`, deleting with Pinecone filter `{"document_id": document_id, "company_id": normalized_company_id}` (wrapped in `retry_async`). Safely treats only a real Pinecone `NotFoundException` mentioning `"namespace"` and `"not found"` as a no-op; re-raises all other errors.

---

## 4. LangGraph Workflow (Deep Dive)

The compiled RAG graph (`rag_graph` in `app/graph/graph.py`) has **7 nodes** and **3 conditional routers**:

```mermaid
flowchart TD
    START([START]) -->|"route_start:<br/>is_trivial_greeting"| greeting["greeting<br/>(no Pinecone / no LLM)"]
    START -->|"route_start:<br/>chat_history non-empty"| rewrite["rewrite<br/>(pre-retrieve or keyword retry)"]
    START -->|"route_start:<br/>standalone question"| retrieve["retrieve<br/>(Pinecone company_id filter)"]

    greeting --> END_G([END])
    rewrite --> retrieve
    retrieve --> grade["grade<br/>(CrossEncoder + IDF² rerank)"]

    grade -->|"route_after_grading:<br/>is_relevant == True"| generate["generate<br/>(Groq 120B + citation guard)"]
    grade -->|"route_after_grading:<br/>rewrite_attempts < MAX_REWRITE_ATTEMPTS (1)"| rewrite
    grade -->|"route_after_grading:<br/>retries exhausted"| fallback["fallback<br/>(FALLBACK_ANSWER, sources=[])"]

    generate -->|"route_after_generation:<br/>fallback/refusal & retries left"| rewrite
    generate -->|"route_after_generation:<br/>grounded answer or retries exhausted"| build_sources["build_sources<br/>(deduplicated cited chunks only)"]

    build_sources --> END_S([END])
    fallback --> END_F([END])
```

### Graph State Schema (`RAGState` in `app/graph/state.py`)

| Field | Type | Initial Value (`answer_question`) | Populated / Updated By |
| --- | --- | --- | --- |
| `question` | `str` | Request `question` | Never mutated (original user question) |
| `rewritten_ques` | `str \| None` | `None` | `rewrite` (conversational rewrite pre-retrieve, or keyword rewrite on retry) |
| `chat_history` | `list[dict]` | Request `chat_history` or `[]` | Never mutated (used by `route_start`, `rewrite`, and `generate`) |
| `company_id` | `str` | Stripped request `company_id` | Never mutated (required tenant scope in `retrieve`) |
| `document_id` | `str \| None` | Request `document_id` | Never mutated (optional single-document filter in `retrieve`) |
| `documents` | `list[Document]` | `[]` | `retrieve` (raw candidates) -> `grade` (reranked context chunks, or `[]` if irrelevant) |
| `has_retrieved` | `bool` | `False` | `retrieve` (sets `True`; controls pre-retrieve vs. keyword retry mode inside `rewrite`) |
| `is_relevant` | `bool` | `False` | `grade` (`True` when at least `MIN_RELEVANT_CHUNKS` pass `RERANK_MIN_SCORE`) |
| `rewrite_attempts` | `int` | `0` | `rewrite` (incremented only on post-retrieval keyword retries, capped by `MAX_REWRITE_ATTEMPTS`) |
| `retrieval_scores` | `list[float]` | `[]` | `retrieve` (vector scores) -> `grade` (hybrid rerank scores) |
| `answer` | `str` | `""` | `greeting`, `generate`, or `fallback` |
| `sources` | `list[dict]` | `[]` | `greeting` (`[]`), `fallback` (`[]`), or `build_sources` (cited-only deduplicated list) |

### Node-by-Node Breakdown

1. **`greeting` (`greeting_node`):**
   - Triggered when `is_trivial_greeting(question)` matches standalone greetings (`hi`, `hello`, `hey`, `good morning`, etc.) or thank/bye pleasantries (`thanks`, `thank you`, `bye`, `ok`, etc.).
   - Performs **zero** Pinecone and **zero** LLM calls; returns a polite message and `sources: []`.

2. **`rewrite` (`rewrite_query_node`):**
   - Uses Groq `openai/gpt-oss-20b` (`temperature=0`, `max_tokens=300`) wrapped in `retry_async`.
   - **Pre-retrieval mode (`has_retrieved == False`):** Uses `QUERY_REWRITE_PROMPT` with formatted `chat_history` (last `MAX_HISTORY_MESSAGES = 4`, truncated to `MAX_MESSAGE_LENGTH = 500` chars each) to resolve pronouns and follow-up context into a standalone query before the first search. Does **not** increment `rewrite_attempts`.
   - **Keyword retry mode (`has_retrieved == True`):** Triggered after failed grading or a fallback refusal when `rewrite_attempts < MAX_REWRITE_ATTEMPTS` (default `1`). Uses `KEYWORD_REWRITE_PROMPT` to distill 3–8 specific entities/verbatim terms and increments `rewrite_attempts`.

3. **`retrieve` (`retrieve_node`):**
   - Queries Pinecone using `rewritten_ques or question` via `retrieve_documents()`, strictly filtered by `{"company_id": company_id}` plus `"document_id"` when scoped.
   - Fetches `RETRIEVAL_TOP_K` (default `40`) candidates and sets `has_retrieved = True`.

4. **`grade` (`grade_documents_node`):**
   - Calls `rerank_documents()` (local CPU CrossEncoder + squared-IDF lexical fusion, returning top `RERANK_TOP_N = 5`).
   - Sets `is_relevant = True` when at least `MIN_RELEVANT_CHUNKS` (default `1`) scores `>= RERANK_MIN_SCORE` (default `-0.5`).
   - When relevant, retains chunks scoring `>= RERANK_CONTEXT_MIN_SCORE` (default `-3.5`) for generation; otherwise clears `documents` to `[]`.

5. **`generate` (`generate_answer_node`):**
   - Formats retrieved chunks via `format_context()` as `[Source N | <filename> | page <page> | <chunk_type>]`.
   - Calls Groq `openai/gpt-oss-120b` (`temperature=0`) using `RAG_PROMPT`, passing original question, optional standalone search query, and up to 6 recent chat-history turns marked explicitly as **untrusted data**.
   - **Citation Validation & Single Repair Guardrail:** For any non-fallback/non-refusal answer, checks `extract_valid_citation_indices(answer, max_source)` and `find_invalid_citation_indices(answer, max_source)`. If valid citations are missing **or** any out-of-range `[N]` marker appears, runs one repair call with `RAG_CITATION_RETRY_PROMPT`. If the repaired reply is empty, still uncited, or still contains any invalid marker, returns `FALLBACK_ANSWER` (`"I couldn't find enough relevant information in the available documents to answer this question."`).
   - Afterwards, `route_after_generation` triggers one keyword-rewrite retry if the answer is a fallback/refusal and `rewrite_attempts < MAX_REWRITE_ATTEMPTS`; otherwise proceeds to `build_sources`.

6. **`build_sources` (`build_sources_node`):**
   - Returns `sources: []` if `documents` is empty, the answer is a fallback/refusal, or no valid `[N]` citations are present (never attaches arbitrary top chunks).
   - Maps only the chunks referenced by valid `[1]..[N]` markers, deduplicating by `(document_id, filename, page)` while preserving first-appearance order:

```json
{
  "document_id": "6765b4c2e1f9a01234567890",
  "filename": "Company-Leave-Policy.pdf",
  "page": 3
}
```

7. **`fallback` (`fallback_node`):**
   - Returns `FALLBACK_ANSWER` and `sources: []` when retrieval grading fails and retry attempts are exhausted.

---

## 5. Document Ingestion & Retrieval Pipeline

### Ingestion Flow

```mermaid
sequenceDiagram
    participant Node as node-backend
    participant API as POST /ingest
    participant BG as _run_ingest_background
    participant Cloud as Cloudinary (HTTPS)
    participant Parser as Unstructured + Gemini
    participant Embed as BGE + Pinecone

    Node->>API: POST /ingest (X-Internal-Key, X-Request-ID)
    API->>API: Validate IngestRequest (company_id, file_url, callback_url)
    API-->>Node: 202 Accepted { document_id, status: "processing" }
    API->>BG: Schedule FastAPI BackgroundTask
    BG->>Cloud: Stream PDF (allowlisted HTTPS host, no redirects, <= 20 MiB, %PDF- check)
    BG->>Parser: Offload partition_pdf() to worker thread (+ Markdown tables & optional VLM)
    BG->>BG: split_documents() + filter_non_blank_chunks()
    alt Zero non-blank chunks
        BG-->>BG: Raise NoUsableContentError ("NO_USABLE_CONTENT")
    else Has usable chunks
        BG->>Embed: Delete prior vectors for (document_id, company_id)
        BG->>Embed: Stamp company_id/document_id/filename/chunk_index & upsert chunks
    end
    BG->>BG: Always delete downloaded temp PDF in finally
    BG->>Node: PATCH callback_url (up to 4 total attempts, no redirects)
    opt Callback returns HTTP 404
        BG->>Embed: Best-effort delete orphan vectors for (document_id, company_id)
    end
```

Step-by-step details:

1. **SSRF-Validated Streaming Download (`app/service/file_service.py`):** Verifies HTTPS, port `443`/default, no credentials, exact hostname in `ALLOWED_FILE_HOSTS`, disables redirects (`follow_redirects=False`), checks `Content-Length`, enforces `MAX_PDF_DOWNLOAD_BYTES` (20 MiB) while streaming in 64 KiB chunks under `DOWNLOAD_DEADLINE_SECONDS` (`120.0s` overall deadline; per-request timeout capped at `30.0s`, connect timeout capped at `10.0s`), verifies `%PDF-` magic bytes, and deletes partial temp files on any failure (`BaseException`). Never sends `X-Internal-Key`.
2. **Parsing (`app/document_parser/`):** Calls `partition_pdf` in `asyncio.to_thread` with `PDF_PARSE_STRATEGY` (`fast` default; `hi_res` enables `infer_table_structure=True` and image/table extraction). Tables are converted from HTML (`text_as_html`) to clean Markdown pipe tables with `colspan`/`rowspan` expansion (`table_utils.py`). Qualifying images (caption present, `>= 15` OCR words, or `>= 3` words with diagram keywords like `flowchart`/`diagram`/`figure`) are described via Gemini Vision up to `MAX_VISION_IMAGES_PER_DOC` (`15`), falling back to OCR text on cap or failure.
3. **Chunking (`app/rag/chunker.py`):**
   - Never merges text elements across a page number change; normalizes `page`, `page_start`, and `page_end` as integers.
   - Tracks real section headings (`Title`/`Header`/`Headline`, ignoring bare page numbers) and prepends `Header: <title>` to subsequent text chunks split with `RecursiveCharacterTextSplitter(chunk_size=1000, chunk_overlap=200)`.
   - Splits large Markdown tables by rows (`max_chars=650`) while repeating both the `Document:`/`Header:` prefix and the Markdown table header/separator on every chunk.
4. **Embedding & Upsert (`app/rag/embeddings.py`, `app/rag/vector_store.py`):**
   - Rejects documents with zero non-blank chunks **before** deleting any existing vectors (protects existing good content from empty re-ingests).
   - Deletes prior vectors matching `{"document_id": document_id, "company_id": company_id}`, stamps `company_id`, `document_id`, `filename`, and `chunk_index` onto each chunk, assigns IDs `{document_id}_chunk_{index}`, and upserts with `retry_async`.
5. **Cleanup & Callback (`app/rag/pipeline.py`, `app/routes/ingest.py`):**
   - Temp PDF file is always removed in `finally`.
   - Callback delivery runs in its own `try/except` block (1 initial + `CALLBACK_MAX_RETRIES = 3` retries with exponential backoff `1s`, `2s`, `4s`). A failed `completed` callback logs metadata and returns without overwriting the outcome with `failed`.
   - If `node-backend` replies `404` to the callback (document removed mid-ingest), retries stop immediately and orphan vectors are deleted on a best-effort basis.

### Failure Codes (`_classify_ingest_error_code` in `app/routes/ingest.py`)

| `error` Code | Cause |
| --- | --- |
| `NO_USABLE_CONTENT` | `NoUsableContentError`, blank/scanned PDF yielding 0 non-blank chunks, or `chunks < 1` returned by ingestion |
| `INGEST_TIMEOUT` | Mapped upstream status is `504` (download deadline exceeded or upstream timeout) |
| `INGEST_FAILED` | Any other ingestion failure (disallowed/non-200 download, invalid PDF magic bytes, oversized file, parser error, or upstream provider failure) |

### Retrieval & Citation Flow

1. **Tenant Filtering:** `retrieve_documents()` requires non-blank `company_id` and always builds `filter={"company_id": normalized_company_id}` (plus `"document_id": document_id` when scoped).
2. **Vector Candidate Pool:** Queries Pinecone with `BAAI/bge-small-en-v1.5` query instruction prefix (`"Represent this sentence for searching relevant passages: "`) for `RETRIEVAL_TOP_K = 40` candidates.
3. **Hybrid Reranking (`app/rag/reranker.py`):**
   - Filters bare numeric page-number stubs (`<= 4` digits after removing prefix lines).
   - Computes normalized squared-IDF lexical overlap across the candidate pool.
   - Shortlists the union of the top `RERANK_CANDIDATE_VECTOR_K = 16` vector hits and top `RERANK_CANDIDATE_LEX_K = 10` lexical hits for fast CPU `CrossEncoder` scoring.
   - Final rank score: `ce_score + RERANK_LEXICAL_WEIGHT * lex_score` (`RERANK_LEXICAL_WEIGHT = 6.0`), returning top `RERANK_TOP_N = 5`.
4. **Thresholding & Sources:** Generation runs only if at least `MIN_RELEVANT_CHUNKS = 1` scores `>= RERANK_MIN_SCORE = -0.5`; context keeps chunks scoring `>= RERANK_CONTEXT_MIN_SCORE = -3.5`. `build_sources_node` outputs only chunks explicitly cited with valid `[1]..[N]` markers, deduplicated by `(document_id, filename, page)`.

---

## 6. Security & Multi-Tenancy Controls

- **Internal Service Authentication (`app/core/security.py`):** Every endpoint except `/health` and `/ready` requires `X-Internal-Key` checked against `INTERNAL_API_KEY` via `hmac.compare_digest` (constant-time). Missing `INTERNAL_API_KEY` fails closed at startup (`validate_startup_config`) and returns `500` in the dependency.
- **Strict Tenant Isolation:** `company_id` is mandatory and non-blank on `POST /ingest`, `POST /query`, and `DELETE /documents/{document_id}` (validated at route, pipeline, vector store, and retriever layers). Every vector carries `company_id` metadata; every query and delete filters by `company_id`.
- **SSRF & Outbound URL Controls (`app/service/file_service.py`):**
  - PDF downloads require `https://`, port `443`/default, no credentials/whitespace, and hostname in `ALLOWED_FILE_HOSTS` (default `res.cloudinary.com,api.cloudinary.com`).
  - Downloads disable HTTP redirects, stream directly to disk with a `20 MiB` cap, enforce a `120.0s` deadline, verify `%PDF-` magic bytes, unlink partial files on any exit, and **never** attach `X-Internal-Key`.
  - Ingest callbacks require exact origin match with `BACKEND_INTERNAL_URL`, no credentials/query/fragment, path `/api/internal/documents/<24-hex>/status` matching `document_id`, and `follow_redirects=False` (`3xx` rejected).
- **Prompt-Injection Guardrails (`app/llm/prompts.py`, `app/graph/nodes.py`):** Retrieved context, draft answers, and conversation history are explicitly marked as untrusted data instructing the LLM to ignore embedded directives.
- **Safe Structured Logging (`app/core/logger.py`):** Formats logs as `%(asctime)s | %(levelname)s | %(name)s | req=%(request_id)s | %(message)s`. Request middleware logs only method, path, status, and duration; ingestion/callback logs record IDs, counts, status, and exception class names (no secret keys, signed URLs, chunk bodies, or raw rewritten questions).
- **Production Network Rule:** Bind FastAPI to a private network interface only; never expose `ai-service` or `node-backend`'s `/api/internal/*` routes through public ingress.

---

## 7. Environment Variables

### Variables in `ai-service/.env.example`

| Variable | Required | Default / Example | Description |
| --- | --- | --- | --- |
| `INTERNAL_API_KEY` | Yes | *(empty — must set)* | Shared secret validated against `X-Internal-Key`; must match `node-backend` |
| `ALLOWED_FILE_HOSTS` | No | `res.cloudinary.com,api.cloudinary.com` | Comma-separated HTTPS hostnames allowed for PDF downloads in `/ingest` |
| `BACKEND_INTERNAL_URL` | Required when `callback_url` is sent | `http://127.0.0.1:5000` | Exact origin (`scheme://host[:port]`, no path/query) allowed for ingest callbacks |
| `PINECONE_API_KEY` | Yes | *(empty — must set)* | Pinecone API key (validated at startup & module import) |
| `PINECONE_INDEX_NAME` | Yes | *(empty — must set)* | Target Pinecone index name (must match embedding dimension, `384` for BGE-small) |
| `GROQ_API_KEY` | Yes (for `/query`) | *(empty — must set)* | Groq API key used by answer generation and query rewriting models |
| `GEMINI_API_KEY` | Optional (when VLM runs) | *(empty)* | Google Gemini API key; loaded lazily only when figure description runs |
| `PDF_PARSE_STRATEGY` | No | `fast` | Unstructured strategy: `fast`, `hi_res` (tables + images), `auto`, or `ocr_only` |
| `LOG_LEVEL` | No | `INFO` | Stdlib log level (`DEBUG`, `INFO`, `WARNING`, `ERROR`, `CRITICAL`) |
| `RAG_TOP_K` | No | `5` | Listed in `.env.example` *(see code note below — `app/config/rag.py` actually reads `RAG_RETRIEVAL_TOP_K` and `RAG_RERANK_TOP_N`)* |
| `RAG_MIN_RELEVANCE_SCORE` | No | `0.60` | Legacy/reference threshold loaded into `MIN_RELEVANCE_SCORE` in `app/config/rag.py` |
| `RAG_MIN_RELEVANT_CHUNKS` | No | `1` | Minimum chunks passing `RERANK_MIN_SCORE` required to consider retrieval relevant |
| `RAG_MAX_REWRITE_ATTEMPTS` | No | `1` | Maximum post-retrieval keyword-rewrite retry attempts |
| `RAG_MAX_HISTORY_MESSAGES` | No | `4` | Max recent messages included by `format_chat_history()` for query rewriting |
| `RAG_MAX_MESSAGE_LENGTH` | No | `500` | Per-message character cap inside `format_chat_history()` |

### Additional Optional Variables Read Directly in Code

| Variable | Code Location | Default | Description |
| --- | --- | --- | --- |
| `EMBEDDING_MODEL_NAME` | `app/rag/embeddings.py` | `BAAI/bge-small-en-v1.5` | HuggingFace embedding model (must match Pinecone index dimensions) |
| `RAG_RETRIEVAL_TOP_K` | `app/config/rag.py` | `40` | Pinecone vector candidate pool size before reranking |
| `RAG_RERANKER_MODEL` | `app/config/rag.py` | `cross-encoder/ms-marco-MiniLM-L-6-v2` | CrossEncoder model name for reranking |
| `RAG_RERANK_TOP_N` | `app/config/rag.py` | `5` | Max reranked chunks returned by `rerank_documents()` |
| `RAG_RERANK_MIN_SCORE` | `app/config/rag.py` | `-0.5` | Minimum hybrid rerank score for a chunk to count as a strong match |
| `RAG_RERANK_CONTEXT_MIN_SCORE` | `app/config/rag.py` | `-3.5` | Minimum hybrid rerank score for chunks kept in LLM context |
| `RAG_RERANK_CANDIDATE_VECTOR_K` | `app/config/rag.py` | `16` | Top vector candidates shortlisted for CrossEncoder scoring |
| `RAG_RERANK_CANDIDATE_LEX_K` | `app/config/rag.py` | `10` | Top lexical-IDF candidates shortlisted for CrossEncoder scoring |
| `RAG_RERANK_LEXICAL_WEIGHT` | `app/config/rag.py` | `6.0` | Weight applied to normalized squared-IDF score during reranking |
| `MAX_VISION_IMAGES_PER_DOC` | `app/config/rag.py` | `15` | Cap on Gemini Vision calls per ingested PDF |
| `GEMINI_VISION_MODEL` | `app/config/rag.py` | `gemini-3.5-flash-lite` | Gemini model used for qualifying figure descriptions |

> **Never** commit real API keys, tokens, or secrets into `.env.example`, READMEs, or version control.

---

## 8. Local Development Setup & Verification

### Prerequisites

- **Python 3.11+** (`file_service.py` uses `asyncio.timeout`, introduced in Python 3.11)
- Pinecone index created with matching embedding dimension (`384` for `BAAI/bge-small-en-v1.5`)
- Shared `INTERNAL_API_KEY` matching `node-backend/.env`
- Valid `GROQ_API_KEY` (and `GEMINI_API_KEY` if using `PDF_PARSE_STRATEGY=hi_res` with figure descriptions)

### Windows (PowerShell)

```powershell
cd ai-service
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Edit .env with your real keys and matching INTERNAL_API_KEY

uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### Linux / macOS

```bash
cd ai-service
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Edit .env with your real keys and matching INTERNAL_API_KEY

uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### Quick Verification

With the server running on `http://127.0.0.1:8000`:

**Windows (PowerShell):**

```powershell
curl.exe -i http://127.0.0.1:8000/health
curl.exe -i http://127.0.0.1:8000/ready
```

**Linux / macOS:**

```bash
curl -i http://127.0.0.1:8000/health
curl -i http://127.0.0.1:8000/ready
```

Expected responses:

- `GET /health` -> `200 OK` with `{"status":"ok","service":"ai-service"}` and an `X-Request-ID` header.
- `GET /ready` -> `200 OK` with `{"status":"ready"}` once Pinecone and the embedding model initialize cleanly (or `503` with `{"status":"not_ready"}` if misconfigured/unreachable).
