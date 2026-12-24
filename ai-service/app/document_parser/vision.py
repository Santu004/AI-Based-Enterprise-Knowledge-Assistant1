import base64
from typing import Any

from google.genai import types

from app.config.rag import GEMINI_VISION_MODEL
from app.core.logger import logger
from app.core.resilience import retry_async
from app.llm.model import get_gemini_client
from app.llm.prompts import VLM_IMAGE_PROMPT


async def describe_image(image: Any, caption: str = "", image_text: str = "") -> str:
    """
    Generate a semantic description of an extracted image
    using Gemini Vision.
    """
    logger.debug("Describing image with Gemini Vision | model=%s", GEMINI_VISION_MODEL)

    image_base64 = image.metadata.image_base64
    mime_type = getattr(image.metadata, "mime_type", None) or "image/jpeg"
    image_bytes = base64.b64decode(image_base64)

    client = get_gemini_client()

    prompt = f"""{VLM_IMAGE_PROMPT}

    Figure Caption:
    {caption if caption else "Not available"}

    Extracted Image Text:
    {image_text if image_text else "Not available"}
    """

    response = await retry_async(
        lambda: client.aio.models.generate_content(
            model=GEMINI_VISION_MODEL,
            contents=[
                prompt,
                types.Part.from_bytes(
                    data=image_bytes,
                    mime_type=mime_type,
                ),
            ],
        ),
        operation="Gemini vision describe_image",
    )

    return response.text.strip()
