import asyncio
from functools import lru_cache
import logging
import math
import os
import re
from typing import Any

from langchain_core.documents import Document

from app.config.rag import (
    LEXICAL_RERANK_CONTEXT_MIN_SCORE,
    LEXICAL_RERANK_MIN_SCORE,
    PINECONE_RERANK_CONTEXT_MIN_SCORE,
    PINECONE_RERANK_MIN_SCORE,
    RERANK_CANDIDATE_LEX_K,
    RERANK_CANDIDATE_VECTOR_K,
    RERANK_CONTEXT_MIN_SCORE,
    RERANK_LEXICAL_WEIGHT,
    RERANK_MIN_SCORE,
    RERANKER_MODEL_NAME,
    RERANK_TOP_N,
)
from app.core.logger import logger

SUPPORTED_RERANKER_PROVIDERS = frozenset({"local", "pinecone", "lexical"})
DEFAULT_PINECONE_RERANK_MODEL = "bge-reranker-v2-m3"

# Placeholder so tests can patch reranker_module.CrossEncoder without eagerly
# importing sentence_transformers / torch.
CrossEncoder: Any = None

_STOPWORDS = frozenset({
    "what", "when", "where", "which", "who", "whom", "why", "how",
    "does", "do", "did", "is", "are", "was", "were", "be", "been",
    "the", "and", "for", "with", "from", "that", "this", "into",
    "in", "on", "of", "to", "by", "as", "an", "or", "at",
    "use", "used", "using", "under", "according", "survey",
    "document", "documents", "diagram", "table", "figure", "company",
})


def get_reranker_provider() -> str:
    """Return the configured reranker provider ('local', 'pinecone', or 'lexical')."""
    provider = os.getenv("RERANKER_PROVIDER", "local").strip().lower() or "local"
    if provider not in SUPPORTED_RERANKER_PROVIDERS:
        raise ValueError(
            f"Unsupported RERANKER_PROVIDER={provider!r}. "
            "Expected 'local', 'pinecone', or 'lexical'."
        )
    return provider


def get_pinecone_rerank_model() -> str:
    return (
        os.getenv("PINECONE_RERANK_MODEL", DEFAULT_PINECONE_RERANK_MODEL) or ""
    ).strip() or DEFAULT_PINECONE_RERANK_MODEL


def get_rerank_thresholds() -> tuple[float, float]:
    """
    Return (min_score, context_min_score) calibrated for the active reranker provider.
    Preserves exact CrossEncoder logit thresholds for 'local'.
    """
    provider = get_reranker_provider()
    if provider == "pinecone":
        return PINECONE_RERANK_MIN_SCORE, PINECONE_RERANK_CONTEXT_MIN_SCORE
    if provider == "lexical":
        return LEXICAL_RERANK_MIN_SCORE, LEXICAL_RERANK_CONTEXT_MIN_SCORE
    return RERANK_MIN_SCORE, RERANK_CONTEXT_MIN_SCORE


@lru_cache(maxsize=1)
def get_reranker() -> Any:
    """Create and cache the local CrossEncoder reranker model once per process."""
    ce_cls = CrossEncoder
    if ce_cls is None:
        try:
            from sentence_transformers import CrossEncoder as ce_cls
        except ImportError as exc:
            raise RuntimeError(
                "RERANKER_PROVIDER='local' requires the full local dependencies in "
                "ai-service/requirements.txt (sentence-transformers, torch). "
                "Set RERANKER_PROVIDER=pinecone or RERANKER_PROVIDER=lexical "
                "when running with requirements-cloud.txt."
            ) from exc

    logger.info("Loading CrossEncoder reranker model: %s", RERANKER_MODEL_NAME)
    try:
        return ce_cls(RERANKER_MODEL_NAME, local_files_only=True)
    except Exception as local_exc:
        logger.debug("Local CrossEncoder cache miss (%s); downloading from Hub", local_exc)
        return ce_cls(RERANKER_MODEL_NAME)


@lru_cache(maxsize=1)
def _get_pinecone_client() -> Any:
    api_key = os.getenv("PINECONE_API_KEY")
    if not api_key:
        raise ValueError("PINECONE_API_KEY is not configured")
    from pinecone import Pinecone

    return Pinecone(api_key=api_key)


def _tokenize_keywords(text: str) -> set[str]:
    return {
        tok
        for tok in re.findall(r"[a-z0-9]{2,}", (text or "").lower())
        if tok not in _STOPWORDS
    }


def _is_numeric_stub(text: str) -> bool:
    """Filter bare page-number chunks (e.g., 'Header: ...\\n\\n31') from consuming top-N context slots."""
    body = "\n".join(
        line
        for line in (text or "").splitlines()
        if not line.startswith(("Header:", "Document:", "Caption:"))
    ).strip()
    if not body:
        return True
    return body.isdigit() and len(body) <= 4


def _compute_lexical_idf_scores(query: str, documents: list[Document]) -> list[float]:
    """Compute normalized squared-IDF keyword overlap scores in [0.0, 1.0] across the candidate pool."""
    q_tokens = _tokenize_keywords(query)
    if not q_tokens or not documents:
        return [0.0] * len(documents)

    doc_tokens = [_tokenize_keywords(doc.page_content or "") for doc in documents]
    n_docs = len(documents)
    weights = {
        tok: (math.log((n_docs + 1) / (1 + sum(1 for dt in doc_tokens if tok in dt)))) ** 2
        for tok in q_tokens
    }
    max_weight = sum(weights.values())
    if max_weight <= 0:
        return [0.0] * len(documents)

    return [
        sum(weights[tok] for tok in q_tokens if tok in dt) / max_weight
        for dt in doc_tokens
    ]


