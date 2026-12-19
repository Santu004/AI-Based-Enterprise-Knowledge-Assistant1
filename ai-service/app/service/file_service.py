import os
from pathlib import Path
from tempfile import NamedTemporaryFile

import httpx

from app.core.logger import logger
from app.core.resilience import retry_async


async def download_pdf(file_url: str) -> Path:
    """
    Download a PDF from Cloudinary and save it to a temporary file.
    """
    async def _fetch_pdf() -> bytes:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                file_url,
                follow_redirects=True,
                timeout=60.0,
            )
            response.raise_for_status()
            return response.content

    content = await retry_async(
        _fetch_pdf,
        retries=1,
        base_delay=1.0,
        operation="download PDF from storage",
    )

    temp_file = NamedTemporaryFile(
        mode="wb",
        suffix=".pdf",
        delete=False,
    )
    try:
        temp_file.write(content)
        temp_file.close()
        return Path(temp_file.name)
    except Exception:
        temp_file.close()
        if os.path.exists(temp_file.name):
            os.unlink(temp_file.name)
        raise


def delete_pdf_temp_file(file_path: str | Path) -> None:
    path = Path(file_path)

    if path.exists():
        path.unlink()
        logger.debug("Deleted temp file: %s", file_path)
