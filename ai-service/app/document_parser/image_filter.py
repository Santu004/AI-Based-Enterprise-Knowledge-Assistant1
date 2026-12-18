import re

from unstructured.documents.elements import Image

from app.core.logger import logger

_MIN_OCR_WORDS = 15
_DIAGRAM_INDICATOR_RE = re.compile(
    r"\b(fig(?:ure)?\.?\s*\d+|diagram|workflow|flowchart|architecture|framework|meeting structure|chart|pipeline)\b",
    re.IGNORECASE,
)


def should_describe_image(
    image: Image,
    caption: str = "",
    ocr_text: str | None = None,
) -> bool:
    """
    Describe an extracted image when it has a caption, substantive OCR text
    (>= 15 words), or diagram/figure keywords with surrounding labels.
    """
    text = (ocr_text if ocr_text is not None else str(image)).strip()
    words = text.split()

    logger.debug(
        "Evaluating image filter | page=%s caption=%r ocr_words=%d",
        getattr(getattr(image, "metadata", None), "page_number", None),
        caption,
        len(words),
    )

    if caption and caption.strip():
        return True
    if len(words) >= _MIN_OCR_WORDS:
        return True
    if len(words) >= 3 and _DIAGRAM_INDICATOR_RE.search(text):
        return True
    return False
