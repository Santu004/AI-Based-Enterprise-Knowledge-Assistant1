from functools import lru_cache
import os
import time
from typing import Any

from langchain_core.embeddings import Embeddings

from app.core.logger import logger
from app.core.resilience import is_transient_error

SUPPORTED_EMBEDDING_PROVIDERS = frozenset({"local", "pinecone"})
EMBEDDING_MODEL_NAME = os.getenv("EMBEDDING_MODEL_NAME", "BAAI/bge-small-en-v1.5")
BGE_QUERY_INSTRUCTION = "Represent this sentence for searching relevant passages: "
DEFAULT_PINECONE_EMBED_MODEL = "llama-text-embed-v2"
DEFAULT_PINECONE_EMBED_DIMENSION = "1024"
MAX_PINECONE_EMBED_BATCH_SIZE = 96
_MODELS_WITH_FIXED_DIMENSION = frozenset({"multilingual-e5-large"})

# Placeholder so tests can patch embeddings_module.HuggingFaceEmbeddings without
# eagerly importing langchain_huggingface / sentence_transformers / torch.
HuggingFaceEmbeddings: Any = None


def get_embedding_provider() -> str:
    """Return the configured embedding provider ('local' or 'pinecone')."""
    provider = os.getenv("EMBEDDING_PROVIDER", "local").strip().lower() or "local"
    if provider not in SUPPORTED_EMBEDDING_PROVIDERS:
        raise ValueError(
            f"Unsupported EMBEDDING_PROVIDER={provider!r}. Expected 'local' or 'pinecone'."
        )
    return provider


def _get_pinecone_embed_model() -> str:
    return (os.getenv("PINECONE_EMBED_MODEL", DEFAULT_PINECONE_EMBED_MODEL) or "").strip() or DEFAULT_PINECONE_EMBED_MODEL


def _get_pinecone_embed_dimension(model: str) -> int | None:
    if model.strip().lower() in _MODELS_WITH_FIXED_DIMENSION:
        return None
    raw = os.getenv("PINECONE_EMBED_DIMENSION")
    if raw is None:
        raw = DEFAULT_PINECONE_EMBED_DIMENSION
    raw = raw.strip()
    if not raw:
        return None
    value = int(raw)
    if value <= 0:
        raise ValueError("PINECONE_EMBED_DIMENSION must be a positive integer")
    return value


def _extract_embedding_values(item: Any) -> list[float]:
    if hasattr(item, "get"):
        values = item.get("values")
    else:
        values = getattr(item, "values", None)
    if values is None:
        raise ValueError("Pinecone inference response missing embedding values")
    return [float(v) for v in values]


class PineconeInferenceEmbeddings(Embeddings):
    """Lightweight LangChain Embeddings wrapper backed by Pinecone Inference API."""

    def __init__(
        self,
        *,
        model: str = DEFAULT_PINECONE_EMBED_MODEL,
        dimension: int | None = 1024,
        api_key: str | None = None,
        client: Any = None,
        batch_size: int = MAX_PINECONE_EMBED_BATCH_SIZE,
        max_retries: int = 2,
        base_delay: float = 0.5,
    ) -> None:
        if batch_size <= 0 or batch_size > MAX_PINECONE_EMBED_BATCH_SIZE:
            raise ValueError(
                f"batch_size must be between 1 and {MAX_PINECONE_EMBED_BATCH_SIZE}"
            )
        self.model = model
        self.dimension = dimension
        self.api_key = api_key if api_key is not None else os.getenv("PINECONE_API_KEY")
        self._client = client
        self.batch_size = batch_size
        self.max_retries = max_retries
        self.base_delay = base_delay

    def _get_client(self) -> Any:
        if self._client is None:
            if not self.api_key:
                raise ValueError("PINECONE_API_KEY is not configured")
            from pinecone import Pinecone

            self._client = Pinecone(api_key=self.api_key)
        return self._client

    def _embed_batch(self, inputs: list[str], *, input_type: str) -> list[list[float]]:
        parameters: dict[str, Any] = {
            "input_type": input_type,
            "truncate": "END",
        }
        if self.dimension is not None and self.model.strip().lower() not in _MODELS_WITH_FIXED_DIMENSION:
            parameters["dimension"] = self.dimension

        client = self._get_client()
        attempt = 0
        while True:
            try:
                response = client.inference.embed(
                    model=self.model,
                    inputs=inputs,
                    parameters=parameters,
                )
                break
            except Exception as exc:
                if attempt >= self.max_retries or not is_transient_error(exc):
                    raise
                delay = self.base_delay * (2 ** attempt)
                logger.warning(
                    "Transient error during Pinecone inference.embed (attempt %d/%d); retrying in %.1fs (%s)",
                    attempt + 1,
                    self.max_retries + 1,
                    delay,
                    type(exc).__name__,
                )
                attempt += 1
                time.sleep(delay)

        data = response.get("data") if hasattr(response, "get") else getattr(response, "data", response)
        vectors = [_extract_embedding_values(item) for item in data]
        if len(vectors) != len(inputs):
            raise ValueError(
                f"Pinecone inference returned {len(vectors)} embeddings for {len(inputs)} inputs"
            )
        return vectors

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        all_vectors: list[list[float]] = []
        for start in range(0, len(texts), self.batch_size):
            batch = texts[start : start + self.batch_size]
            all_vectors.extend(self._embed_batch(batch, input_type="passage"))
        return all_vectors

    def embed_query(self, text: str) -> list[float]:
        return self._embed_batch([text], input_type="query")[0]


def _build_local_embeddings() -> Embeddings:
    hf_cls = HuggingFaceEmbeddings
    if hf_cls is None:
        try:
            from langchain_huggingface import HuggingFaceEmbeddings as hf_cls
        except ImportError as exc:
            raise RuntimeError(
                "EMBEDDING_PROVIDER='local' requires the full local dependencies in "
                "ai-service/requirements.txt (langchain-huggingface, sentence-transformers, torch). "
                "Set EMBEDDING_PROVIDER=pinecone when running with requirements-cloud.txt."
            ) from exc

    model_name = os.getenv("EMBEDDING_MODEL_NAME", EMBEDDING_MODEL_NAME)
    encode_kwargs = {"normalize_embeddings": True}
    kwargs: dict[str, Any] = {
        "model_name": model_name,
        "encode_kwargs": encode_kwargs,
    }
    if "bge-" in model_name.lower():
        kwargs["query_encode_kwargs"] = {
            "normalize_embeddings": True,
            "prompt": BGE_QUERY_INSTRUCTION,
        }

    try:
        return hf_cls(
            **kwargs,
            model_kwargs={"local_files_only": True},
        )
    except Exception:
        return hf_cls(**kwargs)


@lru_cache(maxsize=1)
def get_embeddings() -> Embeddings:
    """
    Create and cache the configured embedding model ('local' or 'pinecone') once per process.
    """
    provider = get_embedding_provider()
    if provider == "pinecone":
        model = _get_pinecone_embed_model()
        dimension = _get_pinecone_embed_dimension(model)
        logger.info(
            "Using Pinecone Inference embeddings | model=%s dimension=%s",
            model,
            dimension,
        )
        return PineconeInferenceEmbeddings(
            model=model,
            dimension=dimension,
        )

    return _build_local_embeddings()


get_embedding_model = get_embeddings