def _rank_lexical_only(
    candidates: list[Document],
    lex_scores: list[float],
    top_n: int,
) -> list[tuple[Document, float]]:
    """Rank candidates purely by squared-IDF lexical overlap, breaking ties by vector order."""
    indexed = sorted(
        enumerate(zip(candidates, lex_scores)),
        key=lambda item: (item[1][1], -item[0]),
        reverse=True,
    )
    return [(doc, float(score)) for _, (doc, score) in indexed[:top_n]]


def _extract_rerank_items(response: Any) -> list[tuple[int, float]]:
    data = response.get("data") if hasattr(response, "get") else getattr(response, "data", None)
    if data is None:
        raise ValueError("Pinecone rerank response missing data")
    items: list[tuple[int, float]] = []
    for entry in data:
        if hasattr(entry, "get"):
            idx = entry.get("index")
            score = entry.get("score")
        else:
            idx = getattr(entry, "index", None)
            score = getattr(entry, "score", None)
        if idx is None or score is None:
            raise ValueError("Pinecone rerank entry missing index or score")
        items.append((int(idx), float(score)))
    return items


def _rerank_with_pinecone(
    query: str,
    candidates: list[Document],
    lex_scores: list[float],
    shortlist_docs: list[Document],
    top_n: int,
) -> list[tuple[Document, float]]:
    model = get_pinecone_rerank_model()
    try:
        client = _get_pinecone_client()
        response = client.inference.rerank(
            model=model,
            query=query,
            documents=[{"text": (doc.page_content or "")} for doc in shortlist_docs],
            rank_fields=["text"],
            top_n=min(top_n, len(shortlist_docs)),
            return_documents=False,
        )
        ranked_items = _extract_rerank_items(response)
        scored_docs = [
            (shortlist_docs[idx], score)
            for idx, score in ranked_items
            if 0 <= idx < len(shortlist_docs)
        ]
        scored_docs.sort(key=lambda item: item[1], reverse=True)
        return scored_docs[:top_n]
    except Exception as exc:
        logger.warning(
            "Pinecone rerank failed (%s); falling back to lexical IDF^2 scoring",
            type(exc).__name__,
        )
        return _rank_lexical_only(candidates, lex_scores, top_n)


def rerank_documents_sync(
    query: str,
    documents: list[Document],
    top_n: int = RERANK_TOP_N,
) -> list[tuple[Document, float]]:
    """
    Filter numeric stubs, compute squared-IDF lexical scores across the full vector pool,
    and rank using the configured provider ('local', 'pinecone', or 'lexical').
    """
    if not documents or top_n <= 0:
        return []

    provider = get_reranker_provider()
    filtered_docs = [doc for doc in documents if not _is_numeric_stub(doc.page_content or "")]
    candidates = filtered_docs or documents

    lex_scores = _compute_lexical_idf_scores(query, candidates)

    if provider == "lexical":
        return _rank_lexical_only(candidates, lex_scores, top_n)

    if len(candidates) > RERANK_CANDIDATE_VECTOR_K:
        top_vec_indices = set(range(min(RERANK_CANDIDATE_VECTOR_K, len(candidates))))
        top_lex_indices = set(
            sorted(range(len(candidates)), key=lambda idx: lex_scores[idx], reverse=True)[
                :RERANK_CANDIDATE_LEX_K
            ]
        )
        shortlist_indices = sorted(top_vec_indices | top_lex_indices)
    else:
        shortlist_indices = list(range(len(candidates)))

    shortlist_docs = [candidates[idx] for idx in shortlist_indices]
    shortlist_lex = [lex_scores[idx] for idx in shortlist_indices]

    if provider == "pinecone":
        return _rerank_with_pinecone(
            query=query,
            candidates=candidates,
            lex_scores=lex_scores,
            shortlist_docs=shortlist_docs,
            top_n=top_n,
        )

    reranker = get_reranker()
    pairs = [(query, doc.page_content or "") for doc in shortlist_docs]
    raw_scores = reranker.predict(pairs)

    scored_docs = [
        (doc, float(ce_score) + RERANK_LEXICAL_WEIGHT * lex_score)
        for doc, ce_score, lex_score in zip(shortlist_docs, raw_scores, shortlist_lex)
    ]
    scored_docs.sort(key=lambda item: item[1], reverse=True)
    return scored_docs[:top_n]


async def rerank_documents(
    query: str,
    documents: list[Document],
    top_n: int = RERANK_TOP_N,
) -> list[tuple[Document, float]]:
    """Run reranking in a worker thread without blocking the event loop."""
    if not documents or top_n <= 0:
        return []

    results = await asyncio.to_thread(rerank_documents_sync, query, documents, top_n)

    if logger.isEnabledFor(logging.DEBUG):
        logger.debug(
            "Reranked %d candidates down to %d | provider=%s scores=%s",
            len(documents),
            len(results),
            get_reranker_provider(),
            [round(score, 4) for _, score in results],
        )

    return results
