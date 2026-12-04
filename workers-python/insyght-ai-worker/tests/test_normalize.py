from datetime import date

from insyght_ai_worker.resume.normalize import (
    extract_email,
    extract_phone,
    extract_skills,
    extract_years_experience,
    guess_full_name,
    normalize_text,
)


def test_normalize_collapses_whitespace_and_nbsp():
    assert normalize_text("  hello\u00a0  world  ") == "hello world"


def test_extract_email_returns_lowercase():
    assert extract_email("contact: ALEX.LEE@example.com — Senior Eng") == "alex.lee@example.com"


def test_extract_phone_picks_first_plausible():
    assert extract_phone("Phone: +1 (415) 555-0102") == "+14155550102"


def test_extract_phone_rejects_too_short():
    assert extract_phone("Order #4321") is None


def test_extract_skills_matches_vocab_only():
    text = "Built services in Python, Java and Go. Used Kafka and PostgreSQL."
    assert set(extract_skills(text)) == {"python", "java", "go", "kafka", "postgresql"}


def test_extract_years_reads_stated_experience():
    assert extract_years_experience("Engineer with 8+ years of backend experience.") == 8.0
    assert extract_years_experience("Experience of over 12 years in payments") == 12.0


def test_extract_years_ignores_other_year_phrases():
    # IATS-229: the largest "N years" was taken, so a company's age became the person's career.
    text = "Joined a firm founded 75 years ago on a 3 years contract.\nAcme Corp  Jan 2020 - Dec 2021"
    assert extract_years_experience(text, today=date(2026, 12, 1)) == 2.0


def test_extract_years_falls_back_to_job_dates_once_per_month():
    text = (
        "Acme  Jan 2018 - Dec 2020\n"
        "Side contract  Jun 2019 - Jun 2020\n"  # overlaps, counted once
        "Globex  Jan 2021 - Present\n"
        "University of Toronto  2012 - 2016"  # school, not work
    )
    assert extract_years_experience(text, today=date(2026, 12, 1)) == 9.0


def test_extract_years_none_when_nothing_found():
    assert extract_years_experience("Python developer", today=date(2026, 12, 1)) is None


def test_extract_phone_skips_year_ranges_and_ids():
    assert extract_phone("Acme 2015 - 2019 2020") is None
    assert extract_phone("Employee id 12345678") is None
    assert extract_phone("2015 - 2019, call 416-555-0199") == "4165550199"


def test_normalize_keeps_line_breaks():
    # IATS-229: line citations need the resume's lines.
    assert normalize_text("Alex  Lee\r\n\n\n\nSenior\tEngineer \n") == "Alex Lee\n\nSenior Engineer"


def test_guess_full_name_takes_first_name_line():
    text = "Alex Lee\nSenior Engineer\nSan Francisco"
    assert guess_full_name(text) == "Alex Lee"


def test_guess_full_name_returns_none_when_unparseable():
    assert guess_full_name("RESUME — 2026 v1") is None
