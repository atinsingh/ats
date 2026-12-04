# Fairness checks

Ranking must reward experience, not writing style. These checks run in every candidate-service test
build (`./gradlew :services-java:candidate-service:test`), so a scoring change that breaks them fails
the build.

## AI-polished resumes (IATS-207)

`FitFairnessTest` holds synthetic pairs, with no real people. Each pair has the same skills and years
written two ways: once plainly, and once in an AI-polished style with buzzwords ("spearheaded",
"leveraged"), longer sentences and a summary. The pairs cover a backend developer, a nurse, a forklift
operator, an accountant, a data analyst and an electrician.

The test checks three things for every pair:

- The Fit Score is the same.
- The confidence is the same.
- The missing required skills are the same.

A guard test makes sure each plain version scores above 50, so the check can't pass just because
nothing matched.

**What it found on day one.** Confidence was first based on text length, and short plain resumes came
out LOW while polished ones came out HIGH. Confidence now depends only on what information exists:

- LOW means no readable text;
- MEDIUM means the years of experience weren't found;
- HIGH means readable text with the years found.

## Keyword stuffing

A resume can still list skills it doesn't show. The parser's trust signals flag heavy repetition and
very long skill lines (`KEYWORD_STUFFING`, `workers-python/insyght-ai-worker/tests/test_trust.py`).
That is shown to the recruiter as a reason to look closer; it doesn't lower the score.

## Adding a pair

When the scoring changes, add a pair for any role or style it might treat differently. Use made-up
text only. Keep the same facts in both versions, so that only the wording differs.

## Not covered yet

- Bias across protected groups needs voluntary self-ID data and is a Phase 3 bias-audit export.
- Embedding or model-based scoring (Phase 2) needs its own pairs before it ships.
