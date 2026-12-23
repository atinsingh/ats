"""Deterministic artifact text used by the stub AI gateway.

Moved from ai-artifact-worker. It keeps the output shape of each `AiArtifactKind` so the UI can
be built before any model keys exist. Only `gateway.StubGateway` calls it.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any


def render_artifact(
    kind: str, inputs: Mapping[str, Any], context: Mapping[str, Any]
) -> str:
    """Deterministic text renderer per AI artifact kind."""

    candidate_name = str(inputs.get("candidate_name", "Candidate")).strip() or "Candidate"
    job_title = str(inputs.get("job_title", "the role")).strip() or "the role"
    company = str(inputs.get("company", "the company")).strip() or "the company"
    skills = inputs.get("skills") or []
    if isinstance(skills, str):
        skills = [s.strip() for s in skills.split(",") if s.strip()]
    skills_text = ", ".join(skills[:6]) if skills else "the listed skills"

    if kind == "COVER_LETTER":
        return (
            f"Dear {company} hiring team,\n\n"
            f"I'm writing to apply for {job_title}. My background covers {skills_text}, "
            f"and I'd welcome the chance to bring that to your team.\n\n"
            f"Sincerely,\n{candidate_name}"
        )
    if kind == "RESUME_VARIANT":
        return (
            f"# {candidate_name}\n\n"
            f"## Summary\nTailored for {job_title} at {company}.\n\n"
            f"## Skills\n{skills_text}\n"
        )
    if kind == "CANDIDATE_SUMMARY":
        return (
            f"{candidate_name} — {len(skills)} relevant skills "
            f"({skills_text}). Profile aligned to {job_title} at {company}."
        )
    if kind == "MATCH_EXPLANATION":
        return (
            f"{candidate_name} matches {job_title} on {skills_text}. "
            f"Recommend short screening call to confirm fit."
        )
    if kind == "INTERVIEW_QA":
        questions = [
            f"Walk me through your experience with {s}." for s in (skills[:3] or ["your most recent role"])
        ]
        return "Suggested interview questions:\n- " + "\n- ".join(questions)
    if kind == "REJECTION_EMAIL":
        return (
            f"Hi {candidate_name},\n\nThank you for your interest in {job_title} "
            f"at {company}. We've decided to move forward with other candidates "
            f"whose experience more closely matched our current needs.\n\n"
            "We appreciate the time you invested.\n\nBest,\n"
            f"{company} Recruiting"
        )
    if kind == "SCREENING_QUESTIONS":
        return (
            "Suggested screening questions:\n"
            "1. What is your current notice period?\n"
            "2. What compensation range are you targeting?\n"
            f"3. Which of these are you strongest in: {skills_text}?\n"
            "4. Are you authorised to work in the role's primary location?"
        )
    if kind == "SHORTLIST_RECOMMENDATION":
        return (
            f"Recommend shortlisting {candidate_name} for {job_title}. "
            f"Skill overlap: {skills_text}. Suggested next step: phone screen."
        )
    if kind == "CANDIDATE_UPDATE":
        # IATS-238: never names the client or repeats the client's notes.
        stage = str(inputs.get("stage", "with_client"))
        news = {
            "interviewing": "you are in the interview stage, and we are keeping in touch "
            "with the hiring team about next steps",
            "offer": "we are at the offer stage and working through the details",
            # IATS-271: drafted when a client passes; never their reason.
            "not_progressing": "the hiring team is not going ahead this time. Thank you for your "
            "time on it; we are already looking for the next role that fits you",
        }.get(stage, "your profile is with the hiring team and under review")
        # Never greet a real person with a placeholder: fall back to neutral wording when the
        # request carried no name or title.
        greeting = f"Hi {inputs['candidate_name']}," if inputs.get("candidate_name") else "Hi,"
        role = (
            f"your application for {inputs['job_title']}"
            if inputs.get("job_title")
            else "your application"
        )
        if stage == "not_progressing":
            return (
                f"{greeting}\n\n"
                f"An update on {role}: {news}. "
                "If anything has changed on your side, such as your availability, just reply."
                "\n\nThanks"
            )
        return (
            f"{greeting}\n\n"
            f"A quick weekly update on {role}: {news}. "
            "We will tell you as soon as we hear more. If anything has changed on your side, "
            "such as other offers or your availability, just reply.\n\nThanks"
        )
    if kind == "CALL_NOTE":
        return _call_note(str(inputs.get("notes", "")))
    if kind == "CLIENT_REPLY_DECISION":
        from insyght_ai_worker.reply_decision import render_stub

        return render_stub(inputs)
    return f"Auto-generated artifact for {kind}."


_CALL_SECTIONS = (
    ("Availability", ("available", "availability", "notice", "start", "free from")),
    ("Pay and rate", ("$", "rate", "salary", "per hour", "/h", "/hr", "pay")),
    ("Location and work style", ("remote", "hybrid", "on site", "onsite", "relocat", "commute")),
    ("Other interviews or offers", ("interviewing", "offer", "other role", "other process")),
    ("Next steps", ("follow up", "follow-up", "send", "next", "will ", "call back", "todo", "to do")),
)


def _call_note(notes: str) -> str:
    """IATS-245: sort the recruiter's own sentences under headings. Nothing is added or inferred;
    sentences that fit no heading stay under Other, so nothing the recruiter wrote is lost."""
    import re

    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", notes) if s.strip()]
    if not sentences:
        return "No call notes were given."
    grouped: dict[str, list[str]] = {}
    for sentence in sentences:
        low = sentence.lower()
        heading = next(
            (h for h, words in _CALL_SECTIONS if any(w in low for w in words)), "Other"
        )
        grouped.setdefault(heading, []).append(sentence)
    order = [h for h, _ in _CALL_SECTIONS] + ["Other"]
    parts = ["Call notes (check before saving)"]
    for heading in order:
        if heading in grouped:
            parts.append(f"\n{heading}:\n" + "\n".join(f"- {s}" for s in grouped[heading]))
    return "\n".join(parts)
