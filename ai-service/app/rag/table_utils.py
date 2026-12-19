from html import unescape
from html.parser import HTMLParser
from pathlib import Path
import re

from langchain_text_splitters import RecursiveCharacterTextSplitter


_TABLE_TAG_RE = re.compile(r"<(?:tr|th|td)\b", re.IGNORECASE)
_MD_SEPARATOR_RE = re.compile(r"^\|\s*:?-{2,}:?(?:\s*\|\s*:?-{2,}:?)*\s*\|$")


def is_real_heading(text: str | None) -> bool:
    """Return True for meaningful section/table headings and False for bare page numbers."""
    cleaned = (text or "").strip()
    if not cleaned:
        return False
    if cleaned.isdigit():
        return False
    return len(cleaned) > 2


def format_document_title(source: str | None) -> str | None:
    """Turn a PDF filename into a clean readable document title for chunk prefixes."""
    if not source or not str(source).strip():
        return None
    stem = Path(str(source).strip()).stem
    cleaned = re.sub(r"[-_]+", " ", stem).strip()
    return cleaned or str(source).strip()


def format_structured_prefix(
    doc_title: str | None = None,
    heading: str | None = None,
    caption: str | None = None,
) -> str:
    """Build a compact metadata prefix for table and figure chunks."""
    lines: list[str] = []
    if doc_title and doc_title.strip():
        lines.append(f"Document: {doc_title.strip()}")
    if heading and heading.strip():
        lines.append(f"Header: {heading.strip()}")
    if caption and caption.strip():
        clean_caption = caption.strip()
        if not heading or clean_caption.lower() != heading.strip().lower():
            lines.append(f"Caption: {clean_caption}")
    if not lines:
        return ""
    return "\n".join(lines) + "\n\n"


class _HTMLTableParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.rows: list[tuple[list[tuple[str, int, int, bool]], bool]] = []
        self._in_thead = False
        self._in_tr = False
        self._in_cell = False
        self._cell_is_header = False
        self._cell_colspan = 1
        self._cell_rowspan = 1
        self._cell_buf: list[str] = []
        self._current_row: list[tuple[str, int, int, bool]] = []

    def handle_starttag(self, tag: str, attrs) -> None:
        lower = tag.lower()
        attr_map = dict(attrs or [])
        if lower == "thead":
            self._in_thead = True
        elif lower == "tr":
            self._in_tr = True
            self._current_row = []
        elif lower in ("th", "td") and self._in_tr:
            self._in_cell = True
            self._cell_is_header = lower == "th" or self._in_thead
            self._cell_buf = []
            self._cell_colspan = self._parse_span(attr_map.get("colspan"))
            self._cell_rowspan = self._parse_span(attr_map.get("rowspan"))
        elif lower == "br" and self._in_cell:
            self._cell_buf.append(" ")

    def handle_endtag(self, tag: str) -> None:
        lower = tag.lower()
        if lower == "thead":
            self._in_thead = False
        elif lower in ("th", "td") and self._in_cell:
            raw_text = unescape("".join(self._cell_buf))
            cleaned = re.sub(r"\s+", " ", raw_text).strip().replace("|", "\\|")
            self._current_row.append(
                (cleaned, self._cell_colspan, self._cell_rowspan, self._cell_is_header)
            )
            self._in_cell = False
            self._cell_buf = []
        elif lower == "tr" and self._in_tr:
            if self._current_row:
                is_header_row = self._in_thead or all(c[3] for c in self._current_row)
                self.rows.append((self._current_row, is_header_row))
            self._in_tr = False
            self._current_row = []

    def handle_data(self, data: str) -> None:
        if self._in_cell:
            self._cell_buf.append(data)

    @staticmethod
    def _parse_span(raw_val: str | None) -> int:
        if not raw_val:
            return 1
        try:
            return max(1, int(str(raw_val).strip()))
        except ValueError:
            return 1


def has_html_table_markup(raw_text: str | None) -> bool:
    """Return True when text contains actual HTML table row/cell tags."""
    return bool(raw_text and _TABLE_TAG_RE.search(raw_text))


