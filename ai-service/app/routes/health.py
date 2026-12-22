import asyncio

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from app.core.logger import logger
from app.rag.vector_store import get_vector_store

router = APIRouter()


@router.get("/health")
async def health_check():
    return {
        "status": "ok",
        "service": "ai-service",
    }


@router.get("/ready")
async def readiness_check():
    try:
        await asyncio.to_thread(get_vector_store)
    except Exception as exc:
        logger.warning("Readiness check failed: %s", type(exc).__name__)
        return JSONResponse(status_code=503, content={"status": "not_ready"})

    return {"status": "ready"}