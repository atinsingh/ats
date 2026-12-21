import argparse

import pytest

from insyght_ai_worker import bulk_import as b
from insyght_ai_worker.resume.extract import Extraction, Status


@pytest.fixture
def readable(monkeypatch):
    def use(text):
        monkeypatch.setattr(
            b, "extract_text", lambda _d: Extraction(status=Status.OK, text=text, source_format="pdf")
        )

    return use


def test_the_spreadsheet_wins_and_the_resume_fills_the_gaps(readable):
    readable("Ana Abara\nana@old.example | 416-555-0101\nJava")
    details, reason = b.describe("a.pdf", b"x", {"email": "ana@new.example", "city": "Toronto"})
    assert reason is None
    assert details["email"] == "ana@new.example" and details["fullName"] == "Ana Abara" and details["city"] == "Toronto"


def test_a_file_without_an_email_is_skipped_with_a_reason_not_guessed(readable):
    readable("Ana Abara\nJava developer")
    assert b.describe("a.pdf", b"x", None) == ({}, "No email in the resume or the spreadsheet")
    assert b.describe("photo.png", b"x", None)[1] == "Not a PDF or Word file"
    assert b.describe("a.pdf", b"", None)[1] == "Empty file"


def test_rows_are_matched_by_file_name(tmp_path):
    sheet = tmp_path / "p.csv"
    sheet.write_text("First Name,Last Name,Email,Resume File\nAna,Abara,ana@x.example,C:\\old\\CV1.PDF\nNo,File,n@x.example,\n")
    assert b.read_people(sheet) == {"cv1.pdf": {"email": "ana@x.example", "fullName": "Ana Abara"}}
    sheet.write_text("Name,Email\nAna,ana@x.example\n")
    with pytest.raises(SystemExit):
        b.read_people(sheet)


class FakePool:
    def __init__(self, _n, init, args):
        init(*args)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def terminate(self):
        pass

    def imap_unordered(self, fn, items, chunksize):
        return map(fn, items)


def test_a_second_run_continues_where_the_first_stopped(tmp_path, monkeypatch):
    folder = tmp_path / "cv"
    folder.mkdir()
    for n in "abc":
        (folder / f"{n}.pdf").write_bytes(b"x")
    seen = []
    down = {"b.pdf"}

    def keep(file):
        seen.append(file)
        return (file, "stop", "down") if file in down else (file, "new", "")

    monkeypatch.setattr(b, "keep_one", keep)
    monkeypatch.setattr(b.mp, "get_context", lambda _m: argparse.Namespace(Pool=FakePool))
    monkeypatch.setenv("JOBOCATE_INTERNAL_TOKEN", "t")
    args = [str(folder), "--tenant", "f", "--log", str(tmp_path / "log")]
    assert b.main(args) == 1
    down.clear()
    assert b.main(args) == 0
    assert seen == ["a.pdf", "b.pdf", "b.pdf", "c.pdf"]
