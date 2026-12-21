"""parse_resume: `jobocate.resume.raw` → `jobocate.resume.parsed` (was resume-parser-worker).

Regex and heuristics only; no model call yet. When a model-based parser arrives it goes through
`AiGateway` like the other handlers.

A file that can't be read (scanned PDF, old .doc, damaged file, storage error) is sent as a failed
parse with a plain-English reason, so candidate-service marks the resume FAILED instead of PARSED.
Event ids are derived from the resume, parser version and outcome, so a replayed message carries
the same id and candidate-service's processed-event check drops it.
"""

from __future__ import annotations

import json
import logging
import uuid
from collections.abc import Callable
from typing import Any

from insyght_ai_worker.config import Settings
from insyght_ai_worker.resume.extract import extract_text
from insyght_ai_worker.resume.normalize import (
    extract_email,
    extract_headline_from_filename,
    extract_phone,
    extract_skills,
    extract_years_experience,
    guess_full_name,
    normalize_text,
)
from insyght_ai_worker.resume.storage import (
    S3Settings,
    StorageReadError,
    fetch_object_bytes,
)
from insyght_ai_worker.resume.trust import trust_signals, work_history
from insyght_ai_worker.runtime import Handler, Outgoing

PARSER_VERSION = "0.4.0"
_EVENT_NS = uuid.UUID("6f1d3c52-6a4e-4f0e-9d0b-2b8f6c1e7a10")
STORAGE_ERROR = "Couldn't download the file from storage."

Fetch = Callable[[S3Settings, str], bytes | None]

log = logging.getLogger("insyght-ai-worker.parse_resume")


class TenantMismatchError(ValueError):
    """The resume object key is outside the event tenant's storage prefix."""


def stable_event_id(resume_id: Any, outcome: str) -> str:
    return str(uuid.uuid5(_EVENT_NS, f"{resume_id}:{PARSER_VERSION}:{outcome}"))


def parse_resume_upload_event(
    payload: dict[str, Any],
    *,
    settings: S3Settings | None = None,
    fetch: Fetch = fetch_object_bytes,
) -> dict[str, Any]:
    """Extract structured fields from a `resume.uploaded` event.

    Pure apart from the storage fetch. Tests pass S3Settings(enabled=False) or a fake `fetch`.
    """
    s3_key = str(payload.get("s3_key", ""))
    tenant_id = payload.get("tenant_id")
    settings = settings or S3Settings.from_env()

    # candidate-service stores resumes under tenants/{tenant_id}/... Never read another tenant's object.
    if s3_key and not s3_key.startswith(f"tenants/{tenant_id}/"):
        raise TenantMismatchError(f"s3_key is outside tenants/{tenant_id}/")

    try:
        data = fetch(settings, s3_key) if s3_key else None
    except StorageReadError:
        return _failed(payload, STORAGE_ERROR, "STORAGE_ERROR")

    structured: dict[str, Any] = {"headline_guess": extract_headline_from_filename(s3_key)}
    if data is None:
        # Storage off (local dev): filename hints only, so the pipeline still flows.
        raw_text = extract_headline_from_filename(s3_key) or ""
        structured["text_status"] = "SKIPPED"
    else:
        extraction = extract_text(data)
        if not extraction.ok:
            return _failed(payload, extraction.reason or "The file can't be read.", extraction.status.value,
                           source_format=extraction.source_format)
        raw_text = extraction.text
        structured.update(
            text_status="OK",
            source_format=extraction.source_format,
            pages=extraction.pages,
            # Evidence for a person to weigh, with line citations. Never a decision.
            trust_signals=trust_signals(raw_text, hidden_text=extraction.hidden_text),
            # Dated jobs, so a person's resumes can be compared over time (IATS-230).
            work_history=work_history(raw_text),
        )

    normalized = normalize_text(raw_text)

    return {
        "type": "RESUME_PARSED",
        "schema_version": "v1",
        "event_id": stable_event_id(payload.get("resume_id"), "OK"),
        "resume_id": payload.get("resume_id"),
        "candidate_id": payload.get("candidate_id"),
        "tenant_id": tenant_id,
        "s3_key": s3_key,
        "full_name": guess_full_name(raw_text),
        "email": extract_email(raw_text),
        "phone": extract_phone(raw_text),
        "skills": extract_skills(raw_text),
        "total_experience_years": extract_years_experience(raw_text),
        "parsed_text": normalized[:50_000] if normalized else None,
        "structured": structured,
        "parser_version": PARSER_VERSION,
        "failed": False,
    }


def _failed(payload: dict[str, Any], error: str, outcome: str, **structured: Any) -> dict[str, Any]:
    return {
        "type": "RESUME_PARSED",
        "schema_version": "v1",
        "event_id": stable_event_id(payload.get("resume_id"), outcome),
        "resume_id": payload.get("resume_id"),
        "candidate_id": payload.get("candidate_id"),
        "tenant_id": payload.get("tenant_id"),
        "failed": True,
        "error": error,
        "structured": {"text_status": outcome, **structured},
        "parser_version": PARSER_VERSION,
    }


def failure_payload(raw_value: str) -> dict[str, Any] | None:
    """Minimal failure event so candidate-service can record that parsing failed."""
    try:
        payload = json.loads(raw_value)
    except (json.JSONDecodeError, TypeError):
        return None
    if not isinstance(payload, dict) or not payload.get("resume_id"):
        return None
    return _failed(payload, "parser exception", "ERROR")


def build(settings: Settings, s3: S3Settings | None = None, *, bulk: bool = False) -> Handler:
    """`bulk` reads archive imports from their own topic, so a person applying today never waits behind one."""
    s3 = s3 or S3Settings.from_env()
    out_topic = settings.resume_bulk_out_topic if bulk else settings.resume_out_topic

    def handle(raw: str) -> list[Outgoing]:
        payload = json.loads(raw)
        if not payload.get("tenant_id"):
            log.warning("parse_skipped_no_tenant resume_id=%s", payload.get("resume_id"))
            return []
        parsed = parse_resume_upload_event(payload, settings=s3)
        return [Outgoing(out_topic, parsed, key=parsed.get("candidate_id") or parsed.get("resume_id"))]

    def on_error(raw: str) -> list[Outgoing]:
        failed = failure_payload(raw)
        return [Outgoing(out_topic, failed)] if failed else []

    return Handler(
        name="parse_resume_bulk" if bulk else "parse_resume",
        in_topic=settings.resume_bulk_in_topic if bulk else settings.resume_in_topic,
        group=f"{settings.resume_group}-bulk" if bulk else settings.resume_group,
        handle=handle,
        on_error=on_error,
        manual_commit=True,
    )
