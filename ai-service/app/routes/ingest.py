import os

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, status
from pydantic import BaseModel, Field, field_validator

from app.core.logger import logger
from app.core.resilience import map_upstream_exception, retry_async
from app.core.security import verify_internal_key
from app.rag.pipeline import ingest_document


router = APIRouter(dependencies=[Depends(verify_internal_key)])


class IngestRequest(BaseModel):
    file_url: str = Field(..., min_length=1)
    document_id: str = Field(..., min_length=1)
    company_id: str = Field(..., min_length=1)
    filename: str = Field(..., min_length=1)
    callback_url: str | None = None

    @field_validator("company_id")
    @classmethod
    def validate_company_id(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("company_id must not be blank")
        return stripped


async def _send_ingest_callback(callback_url: str, payload: dict) -> None:
    headers = {
        "X-Internal-Key": os.getenv("INTERNAL_API_KEY", ""),
    }

    async def _patch_status() -> None:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.patch(
                callback_url,
                json=payload,
                headers=headers,
            )
            response.raise_for_status()

    await retry_async(
        _patch_status,
        retries=1,
        base_delay=1.0,
        operation=f"ingest callback {callback_url}",
    )


async def _run_ingest_background(
    *,
    file_url: str,
    document_id: str,
    company_id: str,
    filename: str,
    callback_url: str | None,
) -> None:
    logger.info(
        "Background ingestion started | company_id=%s document_id=%s filename=%s",
        company_id,
        document_id,
        filename,
    )
    try:
        result = await ingest_document(
            file_url=file_url,
            document_id=document_id,
            company_id=company_id,
            filename=filename,
        )
        pages = int(result.get("pages", 0)) if isinstance(result, dict) else 0
        chunks = int(result.get("chunks", 0)) if isinstance(result, dict) else len(result or [])

        logger.info(
            "Background ingestion completed | document_id=%s pages=%d chunks=%d",
            document_id,
            pages,
            chunks,
        )

        if callback_url:
            await _send_ingest_callback(
                callback_url,
                {
                    "status": "completed",
                    "pages": pages,
                    "chunks": chunks,
                    "error": None,
                },
            )
    except Exception as exc:
        mapped = map_upstream_exception(exc, operation=f"ingest document_id={document_id}")
        logger.error(
            "Background ingestion failed | document_id=%s status=%s detail=%s",
            document_id,
            mapped.status_code,
            mapped.detail,
        )

        if callback_url:
            try:
                await _send_ingest_callback(
                    callback_url,
                    {
                        "status": "failed",
                        "error": str(mapped.detail)[:500],
                    },
                )
            except Exception:
                logger.exception(
                    "Failed to send failure callback for document_id=%s",
                    document_id,
                )


@router.post("/ingest", status_code=status.HTTP_202_ACCEPTED)
async def ingest(request: IngestRequest, background_tasks: BackgroundTasks):
    try:
        background_tasks.add_task(
            _run_ingest_background,
            file_url=request.file_url,
            document_id=request.document_id,
            company_id=request.company_id,
            filename=request.filename,
            callback_url=request.callback_url,
        )

        return {
            "document_id": request.document_id,
            "status": "processing",
        }
    except Exception as error:
        raise map_upstream_exception(error, operation=f"schedule ingest document_id={request.document_id}") from error
