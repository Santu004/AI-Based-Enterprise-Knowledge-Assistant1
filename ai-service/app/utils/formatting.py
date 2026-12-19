from langchain_core.documents import Document

from app.config.rag import (
    MAX_HISTORY_MESSAGES,
    MAX_MESSAGE_LENGTH,
)


def normalize_page(raw_page) -> int | None:
    """Normalize a page value to an integer when possible."""
    if raw_page is None or isinstance(raw_page, bool):
        return None
    if isinstance(raw_page, int):
        return raw_page
    if isinstance(raw_page, float):
        return int(raw_page)
    try:
        return int(float(str(raw_page).strip()))
    except (TypeError, ValueError):
        return None


def format_page_label(metadata: dict | None) -> str:
    """Format page or page range metadata for prompt source headers."""
    md = metadata or {}
    page_start = normalize_page(md.get("page_start"))
    page_end = normalize_page(md.get("page_end"))
    page = normalize_page(md.get("page"))

    if page_start is not None and page_end is not None and page_start != page_end:
        return f"{page_start}-{page_end}"
    if page is not None:
        return str(page)
    if page_start is not None:
        return str(page_start)
    return "unknown"


# Format Context for LLM
def format_context(documents: list[Document]) -> str:
    """
    Combine retrieved document chunks into a numbered context string
    with document, page, and chunk-type headers for inline citations.
    """
    if not documents:
        return ""

    blocks: list[str] = []

    for index, document in enumerate(documents, start=1):
        md = document.metadata or {}
        filename = md.get("filename") or md.get("source") or "Unknown document"
        page_label = format_page_label(md)
        chunk_type = str(md.get("chunk_type") or md.get("element_type") or "text").strip().lower()
        body = (document.page_content or "").strip()

        header = f"[Source {index} | {filename} | page {page_label} | {chunk_type}]"
        blocks.append(f"{header}\n{body}" if body else header)

    return "\n\n".join(blocks)


def format_chat_history(
    chat_history: list[dict],
    max_messages: int = MAX_HISTORY_MESSAGES,
) -> str:
    """
    Format recent conversation messages for query rewriting and prompt context.
    """
    if not chat_history or max_messages <= 0:
        return ""

    recent_messages = chat_history[-max_messages:]
    formatted_messages = []

    for message in recent_messages:
        if not isinstance(message, dict):
            continue
        role = message.get("role", "user")
        content = str(message.get("content", ""))[:MAX_MESSAGE_LENGTH]
        if content.strip():
            formatted_messages.append(f"{role}: {content}")

    return "\n".join(formatted_messages)