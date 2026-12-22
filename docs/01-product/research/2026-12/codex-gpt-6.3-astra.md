# The opportunity for a hiring OS

**Product research report · December 22, 2026**

**Scope:** In-house recruiters, recruitment agencies, independent recruiters, fractional talent acquisition professionals and the infrastructure that could support their businesses.

## Executive summary

**My recommendation is to enter through recruitment agencies and independent recruiters, starting with the work between submitting a candidate and getting paid for the placement.** Expand into sourcing, business development, candidate relationships and infrastructure for other hiring businesses from there.

The strongest evidence points to five opportunities.

| Finding | Evidence | Product implication |
|---|---|---|
| The ATS is frequently only one of several places where recruiting happens. | 61% cite poor integration as their biggest recruiting technology frustration. Only 18% say their technology supports their workflow seamlessly. [Aptitude Research, 2026](https://www.aptituderesearch.com/five-years-later-we-are-revisiting-the-recruiter-experience/) | Own the work that happens across systems. |
| Getting other people to make decisions is a substantial part of recruiting. | 35.62% of agency survey respondents identified client feedback and hiring delays as their biggest placement bottleneck. [Atlas, 2026](https://recruitwithatlas.com/resources/agency-recruitment-report-2026/) | Make the client and hiring manager active participants in the workflow. |
| Recruiters repeatedly pay to find people they may already know. | 57% leave their ATS to complete sourcing activities. [Aptitude Research](https://www.aptituderesearch.com/five-years-later-we-are-revisiting-the-recruiter-experience/) | Build a reusable, living talent network. |
| Agencies have commercial problems extending beyond hiring workflows. | Recruiters describe [disputed introductions](https://www.reddit.com/r/RecruitmentAgencies/comments/1x0luri/how_old_is_too_old_for_a_client_to_claim/), [manual commission reconciliation](https://www.reddit.com/r/recruiting/comments/1om5wv0/commission_tracking_best_tool/) and [late placement invoices](https://www.reddit.com/r/recruiting/comments/1u24n37/ontime_payment/). | Connect recruiting activity to commercial agreements and money. |
| The operating-system positioning is already crowded. | [Workfully](https://workfully.com/recruiters), [Recruiting OS](https://recruiting-os.org/), [TALNT](https://www.gettalnt.com/), [Kolvera](https://www.kolvera.io/) and [Moore IQ](https://mooreiq.ai/services/recruiting-os) already use variations of it. | Lead with a specific economic outcome. Treat the OS as the product architecture. |

The most important competitive discovery is that **Recruit CRM already does considerably more than the typical ATS**, including deals, commissions, invoices, split tracking and even detection of potential lost placement fees. A feature checklist covering those capabilities is insufficient differentiation. [Recruit CRM product](https://recruitcrm.io/ats-crm-software/) · [Lost Fee Report documentation](https://help.recruitcrm.io/en/articles/16000694-backdoor-hire-lost-fee-report)

---

## Research methodology and limitations

I searched public material from January 2025 through December 22, 2026, prioritizing first-person accounts, product documentation and research with disclosed methodologies.

The main quantitative anchors are:

- [Aptitude Research's 2026 State of the Recruiter Experience](https://www.aptituderesearch.com/research_report/the-state-of-the-recruiter-experience/), sponsored by Greenhouse.
- [Atlas's 2026 State of Agency Recruitment](https://recruitwithatlas.com/resources/agency-recruitment-report-2026/), an agency software vendor's survey.
- [Bullhorn's 2026 GRID report](https://www.bullhorn.com/grid/2026-industry-trends/report/), covering nearly 2,300 recruitment industry professionals globally.
- [Ashby's 2026 Recruiter Productivity report](https://www.ashbyhq.com/talent-trends-report/reports/2023-recruiter-productivity-trends-report), based on activity on its platform.

The qualitative evidence includes Reddit discussions, LinkedIn posts, G2, Capterra, recruiter interviews and podcasts. Direct X indexing was limited. I used an indexed public mirror where the original post could be identified.

**Interpretation rules**

- Frequency rankings are my synthesis of recurring accounts and survey evidence. They are not population estimates.
- Severity reflects likely consequences for time, placements, revenue and candidate experience.
- Anonymous accounts are evidence of reported experiences, not independently verified incidents.
- Vendor documentation establishes advertised capabilities, not effectiveness.
- **[unverified]** identifies strategic hypotheses, inferred competitive advantages and proposed features that remain to be validated.

---

# 1. The real recurring problems, ranked

## 1.1 Pain-point ranking

Frequency and severity use a five-point scale. The overall ranking gives additional weight to recurring problems that directly affect hiring or commercial outcomes.

| Rank | Problem | Frequency | Severity | Most affected | Evidence strength |
|---:|---|:---:|:---:|---|---|
| 1 | Fragmented tools, duplicate entry and stale records | 5 | 5 | Everyone | [Strong](https://www.greenhouse.com/blog/hiring-tool-sprawl) |
| 2 | Chasing hiring managers and clients for decisions | 5 | 5 | Agencies, internal TA | [Strong](https://recruitwithatlas.com/resources/agency-recruitment-report-2026/) |
| 3 | Sourcing and rediscovering existing candidates | 5 | 4 | Agencies, sourcers | [Strong](https://www.aptituderesearch.com/five-years-later-we-are-revisiting-the-recruiter-experience/) |
| 4 | Screening overwhelming application volumes | 5 | 4 | Internal TA, technical hiring | [Strong](https://www.ashbyhq.com/talent-trends-report/reports/2023-recruiter-productivity-trends-report) |
| 5 | Interview scheduling and coordination | 5 | 4 | Everyone | [Strong](https://www.greenhouse.com/blog/hiring-tool-sprawl) |
| 6 | Reporting that requires manual reconstruction | 4 | 4 | TA leads, agency owners | [Strong](https://www.reddit.com/r/recruiting/comments/1ipj9od/struggling_with_recruitment_data_any_advice/) |
| 7 | Business development disconnected from recruiting | 4 | 5 | Agencies, independents | [Strong](https://www.bullhorn.com/grid/2026-industry-trends/report/) |
| 8 | Candidate communication and follow-through | 4 | 4 | Everyone | [Strong](https://www.greenhouse.com/blog/hiring-tool-sprawl) |
| 9 | Placement fees, ownership and commission reconciliation | 3 | 5 | Agencies, independents | [Moderate](https://www.reddit.com/r/RecruitmentAgencies/comments/1lqrz41/) |
| 10 | Excessive complexity, configuration and cost | 4 | 3 | Small teams, independents | [Moderate](https://www.reddit.com/r/recruiting/comments/1w91bp8/spent_4_months_evaluating_ats_platforms_and/) |
| 11 | Job distribution delays and inventory management | 3 | 4 | Agencies, urgent hiring | [Moderate](https://www.reddit.com/r/recruiting/comments/1itaqk2) |

These scores are comparative research judgments. In particular, I found insufficient representative data to estimate the percentage of agencies experiencing fee disputes or commission errors.

## 1.2 Fragmentation is the most consistent complaint

The 2026 Aptitude study provides a particularly useful breakdown of work recruiters regularly leave their ATS to perform.

| Activity | Recruiters leaving the ATS |
|---|---:|
| Sourcing | 57% |
| Interview coordination | 49% |
| Candidate communication | 44% |

The same research identifies manual data entry (57%), searching across systems (49%) and reporting and reconciliation (42%) among recruiters' lowest-value activities. [Research breakdown published by Greenhouse](https://www.greenhouse.com/blog/hiring-tool-sprawl)

An agency recruiter described what setting up a 15-minute introductory interview entailed in November 2026:

> “I have to manually enter their email address and send them a booking link. When they have chosen a time slot I then need to manually create a zoom link and put the link into the ATS.”

[RecruitmentAgencies, November 11, 2026](https://www.reddit.com/r/RecruitmentAgencies/comments/1xtvdyd/how_many_tools_do_you_use_in_your_interview/)

Their employer's IT restrictions prevented integrations. This is an important qualification. A larger integration marketplace alone would not have solved their problem.

**Opportunity [unverified]:** Build multiple ways to capture the same activity. Provide native integrations, permissioned email ingestion, forwarding addresses, calendar invitations, manual confirmation and an API. Every activity should have a source, timestamp and visible synchronization state.

## 1.3 The recruiter becomes the human reminder system

A client manager describes the problem after agreements have already been signed:

> “It is not just one here and there, it is the majority of clients for me.”

[Agency recruiter discussing submission feedback and interviews, July 2025](https://www.reddit.com/r/RecruitmentAgencies/comments/1m5pivb)

A recruiter responding in r/recruitinghell described the employment consequences:

> “Many candidates have been lost due to ridiculously long timing for interview scheduling and feedback.”

[September 2025 discussion](https://www.reddit.com/r/recruitinghell/comments/1nbr2ve/recruiters_have_you_lost_candidates_because_your/)

Another agency recruiter explained their workaround for weekly updates:

> “Mine is short, and it always ends with one thing I need from the client.”

They include candidate feedback, withdrawals and an explicit decision request with a deadline. If the client does not answer within two days, they call. [November 2026 discussion](https://www.reddit.com/r/RecruitmentAgencies/comments/1xqy7mu/what_goes_in_your_weekly_update_to_a_client_on_an/)

The agency survey reinforces the pattern. Candidate sourcing accounted for 36.99% of respondents' biggest placement bottlenecks, while client feedback and hiring delays accounted for 35.62%. [Atlas, 2026](https://recruitwithatlas.com/resources/agency-recruitment-report-2026/)

**Opportunity [unverified]:** The product should understand outstanding decisions.

For every active candidate, it should answer:

- Who owes a decision?
- What exactly do they need to decide?
- When did they receive the relevant information?
- When was the candidate promised an update?
- What happens if nobody responds?

A dashboard displaying candidates by stage cannot fully answer those questions.

## 1.4 Recruiters cannot reliably exploit their own databases

Kelli Hrivnak, an experienced recruiter, acknowledges the problem on LinkedIn:

> “I underutilize the 35k candidate files I have collected over a decade+.”

She describes the importance of tagging, previous submissions, candidate growth and revisiting people who were previously close to qualifying. [LinkedIn post, 2026](https://www.linkedin.com/posts/kellihrivnak_some-recruiters-are-out-here-sourcing-on-activity-7444360460688310272-e0vV)

A recruiter who had used both iCIMS and Workday wrote:

> “boolean search is clunky, the candidate profile layout wastes space, and building custom pipelines requires way more clicks than it should.”

[r/humanresources, February 2026](https://www.reddit.com/r/humanresources/comments/1r8q3qv)

Anthony C., a recruiter reviewing Bullhorn, reported:

> “searching was a little frustrating giving inaccurate results at times”

[Capterra, October 29, 2025](https://www.capterra.com/p/140531/Bullhorn-Recruiting-Software/reviews/?page=2)

There is counterevidence. A different Bullhorn reviewer on the same page praised the organization and searchability of the database. Recruit CRM reviewers also report strong Boolean search and parsing. [Capterra](https://www.capterra.com/p/140531/Bullhorn-Recruiting-Software/reviews/?page=2) · [G2](https://www.g2.com/products/recruit-crm/reviews)

The more interesting problem is preserving context over time.

**Opportunity [unverified]:** A useful rediscovery result would look like this:

> Previously interviewed for a backend role in February. Passed technical assessment. Declined because the position required relocation. Now available remotely. Last contacted six months ago. Recruiter Maya has the relationship.

That is more commercially useful than another relevance score against a résumé.

Gem already offers [AI Rediscovery](https://help.gem.com/external/gem-ai-rediscovery-overview-getting-started), so semantic search alone is a weak entry point.

## 1.5 Scheduling remains surprisingly expensive

A recruiter considering moving away from Rippling in December 2026 wrote:

> “It takes around seven clicks to schedule an interview.”

The recruiter also cited buried scheduling links, repeated video-provider selection, missing buffers and limited personalization. [r/recruiting, December 4, 2026](https://www.reddit.com/r/recruiting/comments/1ycrid8/anyone_switched_from_rippling_recruiting_to_ashby/)

A verified staffing and recruiting reviewer gave Greenhouse 4.5/5 while reporting difficulty with:

> “self-scheduling for multiple interviews in a stage”

The reviewer also described a separate transcript workflow caused by meeting-link constraints. [G2, December 15, 2026](https://www.g2.com/products/greenhouse/reviews?page=4)

For agencies, availability is even harder when the client controls the calendars. A recruiter described reducing a manual scheduling process to eleven minutes by including a scheduling link in the submission email. That is one self-reported outcome, not a benchmark. [Agency experience, June 2026](https://www.reddit.com/r/RecruitmentAgencies/comments/1twvoa5/submitted_a_candidate_at_140pm_interview/)

**Opportunity [unverified]:** Support three-party scheduling across recruiter, client and candidate without requiring the recruiter to have direct access to the client's calendar.

## 1.6 Reporting is often a data-model problem

A talent acquisition manager using Paycom described tracking recruitment activity manually because they could not readily report it:

> “by the month the step was completed (instead of when the applicant applied).”

[r/recruiting, February 2025](https://www.reddit.com/r/recruiting/comments/1ipj9od/struggling_with_recruitment_data_any_advice/)

A talent director at a 100-person startup considering moving off Lever cited limited reporting, hiring-manager collaboration and rigid pricing. [June 2025](https://www.reddit.com/r/recruiting/comments/1lfbbrv/evaluating_new_ats_systems_moving_off_lever_need/)

Those are different reporting questions:

| Question | Data required |
|---|---|
| How many people applied last month? | Application creation dates |
| How many interviews did we conduct last month? | Interview completion events |
| How many positions remained vacant last month? | Opening-level history |
| How long did we wait for this client? | Submission and response timestamps |
| How much revenue did this recruiter earn? | Placement, collection and commission events |

**Opportunity [unverified]:** Record historical events independently of current stages. Make it possible for a recruiter to inspect the underlying records behind every metric.

A conversational reporting assistant is much less valuable if those events never existed.

## 1.7 Small teams buy software they cannot operate

A three-person recruiting team hiring 35–40 people annually described spending four months evaluating software before discovering that the chosen platform was excessively complex.

> “Features we'll never use, configuration that required a consultant”

[r/recruiting, September 2026](https://www.reddit.com/r/recruiting/comments/1w91bp8/spent_4_months_evaluating_ats_platforms_and/)

This is relevant to the entire hiring OS vision. Adding capabilities can actively undermine adoption.

**Opportunity [unverified]:** Provide different starting workspaces for an independent recruiter, an agency owner and an internal recruiter. Introduce complexity when the customer takes on a workflow that requires it.

## 1.8 Job distribution needs operational visibility

One recruiter described an urgent hiring process where editing a job during review restarted the approval clock. [February 2025](https://www.reddit.com/r/recruiting/comments/1itaqk2)

Another agency recruiter described a shared Indeed advertising slot rotating between employees weekly. [March 2025](https://www.reddit.com/r/recruiting/comments/1j9gut5)

Workable's documentation acknowledges that individual job boards can take 12–36 hours to publish a job after Workable approval. [Workable publishing documentation](https://help.workable.com/hc/en-us/articles/115013239167-How-do-I-know-when-my-job-is-live-on-job-boards)

**Opportunity [unverified]:** Manage distribution as inventory and performance.

- Which boards are actually live?
- Which postings failed or are awaiting approval?
- Which paid slots are available?
- Which source generated interviews, placements and collected fees?
- Which closed jobs are still accessible?

This provides value even when distribution itself is delivered through an infrastructure partner such as [VONQ](https://www.vonq.com/eqo-hapi/).

---

# 2. The workaround economy

The most revealing research question is what recruiters continue to use after buying recruiting software.

| Workaround | What recruiters use it for | What the workaround reveals | Evidence |
|---|---|---|---|
| Excel / Google Sheets | Pre-requisition sourcing, candidate lists, client tracking | Recruiters need flexible structures before a formal hiring process exists. | [Confidential sourcing discussion](https://www.reddit.com/r/recruiting/comments/1pk9iy3/good_old_excel/) |
| Personal commission spreadsheets | Tracking placements and verifying payroll | Recruiters want an independently understandable calculation. | [Commission tracking](https://www.reddit.com/r/recruiting/comments/1om5wv0/commission_tracking_best_tool/) |
| Notion | Interview notes, personal information, tracking work outside ATS fields | The recruiter needs an adaptable personal workspace. | [Solo recruiter discussion](https://www.reddit.com/r/recruiting/comments/1pmz5hj/best_solo_recruiter_efficiency_hacks/) |
| LinkedIn Recruiter | Identity, professional context, talent discovery and validation | The ATS database becomes incomplete or stale. | [Technical recruiter's sourcing stack](https://www.reddit.com/r/recruiting/comments/1okwptz/my_current_sourcing_stack/) |
| Gem | Outreach sequences, CRM, campaign automation | Recruiters need a persistent relationship before someone applies. | [Sourcing discussion](https://www.reddit.com/r/recruiting/comments/1meeehy) |
| Clay | Enrichment, unconventional sourcing, finding companies and people | Recruiters want to construct their own sourcing logic. | [Clay's internal recruiting workflow](https://www.clay.com/blog/how-clay-uses-clay-for-recruiting-top-talent) |
| ChatGPT / custom GPTs | Interview questions, notes, Boolean strings | Recruiters want assistance tailored to their individual methods. | [Recruiter AI workflows](https://www.reddit.com/r/recruiting/comments/1szf5xv/how_are_you_guys_actually_using_ai_to_help_do/) |
| WhatsApp | Candidate communication and client progress reports | The relevant conversation happens where the recipient already communicates. | [Brazilian freelance recruiter](https://www.reddit.com/r/Recruitment/comments/1sp7hsm/solofreelance_recruiters_how_do_you_actually_run/) |
| Email and calls | Submittals, decisions, negotiation, scheduling and reminders | External participants prefer low-friction interactions. | [Weekly client updates](https://www.reddit.com/r/RecruitmentAgencies/comments/1xqy7mu/what_goes_in_your_weekly_update_to_a_client_on_an/) |
| Sales Navigator and outreach tools | Prospect identification and agency business development | A recruiter can be simultaneously a salesperson and a talent professional. | [Agency technology stack](https://www.reddit.com/r/recruiting/comments/1iqv2xc) |

### Four particularly useful observations

**1. Work starts before a requisition exists.**

A recruiter uses Excel for confidential sourcing and sharing profile links with managers when no requisition is open. [December 2025](https://www.reddit.com/r/recruiting/comments/1pk9iy3/good_old_excel/)

Allow talent lists, searches and calibration activities to exist independently of an approved job. Appropriate data-management controls should apply from the beginning. **[unverified product recommendation]**

**2. Recruiters want to configure their own methods.**

Paul R., a recruitment business co-founder, praised Recruit CRM's search while describing his use of external language models to generate Boolean expressions. [G2, June 2026](https://www.g2.com/products/recruit-crm/reviews)

A solo recruiter explicitly requested Clay, Instantly and LinkedIn integrations when shopping for an ATS/CRM. [August 2025](https://www.reddit.com/r/recruiting/comments/1mv9mhx)

This suggests an opportunity for programmable workflows and reusable recruiter-defined tools. **[unverified]**

**3. Communication and reporting are often the same activity.**

A freelance recruiter in Brazil wrote:

> “my reports are done through whatsapp but want to make them more professional.”

They also described one spreadsheet per client, separate pages for positions and difficulty following conversations across acquisition channels. [April 2026](https://www.reddit.com/r/Recruitment/comments/1sp7hsm/solofreelance_recruiters_how_do_you_actually_run/)

**4. Spreadsheets can be perfectly adequate.**

One recruiter checking their own commission sheet against the employer's had identified only one mistake in three years and saw little reason to change. [November 2025](https://www.reddit.com/r/recruiting/comments/1om5wv0/commission_tracking_best_tool/)

That is an important warning against treating every spreadsheet as evidence of willingness to pay.

---

# 3. Agencies and independent recruiters

## 3.1 The agency has two connected pipelines

Atlas found that 41.10% of respondents primarily employed full-desk recruiters, meaning the same person handled client development and candidate placement. [Atlas, 2026](https://recruitwithatlas.com/resources/agency-recruitment-report-2026/)

An agency explicitly shopping for software described its requirement:

> “everything from lead and opportunity tracking to business development, multi-channel outreach and automation”

[RecruitmentAgencies, November 2025](https://www.reddit.com/r/RecruitmentAgencies/comments/1ovwtn7/crmats_recommendations/)

The product needs to represent both sides of the commercial relationship.

```text
CLIENT SIDE
Target company → Contact → Opportunity → Terms → Mandate
                                                      │
CANDIDATE SIDE                                         │
Prospect → Relationship → Qualification → Submission ──┘
                                                │
                              Interview → Offer → Start
                                                │
                              Invoice → Collection → Split
                                                │
                                  Guarantee → Repeat business
```

**Proposed product model [unverified].**

The commercial cycle continues after the candidate moves into a hired stage.

## 3.2 Business development is a survival problem

An experienced agency recruiter wrote in December 2025:

> “the work I put in no longer feels proportional to the results I get back.”

They described declining results from mass email, InMail and other outreach. [Full discussion](https://www.reddit.com/r/recruiting/comments/1pnoq5f/8_years_in_agency_recruiting_with_a_niche_focus/)

Bullhorn's 2026 research identifies hiring freezes, budget constraints and agency competition as major barriers to winning business. [GRID report](https://www.bullhorn.com/grid/2026-industry-trends/report/)

**Product opportunities [unverified]**

- Identify companies with repeated or expanding hiring needs in the agency's specialty.
- Connect those opportunities to candidates the recruiter already knows.
- Show previous conversations, introductions and placements at the account.
- Draft a relevant, recruiter-approved business development message.
- Measure which opportunities result in signed mandates and collected fees.

Loxo already provides [sales pipelines and opportunity management](https://help.loxo.co/en/articles/17124388-deals-in-the-sales-crm). Generic sales CRM is an established feature category.

## 3.3 Submittals and client updates

The research suggests that a valuable submittal is a request for a decision with enough context to make that decision quickly. [Weekly update practices](https://www.reddit.com/r/RecruitmentAgencies/comments/1xqy7mu/what_goes_in_your_weekly_update_to_a_client_on_an/)

A proposed submission would include:

| Component | Purpose |
|---|---|
| Recruiter's written recommendation | Explain why the candidate deserves consideration. |
| Evidence mapped to requirements | Show relevant experience and unresolved questions. |
| Availability, compensation expectations and constraints | Surface practical blockers early. |
| Candidate authorization and submission history | Establish the circumstances of the introduction. |
| Interview, decline or request information | Capture an actionable decision. |
| Scheduling availability | Allow the decision to lead immediately to an interview. |

**[unverified product design]**

Several vendors already address parts of this:

- [Candidately](https://www.candidately.com/product/client-portal) supports branded, login-free candidate review.
- [Recruit CRM](https://help.recruitcrm.io/en/articles/1466788-receiving-feedback-from-clients-through-the-online-candidate-link) supports feedback through candidate links.
- [Loxo](https://help.loxo.co/en/articles/11839977-set-up-your-hiring-manager-portal-in-loxo) provides a hiring-manager portal.
- [Manatal](https://www.manatal.com/features/recruitment-crm) offers a client guest portal.

The opportunity is to connect the decision to scheduling, candidate commitments and the commercial record across different systems. **[unverified]**

## 3.4 Candidate ownership and disputed introductions

This was one of the most commercially interesting findings.

### Case A — The candidate was already in the client's ATS

An agency recruiter sourced and presented a candidate. The client discovered an application from almost two years earlier, which had been automatically rejected.

> “Now the client says the candidate was already in their system, so they should not have to pay an agency fee.”

The agreement did not clearly define the applicable historical window. [October 2026](https://www.reddit.com/r/RecruitmentAgencies/comments/1x0luri/how_old_is_too_old_for_a_client_to_claim/)

### Case B — A different agency received credit

A recruiter discovered nine months later that a candidate they introduced had been hired through another agency. The client acknowledged forgetting the first introduction and offered a different exclusive assignment as compensation. [July 2025](https://www.reddit.com/r/RecruitmentAgencies/comments/1lqrz41/)

### Case C — Direct hiring outside the recruiter

A recruiter discovered that a client had hired a previously submitted candidate directly and wondered whether continuously checking LinkedIn was the only practical protection. [May 2026](https://www.reddit.com/r/Recruitment/comments/1t39gug/anyone_else_dealing_with_backdoor_hires_more/)

### Case D — Agencies create their own procedural rules

One recruiter described a contract provision requiring clients to flag an existing candidate within three business days of submission. [March 2026](https://www.reddit.com/r/RecruitmentAgencies/comments/1s4rdy8/candidate_ownership/)

### The product opportunity

**[unverified]** Treat the introduction as a commercial event that has its own history.

```text
Candidate authorizes introduction
        ↓
Recruiter submits against agreed terms
        ↓
Client acknowledges receipt
        ↓
Client accepts or flags previous contact
        ↓
Applicable introduction period is recorded
        ↓
Placement, exception or expiry
```

The system could preserve the agreement version, candidate authorization, delivery evidence, client responses, exceptions and relevant dates.

The customer-facing terminology should be **introduction credit** or **placement attribution**. A person is never an asset owned by a recruiter.

This is a workflow proposal, not a determination of legal entitlement. Actual fee entitlement depends on the agreement and applicable law.

### Competitive warning

This territory already has serious competition.

| Competitor | Existing capability |
|---|---|
| [RecruitiFi](https://help.recruitifi.com/en/articles/3313482-how-is-candidate-ownership-managed) | Documented 180-day attribution framework and prior communication checks. |
| [Paraform](https://knowledge.paraform.com/articles/8232301027-recruiter-trust-and-safety-policies) | Candidate attribution policies and supporting evidence requirements. |
| [Recruit CRM](https://help.recruitcrm.io/en/articles/16000694-backdoor-hire-lost-fee-report) | Monthly detection of potential missed fees, hiring history and recovered amounts. |
| [TieTalent](https://tietalent.com/en/faq) | Bypass monitoring against historical candidate introductions. |

The more interesting potential gap is supporting **an agency's existing clients, negotiated terms and independent partnerships** without requiring everyone to join a particular marketplace or replace their ATS. **[unverified]**

## 3.5 Fees, commissions, split deals and collections

The existing workarounds reveal several different financial workflows.

| Workflow | Evidence |
|---|---|
| Internal commission calculations | A recruiter joining a 10–20-person agency discovered that the entire desk's commission report was a spreadsheet. [March 2026](https://www.reddit.com/r/recruiting/comments/1rosjxo/new_to_agency_recruitment_and_im_lost_on/) |
| Independent reconciliation | A recruiter maintained a personal placement sheet and caught a missed commission-tier change. [November 2025](https://www.reddit.com/r/recruiting/comments/1om5wv0/commission_tracking_best_tool/) |
| External split agreements | An agency owner described winning the mandate and looking for another recruiter to execute the search on a 50/50 basis. [September 2026](https://www.reddit.com/r/RecruitmentAgencies/comments/1wocac7/finding_trusted_5050_split_partners/) |
| Cash collection | A contingent recruiter described repeatedly chasing accounts payable and experiencing serious personal consequences from delayed payment. [June 2026](https://www.reddit.com/r/recruiting/comments/1u24n37/ontime_payment/) |

A useful financial model would distinguish the following events:

**[unverified illustrative example]**

| Event | Amount |
|---|---:|
| Candidate's annual salary | $120,000 |
| Agreed placement fee of 20% | $24,000 |
| External sourcing partner's 50% share | $12,000 |
| Agency's remaining share | $12,000 |
| Internal commission of 30% of agency share | $3,600 |
| Agency remaining before operating expenses | $8,400 |

Now introduce a delayed start date, a client paying in installments, a guarantee claim, a replacement hire or a commission threshold change.

The product needs to show what has been **forecast, earned, invoiced, collected, payable and paid** under the configured agreement.

Bullhorn already supports [commission split calculations](https://kb.bullhorn.com/js/Content/JS/Topics/backOfficeCommissionsProfitRecords.htm). Recruit CRM advertises [commissions, invoices and deal splits](https://recruitcrm.io/ats-crm-software/). Manatal supports [agency revenue tracking](https://support.manatal.com/docs/en/track-revenue).

**My conclusion [unverified]:** Transparent reconciliation between independent parties is a more promising wedge than building another internal commission calculator.

## 3.6 Independent and fractional recruiters deserve different products

These audiences overlap, but their economics and operating needs differ.

| | Independent contingency recruiter | Fractional recruiter |
|---|---|---|
| Primary revenue | Successful placement | Hourly, project-based or recurring engagement |
| Main business risk | Unpaid work and unpredictable placements | Utilization and renewal of engagements |
| Operating environment | Own client and candidate records | Often embedded in a client's existing systems |
| Critical workflow | Business development through fee collection | Capacity, delivery, reporting and handover |
| Evidence | [Independent agency discussion](https://www.reddit.com/r/Recruitment/comments/1qt1jpy/has_anyone_built_a_recruitment_firm_primarily/) | [Dover fractional recruiting guide](https://www.dover.com/blog/what-is-a-fractional-recruiter-guide) |

A fractional TA consultant described an initial independent practice that struggled with consistency, followed by a successful return to consulting through a previous employer and professional network. [August 2026](https://www.reddit.com/r/Recruitment/comments/1vnc19f/fractional_ta_consultants_how_long_did_it_take_to/)

One newly independent recruiter reported receiving repeated offers from agencies that already had client mandates and needed delivery partners. [February 2026](https://www.reddit.com/r/Recruitment/comments/1qt1jpy/has_anyone_built_a_recruitment_firm_primarily/)

There are already businesses addressing these problems:

- [Paraform](https://www.paraform.com/recruiters) provides access to clients, AI tools and back-office support.
- [Workfully](https://workfully.com/recruiters) positions independent recruiters as owners of their talent networks and recruiting businesses.
- [Brightwing FlexRecruit](https://gobrightwing.com/flexrecruit-network/) connects fractional recruiters with projects and operating infrastructure.
- [Dover](https://www.dover.com/blog/fractional-recruiting-sourcing-to-close) offers fractional hiring support.

**An underserved hypothesis [unverified]:** A portable workspace for a recruiter who already has clients and wants to keep their brand, commercial relationships and operating methods while working inside several different client environments.

The first-hand evidence for fractional-specific software pain was thinner than the agency evidence. I would validate this segment separately before committing to a substantial product investment.

---

# 4. AI in recruiting in 2026

## 4.1 AI is useful when recruiters can inspect and correct the work

A recruiter described their actual use:

> “I built custom GPTs to help polish interview notes and develop interview/evaluation questions.”

[r/recruiting, April 2026](https://www.reddit.com/r/recruiting/comments/1szf5xv/how_are_you_guys_actually_using_ai_to_help_do/)

A more advanced example comes from Ian Carroll, Head of Technical Talent at Circle, on the *Leaders in Talent* podcast.

His team uses recorded intake meetings, job descriptions, initial sourced profiles and hiring-manager reactions to configure sourcing agents that run overnight.

> “Always having a human in the loop is kind of a baseline for us”

[Podcast and transcript, December 1, 2026](https://matchr.io/podcast/ai-can-source-it-cant-close-ian-carroll-circle)

This example is particularly important because the recruiting team supplies examples of what the hiring manager actually wants.

| AI application | Assessment | Evidence |
|---|---|---|
| Summarizing and structuring interview notes | Strong | [Recruiter discussion](https://www.reddit.com/r/recruiting/comments/1szf5xv/how_are_you_guys_actually_using_ai_to_help_do/) |
| Generating role-specific interview questions | Strong | [Same discussion](https://www.reddit.com/r/recruiting/comments/1szf5xv/how_are_you_guys_actually_using_ai_to_help_do/) |
| Creating Boolean search queries | Strong | [Recruit CRM reviewer](https://www.g2.com/products/recruit-crm/reviews) |
| Sourcing from approved profiles and manager feedback | Promising | [Circle recruiting team](https://matchr.io/podcast/ai-can-source-it-cant-close-ian-carroll-circle) |
| Enriching candidate and company information | Promising | [Clay's internal workflow](https://www.clay.com/blog/how-clay-uses-clay-for-recruiting-top-talent) |
| Autonomous interviews | Mixed | [Circle's pilot](https://matchr.io/podcast/ai-can-source-it-cant-close-ian-carroll-circle) |
| Autonomous negotiation and candidate closing | Weak evidence of recruiter demand | [Ian Carroll interview](https://matchr.io/podcast/ai-can-source-it-cant-close-ian-carroll-circle) |

Aptitude Research reports that 38% of organizations primarily use AI to automate tasks, while 22% report meaningful support for decision-making. [2026 findings](https://www.aptituderesearch.com/five-years-later-we-are-revisiting-the-recruiter-experience/)

## 4.2 AI has changed the economics of incoming applications

Ashby's 2026 analysis reports that applications per hire tripled between 2021 and 2024, remained above 300 throughout 2025 and subsequently moderated to approximately 291. It also found that hiring productivity recovered despite elevated application volumes. [Ashby research](https://www.ashbyhq.com/talent-trends-report/reports/2023-recruiter-productivity-trends-report)

This establishes the volume problem. It does not establish what percentage of that increase was caused by generative AI.

A hiring manager described receiving 3,000 applications for an IT role in one week. The job description contained names of internal products, and the manager reported that approximately 75% of résumés claimed experience with them. [June 2026 account](https://www.reddit.com/r/managers/comments/1ugcf4g/garbage_ai_resumes/)

That percentage is an anecdote from one search. It should not be generalized.

On X, technical recruiter Akash Singh explained how quickly recruiters perform their initial review:

> “We scan, not read”

[Original X post, January 10, 2026](https://x.com/akkiex007/status/2009878188290388017) · [Indexed transcript](https://teapawt.org/akkiex007/status/2009878188290388017)

**Opportunity [unverified]:** Give recruiters a short, inspectable account of what is known, what is claimed and what requires verification.

A generated résumé summary that repeats the same unsupported claims contributes little.

## 4.3 Fake candidates create a second trust problem

A recruiter conducting remote developer interviews reported encountering two suspected deepfake candidates in one week. [December 2026](https://www.reddit.com/r/recruiting/comments/1yaaa7q/just_caught_my_second_deepfake_job_candidate_in_a/)

Another recruiter described interviewing people whose video appearances did not match the professionals identified on their online profiles. [May 2026](https://www.reddit.com/r/recruitinghell/comments/1t42vvj/wowwhat/)

A recruiter at Xero discussed a candidate allegedly impersonating a deceased person and described their applicant-review practices. [Recruiting podcast, 2026](https://www.youtube.com/watch?v=qmTSMJHjxhA)

There is an equally important counterexample. A candidate reported being questioned about using AI during an interview because they were looking away while taking handwritten notes. [March 2026](https://www.reddit.com/r/jobs/comments/1s3rjzr/a_recruiter_suspected_me_of_using_ai_during_our/)

These accounts establish the existence of reported incidents and false suspicion. They cannot establish prevalence.

**Product implications [unverified]**

- Preserve the provenance of submitted information.
- Distinguish candidate claims from independently confirmed information.
- Surface inconsistencies for human review.
- Allow candidates to clarify discrepancies.
- Avoid treating gaze, accents, nervousness or polished writing as standalone evidence of deception.

## 4.4 The AI product I would build

**[unverified product recommendation]**

| AI may do automatically | Recruiter approves | Recruiter retains responsibility |
|---|---|---|
| Extract structured information | External outreach | Selection decisions |
| Identify missing information | Candidate submissions | Rejection decisions |
| Draft meeting summaries | Client progress reports | Sensitive candidate communications |
| Find potentially relevant previous candidates | Publishing a job | Negotiation |
| Suggest next actions | Changing significant pipeline stages | Resolving disputed information |
| Calculate expected fees using configured rules | Sending invoices | Resolving commercial disputes |

Every AI-generated proposal should show its source, editable output and the action it will perform.

The most interesting longer-term capability is learning from a recruiter's corrections and hiring-manager calibration within the appropriate customer environment. **[unverified]**

---

# 5. Who already claims to be a hiring OS?

## 5.1 Direct positioning competitors

The term is already being used for substantially different products.

| Company | Positioning | Actual advertised wedge |
|---|---|---|
| [Hiring OS](https://hiringos.app/) | Hiring OS | Small businesses without an HR department. Spoken role brief, application creation and evaluation. |
| [Recruiting OS](https://recruiting-os.org/) | The Talent Operating System | Agentic recruiting from role planning through onboarding. |
| [TALNT](https://www.gettalnt.com/) | The Talent Operating System | Prioritized recruiter actions, applicant response times and execution tracking. |
| [Moore IQ](https://mooreiq.ai/services/recruiting-os) | Recruiting OS for staffing agencies | Consolidating submissions, inbox information, interview activity and overdue client feedback. |
| [Kolvera](https://www.kolvera.io/) | Recruitment operating system for small agencies | Finding clients, outreach, signing terms, recruiting and client retention. |
| [Workfully](https://workfully.com/recruiters) | Operating system for independent recruiting | Recruiter brand, talent network, client marketplace and monetization. |
| [Paraform](https://www.paraform.com/recruiters) | Infrastructure for building recruiting businesses | Client demand, placement opportunities, AI tools and back-office infrastructure. |
| [RAMP Global](https://ramp.global/infrastructure-for-hiring) | Infrastructure for hiring | White-label agency network and hiring infrastructure delivered through APIs. |

These are vendor positioning claims. Public evidence was insufficient to establish adoption or product maturity for several of the smaller companies.

**The closest strategic competitor to the original vision is Workfully.** Paraform and RAMP Global are particularly important because they compete on access to business opportunities and infrastructure.

## 5.2 What the named incumbents already cover

| Incumbent | Existing competitive strength | Implication |
|---|---|---|
| [Greenhouse](https://support.greenhouse.io/hc/en-us/articles/202924839-Agency-recruiter-guide) | Agency submissions, feedback and [candidate-facing status experiences](https://my.greenhouse.com/faq) | An agency portal or candidate status page is insufficient. |
| [Ashby](https://docs.ashbyhq.com/agencies-users) | Agency workflows, analytics, [feedback alerts and operational reminders](https://docs.ashbyhq.com/alerts-library) | Basic reminders and modern reporting are readily replicable. |
| [Lever](https://help.lever.co/s/article/Connecting-and-working-with-agencies) | Recruitment CRM and agency collaboration | A combined ATS and candidate CRM is established. |
| [Workable](https://help.workable.com/hc/en-us/articles/360041160373-Adding-and-managing-External-Recruiters) | External recruiter access and job distribution | Generic multiposting and submissions offer limited differentiation. |
| [Bullhorn](https://kb.bullhorn.com/js/Content/JS/Topics/backOfficeCommissionsProfitRecords.htm) | Staffing operations, commissions and [VMS integration](https://kb.bullhorn.com/vmssync/Content/VMSSync/LP/VMSSubmittals.htm) | A formidable competitor for end-to-end staffing operations. |
| [Loxo](https://help.loxo.co/en/articles/17124388-deals-in-the-sales-crm) | Business development, sales pipelines and candidate presentation | A sales CRM beside an ATS is insufficient. |
| [Recruit CRM](https://recruitcrm.io/ats-crm-software/) | Agency CRM, submissions, billing, commissions, splits and [lost-fee detection](https://help.recruitcrm.io/en/articles/16000694-backdoor-hire-lost-fee-report) | The closest feature-level competitor to an agency-first OS. |
| [Manatal](https://www.manatal.com/features/recruitment-crm) | Client collaboration, sales tracking and agency revenue | Affordability and simplicity require a stronger accompanying advantage. |
| [Gem](https://help.gem.com/external/gem-ai-rediscovery-overview-getting-started) | Candidate relationships, sourcing and AI rediscovery | Candidate search alone is a crowded entry point. |

## 5.3 Where the remaining gaps might be

The following are research hypotheses. The absence of a publicly documented capability does not prove that a competitor cannot provide it.

| Potential gap | Confidence | Reason |
|---|---|---|
| Managing decisions across several unrelated client systems | High | [Recruiter evidence](https://www.reddit.com/r/RecruitmentAgencies/comments/1xtvdyd/how_many_tools_do_you_use_in_your_interview/) and [agency survey](https://recruitwithatlas.com/resources/agency-recruitment-report-2026/) |
| Connecting negotiated introduction terms to actual placement and payment | Medium-high | [Fee disputes](https://www.reddit.com/r/RecruitmentAgencies/comments/1x0luri/how_old_is_too_old_for_a_client_to_claim/) and existing marketplace-specific [rules](https://help.recruitifi.com/en/articles/3313482-how-is-candidate-ownership-managed) |
| Independent recruiter infrastructure that works with existing clients | Medium | [Freelance recruiter workflows](https://www.reddit.com/r/Recruitment/comments/1sp7hsm/solofreelance_recruiters_how_do_you_actually_run/) |
| A persistent, permissioned talent relationship spanning multiple searches | Medium | [Recruiter rediscovery experience](https://www.linkedin.com/posts/kellihrivnak_some-recruiters-are-out-here-sourcing-on-activity-7444360460688310272-e0vV) |
| Infrastructure for creating branded, specialized recruiting businesses | Medium-low | Existing [white-label infrastructure](https://ramp.global/infrastructure-for-hiring) demonstrates supply. Independent demand needs validation. |

---

# 6. Five positioning options

All positioning, defensibility and feature proposals in this section are **[unverified strategic recommendations]**. The linked evidence establishes their underlying problems and competitive context.

## Option 1 — Get every submitted candidate to a decision

**Recommended initial wedge.**

> Send the shortlist. Get the decision. Keep the candidate informed.

**Who it is for first:** Specialist permanent-placement agencies with approximately 3–30 recruiters working across multiple clients.

**The wedge problem:** The recruiter has submitted the candidate, but the process now depends on someone outside the agency. Feedback, availability and next steps are distributed across inboxes, calendars and client systems.

**Three features that prove it**

1. **Interactive submissions.** A branded candidate presentation allowing the client to interview, decline, ask questions or provide availability without creating an account.
2. **Decision tracking.** A unified queue of outstanding actions across clients, with commitments, deadlines, email responses, escalation and stale-search warnings.
3. **Candidate follow-through.** Automatically prepared updates and three-party scheduling once a client makes a decision, with recruiter-controlled communication.

**Why incumbents would struggle to copy the complete advantage**

Greenhouse, Ashby, Lever and Workable can improve collaboration within their own customer environments. Bullhorn, Loxo, Recruit CRM and Manatal can improve their existing portals. The harder asset would be an interoperable decision history across unrelated employer systems, communication channels and agency relationships.

**Competitive threat:** [Candidately](https://www.candidately.com/product/client-portal), [Moore IQ](https://mooreiq.ai/services/recruiting-os) and [Recruit CRM](https://help.recruitcrm.io/en/articles/1466788-receiving-feedback-from-clients-through-the-online-candidate-link) already address significant portions.

**Defensibility:** Moderate initially. Stronger if the product becomes the established channel through which agencies and clients make hiring decisions.

**Primary success metric:** Median time from submission to an explicit client decision.

**Evidence:** [Agency feedback bottlenecks](https://recruitwithatlas.com/resources/agency-recruitment-report-2026/) · [Client ghosting](https://www.reddit.com/r/RecruitmentAgencies/comments/1m5pivb) · [Weekly updates](https://www.reddit.com/r/RecruitmentAgencies/comments/1xqy7mu/what_goes_in_your_weekly_update_to_a_client_on_an/)

---

## Option 2 — Protect every introduction and reconcile every placement

**Strongest commercial expansion.**

> Know what you introduced, what you earned and what you are owed.

**Who it is for first:** Contingent recruitment agencies, executive-search boutiques and independent recruiters working with split partners.

**The wedge problem:** The recruiter bears the cost of a search but may have incomplete evidence of introduction credit, subsequent hiring, applicable fees or partner entitlements.

**Three features that prove it**

1. **Introduction records.** Candidate authorization, time-stamped submission, applicable agreement, client acknowledgment and previous-contact exceptions.
2. **Placement accounting.** Configurable fee rules, guarantee periods, placement starts, split agreements, commission tiers, invoicing and reconciliation.
3. **Shared settlement records.** Each authorized participant can inspect their portion, payment status, unresolved discrepancies and supporting evidence.

**Why incumbents would struggle to copy the complete advantage**

Employer-side ATS vendors have little direct involvement in the agency's financial arrangements. Agency incumbents can calculate commissions and track invoices, but a neutral service connecting independent agencies, client organizations and external partners would require participation across businesses.

The difficulty would be establishing trusted shared records and agreement workflows across parties using different software.

**Competitive threat:** Very substantial. [Recruit CRM](https://help.recruitcrm.io/en/articles/16000694-backdoor-hire-lost-fee-report), [Bullhorn](https://kb.bullhorn.com/js/Content/JS/Topics/backOfficeCommissionsProfitRecords.htm), [RecruitiFi](https://www.recruitifi.com/platform/billing-payments) and [CloakHire](https://cloakhire.com/pricing) cover meaningful portions of this proposition.

RecruitiFi explicitly markets universal agency terms. Supporting customers' independently negotiated agreements could provide a distinct approach. [RecruitiFi](https://www.recruitifi.com/)

**Defensibility:** Potentially high if multiple parties adopt the shared commercial record. Low if the product remains an internal fee tracker.

**Primary success metric:** Percentage of eligible placement revenue collected and reconciled on time.

**Evidence:** [Disputed prior application](https://www.reddit.com/r/RecruitmentAgencies/comments/1x0luri/how_old_is_too_old_for_a_client_to_claim/) · [Competing agencies](https://www.reddit.com/r/RecruitmentAgencies/comments/1lqrz41/) · [Late payments](https://www.reddit.com/r/recruiting/comments/1u24n37/ontime_payment/)

---

## Option 3 — Run your own recruiting business

**Best direct expression of the independent recruiter vision.**

> Your clients. Your talent network. Your recruiting business.

**Who it is for first:** Experienced agency recruiters becoming independent, fractional recruiters and small recruiting partnerships.

**The wedge problem:** An experienced recruiter leaving an employer loses access to operating infrastructure and must assemble business development, delivery, reporting and administration independently.

**Three features that prove it**

1. **Branded business workspace.** Custom domain, service offerings, client intake, search proposals, agreements and branded candidate presentations.
2. **Multi-client operations.** Isolated client workspaces, consolidated personal task queue, capacity planning, engagement reporting and clean client handover.
3. **Flexible business models.** Contingency, retained search, hourly and recurring engagements, with optional split partnerships, invoices and payment tracking.

**Why incumbents would struggle to copy the complete advantage**

The proposal crosses employer software, agency operations, personal business infrastructure and independent partnerships. A recruiter should be able to operate with clients using Greenhouse, Ashby, Lever or Workable while retaining a separate business workspace.

Agency software vendors are well positioned to imitate much of this. The harder advantage would be accumulated portable operating methods, trusted partnerships and client relationships that the independent recruiter controls.

**Competitive threat:** [Workfully](https://workfully.com/recruiters), [Paraform](https://www.paraform.com/recruiters), [Kolvera](https://www.kolvera.io/) and [Brightwing](https://gobrightwing.com/flexrecruit-network/).

**Defensibility:** Medium. Stronger if customers can bring existing business and freely choose whether to participate in platform-supplied opportunities.

**Primary success metric:** Active paying client engagements per independent recruiter.

**Evidence:** [Freelancer's operating problems](https://www.reddit.com/r/Recruitment/comments/1sp7hsm/solofreelance_recruiters_how_do_you_actually_run/) · [Fractional business consistency](https://www.reddit.com/r/Recruitment/comments/1vnc19f/fractional_ta_consultants_how_long_did_it_take_to/) · [Split partnerships](https://www.reddit.com/r/Recruitment/comments/1qt1jpy/has_anyone_built_a_recruitment_firm_primarily/)

---

## Option 4 — Make every search improve the next one

**Best eventual entry into in-house recruiting.**

> Start every search with the talent and knowledge you already have.

**Who it is for first:** Specialist technical recruiters, executive search firms and internal teams repeatedly hiring similar profiles.

**The wedge problem:** Candidate information becomes stale, rejection reasons lose context and hiring-manager preferences are rediscovered during each new search.

**Three features that prove it**

1. **Living candidate relationships.** Permissioned profile updates, recruiter relationships, previous interactions, preferences and availability.
2. **Search calibration.** Show recruiters examples previously approved or rejected by the hiring manager, the underlying reasons and changes in requirements.
3. **Evidence-based rediscovery.** Explain why someone is relevant now, what changed since the last conversation and who is best positioned to reconnect.

**Why incumbents would struggle to copy the complete advantage**

The potentially valuable asset is historical context and candidate participation accumulated across multiple searches. That advantage depends on collecting high-quality information that existing systems may not capture consistently.

Gem, Ashby, Loxo and Recruit CRM have substantial advantages in their installed customer bases and existing candidate data. They could reproduce many individual features.

**Competitive threat:** Particularly high from [Gem's AI Rediscovery](https://help.gem.com/external/gem-ai-rediscovery-overview-getting-started).

**Defensibility:** Weak if implemented as semantic search. Potentially stronger with ongoing candidate participation and reliable longitudinal feedback.

**Primary success metric:** Percentage of qualified shortlists generated from existing relationships, followed by actual interview and placement conversion.

**Evidence:** [Kelli Hrivnak's database experience](https://www.linkedin.com/posts/kellihrivnak_some-recruiters-are-out-here-sourcing-on-activity-7444360460688310272-e0vV) · [Circle's calibrated sourcing](https://matchr.io/podcast/ai-can-source-it-cant-close-ian-carroll-circle)

---

## Option 5 — Infrastructure for building hiring businesses

**Best long-term platform positioning.**

> Launch a hiring business on infrastructure that already handles the recruiting work.

**Who it is for first:** Recruitment networks, specialized talent communities, vertical job platforms, embedded recruiting services and software companies adding hiring capabilities.

**The wedge problem:** Each new hiring business needs to implement repeated functions such as candidate records, roles, applications, permissions, communications, payments and external workflows.

**Three features that prove it**

1. **Programmable hiring infrastructure.** APIs, webhooks and SDKs for candidates, organizations, opportunities, applications, interviews and placements.
2. **Embeddable and white-label experiences.** Candidate portals, recruiter workspaces, job pages and client decision interfaces with configurable branding.
3. **Commercial infrastructure.** Agreements, introduction attribution, fee schedules, revenue sharing and settlement integrations.

**Why incumbents would struggle to copy the complete advantage**

Existing ATS vendors can expose APIs. Greenhouse already has [developer infrastructure](https://developers.greenhouse.io/).

A more difficult undertaking is supporting third parties whose entire hiring product, customer experience, tenancy model and commercial workflows depend on the platform.

The strategic advantage would come from developer adoption, reusable integrations and third-party businesses operating on the infrastructure.

**Competitive threat:** [RAMP Global](https://ramp.global/infrastructure-for-hiring), [VONQ](https://www.vonq.com/eqo-hapi/) and existing white-label recruiting products.

**Defensibility:** Potentially high after adoption, with substantial execution risk beforehand.

**Primary success metric:** Number of independent businesses generating successful hiring or placement events through the platform.

**Evidence limitation:** I found stronger evidence that recruiters need operating software than evidence that developers are actively seeking a comprehensive headless hiring platform. Demand for this exact offering remains **[unverified]**.

---

# 7. Which positioning should we choose?

## Strategic comparison

Scores are research judgments on a five-point scale. **[unverified]**

| Positioning | Pain intensity | Willingness to pay | Initial differentiation | Long-term defensibility | Ease of entry |
|---|:---:|:---:|:---:|:---:|:---:|
| Client decisions and submissions | 5 | 4 | 3 | 4 | 5 |
| Introduction credit and placement revenue | 5 | 5 | 4 | 5 | 3 |
| Independent recruiter business | 4 | 3 | 4 | 4 | 4 |
| Living talent relationships | 4 | 4 | 2 | 4 | 3 |
| Infrastructure for hiring businesses | 3 | 4 | 4 | 5 | 2 |

I would combine options **1, 2 and 3 in that order**, with an architecture that eventually enables option 5.

The sequence matters.

- **Client decisions** create a reason to use the product every day.
- **Placement revenue** creates a reason for the owner to pay.
- **Independent business infrastructure** creates a reason to run the wider business on the platform.
- **Developer infrastructure** allows someone else to build a specialized business using what has already been proven.

## Recommended initial positioning

> **Run every search from first introduction to paid placement.**
>
> Bring candidates, clients, feedback, interviews and fees into one recruiting workspace. Work with the tools your clients already use.

**[unverified positioning proposal]**

I would use *Hiring OS* as the category descriptor underneath that promise.

---

# 8. Product architecture and launch sequence

## Phase 1 — Own the submission

**[unverified recommendation]**

Start with a product that can deliver value without a full ATS migration.

Build:

- Candidate and client import.
- Branded interactive submissions.
- Client feedback and decision capture.
- Three-party scheduling.
- Outstanding decisions and follow-ups.
- Weekly client reports generated from confirmed activity.
- Recruiter-approved candidate updates.

Allow agencies to continue using their incumbent ATS.

**Validation question:** Does the product materially shorten the time it takes to get a usable client decision?

## Phase 2 — Own the commercial outcome

Add:

- Agreements and versioned commercial terms.
- Introduction attribution.
- Placement and start-date tracking.
- Fees, guarantees and replacement conditions.
- Internal commission plans and external splits.
- Invoicing and accounting integrations.
- Reconciliation and payment visibility.

**Validation question:** Do agency owners rely on the product to explain expected revenue, payment exceptions and partner obligations?

## Phase 3 — Own the recruiting business

Add:

- Business development and opportunity tracking.
- Candidate sourcing and rediscovery.
- Talent communities.
- Job distribution and source performance.
- Branded recruiter websites.
- Fractional client workspaces and recurring engagements.
- Recruiter-defined AI workflows.

**Validation question:** Do customers voluntarily retire other software because the product operates their business effectively?

## Phase 4 — Enable others to build

Expose:

- Public APIs and webhooks.
- Embedded components.
- Multi-tenant provisioning.
- White-label experiences.
- Workflow templates and extensions.
- Optional partner and specialist networks.

**Validation question:** Can an external operator launch a differentiated hiring service without rebuilding the underlying recruiting infrastructure?

## The data model should anticipate the complete vision

```text
Organization ── Commercial agreement ── Engagement
      │                                      │
   Contact                              Job / mandate
                                             │
Person ─── Relationship ─── Application / consideration
                                             │
                                     Introduction
                                             │
                                  Decision / interview
                                             │
                                       Placement
                                             │
                                  Invoice / collection
                                             │
                                  Commission / split
```

**[unverified architecture proposal]**

Every object should support historical events, permissions, external references and audit information.

A person can have several relationships, applications and introductions. A placement can have multiple commercial participants. A job can have multiple openings and distribution destinations.

Those distinctions are essential to the proposed business model.

---

# 9. What I would validate before building the full OS

**[unverified research plan]**

Recruit approximately 30 participants across four groups:

| Participants | What to investigate |
|---:|---|
| 10 agency owners | Lost fees, margins, commissions, collection and software purchasing |
| 8 agency recruiters | Client feedback, submissions, daily administration and sourcing |
| 6 independent or fractional recruiters | Client acquisition, operating costs, capacity and handover |
| 6 internal recruiters or TA leads | External agency collaboration, reporting and rediscovery |

Ask them to demonstrate actual workflows using redacted information.

### Interview prompts

1. Show me the last candidate you submitted. Where did every subsequent communication happen?
2. Show me a search where the client stopped responding. When did you realize it had stalled?
3. Open the spreadsheet you maintain alongside your recruiting software. What would break if you deleted it?
4. Show me the last placement you invoiced. How did you calculate who was owed what?
5. Tell me about the last disputed introduction or duplicate candidate.
6. Show me the last time you found someone in your own database who was suitable for a new role.
7. Which recruiting task did you use ChatGPT for yesterday?
8. If you changed your ATS tomorrow, what information or operating history would you be afraid of losing?
9. Which client information do you need to keep separate from your own recruiting records?
10. Which of these problems have you actually paid someone to solve?

### Evidence that should change the strategy

| If research reveals… | Response |
|---|---|
| Clients refuse to interact through any new interface | Prioritize email-native decision capture. |
| Agencies rarely experience financially meaningful attribution disputes | Deprioritize fee protection as the primary wedge. |
| Existing portals already solve most client coordination problems | Explore commercial reconciliation and partnership workflows first. |
| Independents prioritize access to mandates above operational software | Evaluate a demand marketplace or partner distribution model. |
| Fractional recruiters cannot obtain permission to connect client systems | Focus on client-controlled workspaces and handover. |
| Customers will not pay before replacing their ATS | Reassess the integration-first entry strategy. |

---

# Final assessment

The strongest opportunity is building software around **the relationships and transactions that cross organizational boundaries**.

Recruiters repeatedly describe work that requires coordination with hiring managers, candidates, clients, independent partners and finance teams. The quantitative evidence on fragmentation and client delays supports that direction. [Aptitude Research](https://www.aptituderesearch.com/five-years-later-we-are-revisiting-the-recruiter-experience/) · [Atlas](https://recruitwithatlas.com/resources/agency-recruitment-report-2026/)

The difficult competitive reality is that almost every individual feature under consideration already exists somewhere. Recruit CRM, Bullhorn, Gem, Paraform, Workfully and RecruitiFi are especially important to study.

**My strategic bet [unverified]** is that the defensible product will become the shared infrastructure through which recruiters introduce candidates, obtain decisions, complete placements and conduct business together.

Start with the submission. Follow it through to the money. Build the wider hiring OS around that proven workflow.