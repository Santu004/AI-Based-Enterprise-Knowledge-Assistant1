import asyncio
from functools import lru_cache

from langchain_core.documents import Document
from langchain_pinecone import PineconeVectorStore

from app.config.pinecone import (
    PINECONE_API_KEY,
    PINECONE_INDEX_NAME,
)
from app.core.logger import logger
from app.core.resilience import retry_async
from app.rag.embeddings import get_embeddings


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


async def delete_document_vectors(document_id: str) -> None:
    """
    Delete all Pinecone vectors associated with a document_id.
    """
    vector_store = await asyncio.to_thread(get_vector_store)

    try:
        await retry_async(
            lambda: vector_store.adelete(filter={"document_id": document_id}),
            operation=f"delete vectors for {document_id}",
        )
    except Exception as exc:
        message = str(exc).lower()
        if "namespace not found" in message or "404" in message:
            logger.debug("No existing vectors found to delete for document_id=%s", document_id)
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

    await delete_document_vectors(document_id)

    if not chunks:
        logger.warning("No chunks to add for document_id=%s filename=%s", document_id, filename)
        return []

    ids: list[str] = []
    for index, chunk in enumerate(chunks):
        chunk.metadata["company_id"] = normalized_company_id
        chunk.metadata["document_id"] = document_id
        chunk.metadata["filename"] = filename
        chunk.metadata["chunk_index"] = index
        ids.append(f"{document_id}_chunk_{index}")

    vector_store = await asyncio.to_thread(get_vector_store)

    await retry_async(
        lambda: vector_store.aadd_documents(documents=chunks, ids=ids),
        operation=f"upsert {len(ids)} chunks for {document_id}",
    )

    return ids
