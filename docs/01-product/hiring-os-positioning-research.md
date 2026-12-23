# Recruiter pain and hiring-OS positioning — December 2026

> **Document type:** Research input to the [product outline](./prd.md). Follows
> [market and competitive research](./market-and-competitive-research.md) (November 2026, IATS-132).
> **Research date:** 2026-12-22. **Jira:** IATS-270.
> **Method.** Three independent runs on one brief, each with live web search: Grok 4.7, Codex
> (gpt-6.3-astra) and Claude Opus. Their full reports, with every source link, are in
> [`research/2026-12/`](./research/2026-12/). This page records where they agree, where they
> disagree, and what we should do. Claims trace to links in those reports.
> **How to read the evidence.** Most first-hand voices are Reddit threads (r/recruiting,
> r/RecruitmentAgencies, r/Recruitment) plus G2 and Capterra review text. Survey figures from
> vendors (Aptitude Research, Atlas, Bullhorn, Pin, Truffle, Checkr) carry commercial bias.
> X/Twitter and LinkedIn posts were mostly unreachable. **[unverified]** marks claims that no run
> could confirm. The positioning options are judgements, not findings.

> **Superseded in part (2026-12-23).** A three-member council (Claude, Grok, Codex) stress-tested §8 over seven rounds and agreed on a revised bet. **[`hiring-os-agreed-plan.md`](./hiring-os-agreed-plan.md)** replaces the §8 recommendation and §9 gates. The full record is in [`research/2026-12/council/`](./research/2026-12/council/).

## 1. Bottom line

1. **Recruiters already run a hiring OS: a shadow stack.** The ATS is the system of record. The
   system of *work* is WhatsApp, Excel, the LinkedIn inbox, a second CRM, ChatGPT or Claude, and a
   separate billing tool. All three runs found this independently.
2. **For agencies and independent recruiters, the gap between record and work is commercial:**
   client updates, client-ready submittals, client decisions, introduction credit, fees, guarantees
   and splits. In-house pain (reporting, queues, scheduling) is real, but Greenhouse, Ashby, Lever
   and Workable are funded to fix it.
3. **Do not lead with "hiring OS".** Recruiterflow, Loxo, Gem, Paraform, Workfully, TALNT, Kolvera,
   Moore IQ and others already use the phrase. Use it for the architecture; lead the message with an
   economic outcome.
4. **Do not lead with AI screening.** Recruiters say screening is not the hard part. The hard part
   is junk and fake applicants. They are also wiring their own Claude or ChatGPT to the ATS over
   MCP, so AI value is moving *out* of the ATS. Our edge is being the trustworthy record those agents
   act on, with approvals and audit.
5. **Recommendation:** start with independent and boutique permanent-placement agencies (1–30
   recruiters). Our job for them: **from submittal to getting paid**. That means client decisions
   with deadlines, client-ready submittals and updates, and a record of every introduction, fee,
   guarantee and split. A free tier until the first placement removes the main objection solo
   recruiters raise, which is price.

## 2. Problems recruiters raise again and again, ranked

Ranks combine how often a problem came up with how much it costs. All three runs put the same
problems near the top, in slightly different orders.

