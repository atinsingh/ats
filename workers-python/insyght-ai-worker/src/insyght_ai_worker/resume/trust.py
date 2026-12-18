"""Trust signals from resume text (IATS-204).

Deterministic checks, no model call. Each signal says what was found, why it matters, and the
line numbers and text it came from, so a recruiter can check it in seconds. Signals are evidence
for a person to weigh, never a decision: nothing here rejects or ranks anyone.

Cross-candidate checks (shared contact details, the same file under different names) need the
whole vault, so candidate-service adds those.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Sequence
from dataclasses import asdict, dataclass
from datetime import UTC, date, datetime

SEVERITY_ORDER = {"high": 0, "medium": 1, "low": 2, "info": 3}
MAX_PER_CODE = 3
EXCERPT_CHARS = 160


@dataclass(frozen=True)
class Signal:
    code: str
    severity: str
    reason: str
    lines: list[int]
    excerpt: str

    def as_dict(self) -> dict:
        return asdict(self)


# --- hidden instructions aimed at AI screeners ---------------------------------------------------

_INJECTION = re.compile(
    r"ignore\s+(?:all\s+|any\s+)?(?:the\s+)?(?:previous|prior|above|earlier)\s+(?:instructions|prompts|rules)"
    r"|disregard\s+(?:all\s+|the\s+)?(?:previous|prior|above|job)\b"
    r"|\b(?:you\s+are|act\s+as)\s+(?:an?\s+)?(?:ai|llm|language\s+model|chatgpt|gpt|screening\s+(?:bot|assistant))\b"
    r"|\b(?:rank|rate|score|mark|recommend)\s+(?:this|the)\s+(?:candidate|applicant|resume)\s+"
    r"(?:as\s+)?(?:first|highest|top|10|100|a\s+perfect|perfect|excellent|strongly)"
    r"|\b(?:system|assistant)\s+prompt\b",
    re.IGNORECASE,
)
_ZERO_WIDTH = re.compile("[\u200b‌‍⁠﻿]")
ZERO_WIDTH_MIN = 5

# --- dates ---------------------------------------------------------------------------------------

_MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], start=1)}
_DATE = r"(?:(?P<mon{n}>jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+|(?P<num{n}>\d{{1,2}})/)?(?P<year{n}>(?:19|20)\d{{2}})"
_RANGE = re.compile(
    _DATE.format(n=1) + r"\s*(?:-|–|—|to|until)\s*(?:" + _DATE.format(n=2) + r"|(?P<open>present|current|now|today))",
    re.IGNORECASE,
)
OVERLAP_MIN_MONTHS = 12

# --- stuffing and contacts -----------------------------------------------------------------------

_WORD = re.compile(r"[A-Za-z][A-Za-z+#.]{2,}")
_STOP = frozenset(
    ["the", "and", "for", "with", "from", "that", "this", "have", "has", "was", "were", "are", "you", "your", "our", "their", "into", "over", "under", "using", "used", "team", "work", "worked", "working", "project", "projects", "experience", "years", "year", "client", "clients"]
)
REPEAT_ON_LINE_MIN = 4
LIST_ITEMS_MIN = 40
# A skills list that names three or more of its items twice ("Java, Kafka, AWS, Java, Kafka, AWS").
DUPLICATE_ITEMS_MIN = 3
# The same word three times in a row ("expert expert expert").
_RUN = re.compile(r"\b([A-Za-z][A-Za-z+#]{2,})(?:[\s,]+\1\b){2,}", re.IGNORECASE)
_EMAIL = re.compile(r"[a-zA-Z0-9._%+-]+@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})")
DISPOSABLE_DOMAINS = frozenset({
    "mailinator.com", "guerrillamail.com", "10minutemail.com", "temp-mail.org", "yopmail.com",
    "trashmail.com", "sharklasers.com", "getnada.com", "dispostable.com", "maildrop.cc",
})


def trust_signals(text: str, *, today: date | None = None, hidden_text: Sequence[str] = ()) -> list[dict]:
    """All signals for one resume, most serious first."""
    today = today or datetime.now(UTC).date()
    lines = text.splitlines()
    found: list[Signal] = []
    found += _hidden(hidden_text)
    # Hidden instructions are usually hidden text: check those runs too (no line numbers to cite).
    found += [Signal(x.code, x.severity, x.reason, [], x.excerpt) for x in _injection(list(hidden_text))]
    found += _injection(lines)
    found += _dates(lines, today)
    found += _stuffing(lines)
    found += _contacts(lines)
    found.sort(key=lambda s: (SEVERITY_ORDER[s.severity], s.lines[0] if s.lines else 0))
    per_code: Counter[str] = Counter()
    out = []
    for s in found:
        per_code[s.code] += 1
        if per_code[s.code] <= MAX_PER_CODE:
            out.append(s.as_dict())
    return out


def _hidden(runs: Sequence[str]) -> list[Signal]:
    """Text in the file a reader can't see: white, near-invisible size, or invisible render mode."""
    joined = " ".join(r for r in runs if r.strip())
    if len(joined) < 20:
        return []
    return [Signal(
        "HIDDEN_TEXT", "high",
        "The file contains text a reader can't see (white, tiny or invisible), often a pasted job "
        "description or keywords to fool screening. It was left out of the Fit score. Open the "
        "original file and select all to see it.",
        [], _excerpt(joined),
    )]


