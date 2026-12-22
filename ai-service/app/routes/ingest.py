import os

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, Request, status
from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.logger import logger, request_id_var
from app.core.resilience import map_upstream_exception, retry_async
from app.core.security import verify_internal_key
from app.rag.pipeline import ingest_document
from app.rag.vector_store import (
    NO_USABLE_CONTENT_CODE,
    NoUsableContentError,
    delete_document_vectors,
)
from app.service.file_service import validate_callback_url, validate_file_url

CALLBACK_MAX_RETRIES = 3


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

    @field_validator("file_url")
    @classmethod
    def validate_ingest_file_url(cls, value: str) -> str:
        return validate_file_url(value)

    @model_validator(mode="after")
    def validate_ingest_callback_url(self) -> "IngestRequest":
        if self.callback_url is not None:
            self.callback_url = validate_callback_url(self.callback_url, self.document_id)
        return self


async def _send_ingest_callback(
    callback_url: str,
    payload: dict,
    *,
    document_id: str = "unknown",
    request_id: str | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> str:
    validated_url = validate_callback_url(callback_url, document_id)
    headers = {
        "X-Internal-Key": os.getenv("INTERNAL_API_KEY", ""),
    }
    clean_request_id = (request_id or "").strip()
    if clean_request_id and clean_request_id != "-":
        headers["X-Request-ID"] = clean_request_id
    outcome_status = payload.get("status", "unknown")

    async def _patch_status() -> str:
        async with httpx.AsyncClient(
            timeout=15.0,
            follow_redirects=False,
            transport=transport,
        ) as client:
            response = await client.patch(
                validated_url,
                json=payload,
                headers=headers,
                follow_redirects=False,
            )
            if 300 <= response.status_code < 400:
                raise ValueError("Callback redirect rejected")
            if response.status_code == 404:
                return "not_found"
            response.raise_for_status()
            return "delivered"

    return await retry_async(
        _patch_status,
        retries=CALLBACK_MAX_RETRIES,
        base_delay=1.0,
        operation=f"ingest callback document_id={document_id} status={outcome_status}",
    )


def _classify_ingest_error_code(exc: Exception, status_code: int) -> str:
    if isinstance(exc, NoUsableContentError) or getattr(exc, "code", None) == NO_USABLE_CONTENT_CODE:
        return NO_USABLE_CONTENT_CODE
    message = str(exc).strip().lower()
    if (
        message == "no_usable_content"
        or "no usable content" in message
        or "no text extracted" in message
    ):
        return NO_USABLE_CONTENT_CODE
    if status_code == 504:
        return "INGEST_TIMEOUT"
    return "INGEST_FAILED"


async def _run_ingest_background(
    *,
    file_url: str,
    document_id: str,
    company_id: str,
    filename: str,
    callback_url: str | None,
    request_id: str | None = None,
) -> None:
    clean_request_id = (request_id or "").strip()
    token = (
        request_id_var.set(clean_request_id)
        if clean_request_id and clean_request_id != "-"
        else None
    )
    try:
        logger.info(
            "Background ingestion started | company_id=%s document_id=%s",
            company_id,
            document_id,
        )

        # 1. Compute ingestion outcome independently from callback delivery
        try:
            result = await ingest_document(
                file_url=file_url,
                document_id=document_id,
                company_id=company_id,
                filename=filename,
            )
            pages = int(result.get("pages", 0)) if isinstance(result, dict) else 0
            chunks = int(result.get("chunks", 0)) if isinstance(result, dict) else len(result or [])
            if chunks < 1:
                raise NoUsableContentError(NO_USABLE_CONTENT_CODE)

            logger.info(
                "Background ingestion completed | document_id=%s pages=%d chunks=%d",
                document_id,
                pages,
                chunks,
            )
            callback_payload = {
                "status": "completed",
                "pages": pages,
                "chunks": chunks,
                "error": None,
            }
        except Exception as exc:
            mapped = map_upstream_exception(exc, operation=f"ingest document_id={document_id}")
            error_code = _classify_ingest_error_code(exc, mapped.status_code)
            logger.error(
                "Background ingestion failed | document_id=%s status=%s error_code=%s",
                document_id,
                mapped.status_code,
                error_code,
            )
            callback_payload = {
                "status": "failed",
                "error": error_code,
            }

        # 2. Deliver callback in a separate try block so delivery failures never emit a failed outcome
        if not callback_url:
            return

        try:
            delivery = await _send_ingest_callback(
                callback_url,
                callback_payload,
                document_id=document_id,
                request_id=clean_request_id or None,
            )
        except Exception as exc:
            logger.error(
                "Ingest callback delivery failed after %d attempts | document_id=%s status=%s error=%s",
                CALLBACK_MAX_RETRIES + 1,
                document_id,
                callback_payload.get("status"),
                type(exc).__name__,
            )
            return

        if delivery == "not_found":
            logger.warning(
                "Ingest callback returned 404; deleting orphan vectors | document_id=%s",
                document_id,
            )
            try:
                await delete_document_vectors(document_id, company_id)
            except Exception as cleanup_exc:
                logger.error(
                    "Orphan vector cleanup failed after callback 404 | document_id=%s error=%s",
                    document_id,
                    type(cleanup_exc).__name__,
                )
    finally:
        if token is not None:
            request_id_var.reset(token)


@router.post("/ingest", status_code=status.HTTP_202_ACCEPTED)
async def ingest(
    request: IngestRequest,
    http_request: Request,
    background_tasks: BackgroundTasks,
):
    try:
        req_id = request_id_var.get()
        if not req_id or req_id == "-":
            incoming = (http_request.headers.get("X-Request-ID") or "").strip()
            req_id = incoming if incoming else None

        background_tasks.add_task(
            _run_ingest_background,
            file_url=request.file_url,
            document_id=request.document_id,
            company_id=request.company_id,
            filename=request.filename,
            callback_url=request.callback_url,
            request_id=req_id,
        )

        return {
            "document_id": request.document_id,
            "status": "processing",
        }
    except Exception as error:
        raise map_upstream_exception(error, operation=f"schedule ingest document_id={request.document_id}") from error
