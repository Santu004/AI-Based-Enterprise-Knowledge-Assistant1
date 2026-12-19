import hmac
import os

from dotenv import load_dotenv
from fastapi import Header, HTTPException, status

from app.core.logger import logger


load_dotenv()


def verify_internal_key(
    x_internal_key: str | None = Header(default=None, alias="X-Internal-Key"),
) -> None:
    """Validate the X-Internal-Key header against INTERNAL_API_KEY using constant-time comparison."""
    expected_key = os.getenv("INTERNAL_API_KEY")

    if not expected_key:
        logger.error("INTERNAL_API_KEY is not configured")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Internal authentication is not configured",
        )

    if not x_internal_key or not hmac.compare_digest(
        x_internal_key.encode("utf-8"),
        expected_key.encode("utf-8"),
    ):
        logger.warning("Rejected request with missing or invalid X-Internal-Key")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing internal API key",
        )
