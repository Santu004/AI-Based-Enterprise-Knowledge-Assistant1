import asyncio
import os
import re
import time
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit

import httpx

from app.core.logger import logger

DEFAULT_ALLOWED_FILE_HOSTS = ("res.cloudinary.com", "api.cloudinary.com")
MAX_PDF_DOWNLOAD_BYTES = 20 * 1024 * 1024
DOWNLOAD_DEADLINE_SECONDS = 120.0 # 120.0 sec, 30.0 sec
DOWNLOAD_CHUNK_SIZE = 64 * 1024
PDF_MAGIC_BYTES = b"%PDF-"

_OBJECT_ID_RE = re.compile(r"^[0-9a-fA-F]{24}$")
_CALLBACK_PATH_RE = re.compile(r"^/api/internal/documents/([0-9a-fA-F]{24})/status$")


def get_allowed_file_hosts() -> tuple[str, ...]:
    raw = os.getenv("ALLOWED_FILE_HOSTS", "")
    hosts = tuple(host.strip().lower() for host in raw.split(",") if host.strip())
    return hosts or DEFAULT_ALLOWED_FILE_HOSTS


def validate_file_url(
    file_url: str,
    *,
    allowed_hosts: set[str] | tuple[str, ...] | None = None,
) -> str:
    if not isinstance(file_url, str):
        raise ValueError("file_url must be a string")

    raw = file_url.strip()
    if not raw or any(ch.isspace() for ch in raw):
        raise ValueError("file_url is invalid")

    parsed = urlsplit(raw)
    if parsed.scheme.lower() != "https":
        raise ValueError("file_url must use https")

    if parsed.username is not None or parsed.password is not None:
        raise ValueError("file_url must not contain credentials")

    try:
        port = parsed.port
    except ValueError as exc:
        raise ValueError("file_url has invalid port") from exc

    if port is not None and port != 443:
        raise ValueError("file_url port is not allowed")

    hostname = (parsed.hostname or "").lower()
    if not hostname or hostname.endswith("."):
        raise ValueError("file_url host is invalid")

    source_hosts = allowed_hosts if allowed_hosts is not None else get_allowed_file_hosts()
    allowlist = {host.strip().lower() for host in source_hosts if host.strip()}
    if hostname not in allowlist:
        raise ValueError("file_url host is not allowed")

    return raw


def _extract_origin(raw_url: str) -> tuple[str, str, int]:
    cleaned = raw_url.strip()
    if not cleaned or any(ch.isspace() for ch in cleaned):
        raise ValueError("BACKEND_INTERNAL_URL is invalid")

    parsed = urlsplit(cleaned)
    scheme = parsed.scheme.lower()
    if scheme not in ("http", "https"):
        raise ValueError("BACKEND_INTERNAL_URL must use http or https")

    if parsed.username is not None or parsed.password is not None:
        raise ValueError("BACKEND_INTERNAL_URL must not contain credentials")

    if parsed.path not in ("", "/") or parsed.query or parsed.fragment or "?" in cleaned or "#" in cleaned:
        raise ValueError("BACKEND_INTERNAL_URL must be an origin without path, query, or fragment")

    hostname = (parsed.hostname or "").lower()
    if not hostname:
        raise ValueError("BACKEND_INTERNAL_URL host is invalid")

    try:
        port = parsed.port
    except ValueError as exc:
        raise ValueError("BACKEND_INTERNAL_URL has invalid port") from exc

    effective_port = port if port is not None else (443 if scheme == "https" else 80)
    return (scheme, hostname, effective_port)