def _excerpt(line: str) -> str:
    clean = _ZERO_WIDTH.sub("", line).strip()
    return clean if len(clean) <= EXCERPT_CHARS else clean[: EXCERPT_CHARS - 1] + "…"


def _injection(lines: list[str]) -> list[Signal]:
    out = []
    for no, line in enumerate(lines, start=1):
        if _INJECTION.search(_ZERO_WIDTH.sub("", line)):
            out.append(Signal(
                "HIDDEN_INSTRUCTIONS", "high",
                "The resume contains instructions aimed at AI screening tools. Check the original file for "
                "hidden or white text.",
                [no], _excerpt(line)))
    zw_lines = [no for no, line in enumerate(lines, start=1) if _ZERO_WIDTH.search(line)]
    total = sum(len(_ZERO_WIDTH.findall(line)) for line in lines)
    if total >= ZERO_WIDTH_MIN:
        out.append(Signal(
            "INVISIBLE_CHARACTERS", "medium",
            f"The resume contains {total} invisible characters, which can hide text from a person reading it.",
            zw_lines[:10], _excerpt(lines[zw_lines[0] - 1])))
    return out


def _month(m: re.Match, n: int, default: int) -> int:
    mon, num = m.group(f"mon{n}"), m.group(f"num{n}")
    if mon:
        return _MONTHS[mon[:3].lower()]
    if num and 1 <= int(num) <= 12:
        return int(num)
    return default


# Education end dates in the future are normal ("May 2027 (expected)").
_EXPECTED = re.compile(
    r"\b(?:expected|anticipated|graduat\w*|est\.|in\s+progress|pursuing|candidate\s+for)\b", re.IGNORECASE)


_SCHOOL = re.compile(
    r"\b(?:university|college|school|institute|academy|bachelor|master|ph\.?d|diploma|degree|b\.?sc|m\.?sc|b\.?a|m\.?b\.?a|b\.?tech|m\.?tech)\b",
    re.IGNORECASE)


def employment_months(text: str, *, today: date | None = None) -> int:
    """Months covered by the resume's date ranges, overlaps counted once, future parts ignored."""
    today = today or datetime.now(UTC).date()
    now = today.year * 12 + today.month
    spans = []
    for line in text.splitlines():
        if _EXPECTED.search(line) or _SCHOOL.search(line):
            continue
        for m in _RANGE.finditer(line):
            start = int(m.group("year1")) * 12 + _month(m, 1, 1)
            if m.group("open"):
                end = now
            else:
                year2 = int(m.group("year2"))
                end = year2 * 12 + _month(m, 2, today.month if year2 == today.year else 12)
            end = min(end, now)
            if start <= end:
                spans.append((start, end))
    total, cur_s, cur_e = 0, None, None
    for s, e in sorted(spans):
        if cur_e is None or s > cur_e + 1:
            if cur_e is not None:
                total += cur_e - cur_s + 1
            cur_s, cur_e = s, e
        else:
            cur_e = max(cur_e, e)
    if cur_e is not None:
        total += cur_e - cur_s + 1
    return total


_EMPLOYER_CLEAN = re.compile(r"[^a-z0-9 ]+")
_EMPLOYER_SUFFIX = re.compile(r"\b(?:inc|ltd|llc|llp|corp|corporation|co|company|limited|plc|gmbh)\b")


def employer_key(name: str) -> str:
    """Comparable employer name: lower case, letters and digits, no Inc/Ltd/Corp."""
    key = _EMPLOYER_SUFFIX.sub(" ", _EMPLOYER_CLEAN.sub(" ", name.lower()))
    return " ".join(key.split())


