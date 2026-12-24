import asyncio
import base64
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
import re
from typing import Any

from langchain_core.documents import Document

from app.config.rag import MAX_VISION_IMAGES_PER_DOC
from app.core.logger import logger
from app.document_parser.image_filter import should_describe_image as _default_should_describe_image
from app.document_parser.vision import describe_image as _default_describe_image
from app.rag.table_utils import (
    format_document_title,
    format_structured_prefix,
    is_real_heading,
)

_MIN_IMAGE_DIMENSION_PX = 100
_CAPTION_LINE_RE = re.compile(r"^\s*(?:fig(?:ure)?\.?\s*\d*[:.\-]?\s+.*)$", re.IGNORECASE)
_SUPPORTED_IMAGE_MIME_TYPES = {
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
}


@dataclass
class _ExtractedImageMetadata:
    page_number: int
    image_base64: str
    mime_type: str = "image/jpeg"


class _ExtractedImage:
    """Lightweight image wrapper matching the attribute contract expected by image_filter/vision."""

    def __init__(self, *, page_number: int, image_base64: str, mime_type: str, text: str = "") -> None:
        self.metadata = _ExtractedImageMetadata(
            page_number=page_number,
            image_base64=image_base64,
            mime_type=mime_type,
        )
        self._text = text

    def __str__(self) -> str:
        return self._text


def _table_rows_to_markdown(rows: list[list[Any]] | None) -> str:
    """Convert a pdfplumber extracted table (list of rows) into a clean Markdown pipe table."""
    if not rows:
        return ""

    cleaned_rows: list[list[str]] = []
    for row in rows:
        if not row:
            continue
        cleaned = [
            re.sub(r"\s+", " ", str(cell or "")).strip().replace("|", "\\|")
            for cell in row
        ]
        if any(cleaned):
            cleaned_rows.append(cleaned)

    if len(cleaned_rows) < 2:
        return ""

    num_cols = max(len(r) for r in cleaned_rows)
    padded = [r + [""] * (num_cols - len(r)) for r in cleaned_rows]
    non_empty_cols = [c for c in range(num_cols) if any(row[c].strip() for row in padded)]
    if not non_empty_cols:
        return ""

    compact = [[row[c] for c in non_empty_cols] for row in padded]
    headers = compact[0]
    body_rows = compact[1:]

    lines = [
        "| " + " | ".join(headers) + " |",
        "| " + " | ".join("---" for _ in headers) + " |",
    ]
    for row in body_rows:
        if any(cell.strip() for cell in row):
            lines.append("| " + " | ".join(row) + " |")
    return "\n".join(lines)


def _point_inside_any_bbox(
    bbox: tuple[float, float, float, float],
    excluded_bboxes: list[tuple[float, float, float, float]],
) -> bool:
    """Return True if the center of a text block lies inside any extracted table bbox."""
    cx = (bbox[0] + bbox[2]) / 2.0
    cy = (bbox[1] + bbox[3]) / 2.0
    for x0, y0, x1, y1 in excluded_bboxes:
        if x0 <= cx <= x1 and y0 <= cy <= y1:
            return True
    return False


def _find_page_caption(page_text: str) -> str:
    """Return the first Figure/Fig caption line found on a page, if any."""
    for line in (page_text or "").splitlines():
        stripped = line.strip()
        if stripped and _CAPTION_LINE_RE.match(stripped):
            return stripped
    return ""


def _find_page_heading(page_text: str) -> str:
    """Return a concise heading-like opening line on a page when present."""
    for line in (page_text or "").splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        if is_real_heading(stripped) and len(stripped) <= 100 and not stripped.endswith("."):
            return stripped
        break
    return ""


def _extract_pdf_page_payloads(
    file_path: Path,
    *,
    vision_enabled: bool,
) -> tuple[list[dict[str, Any]], str]:
    """
    Synchronously extract page-ordered text, tables, and optional embedded images using
    PyMuPDF (fitz) + pdfplumber, closing both handles safely in finally.
    """
    try:
        import pdfplumber
        import pymupdf
    except ImportError as exc:
        raise RuntimeError(
            "PDF_PARSER_PROVIDER='pymupdf' requires lightweight parser dependencies from "
            "ai-service/requirements-cloud.txt (pymupdf<2, pdfplumber). "
            "Set PDF_PARSER_PROVIDER=unstructured to use the full local parser."
        ) from exc

    source_name = file_path.name
    pdf_doc = None
    plumber_doc = None
    pages_payload: list[dict[str, Any]] = []
    seen_image_xrefs: set[int] = set()

    try:
        pdf_doc = pymupdf.open(str(file_path))
        plumber_doc = pdfplumber.open(str(file_path))

        for page_index in range(len(pdf_doc)):
            page_number = page_index + 1
            fitz_page = pdf_doc[page_index]
            table_entries: list[dict[str, Any]] = []
            table_bboxes: list[tuple[float, float, float, float]] = []

            if page_index < len(plumber_doc.pages):
                plumber_page = plumber_doc.pages[page_index]
                found_tables = plumber_page.find_tables() or []
                for found_table in found_tables:
                    markdown = _table_rows_to_markdown(found_table.extract())
                    if markdown:
                        table_entries.append({"markdown": markdown})
                        if found_table.bbox is not None:
                            table_bboxes.append(tuple(float(v) for v in found_table.bbox))

            full_page_text = (fitz_page.get_text("text") or "").strip()
            if table_bboxes:
                blocks = fitz_page.get_text("blocks") or []
                text_parts: list[str] = []
                for block in blocks:
                    if len(block) < 7 or block[6] != 0:
                        continue
                    bbox = (float(block[0]), float(block[1]), float(block[2]), float(block[3]))
                    if _point_inside_any_bbox(bbox, table_bboxes):
                        continue
                    block_text = str(block[4] or "").strip()
                    if block_text:
                        text_parts.append(block_text)
                page_text = "\n\n".join(text_parts).strip()
            else:
                page_text = full_page_text

            images_payload: list[_ExtractedImage] = []
            if vision_enabled:
                caption = _find_page_caption(full_page_text)
                for img_info in fitz_page.get_images(full=True) or []:
                    xref = int(img_info[0])
                    if xref in seen_image_xrefs:
                        continue
                    seen_image_xrefs.add(xref)
                    try:
                        extracted = pdf_doc.extract_image(xref)
                    except Exception as exc:
                        logger.debug(
                            "Failed to extract embedded image xref=%s on page %d: %s",
                            xref,
                            page_number,
                            type(exc).__name__,
                        )
                        continue
                    if not extracted:
                        continue
                    width = int(extracted.get("width") or 0)
                    height = int(extracted.get("height") or 0)
                    if width < _MIN_IMAGE_DIMENSION_PX or height < _MIN_IMAGE_DIMENSION_PX:
                        continue
                    ext = str(extracted.get("ext") or "jpeg").lower()
                    mime_type = _SUPPORTED_IMAGE_MIME_TYPES.get(ext)
                    raw_bytes = extracted.get("image")
                    if not mime_type or not raw_bytes:
                        continue
                    images_payload.append(
                        _ExtractedImage(
                            page_number=page_number,
                            image_base64=base64.b64encode(raw_bytes).decode("ascii"),
                            mime_type=mime_type,
                        )
                    )
                    # Attach page caption/heading hints onto the payload tuple below
                    images_payload[-1]._caption_hint = caption  # type: ignore[attr-defined]

            pages_payload.append(
                {
                    "page": page_number,
                    "text": page_text,
                    "full_page_text": full_page_text,
                    "tables": table_entries,
                    "images": images_payload,
                }
            )
    finally:
        if plumber_doc is not None:
            plumber_doc.close()
        if pdf_doc is not None:
            pdf_doc.close()

    return pages_payload, source_name


