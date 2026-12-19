from functools import lru_cache
import os

from langchain_huggingface import HuggingFaceEmbeddings


EMBEDDING_MODEL_NAME = os.getenv("EMBEDDING_MODEL_NAME", "BAAI/bge-small-en-v1.5")
BGE_QUERY_INSTRUCTION = "Represent this sentence for searching relevant passages: "


@lru_cache(maxsize=1)
def get_embeddings() -> HuggingFaceEmbeddings:
    """
    Create and cache the embedding model used by the RAG system.
    Uses 384-dim BAAI/bge-small-en-v1.5 (512-token context) with normalized embeddings.
    """
    encode_kwargs = {"normalize_embeddings": True}
    kwargs: dict = {
        "model_name": EMBEDDING_MODEL_NAME,
        "encode_kwargs": encode_kwargs,
    }
    if "bge-" in EMBEDDING_MODEL_NAME.lower():
        kwargs["query_encode_kwargs"] = {
            "normalize_embeddings": True,
            "prompt": BGE_QUERY_INSTRUCTION,
        }

    try:
        return HuggingFaceEmbeddings(
            **kwargs,
            model_kwargs={"local_files_only": True},
        )
    except Exception:
        return HuggingFaceEmbeddings(**kwargs)


get_embedding_model = get_embeddings
