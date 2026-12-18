# Fit and Trust score audit (IATS-257)

Scope: the existing Fit (0–100 with confidence) and Trust labels shown on the applicants board and
list, from `POST /api/v1/fit/candidates`. Checked against the synthetic review dataset on
2026-12-17.

## Findings

1. **Unreadable resume scored as a weak candidate.** Tom Okafor's upload failed to parse. The list
   showed "Fit 0 · Low confidence · missing java, kafka…" and "Trust: no flags". Both statements are
   about the file, not the person, and "no flags" implies a check that never ran.
   *Fixed here:* the list now shows "Resume not read" and "Trust: not checked" and sorts these
   people with the unscored ones. The scorer still returns 0; a server-side fix should return
   "not measured".
2. **Keyword match counts learning as experience.** Priya Raman's only Kafka mention is a course
   demo. Fit counts Kafka as matched. The review workspace's finder reports "Production experience
   unclear" with the sentence and a question. *Not changed in Fit.*
3. **Single number hides why.** A score from 0 to 100 invites ranking by it. The list offers
   "Sort by Fit". *Not changed:* sorting is the reviewer's choice and the page says Fit is a
   suggestion, but the number is opaque.
4. **Years.** Fit's years check and the finder can disagree because Fit does not read dated roles.

## Recommendations (not built)

- Return "not measured" from the scorer for unparsed resumes, with the reason.
- Replace the number on the board with requirement progress from the review workspace
  ("3 of 6 decided, 1 question"), or show Fit only with its matched and missing terms beside it.
- Run the existing ranking-proof report on past placements before showing Fit by default.
- Keep the AI-written-resume favouritism check in the regular bias review.