| # | Problem | Who feels it most | Where the runs agree |
|---|---|---|---|
| 1 | **Fragmented tools, duplicate entry, stale records.** Only 18% say their tech supports their workflow without gaps (Aptitude Research, vendor-funded). | Everyone | All three: #1 or the frame for everything else |
| 2 | **Chasing clients and hiring managers for decisions.** 35.6% of agency respondents name client feedback and delays as their top placement bottleneck (Atlas 2026, vendor-funded). | Agencies, in-house | All three |
| 3 | **Junk, AI-written and fake applicants.** Resumes that echo the job ad back; the face on camera doesn't match the profile. | In-house, tech staffing | Opus ranks it #1; Codex and Grok treat it as a new inbound-volume cost |
| 4 | **Reporting rebuilt in Excel.** "The ATS report never shows the one number the desk runs on." | TA leads, agency owners | All three; Grok ranks it #1 for in-house |
| 5 | **Rediscovering people already in the database.** 57% leave the ATS to source (Aptitude). | Agencies, sourcers | Codex, Grok |
| 6 | **Scheduling and three-party coordination** | Everyone | All three; plain automation (Calendly-style links) wins here, not AI |
| 7 | **Business development disconnected from delivery.** Combined ATS-CRMs "store everyone as a candidate". | Agencies, independents | All three |
| 8 | **Fees, introduction credit, guarantees and splits.** Disputed "already applied" claims, split partners going around each other, fees held until the guarantee ends. | Agencies, independents | All three. Severity is high, but there is no data on how often it happens **[unverified]** |
| 9 | **Cost and complexity for small desks.** "Paying $150+/mo for Loxo when you have 0 candidates is procrastination by software." | Independents | All three |

## 3. The workarounds are the opportunity map

| Workaround | Why recruiters use it | What it tells us |
|---|---|---|
| WhatsApp and phone | "Candidates actually answer there." | Pull conversations into the timeline without moving them off the channel |
| Excel and Google Sheets | The ATS can't show the number each desk actually runs on | Let desks define their own metrics; keep a live export. Don't try to kill the spreadsheet. |
| LinkedIn inbox, Trello, OneNote | Tracking people before they're in a pipeline | Add a "talking to" stage before submittal |
| A separate billing tool | "The one thing I keep outside" the ATS | Track placements, fees, guarantees and invoices in the product |
| Custom GPTs and Allsorter for CVs | Client-branded, anonymised submittals | Generate submittal packs from the candidate record |
| Claude or ChatGPT connected over MCP | Morning lists of stalled candidates, turning intake calls into scorecards | Offer a tenant-scoped MCP server and an approval inbox |

## 4. AI in 2026: where it helps and where it's noise

- **Helps:** work a recruiter can check and correct: notes, write-ups, intake-to-scorecard,
  outreach drafts. Recruiters still edit.
- **Noise:** AI-written applications flood inbound; fake and deepfake candidates create a trust
  problem; recruiters are openly hostile to "AI screening" as a pitch.
- **Implication:** re-aim our evidence-cited assessment at telling **evidence from echo**, and add
  **identity continuity**: the same verified person at the screen, the client interview and day
  one. Keep the human decision rule (AGENTS.md): AI never rejects, advances or contacts on its own.

## 5. Who already claims to be an OS, and what they actually sell

| Group | Examples | Actual wedge | Gap for us |
|---|---|---|---|
| Employer ATSs | Greenhouse, Ashby, Lever, Workable, Gem | One employer's pipeline; 2026 bets are agents and MCP for the hiring team | No client book, placement fee or multi-client privacy |
| Agency ATS-CRMs | Bullhorn, Loxo, Recruit CRM, Manatal, Recruiterflow | Agency database and pipeline, plus portals | **Recruit CRM already tracks deals, commissions, invoices, splits and backdoor hires** (Codex). Bullhorn covers much of the North American middle office (Grok). |
| Marketplaces | Paraform, Dover, RecruitiFi | Supply recruiters to companies and handle payouts | The platform owns the client relationship; recruiters can't keep their own book |
| "OS" launches | Workfully, TALNT, Kolvera, Moore IQ, Recruiting OS | Mostly messaging over services or small tools | Thin products |

## 6. Where the runs disagree

1. **Is a fee and split ledger defensible?** Opus recommends leading with it. Codex found Recruit
   CRM and Bullhorn already cover much of it. Resolution: an internal fee tracker is a **feature,
   not a moat**. The defensible version is a record **the client and split partners also see and
   acknowledge**: introduction timestamps, an "already known" window, agreed terms and settlement
   status, under the firm's own agreements (RecruitiFi imposes one set of standard terms).
