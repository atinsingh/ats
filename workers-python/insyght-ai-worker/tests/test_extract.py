"""Resume reading, with files generated here (no real resumes in the repo)."""

import io
import zipfile

from docx import Document
from pypdf import PdfWriter

from insyght_ai_worker.resume.extract import Status, extract_text, sniff_format

RESUME_LINES = [
    "Jordan Example",
    "jordan.example@example.com  +1 416 555 0100",
    "Senior Java Developer, 8 years of experience with Spring Boot and PostgreSQL.",
]


def text_pdf(lines: list[str]) -> bytes:
    """A one-page PDF with a real text layer, built by hand so the test needs no PDF writer."""
    ops = ["BT", "/F1 11 Tf", "72 720 Td", "14 TL"]
    for line in lines:
        ops.append("(" + line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)") + ") Tj T*")
    ops.append("ET")
    stream = "\n".join(ops).encode("latin-1")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        (
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R "
            b"/Resources << /Font << /F1 5 0 R >> >> >>"
        ),
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets = []
    for i, body in enumerate(objects, start=1):
        offsets.append(out.tell())
        out.write(f"{i} 0 obj\n".encode() + body + b"\nendobj\n")
    xref = out.tell()
    out.write(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode())
    for off in offsets:
        out.write(f"{off:010d} 00000 n \n".encode())
    out.write(f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return out.getvalue()


def blank_pdf() -> bytes:
    w = PdfWriter()
    w.add_blank_page(width=612, height=792)
    buf = io.BytesIO()
    w.write(buf)
    return buf.getvalue()


def docx_with_header_and_table() -> bytes:
    doc = Document()
    doc.sections[0].header.paragraphs[0].text = "Jordan Example | jordan.example@example.com"
    doc.add_paragraph("Senior Java Developer with 8 years of experience.")
    table = doc.add_table(rows=2, cols=2)
    table.cell(0, 0).text = "Skills"
    table.cell(0, 1).text = "Kubernetes, PostgreSQL"
    merged = table.cell(1, 0).merge(table.cell(1, 1))
    merged.text = "Acme Staffing 2019 to 2024"
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def test_pdf_text_is_read():
    out = extract_text(text_pdf(RESUME_LINES))
    assert out.status is Status.OK
    assert out.source_format == "pdf"
    assert out.pages == 1
    assert "jordan.example@example.com" in out.text
    assert "Spring Boot" in out.text


def test_scanned_pdf_says_it_needs_ocr():
    out = extract_text(blank_pdf())
    assert out.status is Status.NO_TEXT
    assert "OCR" in out.reason


def test_docx_reads_header_paragraphs_and_tables_once():
    out = extract_text(docx_with_header_and_table())
    assert out.status is Status.OK
    assert out.source_format == "docx"
    assert "jordan.example@example.com" in out.text  # from the page header
    assert "Skills | Kubernetes, PostgreSQL" in out.text
    assert out.text.count("Acme Staffing 2019 to 2024") == 1  # merged cell not repeated


def test_format_comes_from_bytes_not_the_label():
    assert sniff_format(text_pdf(RESUME_LINES)) == "pdf"
    assert sniff_format(docx_with_header_and_table()) == "docx"
    assert sniff_format(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 64) == "doc"


def test_old_word_and_other_files_are_unsupported_with_a_reason():
    doc = extract_text(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 512)
    assert doc.status is Status.UNSUPPORTED
    assert ".doc" in doc.reason
    png = extract_text(b"\x89PNG\r\n\x1a\n" + b"\x00" * 64)
    assert png.status is Status.UNSUPPORTED


def test_damaged_and_empty_files_are_unreadable():
    assert extract_text(b"%PDF-1.4\nnot really a pdf").status is Status.UNREADABLE
    assert extract_text(b"").status is Status.UNREADABLE


def test_word_zip_bomb_is_refused():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("word/document.xml", "<w:document/>")
        z.writestr("word/media/pad.bin", b"\x00" * (60 * 1024 * 1024))
    out = extract_text(buf.getvalue())
    assert out.status is Status.UNSUPPORTED
    assert "too large" in out.reason


def test_plain_text_resume_is_read():
    out = extract_text("\n".join(RESUME_LINES).encode())
    assert out.status is Status.OK
    assert out.source_format == "text"