async def parse_pdf_pymupdf(
    file_path: str | Path,
    *,
    vision_enabled: bool = True,
    should_describe_image_fn: Callable[..., bool] | None = None,
    describe_image_fn: Callable[..., Awaitable[str]] | None = None,
    max_vision_images: int = MAX_VISION_IMAGES_PER_DOC,
) -> list[Document]:
    """
    Lightweight PDF parser powered by PyMuPDF + pdfplumber emitting 1-indexed LangChain
    Documents compatible with chunker.py and table_utils.py.
    """
    path = Path(file_path)
    logger.debug(
        "parse_pdf_pymupdf started | file=%s vision_enabled=%s",
        path.name,
        vision_enabled,
    )

    pages_payload, source_name = await asyncio.to_thread(
        _extract_pdf_page_payloads,
        path,
        vision_enabled=vision_enabled,
    )
    doc_title = format_document_title(source_name)
    should_describe = should_describe_image_fn or _default_should_describe_image
    describe = describe_image_fn or _default_describe_image

    documents: list[Document] = []
    element_index = 0
    vision_calls = 0

    for payload in pages_payload:
        page_number = int(payload["page"])
        full_page_text = payload["full_page_text"]
        page_text = payload["text"]
        heading = _find_page_heading(full_page_text)

        if page_text and page_text.strip("_-• "):
            metadata: dict[str, Any] = {
                "source": source_name,
                "doc_title": doc_title,
                "page": page_number,
                "element_type": "NarrativeText",
                "chunk_type": "text",
                "element_index": element_index,
            }
            if heading:
                metadata["header"] = heading
            documents.append(Document(page_content=page_text, metadata=metadata))
            element_index += 1

        for table_entry in payload["tables"]:
            markdown = (table_entry.get("markdown") or "").strip()
            if not markdown:
                continue
            prefix = format_structured_prefix(doc_title=doc_title, heading=heading or None)
            content = f"{prefix}{markdown}"
            metadata = {
                "source": source_name,
                "doc_title": doc_title,
                "page": page_number,
                "element_type": "Table",
                "chunk_type": "table",
                "element_index": element_index,
            }
            if heading:
                metadata["header"] = heading
            documents.append(Document(page_content=content, metadata=metadata))
            element_index += 1

        if vision_enabled:
            for image in payload["images"]:
                caption = getattr(image, "_caption_hint", "") or ""
                needs_vision = should_describe(
                    image=image,
                    caption=caption,
                    ocr_text="",
                )
                if not needs_vision:
                    continue
                if vision_calls >= max_vision_images:
                    logger.info(
                        "Reached MAX_VISION_IMAGES_PER_DOC=%d; skipping remaining images on page %d",
                        max_vision_images,
                        page_number,
                    )
                    continue

                vision_calls += 1
                try:
                    description = await describe(
                        image=image,
                        caption=caption or heading,
                        image_text="",
                    )
                except Exception as exc:
                    logger.warning(
                        "Failed to describe image on page %d: %s",
                        page_number,
                        type(exc).__name__,
                    )
                    continue

                description = (description or "").strip()
                if not description:
                    continue

                prefix = format_structured_prefix(
                    doc_title=doc_title,
                    heading=heading or None,
                    caption=caption or None,
                )
                metadata = {
                    "source": source_name,
                    "doc_title": doc_title,
                    "page": page_number,
                    "element_type": "Image",
                    "chunk_type": "image",
                    "element_index": element_index,
                    "is_figure": True,
                }
                if heading:
                    metadata["header"] = heading
                if caption:
                    metadata["figure_caption"] = caption
                documents.append(Document(page_content=f"{prefix}{description}", metadata=metadata))
                element_index += 1

    return documents
