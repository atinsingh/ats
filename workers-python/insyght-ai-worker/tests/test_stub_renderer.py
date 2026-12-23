from insyght_ai_worker.gateway import StubGateway
from insyght_ai_worker.stub_renderer import render_artifact


def test_cover_letter_includes_company_and_skills():
    text = render_artifact(
        "COVER_LETTER",
        {
            "candidate_name": "Ada Lovelace",
            "job_title": "Staff Engineer",
            "company": "Acme",
            "skills": ["Java", "Postgres", "Kafka"],
        },
        {},
    )
    assert "Acme hiring team" in text
    assert "Staff Engineer" in text
    assert "Java" in text
    assert text.endswith("Ada Lovelace")


def test_match_explanation_describes_overlap():
    text = render_artifact(
        "MATCH_EXPLANATION",
        {
            "candidate_name": "Grace Hopper",
            "job_title": "Compiler PM",
            "company": "Mil Spec",
            "skills": ["compilers", "type systems"],
        },
        {},
    )
    assert "Grace Hopper" in text
    assert "compilers" in text


def test_unknown_kind_falls_back_to_generic():
    assert render_artifact("WAT", {}, {}) == "Auto-generated artifact for WAT."


def test_stub_gateway_returns_payload_with_versions():
    provider = StubGateway()
    artifact = provider.generate_artifact(
        tenant_id="33333333-3333-3333-3333-333333333333",
        kind="CANDIDATE_SUMMARY",
        inputs={"candidate_name": "Linus", "skills": ["c", "kernel"]},
        context={},
    )
    payload = artifact.to_payload(idempotency_key="evt-1")
    assert payload["modelVersion"] == provider.model_id
    assert payload["promptVersion"] == provider.prompt_version
    assert payload["idempotencyKey"] == "evt-1"
    assert "Linus" in payload["outputText"]


def test_candidate_update_never_names_the_client():
    from insyght_ai_worker.stub_renderer import render_artifact

    text = render_artifact(
        "CANDIDATE_UPDATE",
        {"stage": "interviewing", "client_note": "Client thinks salary too high", "company": "Acme"},
        {},
    )
    assert "interview stage" in text
    assert "Acme" not in text
    assert "salary" not in text


def test_candidate_update_after_a_client_pass_gives_no_reason_and_names_no_client() -> None:
    # IATS-271: drafted when a client passes on their shortlist link; a person reviews it first.
    text = render_artifact(
        "CANDIDATE_UPDATE",
        {"stage": "not_progressing", "client_note": "Too junior", "company": "Acme", "candidate_name": "Sam"},
        {},
    )
    assert text.startswith("Hi Sam,")
    assert "not going ahead" in text
    assert "Acme" not in text
    assert "junior" not in text


def test_call_note_sorts_the_recruiters_own_sentences() -> None:
    text = render_artifact(
        "CALL_NOTE",
        {
            "notes": "Spoke with Lena about the BI role. Available from 5 Jan, two weeks notice.\n"
            "Wants $72/h. Prefers hybrid, no relocation. Interviewing at one other firm.\n"
            "I will send her resume to Woodgrove tomorrow."
        },
        {},
    )
    assert text.startswith("Call notes (check before saving)")
    assert "Availability:\n- Available from 5 Jan, two weeks notice." in text
    assert "Pay and rate:\n- Wants $72/h." in text
    assert "Location and work style:\n- Prefers hybrid, no relocation." in text
    assert "Other interviews or offers:\n- Interviewing at one other firm." in text
    assert "Next steps:\n- I will send her resume to Woodgrove tomorrow." in text
    assert "Other:\n- Spoke with Lena about the BI role." in text


def test_call_note_without_notes() -> None:
    assert render_artifact("CALL_NOTE", {}, {}) == "No call notes were given."
