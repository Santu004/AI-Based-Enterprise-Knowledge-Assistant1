import asyncio
import os
from pathlib import Path

from langchain_core.documents import Document

from app.config.rag import MAX_VISION_IMAGES_PER_DOC
from app.core.logger import logger
from app.document_parser.image_filter import should_describe_image
from app.document_parser.pymupdf_parser import parse_pdf_pymupdf
from app.document_parser.vision import describe_image
from app.rag.table_utils import (
    format_document_title,
    format_structured_prefix,
    html_table_to_markdown,
)

SUPPORTED_PDF_PARSERS = frozenset({"unstructured", "pymupdf"})
_FALSY_ENV_VALUES = frozenset({"0", "false", "no", "off"})


def get_pdf_parser_provider() -> str:
    """Return the configured PDF parser provider ('unstructured' or 'pymupdf')."""
    provider = os.getenv("PDF_PARSER_PROVIDER", "unstructured").strip().lower() or "unstructured"
    if provider not in SUPPORTED_PDF_PARSERS:
        raise ValueError(
            f"Unsupported PDF_PARSER_PROVIDER={provider!r}. Expected 'unstructured' or 'pymupdf'."
        )
    return provider


def is_vision_enabled() -> bool:
    """Return False when VISION_ENABLED is set to a falsy value, True otherwise."""
    raw = (os.getenv("VISION_ENABLED", "true") or "").strip().lower()
    return raw not in _FALSY_ENV_VALUES


def extract_pdf_elements(file_path: str | Path):
    """Lazy wrapper around unstructured_parser.extract_pdf_elements."""
    from app.document_parser.unstructured_parser import extract_pdf_elements as _extract

    return _extract(file_path)


def get_figure_caption(elements, image_index: int) -> str:
    """Lazy wrapper around unstructured_parser.get_figure_caption."""
    from app.document_parser.unstructured_parser import get_figure_caption as _get_caption

    return _get_caption(elements, image_index)


def get_nearest_heading(elements, element_index: int, max_lookback: int = 20) -> str:
    """Lazy wrapper around unstructured_parser.get_nearest_heading."""
    from app.document_parser.unstructured_parser import get_nearest_heading as _get_heading

    return _get_heading(elements, element_index, max_lookback=max_lookback)


async def _parse_pdf_unstructured(
    file_path: str | Path,
    *,
    vision_enabled: bool,
) -> list[Document]:
    """
    Parse a PDF via Unstructured into LangChain Documents without blocking the event loop.
    """
    try:
        from unstructured.documents.elements import Image, Table
    except ImportError as exc:
        raise RuntimeError(
            "PDF_PARSER_PROVIDER='unstructured' requires the full local dependencies in "
            "ai-service/requirements.txt (unstructured[pdf], unstructured-inference). "
            "Set PDF_PARSER_PROVIDER=pymupdf when running with requirements-cloud.txt."
        ) from exc

    source_name = Path(file_path).name
    doc_title = format_document_title(source_name)
    logger.debug(
        "parse_pdf started | provider=unstructured file=%s vision_enabled=%s",
        source_name,
        vision_enabled,
    )
    elements = await asyncio.to_thread(extract_pdf_elements, file_path)

    documents: list[Document] = []
    vision_calls = 0

    for i, element in enumerate(elements):
        metadata = {
            "source": source_name,
            "doc_title": doc_title,
            "page": element.metadata.page_number,
            "element_type": type(element).__name__,
            "chunk_type": "text",
            "element_index": i,
        }

        # Images
        if isinstance(element, Image):
            metadata["chunk_type"] = "image"

            image_base64 = getattr(
                element.metadata,
                "image_base64",
                None,
            )

            if not image_base64:
                continue

            caption = get_figure_caption(
                elements=elements,
                image_index=i,
            )
            heading = get_nearest_heading(elements, i)
            if heading:
                metadata["header"] = heading
            if caption:
                metadata["figure_caption"] = caption

            # OCR text extracted by Unstructured
            ocr_text = str(element).strip()
            needs_vision = vision_enabled and should_describe_image(
                image=element,
                caption=caption,
                ocr_text=ocr_text,
            )

            if not vision_enabled:
                logger.debug("VISION_ENABLED=false; using OCR fallback for page %s", metadata["page"])
                content = ocr_text
            elif not needs_vision:
                logger.debug("Skipped VLM for page %s", metadata["page"])
                content = ocr_text
            elif vision_calls >= MAX_VISION_IMAGES_PER_DOC:
                logger.info(
                    "Reached MAX_VISION_IMAGES_PER_DOC=%d; using OCR fallback on page %s",
                    MAX_VISION_IMAGES_PER_DOC,
                    metadata["page"],
                )
                content = ocr_text
            else:
                vision_calls += 1
                logger.debug(
                    "Calling VLM (%d/%d) for page %s",
                    vision_calls,
                    MAX_VISION_IMAGES_PER_DOC,
                    metadata["page"],
                )

                try:
                    content = await describe_image(
                        image=element,
                        caption=caption or heading,
                        image_text=ocr_text,
                    )
                    logger.debug(
                        "VLM description generated | page=%s content_len=%d",
                        metadata["page"],
                        len(content or ""),
                    )
                except Exception as exc:
                    logger.warning(
                        "Failed to describe image on page %s: %s",
                        metadata["page"],
                        type(exc).__name__,
                    )
                    content = ocr_text

            content = (content or "").strip()
            if content and (needs_vision or caption):
                metadata["is_figure"] = True
                prefix = format_structured_prefix(
                    doc_title=doc_title,
                    heading=heading,
                    caption=caption,
                )
                content = f"{prefix}{content}"

        # Tables -> clean Markdown with document/section header context
        elif isinstance(element, Table):
            metadata["chunk_type"] = "table"
            heading = get_nearest_heading(elements, i)
            if heading:
                metadata["header"] = heading

            raw_table = getattr(element.metadata, "text_as_html", None) or str(element)
            content = html_table_to_markdown(raw_table)
            if content:
                prefix = format_structured_prefix(doc_title=doc_title, heading=heading)
                content = f"{prefix}{content}"

        # Everything else like Text Elements
        else:
            content = str(element)

        content = (content or "").strip()

        if not content or content.strip("_-• ") == "":
            continue

        documents.append(
            Document(
                page_content=content,
                metadata=metadata,
            )
        )

    return documents


async def parse_pdf(file_path: str | Path) -> list[Document]:
    """
    Dispatch PDF parsing to the configured provider ('unstructured' or 'pymupdf')
    while honoring VISION_ENABLED.
    """
    provider = get_pdf_parser_provider()
    vision_enabled = is_vision_enabled()

    if provider == "pymupdf":
        return await parse_pdf_pymupdf(
            file_path,
            vision_enabled=vision_enabled,
            should_describe_image_fn=should_describe_image,
            describe_image_fn=describe_image,
            max_vision_images=MAX_VISION_IMAGES_PER_DOC,
        )

    return await _parse_pdf_unstructured(file_path, vision_enabled=vision_enabled)
