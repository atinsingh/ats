from __future__ import annotations

import re
from collections.abc import Iterable
from datetime import date
from itertools import pairwise

from insyght_ai_worker.resume.trust import employment_months

_WS = re.compile(r"\s+")
_HSPACE = re.compile(r"[^\S\n]+")
_MANY_BREAKS = re.compile(r"\n{3,}")
_EMAIL = re.compile(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}")
_PHONE = re.compile(
    r"(?:(?:\+|00)\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?){2,4}\d{2,4}"
)
# "8+ years of experience", "12 yrs professional experience", "experience of 6 years".
_YEARS_OF_EXPERIENCE = re.compile(
    r"(\d{1,2}(?:\.\d)?)\+?\s*(?:years|yrs)\.?(?:\s+(?:of|in))?(?:\s+[a-z/&-]+){0,3}?\s+experience"
    r"|experience\s+of\s+(?:over\s+|more\s+than\s+)?(\d{1,2}(?:\.\d)?)\+?\s*(?:years|yrs)",
    re.IGNORECASE,
)
# Any "N years" ("Registered nurse, 4 years in the ICU"), unless it is about something else.
_ANY_YEARS = re.compile(r"(\d{1,2}(?:\.\d)?)\+?\s*-?\s*(?:years?|yrs)\b", re.IGNORECASE)
_NOT_CAREER_AFTER = re.compile(
    r"^\W*(?:ago|old|later|earlier|prior|before|after|history|contract|term|warranty|guarantee|lease|plan|program|degree"
    r"|of\s+(?:history|operation|service\s+to)|in\s+business)\b",
    re.IGNORECASE,
)
_NOT_CAREER_BEFORE = re.compile(
    r"\b(?:founded|established|company|firm|business|organi[sz]ation|brand|over\s+the\s+(?:last|past)|within|for\s+a|a|an)\s*$",
    re.IGNORECASE,
)
MAX_CAREER_YEARS = 50


def normalize_text(value: str) -> str:
    """Deterministic normalization for downstream indexing and dedupe.

    Spaces and tabs collapse, but line breaks stay (at most one blank line in a row), so the
    stored text keeps the resume's lines and line citations can be shown against it.
    """
    text = value.replace("\u00a0", " ").replace("\r\n", "\n").replace("\r", "\n")
    lines = [_HSPACE.sub(" ", line).strip() for line in text.split("\n")]
    return _MANY_BREAKS.sub("\n\n", "\n".join(lines)).strip()


def single_line(value: str) -> str:
    """Whitespace collapsed to single spaces (for short labels such as a file name)."""
    return _WS.sub(" ", value.replace("\u00a0", " ")).strip()


def extract_headline_from_filename(filename: str) -> str | None:
    base = filename.rsplit("/", 1)[-1]
    if not base:
        return None
    stem = base.rsplit(".", 1)[0]
    stem = stem.replace("_", " ").replace("-", " ")
    return single_line(stem) if stem else None


def extract_email(text: str) -> str | None:
    if not text:
        return None
    m = _EMAIL.search(text)
    return m.group(0).lower() if m else None


_YEAR_ONLY = re.compile(r"(?:19|20)\d{2}")


def extract_phone(text: str) -> str | None:
    """First run that looks like a phone number: 10 to 15 digits, or 7 to 9 with an explicit +
    country code. Year ranges such as "2015 - 2019" and short ids are not phone numbers."""
    if not text:
        return None
    for m in _PHONE.finditer(text):
        raw = m.group(0).strip()
        groups = re.findall(r"\d+", raw)
        if groups and all(_YEAR_ONLY.fullmatch(g) for g in groups):
            continue
        digits = re.sub(r"[^\d+]", "", raw)
        n = len(re.sub(r"\D", "", digits))
        if 10 <= n <= 15 or (7 <= n <= 9 and digits.startswith("+")):
            return digits
    return None


def extract_years_experience(text: str, *, today: date | None = None) -> float | None:
    """Years of experience the resume states ("8+ years of experience"), else the time covered by
    its job date ranges (overlaps counted once). Other "N years" phrases ("founded 75 years ago",
    "a 3-year contract") are ignored. None when neither is found."""
    if not text:
        return None
    stated = [
        float(m.group(1) or m.group(2))
        for m in _YEARS_OF_EXPERIENCE.finditer(text)
        if 0 < float(m.group(1) or m.group(2)) <= MAX_CAREER_YEARS
    ]
    if stated:
        return max(stated)
    # Plain resumes often say "Accountant, 7 years." without the word "experience"; reading only
    # the polished phrasing would favour AI-written resumes (fairness check, IATS-207/229).
    plain = []
    for m in _ANY_YEARS.finditer(text):
        before, after = text[max(0, m.start() - 40):m.start()], text[m.end():m.end() + 40]
        if _NOT_CAREER_AFTER.search(after) or _NOT_CAREER_BEFORE.search(before):
            continue
        n = float(m.group(1))
        if 0 < n <= MAX_CAREER_YEARS:
            plain.append(n)
    if plain:
        return max(plain)
    months = employment_months(text, today=today)
    if months <= 0:
        return None
    return round(min(months / 12, MAX_CAREER_YEARS) * 2) / 2


# Curated MVP skill dictionary. Real systems back this with a tenant-scoped
# taxonomy + ML normalization; this stays deterministic for tests.
DEFAULT_SKILL_VOCAB: tuple[str, ...] = (
    "python",
    "java",
    "go",
    "golang",
    "typescript",
    "javascript",
    "node.js",
    "react",
    "next.js",
    "spring boot",
    "spring",
    "kafka",
    "postgresql",
    "postgres",
    "mysql",
    "redis",
    "opensearch",
    "elasticsearch",
    "aws",
    "gcp",
    "azure",
    "docker",
    "kubernetes",
    "terraform",
    "graphql",
    "rest",
    "rabbitmq",
    "scala",
    "rust",
    "c++",
    "ruby",
    "rails",
    "django",
    "fastapi",
    "flask",
    "html",
    "css",
    "tailwind",
    "ml",
    "nlp",
    "llm",
    "pytorch",
    "tensorflow",
)


_SKILL_WORD = re.compile(r"[a-z0-9][a-z0-9.+#]*[a-z0-9]|[a-z0-9]")


def extract_skills(text: str, vocab: Iterable[str] = DEFAULT_SKILL_VOCAB) -> list[str]:
    """Case-insensitive 1- and 2-gram match against a vocabulary.

    Words are anchored on alphanumerics so trailing punctuation like commas
    or periods don't split valid tokens (`Go.` → `go`), but inner punctuation
    that's part of the token survives (`node.js`, `c++`, `c#`).
    """
    if not text:
        return []
    lowered = text.lower()
    words = _SKILL_WORD.findall(lowered)
    tokens: set[str] = set(words)
    for a, b in pairwise(words):
        tokens.add(f"{a} {b}")

    found: list[str] = []
    seen: set[str] = set()
    for skill in vocab:
        key = skill.lower()
        if key in tokens and skill not in seen:
            seen.add(skill)
            found.append(skill)
    return found


def guess_full_name(text: str) -> str | None:
    """Heuristic: first non-empty line ≤ 5 words and ≥ 2 words is the name."""
    if not text:
        return None
    for line in text.splitlines():
        candidate = line.strip()
        if not candidate:
            continue
        words = candidate.split()
        if 2 <= len(words) <= 5 and all(w[:1].isalpha() for w in words):
            return candidate
        # Stop after a few non-empty lines so we don't pick up section headers
        return None
    return None
