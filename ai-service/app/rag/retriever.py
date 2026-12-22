import asyncio
import logging

from langchain_core.documents import Document

from app.config.rag import RETRIEVAL_TOP_K
from app.core.logger import logger
from app.core.resilience import retry_async
from app.rag.vector_store import get_vector_store


# Retrieve Documents from Pinecone Vector Store
async def retrieve_documents(
    query: str,
    company_id: str,
    document_id: str | None = None,
    top_k: int = RETRIEVAL_TOP_K,
) -> list[tuple[Document, float]]:
    """
    Retrieve the most relevant document chunks for a user query scoped to company_id.
    """
    normalized_company_id = company_id.strip() if isinstance(company_id, str) else ""
    if not normalized_company_id:
        raise ValueError("company_id is required")

    vector_store = await asyncio.to_thread(get_vector_store)

    search_filter = {"company_id": normalized_company_id}
    if document_id:
        search_filter["document_id"] = document_id

    results = await retry_async(
        lambda: vector_store.asimilarity_search_with_relevance_scores(
            query=query,
            k=top_k,
            filter=search_filter,
        ),
        operation="Pinecone similarity search",
    )

    if logger.isEnabledFor(logging.DEBUG):
        logger.debug("Retrieved %d chunks for query", len(results))
        for i, (document, score) in enumerate(results, start=1):
            logger.debug(
                "Result %d | score=%.4f document_id=%s page=%s element=%s chunk_type=%s content_len=%d",
                i,
                score,
                document.metadata.get("document_id"),
                document.metadata.get("page"),
                document.metadata.get("element_type"),
                document.metadata.get("chunk_type"),
                len(document.page_content or ""),
            )

    return results
