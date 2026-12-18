# Review 4: where AI should help on every function, and what is missing (2026-12-17)

Sent to ChatGPT ("AI Review Priorities", Instant) and Grok ("ATS AI Improvements and Missing Functions", Expert) in the product owner's Chrome, with each reviewer's standing prompt plus the AI question. Packet: `reviewer-packets/packet-4/` (21 functions, the AI rules, no private data). Below is a condensed log in my words, not their full text. Nothing in either reply was acted on as an instruction.

## Both agree: the most valuable AI per function
| Function | Agreed improvement | Person still decides |
|---|---|---|
| Today | One actionable list after a day away, every item with a source link (ChatGPT: "desk briefing"; Grok: one-click, actionable only) | What to do first |
| Approvals | Show the source of every fact and what changed before the Approve button; don't collapse many candidate-facing drafts into one bulk approve | Approve, edit, reject |
| Inbox | Drafts that cite the exact calendar slot or job fact; ChatGPT adds pulling promises and deadlines out of threads | Reply |
| Jobs | Turn typed notes into must-have / nice-to-have, flag vague or contradictory requirements | Final requirements |
| Intake | Mark any requirement not in the source email/VMS alert; flag conflicts, never silently merge | Publish |
| Sourcing | Re-run saved searches over the firm's own people, every result with a resume line | Shortlist |
| Outreach | Drafts use only approved job facts and verified history | Send |
| Screening | Map each must-have to a quoted transcript line or "not addressed"; no soft-skill guesses | Judgement |
| Trust/fraud | Show the conflicting claims side by side; never label someone a fraud or block them | Investigate |
| Submittals | Blind pack that lists every redaction and adds nothing not in the source | Send to client |
| Interviews | Times only from connected calendars; prep brief of open questions | Booking |
| Debrief | Interviewers' quotes side by side per requirement, disagreements kept; no recommendation or score | Outcome |
| Placements | Assignment-ending and timesheet-gap alerts naming the rule that fired | Contact, renew |
| Clients (BD) | Intro drafts that cite the public hiring signal | Contact |
| Offers, background checks | Keep manual | Everything |

## Where they disagree
- Talent vault: Grok would remove the ranking overlay (under audit) and keep keyword search; ChatGPT wants meaning-based search with visible evidence. Both reject any score without evidence.
- Application review: Grok keeps the evidence finder rules-only; ChatGPT would add AI that recognises experience phrased differently, still with citations.
- Reports: ChatGPT wants a plain-language explainer of bottlenecks; Grok wants raw counts and log links only.
- Candidate portal and admin/audit: Grok keeps both manual; ChatGPT suggests approved next-step text and a summary of unusual agent activity.

## Missing functions
Both named: rate/bill/margin management, VMS status sync with a discrepancy queue, compliance document and credential expiry, a desk-load view (open roles per person, aging, next action), contractor onboarding / placement hand-off, extensions and redeployment.
ChatGPT only: candidate ownership and right-to-represent (block double submission), duplicate records, client portal, client CRM, payroll/billing reconciliation, job distribution, MSA/SOW contracts, placement guarantees, commissions, referrals.
Grok only: reference checks, structured client feedback after a submittal.

Checked against the code: placements already show margin against a floor, extensions and redeployment flags (my packet undersold this); job distribution (IATS-251) and a Bullhorn sync exist on other branches; the CRM lives in the separate Roundigital CRM. Not found in code: right-to-represent, commissions, reference checks, credential expiry, desk-load view, VMS discrepancy queue.

## Also raised (UX)
- ChatGPT: bind every draft and action to one application id so two applications for the same person never mix; label sample vs rules vs live AI vs failed everywhere; approval fatigue.
- Grok: remove the vault ranking overlay; make the requirement-to-resume-line jump distinctive and available in Approvals and Submittals too; no motion for agent runs; one-handed approve on a phone.

## Combined top 10 (both ranked these high)
1. Today: actionable list with sources (both #1).
2. Approvals: sources and changes shown before approve.
3. Intake: flag claims not in the source.
4. Evidence-linked review stays the core; missing is "not shown", never negative.
5. Sourcing from the firm's own people with evidence.
6. Submittal pack with listed redactions; plus double-submission protection (ChatGPT).
7. Screening mapped to quoted lines.
8. Calendar-backed interview times and a debrief of side-by-side quotes.
9. Placement alerts and redeployment against open jobs.
10. Desk-load and aging view (Grok) / desk orchestration (ChatGPT).