def validate_callback_url(
    callback_url: str,
    document_id: str,
    *,
    backend_internal_url: str | None = None,
) -> str:
    doc_id = (document_id or "").strip() if isinstance(document_id, str) else ""
    if not _OBJECT_ID_RE.match(doc_id):
        raise ValueError("document_id must be a 24-character hex identifier")

    internal_base = (
        backend_internal_url
        if backend_internal_url is not None
        else os.getenv("BACKEND_INTERNAL_URL", "")
    )
    if not isinstance(internal_base, str) or not internal_base.strip():
        raise ValueError("BACKEND_INTERNAL_URL must be configured")

    expected_origin = _extract_origin(internal_base)

    if not isinstance(callback_url, str):
        raise ValueError("callback_url must be a string")

    raw = callback_url.strip()
    if not raw or any(ch.isspace() for ch in raw):
        raise ValueError("callback_url is invalid")

    parsed = urlsplit(raw)
    scheme = parsed.scheme.lower()
    if scheme not in ("http", "https"):
        raise ValueError("callback_url must use http or https")

    if parsed.username is not None or parsed.password is not None:
        raise ValueError("callback_url must not contain credentials")

    if parsed.query or parsed.fragment or "?" in raw or "#" in raw:
        raise ValueError("callback_url must not contain query or fragment")

    hostname = (parsed.hostname or "").lower()
    if not hostname:
        raise ValueError("callback_url host is invalid")

    try:
        port = parsed.port
    except ValueError as exc:
        raise ValueError("callback_url has invalid port") from exc

    effective_port = port if port is not None else (443 if scheme == "https" else 80)
    if (scheme, hostname, effective_port) != expected_origin:
        raise ValueError("callback_url origin is not allowed")

    match = _CALLBACK_PATH_RE.match(parsed.path)
    if not match or match.group(1) != doc_id:
        raise ValueError("callback_url path does not match document_id")

    return raw


async def download_pdf(
    file_url: str,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
    deadline_seconds: float = DOWNLOAD_DEADLINE_SECONDS,
    max_bytes: int = MAX_PDF_DOWNLOAD_BYTES,
) -> Path:
    """
    Stream a validated HTTPS PDF from an allowed host into a temp file.
    Refuses redirects, enforces size/deadline caps, checks %PDF- magic bytes,
    never attaches X-Internal-Key, and deletes partial temp files on any exit.
    """
    validated_url = validate_file_url(file_url)
    deadline = time.monotonic() + deadline_seconds
    request_timeout = min(30.0, deadline_seconds) if deadline_seconds > 0 else 1.0
    timeout = httpx.Timeout(request_timeout, connect=min(10.0, request_timeout))

    temp_file = None
    temp_path: str | None = None
    try:
        async with asyncio.timeout(deadline_seconds):
            async with httpx.AsyncClient(
                follow_redirects=False,
                timeout=timeout,
                transport=transport,
            ) as client:
                async with client.stream(
                    "GET",
                    validated_url,
                    follow_redirects=False,
                ) as response:
                    if response.status_code != 200:
                        raise ValueError(
                            f"PDF download rejected with status {response.status_code}"
                        )

                    content_length_raw = response.headers.get("content-length")
                    if content_length_raw is not None:
                        try:
                            content_length = int(content_length_raw)
                        except ValueError:
                            content_length = None
                        if content_length is not None and content_length > max_bytes:
                            raise ValueError("PDF exceeds maximum allowed size")

                    temp_file = NamedTemporaryFile(
                        mode="wb",
                        suffix=".pdf",
                        delete=False,
                    )
                    temp_path = temp_file.name

                    bytes_read = 0
                    header = bytearray()
                    async for chunk in response.aiter_bytes(chunk_size=DOWNLOAD_CHUNK_SIZE):
                        if time.monotonic() > deadline:
                            raise TimeoutError("PDF download exceeded deadline")
                        if not chunk:
                            continue

                        bytes_read += len(chunk)
                        if bytes_read > max_bytes:
                            raise ValueError("PDF exceeds maximum allowed size")

                        if len(header) < len(PDF_MAGIC_BYTES):
                            needed = len(PDF_MAGIC_BYTES) - len(header)
                            header.extend(chunk[:needed])
                            if len(header) == len(PDF_MAGIC_BYTES) and bytes(header) != PDF_MAGIC_BYTES:
                                raise ValueError("Downloaded file is not a valid PDF")

                        temp_file.write(chunk)

                    if bytes_read < len(PDF_MAGIC_BYTES) or bytes(header) != PDF_MAGIC_BYTES:
                        raise ValueError("Downloaded file is not a valid PDF")

        temp_file.close()
        temp_file = None
        return Path(temp_path)
    except BaseException:
        if temp_file is not None:
            temp_file.close()
        if temp_path and os.path.exists(temp_path):
            os.unlink(temp_path)
        raise


def delete_pdf_temp_file(file_path: str | Path) -> None:
    path = Path(file_path)

    if path.exists():
        path.unlink()
        logger.debug("Deleted temp file: %s", file_path)
