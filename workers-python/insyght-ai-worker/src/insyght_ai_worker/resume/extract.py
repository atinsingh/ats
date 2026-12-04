"""Turn resume file bytes into text, or say plainly why we can't.

The format comes from the file's own bytes, not the declared MIME type, because job boards and
email clients often label files wrongly. Nothing here guesses: if a file can't be read, the caller
records a failed parse with the reason, so a recruiter sees "couldn't read this file" instead of an
empty profile that looks parsed.
"""

from __future__ import annotations

import io
import logging
import zipfile
from dataclasses import dataclass
from enum import StrEnum

log = logging.getLogger("insyght-ai-worker.resume.extract")

MAX_BYTES = 10 * 1024 * 1024  # same cap as candidate-service intake
MAX_PDF_PAGES = 30
MAX_DOCX_UNZIPPED = 50 * 1024 * 1024
MIN_TEXT_CHARS = 40  # below this a PDF is treated as scanned (image only)


class Status(StrEnum):
    OK = "OK"
    NO_TEXT = "NO_TEXT"
    UNSUPPORTED = "UNSUPPORTED"
    UNREADABLE = "UNREADABLE"


@dataclass(frozen=True)
class Extraction:
    status: Status
    source_format: str
    text: str = ""
    pages: int | None = None
    reason: str | None = None
    # Text a reader can't see (white, near-invisible size, or invisible render mode). It is kept
    # out of ``text`` so it earns no skill credit, and reported as a trust signal instead.
    hidden_text: tuple[str, ...] = ()

    @property
    def ok(self) -> bool:
        return self.status is Status.OK


def sniff_format(data: bytes) -> str:
    if data.startswith(b"%PDF"):
        return "pdf"
    if data.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
        return "doc"
    if data.startswith(b"PK\x03\x04"):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                return "docx" if "word/document.xml" in z.namelist() else "zip"
        except zipfile.BadZipFile:
            return "zip"
    if data.startswith(b"{\\rtf"):
        return "rtf"
    try:
        data[:4096].decode("utf-8")
    except UnicodeDecodeError:
        return "binary"
    return "binary" if b"\x00" in data[:4096] else "text"


def extract_text(data: bytes) -> Extraction:
    if not data:
        return Extraction(Status.UNREADABLE, "empty", reason="The file is empty.")
    if len(data) > MAX_BYTES:
        return Extraction(Status.UNSUPPORTED, "too_large", reason="The file is larger than 10 MB.")
    fmt = sniff_format(data)
    if fmt == "pdf":
        return _pdf(data)
    if fmt == "docx":
        return _docx(data)
    if fmt == "text":
        return _finish("text", data.decode("utf-8"), None)
    if fmt == "doc":
        return Extraction(
            Status.UNSUPPORTED,
            fmt,
            reason="Old Word format (.doc) can't be read yet. Ask for a PDF or .docx copy.",
        )
    if fmt == "rtf":
        return Extraction(Status.UNSUPPORTED, fmt, reason="RTF files can't be read yet. Ask for a PDF or .docx copy.")
    return Extraction(Status.UNSUPPORTED, fmt, reason="This isn't a PDF or Word file.")


def _pdf(data: bytes) -> Extraction:
    from pypdf import PdfReader
    from pypdf.errors import PdfReadError

    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted and not reader.decrypt(""):
            return Extraction(Status.UNREADABLE, "pdf", reason="The PDF is password protected.")
        pages = len(reader.pages)
        parts: list[str] = []
        hidden: list[str] = []
        for page in reader.pages[:MAX_PDF_PAGES]:
            visible, page_hidden = _pdf_page(page)
            parts.append(visible)
            hidden.extend(page_hidden)
    except (PdfReadError, ValueError, KeyError, TypeError, OSError) as e:
        log.info("pdf unreadable: %s", e)
        return Extraction(Status.UNREADABLE, "pdf", reason="The PDF is damaged and can't be opened.")
    except Exception as e:  # noqa: BLE001 - pypdf raises many internal types on malformed input
        log.info("pdf unreadable (unexpected): %s", type(e).__name__)
        return Extraction(Status.UNREADABLE, "pdf", reason="The PDF is damaged and can't be opened.")
    return _finish("pdf", "\n".join(parts), pages, tuple(hidden))


