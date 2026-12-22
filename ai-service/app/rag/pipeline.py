import asyncio
from pathlib import Path

from app.core.logger import logger
from app.graph.graph import rag_graph
from app.rag.chunker import split_documents
from app.rag.loader import load_document
from app.rag.vector_store import (
    NO_USABLE_CONTENT_CODE,
    NoUsableContentError,
    add_documents,
    delete_document_vectors,
    filter_non_blank_chunks,
)
from app.service.file_service import delete_pdf_temp_file, download_pdf


# Upload (Ingest) a Document
async def ingest_document(
    file_url: str,
    document_id: str,
    filename: str,
    company_id: str,
) -> dict:
    """
    Download, parse, chunk, embed, and store a company-scoped document in Pinecone.
    """
    normalized_company_id = company_id.strip() if isinstance(company_id, str) else ""
    if not normalized_company_id:
        raise ValueError("company_id is required")

    temp_file_path: Path | None = None

    try:
        # 1. Download PDF from Cloudinary
        temp_file_path = await download_pdf(file_url)

        # 2. Load PDF
        documents = await load_document(temp_file_path)

        # 3. Split into chunks off the event loop and require usable content before deleting vectors
        chunks = await asyncio.to_thread(split_documents, documents)
        usable_chunks = filter_non_blank_chunks(chunks)
        if not usable_chunks:
            raise NoUsableContentError(NO_USABLE_CONTENT_CODE)

        # 4. Embed and store in Pinecone (deletes stale vectors first)
        ids = await add_documents(
            chunks=usable_chunks,
            document_id=document_id,
            filename=filename,
            company_id=normalized_company_id,
        )
        if not ids:
            raise NoUsableContentError(NO_USABLE_CONTENT_CODE)

        page_numbers = [
            int(doc.metadata["page"])
            for doc in documents
            if doc.metadata.get("page") is not None
        ]
        pages = max(page_numbers) if page_numbers else 0

        return {
            "document_id": document_id,
            "chunks": len(ids),
            "pages": pages,
            "ids": ids,
        }

    except Exception:
        logger.exception("Error in ingest_document for document_id=%s", document_id)
        raise

    finally:
        if temp_file_path is not None:
            delete_pdf_temp_file(temp_file_path)


async def delete_document(document_id: str, company_id: str) -> dict:
    normalized_company_id = company_id.strip() if isinstance(company_id, str) else ""
    if not normalized_company_id:
        raise ValueError("company_id is required")

    try:
        await delete_document_vectors(document_id, normalized_company_id)
        return {
            "deleted": True,
            "document_id": document_id,
        }
    except Exception:
        logger.exception("Error in delete_document for document_id=%s", document_id)
        raise


async def answer_question(
    question: str,
    company_id: str,
    document_id: str | None = None,
    chat_history: list[dict] | None = None,
) -> dict:
    normalized_company_id = company_id.strip() if isinstance(company_id, str) else ""
    if not normalized_company_id:
        raise ValueError("company_id is required")

    try:
        initial_state = {
            "question": question,
            "rewritten_ques": None,
            "chat_history": chat_history or [],
            "company_id": normalized_company_id,
            "document_id": document_id,
            "documents": [],
            "has_retrieved": False,
            "is_relevant": False,
            "rewrite_attempts": 0,
            "retrieval_scores": [],
            "answer": "",
            "sources": [],
        }

        result = await rag_graph.ainvoke(initial_state)

        return {
            "answer": result["answer"],
            "sources": result["sources"],
        }

    except Exception:
        logger.exception("Error in answer_question for document_id=%s", document_id)
        raise
