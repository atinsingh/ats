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
        parts = [(page.extract_text() or "") for page in reader.pages[:MAX_PDF_PAGES]]
    except (PdfReadError, ValueError, KeyError, TypeError, OSError) as e:
        log.info("pdf unreadable: %s", e)
        return Extraction(Status.UNREADABLE, "pdf", reason="The PDF is damaged and can't be opened.")
    except Exception as e:  # noqa: BLE001 - pypdf raises many internal types on malformed input
        log.info("pdf unreadable (unexpected): %s", type(e).__name__)
        return Extraction(Status.UNREADABLE, "pdf", reason="The PDF is damaged and can't be opened.")
    return _finish("pdf", "\n".join(parts), pages)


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


def _finish(fmt: str, text: str, pages: int | None) -> Extraction:
    text = text.replace("\x00", "").strip()
    if len(text) < MIN_TEXT_CHARS:
        reason = (
            "The PDF has no text layer (it looks scanned). It needs OCR before it can be rated."
            if fmt == "pdf"
            else "The file has almost no text."
        )
        return Extraction(Status.NO_TEXT, fmt, text=text, pages=pages, reason=reason)
    return Extraction(Status.OK, fmt, text=text, pages=pages)