def html_table_to_markdown(raw_table: str) -> str:
    """
    Convert an Unstructured HTML table (`text_as_html`) into a clean Markdown pipe table,
    expanding colspan/rowspan so split rows retain column and group labels.
    """
    text = (raw_table or "").strip()
    if not text or not has_html_table_markup(text):
        return text

    parser = _HTMLTableParser()
    parser.feed(text)
    parser.close()

    if not parser.rows:
        stripped = re.sub(r"<[^>]+>", " ", unescape(text))
        return re.sub(r"\s+", " ", stripped).strip()

    grid: list[list[str]] = []
    row_header_flags: list[bool] = []
    pending_rowspans: dict[int, tuple[str, int]] = {}

    for raw_cells, is_header_row in parser.rows:
        row_values: list[str] = []
        col = 0
        cell_idx = 0

        while cell_idx < len(raw_cells) or col in pending_rowspans:
            if col in pending_rowspans:
                span_text, remaining = pending_rowspans.pop(col)
                row_values.append(span_text)
                if remaining > 1:
                    pending_rowspans[col] = (span_text, remaining - 1)
                col += 1
                continue

            cell_text, colspan, rowspan, _ = raw_cells[cell_idx]
            cell_idx += 1
            for offset in range(colspan):
                row_values.append(cell_text)
                if rowspan > 1:
                    pending_rowspans[col + offset] = (cell_text, rowspan - 1)
            col += colspan

        grid.append(row_values)
        row_header_flags.append(is_header_row)

    while pending_rowspans:
        row_values = []
        max_col = max(pending_rowspans.keys()) + 1
        for col in range(max_col):
            if col in pending_rowspans:
                span_text, remaining = pending_rowspans.pop(col)
                row_values.append(span_text)
                if remaining > 1:
                    pending_rowspans[col] = (span_text, remaining - 1)
            else:
                row_values.append("")
        grid.append(row_values)
        row_header_flags.append(False)

    num_cols = max((len(r) for r in grid), default=0)
    if num_cols == 0:
        return ""

    padded = [r + [""] * (num_cols - len(r)) for r in grid]
    non_empty_cols = [
        c for c in range(num_cols) if any(row[c].strip() for row in padded)
    ]
    if not non_empty_cols:
        return ""

    compact = [[row[c] for c in non_empty_cols] for row in padded]
    width = len(non_empty_cols)

    header_count = 0
    for flag in row_header_flags:
        if flag:
            header_count += 1
        else:
            break

    if header_count == 0:
        headers = compact[0]
        body_rows = compact[1:]
    else:
        headers = []
        for col_idx in range(width):
            parts: list[str] = []
            for row_idx in range(header_count):
                val = compact[row_idx][col_idx].strip()
                if val and (not parts or val != parts[-1]):
                    parts.append(val)
            headers.append(" / ".join(parts))
        body_rows = compact[header_count:]

    lines = [
        "| " + " | ".join(headers) + " |",
        "| " + " | ".join("---" for _ in headers) + " |",
    ]
    for row in body_rows:
        if any(cell.strip() for cell in row):
            lines.append("| " + " | ".join(row) + " |")

    return "\n".join(lines)


def split_markdown_table(
    table_text: str,
    *,
    max_chars: int = 650,
    prefix: str = "",
) -> list[str]:
    """
    Split an oversized Markdown pipe table by rows, repeating both `prefix`
    and the table header + separator row on every emitted chunk.
    """
    clean_table = (table_text or "").strip()
    if not clean_table:
        return []

    full_chunk = f"{prefix}{clean_table}" if prefix else clean_table
    if len(full_chunk) <= max_chars:
        return [full_chunk]

    lines = [line.rstrip() for line in clean_table.splitlines() if line.strip()]
    pipe_start = next(
        (
            idx
            for idx in range(len(lines) - 1)
            if lines[idx].lstrip().startswith("|")
            and bool(_MD_SEPARATOR_RE.match(lines[idx + 1].strip()))
        ),
        None,
    )

    if pipe_start is not None and pipe_start + 2 < len(lines):
        leading_prefix = "\n".join(lines[:pipe_start]) + "\n\n" if pipe_start > 0 else ""
        effective_prefix = f"{prefix}{leading_prefix}"
        table_header = f"{lines[pipe_start]}\n{lines[pipe_start + 1]}"
        data_rows = lines[pipe_start + 2 :]
        chunk_head = f"{effective_prefix}{table_header}" if effective_prefix else table_header

        chunks: list[str] = []
        current_rows: list[str] = []
        current_len = len(chunk_head)

        for row in data_rows:
            candidate_len = current_len + 1 + len(row)
            if current_rows and candidate_len > max_chars:
                chunks.append(f"{chunk_head}\n" + "\n".join(current_rows))
                current_rows = [row]
                current_len = len(chunk_head) + 1 + len(row)
            else:
                current_rows.append(row)
                current_len = candidate_len

        if current_rows:
            chunks.append(f"{chunk_head}\n" + "\n".join(current_rows))

        return chunks or [chunk_head]

    # Fallback for plain-text large tables
    available = max(250, max_chars - len(prefix))
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=available,
        chunk_overlap=100,
        separators=["\n", ". ", " ", ""],
    )
    return [
        f"{prefix}{segment}" if prefix else segment
        for segment in splitter.split_text(clean_table)
    ]
