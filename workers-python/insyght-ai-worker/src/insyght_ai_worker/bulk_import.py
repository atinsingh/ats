"""Loads a firm's resume archive, for example a million files at go-live.

    python -m insyght_ai_worker.bulk_import FOLDER --tenant FIRM_ID --log DIR [--csv people.csv]

Run by an operator beside the services, with JOBOCATE_INTERNAL_TOKEN set. Stop it at any time and
run the same command again: files already kept are skipped. Each person is matched by email, taken
from the spreadsheet row that names the file, else read from the resume. A file with no email is
listed in skipped.csv with the reason, never guessed at.
"""

from __future__ import annotations

import argparse
import csv
import logging
import multiprocessing as mp
import os
import re
import sys
import time
from collections import Counter
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx

from insyght_ai_worker.resume.extract import extract_text
from insyght_ai_worker.resume.normalize import (
    extract_email,
    extract_phone,
    guess_full_name,
)

log = logging.getLogger("insyght-ai-worker.bulk_import")

TYPES = {
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}
MAX_BYTES = 10 * 1024 * 1024
TRIES = 6

#: The same column names the import screen recognises (apps/ats-recruiter-web lib/import).
COLUMNS = (
    ("firstName", r"(first|given|fore)[ _-]?name|first"),
    ("lastName", r"(last|family|sur)[ _-]?name|last"),
    ("fullName", r"(full[ _-]?)?name|candidate[ _-]?name|candidate|contact"),
    ("email", r".*e-?mail.*"),
    ("phone", r".*(phone|mobile|cell|tel).*"),
    ("headline", r".*(headline|title|position|role|occupation).*"),
    ("city", r"city|.*town.*|location"),
    ("region", r".*(province|state|region).*"),
    ("country", r".*country.*"),
    ("file", r".*(resume|cv|attachment|file).*"),
)


def read_people(path: Path) -> dict[str, dict[str, str]]:
    """Spreadsheet rows by resume file name. Rows that name no file are not used."""
    with path.open(newline="", encoding="utf-8-sig", errors="replace") as f:
        rows = csv.reader(f)
        header = next(rows, [])
        field: dict[int, str] = {}
        for i, name in enumerate(header):
            for key, pattern in COLUMNS:
                if key not in field.values() and re.fullmatch(pattern, name.strip().lower()):
                    field[i] = key
                    break
        if not {"file", "email"} <= set(field.values()):
            raise SystemExit("The spreadsheet needs a column with the resume file name and one with the email.")
        people: dict[str, dict[str, str]] = {}
        for row in rows:
            person = {key: row[i].strip() for i, key in field.items() if i < len(row) and row[i].strip()}
            file = re.split(r"[\\/]", person.pop("file", ""))[-1].lower()
            first, last = person.pop("firstName", ""), person.pop("lastName", "")
            person.setdefault("fullName", f"{first} {last}".strip())
            if file:
                people[file] = person
    return people


def find_files(folder: Path) -> Iterator[str]:
    """Every file under the folder, one at a time: the list is never held in memory."""
    for root, dirs, names in os.walk(folder):
        dirs.sort()
        for name in sorted(names):
            if not name.startswith("."):
                yield os.path.relpath(os.path.join(root, name), folder)


def describe(file: str, data: bytes, row: dict[str, str] | None) -> tuple[dict[str, str], str | None]:
    """The person's details for one resume, or the reason it cannot be kept."""
    if Path(file).suffix.lower() not in TYPES:
        return {}, "Not a PDF or Word file"
    if not data:
        return {}, "Empty file"
    if len(data) > MAX_BYTES:
        return {}, "Bigger than 10 MB"
    details = {k: v for k, v in (row or {}).items() if v}
    if not details.get("email") or not details.get("fullName"):
        read = extract_text(data)
        if not read.ok:
            return {}, read.reason or "The file can't be read."
        found = {
            "email": extract_email(read.text),
            "fullName": guess_full_name(read.text),
            "phone": extract_phone(read.text),
        }
        details = {**{k: v for k, v in found.items() if v}, **details}
    if not details.get("email"):
        return {}, "No email in the resume or the spreadsheet"
    if not details.get("fullName"):
        return {}, "No name in the resume or the spreadsheet"
    return details, None


_job: dict[str, Any] = {}


def _start(folder: Path, url: str, tenant: str, token: str, batch: str, people: dict[str, dict[str, str]]) -> None:
    _job.update(folder=folder, people=people, batch=batch, url=f"{url.rstrip('/')}/internal/v1/intake/archive")
    _job["http"] = httpx.Client(
        timeout=60, headers={"Authorization": f"Bearer {token}", "X-Jobocate-Tenant-Id": tenant}
    )


