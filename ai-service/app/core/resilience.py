import asyncio
from collections.abc import Awaitable, Callable
from typing import TypeVar

import httpx
from fastapi import HTTPException, status

from app.core.logger import logger


T = TypeVar("T")


def _extract_status_code(exc: Exception) -> int | None:
    if isinstance(exc, httpx.HTTPStatusError):
        return exc.response.status_code

    for attr in ("status_code", "status", "code"):
        val = getattr(exc, attr, None)
        if isinstance(val, int):
            return val

    return None


def is_transient_error(exc: Exception) -> bool:
    """
    Return True for transient upstream timeouts, rate limits, connection issues,
    and 5xx responses that are safe to retry once.
    """
    if isinstance(
        exc,
        (
            TimeoutError,
            asyncio.TimeoutError,
            httpx.TimeoutException,
            httpx.RequestError,
            ConnectionError,
        ),
    ):
        return True

    status_code = _extract_status_code(exc)
    if status_code is not None and (status_code == 429 or status_code >= 500):
        return True

    cls_name = type(exc).__name__.lower()
    message = str(exc).lower()
    if any(token in cls_name for token in ("ratelimit", "timeout", "connection", "serviceunavailable", "internalserver")):
        return True
    if "429" in message or "rate limit" in message or "timed out" in message:
        return True

    return False


async def retry_async(
    func: Callable[[], Awaitable[T]],
    *,
    retries: int = 1,
    base_delay: float = 1.0,
    operation: str = "upstream call",
) -> T:
    """
    Execute an async operation with bounded exponential backoff retries for transient failures.
    """
    attempt = 0
    while True:
        try:
            return await func()
        except Exception as exc:
            if attempt >= retries or not is_transient_error(exc):
                raise

            delay = base_delay * (2 ** attempt)
            logger.warning(
                "Transient error during %s (attempt %d/%d); retrying in %.1fs (%s)",
                operation,
                attempt + 1,
                retries + 1,
                delay,
                type(exc).__name__,
            )
            attempt += 1
            await asyncio.sleep(delay)


def map_upstream_exception(exc: Exception, *, operation: str = "request") -> HTTPException:
    """
    Convert upstream/provider exceptions into safe HTTP status codes without leaking internals.
    """
    if isinstance(exc, HTTPException):
        return exc

    status_code = _extract_status_code(exc)
    cls_name = type(exc).__name__.lower()
    module_name = type(exc).__module__.lower()
    message = str(exc).lower()

    if (
        status_code == 429
        or "ratelimit" in cls_name
        or "resourceexhausted" in cls_name
        or "toomanyrequests" in cls_name
        or "rate limit" in message
        or "too many requests" in message
        or "quota exceeded" in message
    ):
        logger.warning("Upstream rate limit during %s: %s", operation, type(exc).__name__)
        return HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Upstream service rate limit exceeded. Please try again shortly.",
        )

    if (
        isinstance(exc, (TimeoutError, asyncio.TimeoutError, httpx.TimeoutException))
        or status_code in (408, 504)
        or "timeout" in cls_name
        or "deadlineexceeded" in cls_name
    ):
        logger.warning("Upstream timeout during %s: %s", operation, type(exc).__name__)
        return HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Upstream service request timed out. Please try again.",
        )

    is_upstream_provider = any(
        provider in module_name
        for provider in ("httpx", "groq", "pinecone", "google", "aiohttp", "urllib", "requests")
    )
    if (
        isinstance(exc, (httpx.HTTPError, ConnectionError))
        or (status_code is not None and status_code >= 500)
        or is_upstream_provider
        or "connection" in cls_name
        or "apierror" in cls_name
    ):
        logger.error("Upstream provider error during %s (%s): %s", operation, type(exc).__name__, exc)
        return HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Upstream provider error. Please try again later.",
        )

    logger.exception("Unhandled error during %s", operation)
    return HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="Internal server error",
    )
