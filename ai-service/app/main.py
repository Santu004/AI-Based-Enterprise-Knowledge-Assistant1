from contextlib import asynccontextmanager
import os
import re
import time
from uuid import uuid4

from fastapi import FastAPI, Request

from app.core.logger import logger, request_id_var
from app.routes.health import router as health_router
from app.routes.ingest import router as ingest_router
from app.routes.query import router as query_router
from app.routes.documents import router as documents_router

_SAFE_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
_REQUIRED_ENV_VARS = (
    "INTERNAL_API_KEY",
    "PINECONE_API_KEY",
    "PINECONE_INDEX_NAME",
)


def validate_startup_config() -> None:
    """Fail fast at startup if required environment variables are missing or blank."""
    missing = [name for name in _REQUIRED_ENV_VARS if not (os.getenv(name) or "").strip()]
    if missing:
        raise ValueError(f"Missing required environment variables: {', '.join(missing)}")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    validate_startup_config()
    from app.document_parser.parser import get_pdf_parser_provider, is_vision_enabled
    from app.rag.embeddings import get_embedding_provider
    from app.rag.reranker import get_reranker_provider

    logger.info(
        "Active providers | embedding=%s reranker=%s pdf_parser=%s vision_enabled=%s",
        get_embedding_provider(),
        get_reranker_provider(),
        get_pdf_parser_provider(),
        is_vision_enabled(),
    )
    yield


app = FastAPI(
    title="AI Enterprise Knowledge Assistant",
    version="1.0.0",
    lifespan=lifespan,
)


@app.middleware("http")
async def request_id_middleware(request: Request, call_next):
    incoming = (request.headers.get("X-Request-ID") or "").strip()
    request_id = incoming if _SAFE_REQUEST_ID_RE.match(incoming) else uuid4().hex
    token = request_id_var.set(request_id)
    start = time.perf_counter()

    try:
        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        duration_ms = (time.perf_counter() - start) * 1000.0
        logger.info(
            "%s %s %s %.1fms",
            request.method,
            request.url.path,
            response.status_code,
            duration_ms,
        )
        return response
    finally:
        request_id_var.reset(token)


app.include_router(health_router)
app.include_router(ingest_router)
app.include_router(query_router)
app.include_router(documents_router)