def keep_one(file: str) -> tuple[str, str, str]:
    """(file, outcome, reason). Outcomes: new, known, again, skipped, stop."""
    try:
        data = (_job["folder"] / file).read_bytes()
        details, reason = describe(file, data, _job["people"].get(os.path.basename(file).lower()))
    except Exception as e:
        # One damaged file must not stop a million.
        log.exception("archive_file_unreadable")
        return file, "skipped", f"The file can't be read ({type(e).__name__})"
    if reason:
        return file, "skipped", reason
    name = os.path.basename(file)
    for attempt in range(TRIES):
        try:
            r = _job["http"].post(
                _job["url"],
                data={**details, "batch": _job["batch"]},
                files={"resume": (name, data, TYPES[Path(file).suffix.lower()])},
            )
        except httpx.HTTPError:
            r = None
        if r is not None and r.status_code in (200, 201):
            body = r.json()
            if body.get("resumeAlreadyKept"):
                return file, "again", ""
            return file, "new" if body.get("profileCreated") else "known", ""
        if r is not None and r.status_code in (401, 403):
            return file, "stop", "The service refused the sign-in. Check JOBOCATE_INTERNAL_TOKEN."
        if r is not None and 400 <= r.status_code < 500 and r.status_code != 429:
            return file, "skipped", f"Refused by the service ({r.status_code})"
        time.sleep(min(30, 2**attempt))
    return file, "stop", "The service stopped answering. Run the same command again to continue."


def run(args: argparse.Namespace) -> int:
    log = Path(args.log)
    log.mkdir(parents=True, exist_ok=True)
    done_path = log / "done.txt"
    done = set(done_path.read_text(encoding="utf-8").splitlines()) if done_path.exists() else set()
    people = read_people(Path(args.csv)) if args.csv else {}
    token = os.environ.get("JOBOCATE_INTERNAL_TOKEN", "").strip()
    if not token:
        print("Set JOBOCATE_INTERNAL_TOKEN first.", file=sys.stderr)
        return 2
    if done:
        print(f"Continuing: {len(done):,} files were finished before.")
    counts: Counter[str] = Counter()
    started = time.monotonic()
    todo = (f for f in find_files(Path(args.folder)) if f not in done)
    skipped_path = log / "skipped.csv"
    fresh = not skipped_path.exists()
    stop = ""
    with (
        done_path.open("a", encoding="utf-8") as finished,
        skipped_path.open("a", newline="", encoding="utf-8") as out,
        mp.get_context("spawn").Pool(
            args.workers, _start, (Path(args.folder), args.url, args.tenant, token, args.batch, people)
        ) as pool,
    ):
        skipped = csv.writer(out)
        if fresh:
            skipped.writerow(["file", "reason"])
        for file, outcome, reason in pool.imap_unordered(keep_one, todo, chunksize=8):
            if outcome == "stop":
                stop = reason
                pool.terminate()
                break
            counts[outcome] += 1
            finished.write(file + "\n")
            if outcome == "skipped":
                skipped.writerow([file, reason])
            n = counts.total()
            if n % 1000 == 0:
                finished.flush()
                out.flush()
                print(f"{n:,} files, {n / (time.monotonic() - started):.0f} a second", flush=True)
    seconds = max(time.monotonic() - started, 0.001)
    print(
        f"{counts.total():,} files in {seconds:.0f} s ({counts.total() / seconds:.0f} a second): "
        f"{counts['new']:,} new people, {counts['known']:,} resumes for people you had, "
        f"{counts['again']:,} already kept, {counts['skipped']:,} skipped (see {skipped_path})"
    )
    if stop:
        print(stop, file=sys.stderr)
    return 1 if stop else 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="bulk_import", description="Load a folder of resumes for one firm.")
    p.add_argument("folder")
    p.add_argument("--tenant", required=True, help="the firm's id")
    p.add_argument("--log", required=True, help="where progress and skipped.csv are kept")
    p.add_argument("--csv", help="optional spreadsheet: file name, email, name, phone, title, city...")
    p.add_argument("--url", default=os.environ.get("CANDIDATE_SERVICE_URL", "http://localhost:8083"))
    p.add_argument("--batch", default=f"archive-{time.strftime('%Y-%m-%d')}", help="label kept on each resume")
    p.add_argument("--workers", type=int, default=8)
    return run(p.parse_args(argv))


if __name__ == "__main__":
    raise SystemExit(main())
