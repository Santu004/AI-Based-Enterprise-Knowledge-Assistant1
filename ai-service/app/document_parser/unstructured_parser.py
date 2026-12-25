import os
from pathlib import Path

from dotenv import load_dotenv

from app.core.logger import logger
from app.rag.table_utils import is_real_heading


load_dotenv()

SUPPORTED_STRATEGIES = {"fast", "hi_res", "auto", "ocr_only"}


def extract_pdf_elements(file_path: str | Path):
    """
    Extract structured elements, images, tables, and figures from a PDF file
    using the Unstructured library with an env-configurable strategy.
    """
    try:
        from unstructured.partition.pdf import partition_pdf
    except ImportError as exc:
        raise RuntimeError(
            "PDF_PARSER_PROVIDER='unstructured' requires the full local dependencies in "
            "ai-service/requirements.txt (unstructured[pdf], unstructured-inference). "
            "Set PDF_PARSER_PROVIDER=pymupdf when running with requirements-cloud.txt."
        ) from exc

    path = Path(file_path)
    strategy = os.getenv("PDF_PARSE_STRATEGY", "fast").strip().lower() or "fast"
    if strategy not in SUPPORTED_STRATEGIES:
        logger.warning("Unsupported PDF_PARSE_STRATEGY=%r; defaulting to 'fast'", strategy)
        strategy = "fast"

    logger.debug("Extracting PDF elements | file=%s strategy=%s", path.name, strategy)

    kwargs: dict = {
        "filename": str(path),
        "strategy": strategy,
    }
    if strategy == "hi_res":
        kwargs.update(
            infer_table_structure=True,
            extract_image_block_types=["Image", "Table"],
            extract_image_block_to_payload=True,
        )

    return partition_pdf(**kwargs)


def get_nearest_heading(elements, element_index: int, max_lookback: int = 20) -> str:
    """
    Find the nearest meaningful heading, table title, or caption around an element.
    """
    table_or_fig_re = ("table ", "table\t", "fig.", "fig ", "figure ", "meeting structure")
    for offset in (-2, -1, 1):
        idx = element_index + offset
        if 0 <= idx < len(elements):
            text = str(elements[idx]).strip()
            if is_real_heading(text) and text.lower().startswith(table_or_fig_re):
                return text

    target_page = getattr(getattr(elements[element_index], "metadata", None), "page_number", None)
    for step in range(1, max_lookback + 1):
        idx = element_index - step
        if idx < 0:
            break
        el = elements[idx]
        el_page = getattr(getattr(el, "metadata", None), "page_number", None)
        if target_page is not None and el_page is not None and el_page < target_page - 1:
            break
        el_type = type(el).__name__
        text = str(el).strip()
        if el_type in ("Title", "Header", "Headline", "FigureCaption") and is_real_heading(text):
            return text
        if is_real_heading(text) and text.lower().startswith(table_or_fig_re):
            return text

    return ""


def get_figure_caption(elements, image_index: int) -> str:
    """
    Find the figure caption associated with an image.

    Looks at the two elements before and after the image.
    Returns the first nearby element whose text starts with
    'Fig' or 'Figure'.
    """
    for offset in (-2, -1, 1, 2):
        index = image_index + offset

        if index < 0 or index >= len(elements):
            continue

        text = str(elements[index]).strip()

        if not text:
            continue

        lower_text = text.lower()

        if (
            lower_text.startswith("fig.")
            or lower_text.startswith("fig ")
            or lower_text.startswith("figure")
        ):
            return text

    return ""
