import asyncio
from functools import lru_cache
import logging
import math
import re

from langchain_core.documents import Document
from sentence_transformers import CrossEncoder

from app.config.rag import (
    RERANK_CANDIDATE_LEX_K,
    RERANK_CANDIDATE_VECTOR_K,
    RERANK_LEXICAL_WEIGHT,
    RERANKER_MODEL_NAME,
    RERANK_TOP_N,
)
from app.core.logger import logger

_STOPWORDS = frozenset({
    "what", "when", "where", "which", "who", "whom", "why", "how",
    "does", "do", "did", "is", "are", "was", "were", "be", "been",
    "the", "and", "for", "with", "from", "that", "this", "into",
    "in", "on", "of", "to", "by", "as", "an", "or", "at",
    "use", "used", "using", "under", "according", "survey",
    "document", "documents", "diagram", "table", "figure", "company",
})


@lru_cache(maxsize=1)
def get_reranker() -> CrossEncoder:
    """Create and cache the CrossEncoder reranker model once per process."""
    logger.info("Loading CrossEncoder reranker model: %s", RERANKER_MODEL_NAME)
    try:
        return CrossEncoder(RERANKER_MODEL_NAME, local_files_only=True)
    except Exception as local_exc:
        logger.debug("Local CrossEncoder cache miss (%s); downloading from Hub", local_exc)
        return CrossEncoder(RERANKER_MODEL_NAME)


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


def rerank_documents_sync(
    query: str,
    documents: list[Document],
    top_n: int = RERANK_TOP_N,
) -> list[tuple[Document, float]]:
    """
    Filter numeric stubs, compute squared-IDF lexical scores across the full vector pool,
    shortlist top vector + lexical candidates for fast CPU CrossEncoder inference, and
    rank by CrossEncoder logit + weighted lexical-IDF fusion.
    """
    if not documents or top_n <= 0:
        return []

    filtered_docs = [doc for doc in documents if not _is_numeric_stub(doc.page_content or "")]
    candidates = filtered_docs or documents

    lex_scores = _compute_lexical_idf_scores(query, candidates)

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
    """Run hybrid CPU CrossEncoder reranking in a worker thread without blocking the event loop."""
    if not documents or top_n <= 0:
        return []

    results = await asyncio.to_thread(rerank_documents_sync, query, documents, top_n)

    if logger.isEnabledFor(logging.DEBUG):
        logger.debug(
            "Reranked %d candidates down to %d | scores=%s",
            len(documents),
            len(results),
            [round(score, 4) for _, score in results],
        )

    return results
