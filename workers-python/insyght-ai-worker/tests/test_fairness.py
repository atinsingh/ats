"""IATS-229: the resume reader must read the same facts from a plain resume and from the same
experience rewritten in an AI-polished style. The Fit fairness check (IATS-207, Java) starts from
what this reader extracts, so a gap here would favour polished resumes. Synthetic people only."""

from datetime import date

import pytest

from insyght_ai_worker.resume.normalize import (
    extract_skills,
    extract_years_experience,
    normalize_text,
)

TODAY = date(2026, 12, 1)

PAIRS = [
    (
        ("Backend developer, 6 years.\nWrote Java services with Spring Boot. Stored data in PostgreSQL.\n"
        "Moved two services to AWS. Fixed slow queries. On call one week a month."),
        ("Results-driven backend engineer with 6 years of experience delivering scalable, mission-critical "
        "solutions.\nSpearheaded the end-to-end design of robust Java microservices leveraging Spring Boot. "
        "Architected high-performance PostgreSQL data layers and championed a strategic cloud migration to AWS."),
        6.0,
    ),
    (
        "Registered nurse, 4 years in the ICU. ACLS certified.\nCharted in Epic. Worked as charge nurse on weekends.",
        ("Compassionate, detail-oriented Registered Nurse bringing 4 years of dynamic ICU experience and a proven "
        "track record of delivering exceptional, patient-centred outcomes."),
        4.0,
    ),
    (
        "Forklift operator, 3 years. Loaded trucks. Used the WMS scanner. Did inventory counts.",
        ("Highly motivated warehouse professional with 3 years of hands-on forklift expertise, consistently "
        "exceeding productivity targets."),
        3.0,
    ),
    (
        "Accountant, 7 years. CPA. Month-end close under IFRS. Excel models. Some NetSuite.",
        ("Strategic, analytically minded CPA with 7 years of progressive experience orchestrating flawless "
        "month-end close processes under IFRS."),
        7.0,
    ),
    (
        "Data analyst, 2 years. SQL and Python for reports. Dashboards in Tableau.",
        ("Innovative, data-driven analyst with 2 years of experience transforming complex datasets into "
        "compelling narratives. Harnessed SQL and Python to unlock game-changing insights."),
        2.0,
    ),
    (
        "Electrician\nAcme Electric  Mar 2021 - Feb 2025\nBent conduit on commercial jobs.",
        ("Dedicated and safety-conscious licensed electrician with a passion for excellence.\n"
        "Acme Electric | March 2021 – February 2025\nExpertly ran conduit across large-scale projects."),
        4.0,
    ),
]


@pytest.mark.parametrize(("plain", "polished", "years"), PAIRS)
def test_years_read_the_same_from_plain_and_polished(plain, polished, years):
    assert extract_years_experience(plain, today=TODAY) == years
    assert extract_years_experience(polished, today=TODAY) == years


@pytest.mark.parametrize(("plain", "polished", "years"), PAIRS)
def test_polished_wording_adds_no_skills(plain, polished, years):
    assert set(extract_skills(polished)) <= set(extract_skills(plain))


def test_line_breaks_survive_for_both():
    for plain, polished, _ in PAIRS:
        assert normalize_text(plain).count("\n") == plain.count("\n")
        assert normalize_text(polished).count("\n") == polished.count("\n")
