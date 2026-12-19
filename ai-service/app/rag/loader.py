from pathlib import Path

from langchain_core.documents import Document

from app.core.logger import logger
from app.document_parser.parser import parse_pdf


async def load_document(file_path: str | Path) -> list[Document]:
    """
    Load a PDF and return LangChain Documents.
    """
    file_path = Path(file_path)
    logger.debug("load_document started | file=%s", file_path.name)

    if file_path.suffix.lower() != ".pdf":
        raise ValueError(
            f"Unsupported file type: {file_path.suffix}"
        )

    return await parse_pdf(file_path)
