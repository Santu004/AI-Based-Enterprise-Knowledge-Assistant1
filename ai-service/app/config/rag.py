import os

from dotenv import load_dotenv


load_dotenv() 


RETRIEVAL_TOP_K = int(
    os.getenv("RAG_RETRIEVAL_TOP_K", "40")
)

DEFAULT_TOP_K = RETRIEVAL_TOP_K

RERANKER_MODEL_NAME = os.getenv(
    "RAG_RERANKER_MODEL",
    "cross-encoder/ms-marco-MiniLM-L-6-v2",
)

RERANK_TOP_N = int(
    os.getenv("RAG_RERANK_TOP_N", "5")
)

RERANK_MIN_SCORE = float(
    os.getenv("RAG_RERANK_MIN_SCORE", "-0.5")
)

RERANK_CONTEXT_MIN_SCORE = float(
    os.getenv("RAG_RERANK_CONTEXT_MIN_SCORE", "-3.5")
)

PINECONE_RERANK_MIN_SCORE = float(
    os.getenv("RAG_PINECONE_RERANK_MIN_SCORE", "0.15")
)

PINECONE_RERANK_CONTEXT_MIN_SCORE = float(
    os.getenv("RAG_PINECONE_RERANK_CONTEXT_MIN_SCORE", "0.05")
)

LEXICAL_RERANK_MIN_SCORE = float(
    os.getenv("RAG_LEXICAL_RERANK_MIN_SCORE", "0.20")
)

LEXICAL_RERANK_CONTEXT_MIN_SCORE = float(
    os.getenv("RAG_LEXICAL_RERANK_CONTEXT_MIN_SCORE", "0.05")
)

RERANK_CANDIDATE_VECTOR_K = int(
    os.getenv("RAG_RERANK_CANDIDATE_VECTOR_K", "16")
)

RERANK_CANDIDATE_LEX_K = int(
    os.getenv("RAG_RERANK_CANDIDATE_LEX_K", "10")
)

RERANK_LEXICAL_WEIGHT = float(
    os.getenv("RAG_RERANK_LEXICAL_WEIGHT", "6.0")
)

MIN_RELEVANCE_SCORE = float(
    os.getenv("RAG_MIN_RELEVANCE_SCORE", "0.60")
)

MIN_RELEVANT_CHUNKS = int(
    os.getenv("RAG_MIN_RELEVANT_CHUNKS", "1")
)

MAX_REWRITE_ATTEMPTS = int(
    os.getenv("RAG_MAX_REWRITE_ATTEMPTS", "1")
)

MAX_HISTORY_MESSAGES = int(
    os.getenv("RAG_MAX_HISTORY_MESSAGES", "4")
)

MAX_MESSAGE_LENGTH = int(
    os.getenv("RAG_MAX_MESSAGE_LENGTH", "500")
)

MAX_VISION_IMAGES_PER_DOC = int(
    os.getenv("MAX_VISION_IMAGES_PER_DOC", "15")
)

GEMINI_VISION_MODEL = os.getenv(
    "GEMINI_VISION_MODEL",
    "gemini-3.5-flash-lite",
)