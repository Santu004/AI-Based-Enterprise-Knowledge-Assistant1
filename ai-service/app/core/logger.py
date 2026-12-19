import logging
import os
import sys

from dotenv import load_dotenv


load_dotenv()


def _resolve_log_level() -> int:
    raw_level = os.getenv("LOG_LEVEL", "INFO").strip().upper()
    level = getattr(logging, raw_level, None)
    return level if isinstance(level, int) else logging.INFO


def setup_logger() -> logging.Logger:
    """
    Configure and return the application logger.
    """
    logger = logging.getLogger("ai_service")
    log_level = _resolve_log_level()
    logger.setLevel(log_level)

    if logger.handlers:
        for handler in logger.handlers:
            handler.setLevel(log_level)
        return logger

    handler = logging.StreamHandler(sys.stdout)
    handler.setLevel(log_level)

    formatter = logging.Formatter(
        "%(asctime)s | %(levelname)s | %(name)s | %(message)s"
    )
    handler.setFormatter(formatter)

    logger.addHandler(handler)
    logger.propagate = False

    return logger


logger = setup_logger()