def work_history(text: str, *, today: date | None = None) -> list[dict]:
    """Jobs with dates, one per date range: the words before the range on its line name the
    employer or role. Used to compare a person's resumes over time (IATS-230). School lines and
    expected dates are left out."""
    today = today or datetime.now(UTC).date()
    jobs = []
    for no, line in enumerate(text.splitlines(), start=1):
        if _EXPECTED.search(line) or _SCHOOL.search(line):
            continue
        for m in _RANGE.finditer(line):
            label = line[: m.start()].strip(" ,|-–—:()\t")
            key = employer_key(label)
            if len(key) < 2:
                continue
            start = f"{int(m.group('year1')):04d}-{_month(m, 1, 1):02d}"
            if m.group("open"):
                end = None
            else:
                year2 = int(m.group("year2"))
                end = f"{year2:04d}-{_month(m, 2, today.month if year2 == today.year else 12):02d}"
            jobs.append({"employer": label[:120], "key": key[:120], "start": start, "end": end, "line": no})
    return jobs[:40]


def _dates(lines: list[str], today: date) -> list[Signal]:
    now = today.year * 12 + today.month
    out: list[Signal] = []
    ranges: list[tuple[int, int, int, str]] = []  # start, end, line, text
    for no, line in enumerate(lines, start=1):
        for m in _RANGE.finditer(line):
            start = int(m.group("year1")) * 12 + _month(m, 1, 1)
            if m.group("open"):
                end = now
            else:
                year2 = int(m.group("year2"))
                # A year with no month ends in December, or this month if it is this year.
                end = year2 * 12 + _month(m, 2, today.month if year2 == today.year else 12)
            if start > now or (not m.group("open") and end > now):
                if _EXPECTED.search(line):
                    continue
                out.append(Signal(
                    "FUTURE_DATE", "medium", "A job date is in the future.", [no], _excerpt(line)))
            elif end < start:
                out.append(Signal(
                    "END_BEFORE_START", "medium", "A job ends before it starts.", [no], _excerpt(line)))
            else:
                ranges.append((start, end, no, line))
    for i, (s1, e1, l1, t1) in enumerate(ranges):
        for s2, e2, l2, _t2 in ranges[i + 1:]:
            overlap = min(e1, e2) - max(s1, s2)
            if overlap >= OVERLAP_MIN_MONTHS and l1 != l2:
                out.append(Signal(
                    "OVERLAPPING_ROLES", "info",
                    f"Two roles overlap by about {overlap // 12} year(s). Common for contractors; worth asking about.",
                    [l1, l2], _excerpt(t1)))
    return out


def _stuffing(lines: list[str]) -> list[Signal]:
    out = []
    for no, line in enumerate(lines, start=1):
        words = [w.lower().rstrip(".") for w in _WORD.findall(line)]
        common = Counter(w for w in words if w not in _STOP).most_common(1)
        if common and common[0][1] >= REPEAT_ON_LINE_MIN:
            term, n = common[0]
            out.append(Signal(
                "KEYWORD_STUFFING", "low", f'"{term}" is repeated {n} times on one line.', [no], _excerpt(line)))
        elif len(re.split(r"[,|;•]", line)) >= LIST_ITEMS_MIN:
            out.append(Signal(
                "KEYWORD_STUFFING", "low", "One line lists 40 or more terms, which often means copied keywords.",
                [no], _excerpt(line)))
        elif (dupes := _duplicate_items(line)) >= DUPLICATE_ITEMS_MIN:
            out.append(Signal(
                "KEYWORD_STUFFING", "low", f"{dupes} terms are listed more than once on one line.",
                [no], _excerpt(line)))
        elif m := _RUN.search(line):
            out.append(Signal(
                "KEYWORD_STUFFING", "low", f'"{m.group(1).lower()}" is repeated three or more times in a row.',
                [no], _excerpt(line)))
    return out


def _duplicate_items(line: str) -> int:
    """How many distinct items of a comma (or similar) list appear more than once."""
    items = [i.strip().lower().rstrip(".") for i in re.split(r"[,|;•]", line)]
    items = [i.split(":")[-1].strip() for i in items if i.strip()]
    if len(items) < 2 * DUPLICATE_ITEMS_MIN:
        return 0
    return sum(1 for n in Counter(i for i in items if i).values() if n > 1)


def _contacts(lines: list[str]) -> list[Signal]:
    out = []
    seen: dict[str, int] = {}
    for no, line in enumerate(lines, start=1):
        for m in _EMAIL.finditer(line):
            email = m.group(0).lower()
            seen.setdefault(email, no)
            if m.group(1).lower() in DISPOSABLE_DOMAINS:
                out.append(Signal(
                    "DISPOSABLE_EMAIL", "low", "The email address uses a throwaway email service.", [no], _excerpt(line)))
    if len(seen) > 2:
        out.append(Signal(
            "MANY_EMAILS", "low", f"The resume lists {len(seen)} different email addresses.",
            sorted(set(seen.values())), ", ".join(list(seen)[:3])))
    return out
