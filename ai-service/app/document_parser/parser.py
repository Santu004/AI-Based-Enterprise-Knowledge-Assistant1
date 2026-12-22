import asyncio
from pathlib import Path

from langchain_core.documents import Document
from unstructured.documents.elements import Image, Table

from app.config.rag import MAX_VISION_IMAGES_PER_DOC
from app.core.logger import logger
from app.document_parser.image_filter import should_describe_image
from app.document_parser.unstructured_parser import (
    extract_pdf_elements,
    get_figure_caption,
    get_nearest_heading,
)
from app.document_parser.vision import describe_image
from app.rag.table_utils import (
    format_document_title,
    format_structured_prefix,
    html_table_to_markdown,
)


async def parse_pdf(file_path: str | Path) -> list[Document]:
    """
    Parse a PDF into LangChain Documents without blocking the event loop.
    """
    source_name = Path(file_path).name
    doc_title = format_document_title(source_name)
    logger.debug("parse_pdf started | file=%s", source_name)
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
            needs_vision = should_describe_image(
                image=element,
                caption=caption,
                ocr_text=ocr_text,
            )

            if not needs_vision:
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
