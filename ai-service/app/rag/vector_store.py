import asyncio
from functools import lru_cache

from langchain_core.documents import Document
from langchain_pinecone import PineconeVectorStore
from pinecone.exceptions import NotFoundException

from app.config.pinecone import (
    PINECONE_API_KEY,
    PINECONE_INDEX_NAME,
)
from app.core.logger import logger
from app.core.resilience import retry_async
from app.rag.embeddings import get_embeddings

NO_USABLE_CONTENT_CODE = "NO_USABLE_CONTENT"


class NoUsableContentError(ValueError):
    """Raised when ingestion yields zero non-blank chunks."""

    def __init__(self, message: str = NO_USABLE_CONTENT_CODE) -> None:
        super().__init__(message)
        self.code = NO_USABLE_CONTENT_CODE


def filter_non_blank_chunks(chunks: list[Document] | None) -> list[Document]:
    """Return only chunks whose page_content contains non-whitespace text."""
    return [
        chunk
        for chunk in (chunks or [])
        if isinstance(getattr(chunk, "page_content", None), str) and chunk.page_content.strip()
    ]


@lru_cache(maxsize=1)
def get_vector_store() -> PineconeVectorStore:
    """
    Return a cached Pinecone vector store backed by cached embeddings.
    """
    embedding_model = get_embeddings()

    return PineconeVectorStore(
        index_name=PINECONE_INDEX_NAME,
        embedding=embedding_model,
        pinecone_api_key=PINECONE_API_KEY,
    )


def _is_namespace_not_found(exc: Exception) -> bool:
    """Return True only for a real Pinecone 'namespace not found' error, never generic 404s."""
    if not isinstance(exc, NotFoundException):
        return False
    details = " ".join(
        str(part or "")
        for part in (
            getattr(exc, "reason", None),
            getattr(exc, "body", None),
            str(exc),
        )
    ).lower()
    return "namespace" in details and "not found" in details


async def delete_document_vectors(document_id: str, company_id: str) -> None:
    """
    Delete all Pinecone vectors associated with (document_id, company_id).
    """
    normalized_company_id = company_id.strip() if isinstance(company_id, str) else ""
    if not normalized_company_id:
        raise ValueError("company_id is required")

    vector_store = await asyncio.to_thread(get_vector_store)

    try:
        await retry_async(
            lambda: vector_store.adelete(
                filter={"document_id": document_id, "company_id": normalized_company_id}
            ),
            operation=f"delete vectors for {document_id}",
        )
    except Exception as exc:
        if _is_namespace_not_found(exc):
            logger.debug("No existing namespace found to delete for document_id=%s", document_id)
            return
        raise


async def add_documents(
    chunks: list[Document],
    document_id: str,
    filename: str,
    company_id: str,
) -> list[str]:
    """
    Remove any prior vectors for document_id, then embed and upsert new chunks
    stamped with company_id metadata.
    """
    normalized_company_id = company_id.strip() if isinstance(company_id, str) else ""
    if not normalized_company_id:
        raise ValueError("company_id is required")

    usable_chunks = filter_non_blank_chunks(chunks)
    if not usable_chunks:
        logger.warning(
            "Skipping vector delete/upsert: no usable non-blank chunks | document_id=%s",
            document_id,
        )
        raise NoUsableContentError(NO_USABLE_CONTENT_CODE)

    await delete_document_vectors(document_id, normalized_company_id)

    ids: list[str] = []
    for index, chunk in enumerate(usable_chunks):
        chunk.metadata["company_id"] = normalized_company_id
        chunk.metadata["document_id"] = document_id
        chunk.metadata["filename"] = filename
        chunk.metadata["chunk_index"] = index
        ids.append(f"{document_id}_chunk_{index}")

    vector_store = await asyncio.to_thread(get_vector_store)

    await retry_async(
        lambda: vector_store.aadd_documents(documents=usable_chunks, ids=ids),
        operation=f"upsert {len(ids)} chunks for {document_id}",
    )

    return ids