2. **First customer:** Opus targets 1–10 recruiters, Codex 3–30-recruiter perm agencies, Grok solo
   recruiters and 1–3-person boutiques first. Resolution: design for the solo desk and sell up to
   boutiques. Interviews (§9) decide.
3. **Where to start:** Codex starts at the client decision loop, Opus at the deal ledger, Grok at
   the independent desk. These are three views of one job, **submittal to paid**, so we build them
   as one flow.

## 7. Positioning options

| Option | Promise | First customer | Why incumbents struggle | Risk |
|---|---|---|---|---|
| **A. Submittal to decision** | "Send the shortlist. Get the decision. Keep the candidate informed." | Boutique perm agencies | Employer ATSs see only their own company's view; agency ATS portals are one-way | Candidately, Recruit CRM and Moore IQ cover parts |
| **B. Every introduction and fee on the record** | "Know what you introduced, what you earned and what you're owed." | Contingency agencies, independents with split partners | A shared record across parties needs multi-party adoption | Weak if it stays an internal tracker |
| **C. Run your own recruiting desk** | "Your clients. Your talent network. Your business." | Recruiters going independent | Employer ATSs don't sell to them; marketplaces keep the client | Agency tools can copy the parts |
| **D. Your AI, our record** | Bring your own Claude or ChatGPT; we're the governed system of record | Technical and agency desks | Approval and audit records are a trust asset | Others ship MCP too |
| **E. Platform others build on** | Branded, isolated desks on shared infrastructure | Networks, vertical platforms | Needs A–C to work first | An empty category claim if sold first |

## 8. Recommendation

**Lead with A + B as one product: "From submittal to paid."** Use C as the go-to-market
(independent desks, free until first placement), D as the platform story, and E as the long-term
network effect.

- **First customer:** independent recruiters and boutique perm agencies (1–30 recruiters) who work
  across several clients and sometimes split fees.
- **Wedge problem:** after a candidate is submitted, the outcome depends on people outside the
  agency, and the recruiter carries the commercial risk without a shared record.
- **Three features that prove it:**
  1. **Interactive submittal.** Each candidate pack is client-branded and anonymised, generated from
     the record. The client can interview, pass with a reason, ask or give availability with no
     account, and there is a **feedback deadline**. The candidate is updated automatically (with the
     recruiter's approval) when the client is silent.
  2. **Decision queue across clients.** One list of every outstanding client decision, with ages,
     escalation, a per-client responsiveness record and stale-role warnings. This builds on
     IATS-268's weekly client update and Today's "client replies".
  3. **Introduction and placement record.** A timestamped introduction with the candidate's consent,
     a short window for the client to say "already known", fee terms agreed before the full CV is
     released, and the guarantee clock, invoice and split status, visible to each party for their
     own share.
- **North-star metric:** median days from submittal to an explicit client decision. Supporting
  metric: share of placement revenue collected on time.

## 9. What this changes in the PRD, and what we must validate

| PRD today | Suggested change |
|---|---|
| Headline: "a shortlist you can defend" (evidence-cited scoring) | Keep scoring as an ingredient. Re-aim it at evidence versus echo and fakes; it is not the headline. |
| Payroll and pay-and-bill out of scope | Bring **perm** fees, guarantees, splits and invoice status into scope. Contract payroll stays out. |
| In-app AI Recruiter | Add a tenant-scoped MCP server and an approval inbox for the recruiter's own AI |
| Job Board Hub | Keep; add apply-flow conversion analytics |

**Validate before building.** Run 5–8 interviews with independent and boutique recruiters who split
fees. Test four things: (1) how many submittals stall waiting on the client, (2) whether clients would
answer through a link with a deadline, (3) how often introduction or fee disputes happen and what they
cost, and (4) price, comparing free-until-first-placement with a per-placement fee.

**Open gaps.** No first-hand data on how often fee disputes happen. Little evidence from fractional
recruiters working inside a client's ATS. VMS API access and cost are **[unverified]**. The legal
precedent on "effective introduction" is **[unverified]**. X and LinkedIn voices are under-sampled.
