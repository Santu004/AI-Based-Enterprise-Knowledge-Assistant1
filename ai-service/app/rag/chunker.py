from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter

from app.rag.table_utils import (
    format_document_title,
    format_structured_prefix,
    has_html_table_markup,
    html_table_to_markdown,
    is_real_heading,
    split_markdown_table,
)
from app.utils.formatting import normalize_page as _normalize_page


def _normalize_chunk_metadata(
    metadata: dict | None,
    *,
    chunk_type: str | None = None,
    element_type: str | None = None,
    header: str | None = None,
    pages: list[int] | None = None,
) -> dict:
    """Return copied metadata with integer-normalized page fields."""
    normalized = dict(metadata or {})

    valid_pages = [p for p in (pages or []) if p is not None]
    if valid_pages:
        page_start = min(valid_pages)
        page_end = max(valid_pages)
        normalized["page"] = page_start
        normalized["page_start"] = page_start
        normalized["page_end"] = page_end
    else:
        page = _normalize_page(normalized.get("page"))
        page_start = _normalize_page(normalized.get("page_start"))
        page_end = _normalize_page(normalized.get("page_end"))

        if page is not None:
            normalized["page"] = page
            normalized["page_start"] = page_start if page_start is not None else page
            normalized["page_end"] = page_end if page_end is not None else page
        elif page_start is not None:
            normalized["page"] = page_start
            normalized["page_start"] = page_start
            normalized["page_end"] = page_end if page_end is not None else page_start

    if element_type is not None:
        normalized["element_type"] = element_type
    if chunk_type is not None:
        normalized["chunk_type"] = chunk_type
    if header:
        normalized["header"] = header

    return normalized


def split_documents(documents: list[Document]) -> list[Document]:
    """
    Consolidate and Contextualize document splitting (Zero Data Loss):

    1. Structural Merging: Accumulate contiguous same-page text elements (including short fragments,
       footers, page numbers, list items) into running section buffers instead of dropping them
       or merging text across page boundaries.
    2. Context-Aware Grouping: Track active Title/Header elements and prepend 'Header: <title>\n\n'
       to all subsequent consolidated text chunks. Titles are not embedded as standalone chunks.
    3. Smart Chunking: Pass consolidated text blocks to RecursiveCharacterTextSplitter(chunk_size=1000, chunk_overlap=200).
    4. Preserve VLM Image/Table Chunks: Keep Image (VLM descriptions) and Table chunks intact with normalized int pages.
    """

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=1000,
        chunk_overlap=200,
        separators=["\n\n", "\n", ". ", " ", ""],
    )

    chunks: list[Document] = []
    active_header: str | None = None
    current_group_docs: list[Document] = []
    current_group_page: int | None = None

    def flush_current_group():
        nonlocal current_group_docs, current_group_page, active_header, chunks

        if not current_group_docs:
            current_group_page = None
            return

        combined_text = "\n\n".join(
            doc.page_content.strip()
            for doc in current_group_docs
            if doc.page_content and doc.page_content.strip()
        )
        if not combined_text.strip():
            current_group_docs = []
            current_group_page = None
            return

        group_pages: list[int] = []
        for doc in current_group_docs:
            for key in ("page", "page_start", "page_end"):
                parsed = _normalize_page((doc.metadata or {}).get(key))
                if parsed is not None:
                    group_pages.append(parsed)

        base_metadata = _normalize_chunk_metadata(
            current_group_docs[0].metadata,
            element_type="Text",
            chunk_type="text",
            header=active_header,
            pages=group_pages,
        )

        split_texts = splitter.split_text(combined_text)

        for text_segment in split_texts:
            if active_header:
                content = f"Header: {active_header}\n\n{text_segment}"
            else:
                content = text_segment

            chunks.append(
                Document(
                    page_content=content,
                    metadata=dict(base_metadata),
                )
            )

        current_group_docs = []
        current_group_page = None

    for doc in documents:
        metadata = doc.metadata or {}
        element_type = metadata.get("element_type", "")
        doc_page = _normalize_page(metadata.get("page"))

        # 1. Convert HTML tables to Markdown, attach title/heading, and split large tables by rows
        if element_type == "Table":
            flush_current_group()
            raw_content = (doc.page_content or "").strip()
            was_html_table = has_html_table_markup(raw_content)
            heading = metadata.get("header") or (
                active_header
                if (metadata.get("source") or metadata.get("filename") or metadata.get("doc_title") or was_html_table)
                else None
            )
            doc_title = metadata.get("doc_title") or format_document_title(
                metadata.get("filename") or metadata.get("source")
            )

            table_body = html_table_to_markdown(raw_content) if was_html_table else raw_content
            already_prefixed = table_body.startswith(("Document:", "Header:"))
            prefix = (
                ""
                if already_prefixed
                else format_structured_prefix(doc_title=doc_title, heading=heading)
            )

            table_chunks = split_markdown_table(table_body, max_chars=650, prefix=prefix)
            table_meta = _normalize_chunk_metadata(
                metadata,
                element_type="Table",
                chunk_type="table",
                header=heading,
            )
            for table_segment in table_chunks:
                chunks.append(
                    Document(
                        page_content=table_segment,
                        metadata=dict(table_meta),
                    )
                )
            continue

        # 2. Keep Image descriptions intact with normalized pages and structured prefix when enriched
        if element_type == "Image":
            flush_current_group()
            img_content = (doc.page_content or "").strip()
            heading = metadata.get("header") or (
                active_header
                if (metadata.get("source") or metadata.get("filename") or metadata.get("doc_title"))
                else None
            )
            caption = metadata.get("figure_caption")
            doc_title = metadata.get("doc_title") or format_document_title(
                metadata.get("filename") or metadata.get("source")
            )

            should_prefix_image = bool(
                metadata.get("is_figure")
                or caption
                or metadata.get("header")
                or (
                    (metadata.get("filename") or metadata.get("doc_title"))
                    and len(img_content.split()) >= 15
                )
            )
            if should_prefix_image and (doc_title or heading or caption) and not img_content.startswith(("Document:", "Header:")):
                prefix = format_structured_prefix(
                    doc_title=doc_title,
                    heading=heading,
                    caption=caption,
                )
                img_content = f"{prefix}{img_content}" if prefix else img_content

            chunks.append(
                Document(
                    page_content=img_content,
                    metadata=_normalize_chunk_metadata(
                        metadata,
                        element_type="Image",
                        chunk_type="image",
                        header=heading,
                    ),
                )
            )
            continue

        # 3. Handle real Title / Header elements without letting bare page numbers wipe active_header
        if element_type in ("Title", "Header", "Headline"):
            candidate_header = (doc.page_content or "").strip()
            if is_real_heading(candidate_header):
                flush_current_group()
                active_header = candidate_header
                continue

        # 4. Never merge text elements across a page number change
        if current_group_docs and doc_page != current_group_page:
            flush_current_group()

        # 5. Accumulate contiguous same-page text elements without dropping data
        current_group_docs.append(doc)
        current_group_page = doc_page

    # Flush remaining text group at the end
    flush_current_group()

    return chunks