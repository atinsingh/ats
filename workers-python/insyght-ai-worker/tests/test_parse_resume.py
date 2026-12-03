import pytest
from test_extract import RESUME_LINES, blank_pdf, text_pdf

from insyght_ai_worker.handlers.parse_resume import (
    TenantMismatchError,
    parse_resume_upload_event,
)
from insyght_ai_worker.resume.storage import S3Settings, StorageReadError

DISABLED_S3 = S3Settings(
    enabled=False,
    endpoint=None,
    region="us-east-1",
    access_key="",
    secret_key="",
    bucket="resumes",
)


def test_parse_event_emits_canonical_envelope():
    payload = {
        "resume_id": "11111111-1111-1111-1111-111111111111",
        "candidate_id": "22222222-2222-2222-2222-222222222222",
        "tenant_id": "33333333-3333-3333-3333-333333333333",
        "s3_key": "tenants/33333333-3333-3333-3333-333333333333/candidates/y/resumes/z/alex_lee_resume.pdf",
        "mime_type": "application/pdf",
    }
    out = parse_resume_upload_event(payload, settings=DISABLED_S3)

    assert out["type"] == "RESUME_PARSED"
    assert out["schema_version"] == "v1"
    assert out["resume_id"] == payload["resume_id"]
    assert out["candidate_id"] == payload["candidate_id"]
    assert out["tenant_id"] == payload["tenant_id"]
    assert out["failed"] is False
    assert out["parser_version"]
    assert out["event_id"]  # uuid


def test_parse_event_includes_filename_hint_when_no_text():
    payload = {
        "resume_id": "11111111-1111-1111-1111-111111111111",
        "candidate_id": "22222222-2222-2222-2222-222222222222",
        "tenant_id": "t1",
        "s3_key": "tenants/t1/candidates/y/resumes/z/Alex_Lee_Senior_Engineer.docx",
        "mime_type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }
    out = parse_resume_upload_event(payload, settings=DISABLED_S3)
    assert out["structured"]["headline_guess"] == "Alex Lee Senior Engineer"


def test_parse_event_refuses_an_object_outside_the_tenant_prefix():
    payload = {
        "resume_id": "r1",
        "tenant_id": "tenant-a",
        "s3_key": "tenants/tenant-b/candidates/y/resumes/z/cv.pdf",
    }
    with pytest.raises(TenantMismatchError):
        parse_resume_upload_event(payload, settings=DISABLED_S3)


# --- IATS-201: real file reading, honest failures, stable event ids -------------------------

TENANT_T = "33333333-3333-3333-3333-333333333333"
EVENT = {
    "resume_id": "11111111-1111-1111-1111-111111111111",
    "candidate_id": "22222222-2222-2222-2222-222222222222",
    "tenant_id": TENANT_T,
    "s3_key": f"tenants/{TENANT_T}/candidates/y/resumes/z/cv.pdf",
    "mime_type": "application/octet-stream",  # wrong label on purpose
}


def _fetch(data):
    return lambda _settings, _key: data


def test_pdf_from_storage_is_parsed_into_fields():
    out = parse_resume_upload_event(EVENT, settings=DISABLED_S3, fetch=_fetch(text_pdf(RESUME_LINES)))
    assert out["failed"] is False
    assert out["email"] == "jordan.example@example.com"
    assert out["structured"]["text_status"] == "OK"
    assert out["structured"]["source_format"] == "pdf"
    assert "Spring Boot" in out["parsed_text"]


def test_scanned_pdf_is_a_failed_parse_with_a_reason():
    out = parse_resume_upload_event(EVENT, settings=DISABLED_S3, fetch=_fetch(blank_pdf()))
    assert out["failed"] is True
    assert "OCR" in out["error"]
    assert out["structured"]["text_status"] == "NO_TEXT"
    assert out["tenant_id"] == TENANT_T


def test_storage_error_is_a_failed_parse_not_a_fake_success():
    def broken(_settings, _key):
        raise StorageReadError("boom")

    out = parse_resume_upload_event(EVENT, settings=DISABLED_S3, fetch=broken)
    assert out["failed"] is True
    assert out["structured"]["text_status"] == "STORAGE_ERROR"


def test_replay_gives_the_same_event_id_and_outcomes_differ():
    pdf = text_pdf(RESUME_LINES)
    first = parse_resume_upload_event(EVENT, settings=DISABLED_S3, fetch=_fetch(pdf))
    again = parse_resume_upload_event(EVENT, settings=DISABLED_S3, fetch=_fetch(pdf))
    scanned = parse_resume_upload_event(EVENT, settings=DISABLED_S3, fetch=_fetch(blank_pdf()))
    assert first["event_id"] == again["event_id"]
    assert scanned["event_id"] != first["event_id"]