# Below this effective size (points) text can't be read on the page.
MIN_VISIBLE_PT = 2.0
# Fill colours this close to white count as invisible on a white page.
_WHITE = 0.95


def _pdf_page(page) -> tuple[str, list[str]]:
    """The page's text with hidden runs taken out, and the hidden runs themselves.

    Tracks the fill colour and text render mode through the content stream (with q/Q nesting) and
    the effective font size from the text matrix. Hidden runs of a few characters are ignored: a
    stray white space or bullet is not an attempt to fool anyone.
    """
    state = {"white": False, "invisible": False}
    stack: list[dict] = []
    hidden: list[str] = []

    def before(op, args, cm, tm):
        try:
            if op == b"q":
                stack.append(dict(state))
            elif op == b"Q" and stack:
                state.update(stack.pop())
            elif op == b"Tr" and args:
                state["invisible"] = int(args[0]) in (3, 7)
            elif op == b"g" and args:
                state["white"] = float(args[0]) >= _WHITE
            elif op == b"rg" and len(args) == 3:
                state["white"] = all(float(a) >= _WHITE for a in args)
            elif op == b"k" and len(args) == 4:
                state["white"] = all(float(a) <= 1 - _WHITE for a in args)
            elif op in (b"sc", b"scn") and args:
                nums = [float(a) for a in args if isinstance(a, (int, float))]
                if len(nums) == 3:
                    state["white"] = all(n >= _WHITE for n in nums)
                elif len(nums) == 1:
                    state["white"] = nums[0] >= _WHITE
        except (TypeError, ValueError):
            pass

    def on_text(text, cm, tm, font_dict, font_size):
        if not text or not text.strip():
            return
        scale = abs(tm[3] * cm[3]) or abs(tm[0] * cm[0]) or 1.0
        tiny = font_size and 0 < font_size * scale < MIN_VISIBLE_PT
        if state["white"] or state["invisible"] or tiny:
            hidden.append(text.strip())

    text = page.extract_text(visitor_operand_before=before, visitor_text=on_text) or ""
    runs = [h for h in hidden if len(h) >= 4]
    for run in runs:
        text = text.replace(run, "", 1)
    return text, runs


def _docx(data: bytes) -> Extraction:
    from docx import Document

    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            if sum(i.file_size for i in z.infolist()) > MAX_DOCX_UNZIPPED:
                return Extraction(Status.UNSUPPORTED, "docx", reason="The Word file is too large once unpacked.")
        doc = Document(io.BytesIO(data))
    except Exception as e:  # noqa: BLE001 - python-docx raises many types on malformed input
        log.info("docx unreadable: %s", type(e).__name__)
        return Extraction(Status.UNREADABLE, "docx", reason="The Word file is damaged and can't be opened.")

    lines: list[str] = []
    seen_headers: set[str] = set()
    for section in doc.sections:
        # Contact details often sit in the page header, so read headers and footers too.
        for part in (section.header, section.footer):
            if part.is_linked_to_previous:
                continue
            for line in _block_lines(part):
                if line not in seen_headers:
                    seen_headers.add(line)
                    lines.append(line)
    lines.extend(_block_lines(doc))
    return _finish("docx", "\n".join(lines), None)


def _block_lines(container) -> list[str]:
    """Paragraphs, then table cells (merged cells repeat in python-docx, so skip repeats per row)."""
    out = [p.text for p in container.paragraphs if p.text.strip()]
    for table in container.tables:
        for row in table.rows:
            cells: list[str] = []
            for cell in row.cells:
                t = cell.text.strip()
                if t and (not cells or cells[-1] != t):
                    cells.append(t)
            if cells:
                out.append(" | ".join(cells))
    return out


def _finish(fmt: str, text: str, pages: int | None, hidden: tuple[str, ...] = ()) -> Extraction:
    text = text.replace("\x00", "").strip()
    if len(text) < MIN_TEXT_CHARS:
        reason = (
            "The PDF has no text layer (it looks scanned). It needs OCR before it can be rated."
            if fmt == "pdf"
            else "The file has almost no text."
        )
        return Extraction(Status.NO_TEXT, fmt, text=text, pages=pages, reason=reason, hidden_text=hidden)
    return Extraction(Status.OK, fmt, text=text, pages=pages, hidden_text=hidden)
