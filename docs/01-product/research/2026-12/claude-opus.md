# Recruiter voices and "hiring OS" positioning research

Research date: 2026-12-22. Builds on `docs/01-product/market-and-competitive-research.md` (Nov 2026) and
`docs/01-product/prd.md`. Does not repeat their table stakes (Mobley, Kistler, job-board API closures,
fraud detection being standard, hidden text, self-preference bias).

## 0. Bottom line

1. Recruiters do not describe screening as their problem. They describe **volume of junk and fakes**,
   **clients who go silent**, **tools that do not match the day**, and **money and credit disputes**
   (who owns the candidate, who gets the split). The current PRD leads with evidence-cited scoring.
   Recruiters on Reddit are openly hostile to "AI screening" as a pitch (§5.2), so scoring works
   better as an ingredient than as the headline.
2. Every ATS has a "shadow system" next to it: WhatsApp, Excel, LinkedIn inbox, notebooks, and now
   a general-purpose LLM wired to the ATS over MCP. One recruiter put it as: "you can tell how good an
   ats is by how small the shadow system around it is" (§3).
3. The thing nobody owns is the **commercial record of a recruiting business**: introductions with
   timestamps, ownership windows, fee terms, splits, guarantees, invoices. Agencies fight over it in
   threads and keep billing in a separate tool. Marketplaces such as Paraform own that record for their
   own network only.
4. Recruiters are already building their own AI layer: Claude or ChatGPT connected to the ATS over MCP,
   with morning digests of stalled candidates and intake-to-scorecard drafting. The AI moat is moving
   **out** of the ATS. The defensible asset is being the system of record those agents run on, with
   approvals and audit.
5. Five positioning options are in §7. My recommendation: lead with a **deal ledger plus client
   workspace for independent and boutique agencies (1–10 recruiters)**. Treat fraud and identity as the
   trust layer, open agent access as the platform layer, and a recruiter-owned split network as the
   later network effect.

## 1. Method and caveats

- **Reddit, first-hand.** I read about 30 threads from r/recruiting, r/Recruitment,
  r/RecruitmentAgencies, r/recruitinghell and r/agency through a Reddit data provider: full post plus
  comments, not snippets. The quotes below are verbatim from those comments. Where I saw only a
  search snippet, I say so.
- **Reviews.** G2, Capterra and Software Advice were read through search summaries, not page by page.
  Treat them as *(secondary)*.
- **Not covered: X/Twitter and LinkedIn posts.** Searches returned no usable LinkedIn or X recruiter
  posts, so this is a gap, not a finding.
- **Bias.** Reddit skews negative, and many replies are vendor shills: I excluded anything that is
  plainly a vendor plug. Several survey statistics come from vendors (Pin, Truffle, Bullhorn, Checkr)
  and are marked as such.
- **Ranking.** The frequency and severity ranking in §2 is my qualitative judgement from the threads
  sampled. The only quantitative frequency source is Truffle's analysis of r/recruitinghell, which
  covers candidates, not recruiters.

## 2. Recurring day-to-day problems, ranked

F = how often it came up across threads and reviews. S = cost to the business when it happens.

| # | Problem | Who | F | S | Evidence |
|---|---|---|---|---|---|
| 1 | **Junk and fake applicants at volume.** AI-tailored resumes that echo the job description back, identity swaps on video, proxy interviewers | Tech staffing, remote roles, in-house tech | Very high | Very high | See 2.1 |
| 2 | **The shadow system.** Real coordination happens in WhatsApp, LinkedIn, Excel and email; the ATS gets a delayed copy | All | Very high | Medium | See §3 |
| 3 | **Clients and hiring managers go silent** after a submittal | Agency, split networks | High | High: wasted search hours, lost candidates | See 2.2 |
| 4 | **Slow, click-heavy, bad parsing**, broken integrations, hidden implementation cost | Agency (Bullhorn), in-house (Greenhouse, Workday) | High | Medium to high | See 2.3 |
| 5 | **Candidate ownership disputes**: "already applied", double submissions, splits gone wrong | Agency, independents | Medium | High: the fee itself | See §4.2 |
| 6 | **Reporting needs a spreadsheet.** The ATS cannot show the number the desk runs on | In-house TA, agency desks | Medium | Medium | See 2.4 |
| 7 | **Distribution economics.** Applicants drop after moving to an ATS; Indeed caps and charges | SMB in-house, light industrial | Medium | High for volume hiring | See 2.5 |
| 8 | **Submittal busywork**: reformatting resumes into the agency template, stripping contact details | Agency | Medium | Low to medium | See §4.1 |
| 9 | **Business development and email deliverability**: campaigns land in spam, "they all suck for bd" | Agency, independents | Medium | High for new firms | See 2.6 |
| 10 | **Candidate side**: how rejection is delivered, and ghosting | Candidates; brand risk for agencies | High among candidates | Medium | See 2.7 |

### 2.1 Junk and fakes

- A five-year tech staffing shop describes the pattern: the "same recycled too good to be true resume
  structure specifically tailored for our JD … then you get them on camera and the whole thing falls
  apart. face doesn't match, story changes"
  ([r/recruiting, May 2026](https://www.reddit.com/r/recruiting/comments/1tc3dvd/anyone_else_drowning_in_fake_candidates_for_us/)).
- The top reply in that thread (132 points) blames keyword matching: "This is what happens when you
  stop giving average joes a chance and start treating people like a pile of keywords. They've turned
  the whole thing against you"
  ([comment](https://www.reddit.com/r/recruiting/comments/1tc3dvd/comment/oll9rgi/)).
- Another recruiter in the same thread: "It's nonstop now … sub vendor companies making one resume after
  another … feels like at least 90% of t[hem are fake]"
  ([comment](https://www.reddit.com/r/recruiting/comments/1tc3dvd/comment/oltknyw/)).
- An in-house tech employer has retreated to known channels: "We've basically ended up only hiring from
  referral or from internal sourcing at this point"
  ([r/recruiting, Jan 2026](https://www.reddit.com/r/recruiting/comments/1qk2d4u/comment/o14erwh/)).
- What recruiters actually do about it: camera on for every screen; "BrightHire to record interviews …
  verify that the same person is participating in each stage"
  ([comment](https://www.reddit.com/r/recruiting/comments/1qk2d4u/comment/o14t0bn/)); "Recruiters check
  videos to make sure it's the same person showing up to each interview. We catch 2-3/week"
  ([comment](https://www.reddit.com/r/recruiting/comments/1qk2d4u/comment/o13v4rv/)); checking LinkedIn
  account age; trick screening questions; asking candidates to wave a hand in front of their face.
- Numbers, all from vendors. Pin's in-app survey (475+ recruiters, Apr–Oct 2026): 22.4% have confirmed a
  deepfake or identity swap; 23.2% do no identity verification; 83% have hired fully remote without
  meeting in person. Human deepfake detection accuracy for video is 57.31% (meta-analysis cited by Pin)
  ([Pin](https://www.pin.com/blog/deepfake-candidate-report/)). Checkr 2026: 40% of 3,000 US managers have
  interviewed someone using a fake identity, and 44% have no written post-hire identity process (via Pin).

**Product reading.** The pain is not detection alone. It is **continuity**: being sure the person at
the screen, the client interview and day one are the same human. Agencies carry extra risk because
they present the candidate to a client under their own brand.

### 2.2 Silence from clients and hiring managers

- "Client Managers, is anyone else struggling with clients ghosting? It's not just one here and there,
  it is the majority of clients for me … regarding submission feedback and interviews." The poster
  added that it happens "more so after submissions"
  ([r/RecruitmentAgencies](https://www.reddit.com/r/RecruitmentAgencies/comments/1m5pivb/client_ghosting/)).
- The best-practice reply is about format, not effort: emailing candidates one at a time means clients
  "quickly zone out after mentally clocking your emails as spam"; send a consolidated list, and make the
  client fill in an intake form as a commitment signal
  ([comment](https://www.reddit.com/r/RecruitmentAgencies/comments/1m5pivb/comment/n4tw9om/)).
- Split-fee networks fail the same way: "Lack of commitment from the end client to provide prompt
  feedback … sometimes you don't even get notified [the role closed]"
  ([r/RecruitmentAgencies](https://www.reddit.com/r/RecruitmentAgencies/comments/1jqqile/split_fee_networks/)).
- On Paraform: "I've turned in three applicants … all three were rejected. None of the hiring managers
  gave satisfactory feedback. It was always just one line"
  ([r/Recruitment](https://www.reddit.com/r/Recruitment/comments/1sst7bl/comment/owelubd/)).
- Client portals already exist (Zoho Recruit; Candidately, which integrates with Bullhorn): "Clients open
  it, view the profiles, leave comments, and move things forward right in there … no chasing feedback"
  ([r/recruiting](https://www.reddit.com/r/recruiting/comments/1kqgyut/comment/mth0mlx/);
  [Zoho](https://help.zoho.com/portal/en/community/topic/introducing-client-portal-for-recruitment-agencies-its-everything-youve-been-asking-for)).
  **A portal alone is table stakes, not a wedge.**

### 2.3 Slow, clunky, hidden costs

- Bullhorn, from a founder nine months into a new agency: "nightmarishly slow … They mislead you about
  implementation costs … The indeed integration is absolute garbage and 60-70% of the time you will get
  billed for applicants that are not actually sent to your CRM … resume parsing is terrible"
  ([r/RecruitmentAgencies, 31 points](https://www.reddit.com/r/RecruitmentAgencies/comments/1foqtfr/if_youre_thinking_about_starting_an_agency_do_not/)).
  A reply: "They continuously increase licensing costs without providing any added value."
- Capterra and G2 on Bullhorn *(secondary)*: "You need to go to several areas to do one small thing";
  "I still do all emailing out of Outlook"
  ([Capterra](https://www.capterra.com/p/140531/Bullhorn-Recruiting-Software/reviews/)).
- Greenhouse on G2 *(secondary)*: "everything takes many clicks, with no keyboard shortcuts"; "Navigation
  Difficulty" is tagged in 175 reviews ([G2](https://www.g2.com/products/greenhouse/reviews)).
- Loxo on G2 *(secondary)*: slow performance and a weak mobile experience
  ([G2](https://www.g2.com/products/loxo/reviews)). On Reddit, one user said: "lots of features in
  areas we don't use, lack of polish in core features that we do use"
  ([r/recruiting](https://www.reddit.com/r/recruiting/comments/1kddzkv/comment/mqmnmu9/)).
- Ashby: "besides the reporting being devilishly complicated, it's a fine tool"
  ([r/recruiting](https://www.reddit.com/r/recruiting/comments/1mdwb5v/comment/n659cti/)).
- The cynical consensus: "If your ats is not annoying it means you are not using it enough" (17
  points, [same thread](https://www.reddit.com/r/recruiting/comments/1mdwb5v/comment/n651ez5/)).

### 2.4 Reporting through spreadsheets

- "excel because the ats report never shows the one number the desk runs on"
  ([r/RecruitmentAgencies, Jul 2026](https://www.reddit.com/r/RecruitmentAgencies/comments/1ulbc9r/comment/ov2uj78/)).
- In-house teams on Workday and Greenhouse feed requisitions into Google Sheets and add manual columns
  (priority, kick-off date, time to kick-off). A Workable user: "We can pull reports from the ats but it
  doesnt put it into an easy to read spreadsheet." Another: "Our ATS is useless so in my 'spare' time
  I'm trying to build my own solution"
  ([r/recruiting](https://www.reddit.com/r/recruiting/comments/1jicoqp/how_did_you_build_your_dashboardreporting_to/)).

### 2.5 Distribution economics

- An SMB with licensed professionals in 8 cities moved to BreezyHR after Indeed capped free posts at 3.
  Applicants per posting fell from 10–20 to 0–2. Replies point at friction in the apply flow, forced
  profile creation, and whether Indeed Apply keeps candidates in the ATS: "the issue with this is the
  candidate is not in the system." Another: "having to manually add every application to our ATS is not
  helping my feelings"
  ([r/recruiting, Mar 2026](https://www.reddit.com/r/recruiting/comments/1rzylhp/big_drop_in_applicants_since_switching_to_an_ats/)).
- A recruitment marketer in the same thread says moving off an antiquated ATS gave "a 40% uptick in our
  applicants … purely based on how that ATS structures it's Job Posting data"
  ([comment](https://www.reddit.com/r/recruiting/comments/1rzylhp/comment/obs8qdm/)). That supports the
  existing Job Board Hub plan (PR-J1, PR-J6). Hiring.Cafe was named as a free, growing source.

### 2.6 Business development and deliverability

- Loxo campaigns: "The campaigns MESSED up my email delivery in general"; "they do not throttle outgoing
  emails – which is a big issue when doing BD"; "loxo isnt bad, they all suck for bd"
  ([r/recruiting](https://www.reddit.com/r/recruiting/comments/1kddzkv/shopping_for_an_atscrm_for_my_small_agency_3/)).
- Bullhorn: mass email "often go[es] to the candidates spam folder" *(Capterra, secondary)*.
- Solo recruiters run business development in Apollo, Sales Navigator and HubSpot, outside the ATS
  ([r/Recruitment](https://www.reddit.com/r/Recruitment/comments/1uxbwnc/looking_to_start_my_own_agency_what_tools_are/)).

### 2.7 Candidate side, as brand risk for agencies

Truffle (an AI screening vendor) classified all 20,973 r/recruitinghell posts from January to June 2026.
Top themes: rejection experience 15.5%, ghosting 9.5%, "application black hole" 6.6%, AI in hiring 4.2%.
The report says the top grievance "is how rejection gets delivered", and that candidates object narrowly
to being screened by an automated system with no human to appeal to
([Truffle](https://hiretruffle.com/reports/recruiting-complaints-2026)). Bullhorn's 2026 Talent Trends
reports that loyalty reaches 89% when candidates are satisfied with recruiter speed *(vendor,
[Bullhorn](https://www.bullhorn.com/uk/resources/grid-2026-talent-trends-report/))*.

## 3. Workarounds, and the opportunity in each

| Workaround | Why they do it (their words) | Opportunity |
|---|---|---|
| **WhatsApp, phone** | "whatsapp because candidates actually answer there" ([link](https://www.reddit.com/r/RecruitmentAgencies/comments/1ulbc9r/comment/ov2uj78/)). Several 2026 stacks listed only "Emails, WhatsApp, Phone, ChatGPT" ([link](https://www.reddit.com/r/RecruitmentAgencies/comments/1v1g68h/comment/oyo74af/)) | Capture conversations in the timeline without making recruiters change channel: a WhatsApp Business connector plus a log-a-call action. The constraints are consent and the WhatsApp Business terms. |
| **Excel or Sheets** | The ATS report does not show the desk's number (§2.4) | Desk metrics recruiters define themselves, plus a live Sheets export. Do not try to replace the spreadsheet. |
| **LinkedIn Recruiter inbox, Trello, OneNote, a whiteboard** | "I was drowning in LinkedIn messages, so I set up a Trello board"; "One Note. Create tabs for each role" ([link](https://www.reddit.com/r/recruiting/comments/1oj3jz7/does_anyone_have_a_recommended_way_to_keep_track/)) | A pre-pipeline "talking to" stage, so a candidate can be tracked before they are a submittal |
| **Manual profile entry** | "so annoying having to add everybody manually to ATS with all their info every time you source new leads" ([link](https://www.reddit.com/r/RecruitmentAgencies/comments/1ulbc9r/comment/ov90i80/)) | One-click capture with the candidate's consent. No scraping, per the PRD. |
| **Claude or ChatGPT wired to the ATS over MCP** | "using claude with a connection to my ATS … pull information as needed"; "Ask it each morning for candidates who haven't heard from you in 5 days, grouped by req"; "turn the transcript into a short scorecard" ([link](https://www.reddit.com/r/recruiting/comments/1xxq1pf/how_are_yall_using_ai_to_help_with_your_workload/)). Another agency uses Coresignal plus Claude over MCP, n8n and HubSpot ([link](https://www.reddit.com/r/RecruitmentAgencies/comments/1v1g68h/comment/p8xjaoz/)) | **Be the best system of record for the user's own agents**: tenant-scoped MCP, every send waits in an approval queue, a full audit trail. Recruiters already raise GDPR when pasting CVs into chatbots ([link](https://www.reddit.com/r/recruiting/comments/1xxq1pf/comment/19sqyrc88orgk/)). |
| **Separate billing tool** | "One thing I keep outside is the billing tool" ([link](https://www.reddit.com/r/RecruitmentAgencies/comments/1ulbc9r/comment/ow3xr1s/)) | A deal ledger: placement, fee, split, guarantee, invoice status |
| **Notion, Airtable, HubSpot free, Sheets for solos** | "paying $150+/mo for loxo when you have 0 candidates is just 'procrastination by software'" (snippet, [r/agency](https://www.reddit.com/r/agency/comments/1q96jyc/whats_the_best_solo_recruiting_tech_stack_to_use/)); "I would advise against getting a CRM at the beginning" ([link](https://www.reddit.com/r/Recruitment/comments/1uxbwnc/comment/oxs7uwb/)); "I do like Loxo, but for 199 dollars a month I don't like it that much" ([link](https://www.reddit.com/r/Recruitment/comments/1uxbwnc/comment/oy9hdrw/)) | A free or near-free tier for solo recruiters that grows with placements. Price is the objection, not features. |
| **Custom GPTs and Allsorter for resume formatting** | "Create your own GPT … upload your own perfect CV and template"; Allsorter is "the bane of my existence" ([link](https://www.reddit.com/r/recruiting/comments/1kqgyut/resume_formatting_for_client_submittals/)) | Client-branded, anonymised submittal packs generated from the parsed fact record. Cheap to build, and a daily win. |
| **Calendly, email cascades** | "Calendly is game changing … 4 to 5x more meetings" ([link](https://www.reddit.com/r/recruiting/comments/1nje56u/comment/nepwxl6/)) | Plain automation beats AI here. Ship scheduling links and sequenced follow-ups. |

## 4. Agency, independent and fractional pain

### 4.1 Client updates and submittals

- Clients ignore drip emails; consolidated weekly lists get read (§2.2). That supports the weekly client
  update already in the repo (commit `21c1789`, IATS-268) and the "why a client passed" record (commit
  `6d46cf1`).
- Reformatting submittals is hated but often required (§3). Internal recruiters say it makes "0
  difference to me" ([link](https://www.reddit.com/r/recruiting/comments/1kqgyut/comment/mtf04lh/)), so
  automate it and do not over-invest.
- VMS and MSP programmes (Fieldglass, Beeline, Workday): "some feel like they're built to punish
  recruiters"; Beeline is "painful to work with if your CRM software is outdated"; access reportedly
  costs about $10k a year
  ([r/recruiting](https://www.reddit.com/r/recruiting/comments/1oziy7c/recruiters_which_vms_platforms_do_you_actually/)).
  An IT staffing agency names MSP linkage to Fieldglass as a hard requirement
  ([link](https://www.reddit.com/r/recruiting/comments/1in6yvj/crmats_advice/)). **[unverified]**: how
  VMS integration APIs actually work and what access to them costs.

### 4.2 Candidate ownership and splits

- "Already applied" claims are rising as candidates mass-apply with AI: "candidates being able to
  generate CV easily using AI … send to 500 companies, never remember … that's it for the ownership."
  One recruiter's terms: the client "must have had a documented discussion with the candidate about the
  specific role in the last 3 months." Others say "candidate ownership for either side is 1 year." Some
  in-house teams count "an unanswered LinkedIn InMail as internal TA ownership"
  ([r/Recruitment, Sep 2026](https://www.reddit.com/r/Recruitment/comments/1wfrf4h/recruiter_advice_on_candidate_ownership_when/)).
  A commenter mentions a legal case on "effective introduction" **[unverified]**.
- Split deals break down on trust and record-keeping. A split partner placed a shared candidate with a
  different client and then claimed "he has that candidate in his database." The thread's advice is
  "put it in your agreement"
  ([r/RecruitmentAgencies](https://www.reddit.com/r/RecruitmentAgencies/comments/1hh4zfs/split_fee_recruiters_how_do_you_handle_candidates/)).
- Splits are a real business model. From an independent six months in: "inbound collaboration requests
  from other agencies are currently more consistent than winning net-new clients." Replies are sceptical:
  "A few companies popped up that were meant to enable this. Most if not all have closed … Agency 1
  keeps the good fillable work"; "generally done on trust, and won't really scale." One recruiter
  reportedly bills $300–400k a year purely from splits on Top Echelon
  ([r/Recruitment, Feb 2026](https://www.reddit.com/r/Recruitment/comments/1qt1jpy/has_anyone_built_a_recruitment_firm_primarily/)).
- Split networks (BountyJobs, Reflik, RecruitiFi): "Payment terms are trash garbage filth"; "Any time a
  client points to bountyjobs we lose their number"
  ([link](https://www.reddit.com/r/RecruitmentAgencies/comments/1jqqile/split_fee_networks/)).

### 4.3 Fees and placements

I found no first-hand thread about perm fee or invoice tracking itself; searches returned noise. The
only direct signal is that billing sits outside the ATS (§3). Commission structures run on margin
percentages for contract roles and fee percentages for perm
([link](https://www.reddit.com/r/recruiting/comments/1d9bzom/agency_recruiter_whats_your_commission_structure/),
snippet). Contract placements need capital or factoring to pay contractors before the client pays: "I
wouldn't have the capital to pay contract staff before being reimbursed"
([link](https://www.reddit.com/r/Recruitment/comments/1uxbwnc/comment/oxrtu6n/)). **[unverified]**: how
incumbents handle perm fee and guarantee tracking. Check Bullhorn, Loxo and Recruit CRM placement
modules before claiming a gap.

### 4.4 Independents and fractional recruiters

- Business development is relationship-led: "BD comes through real conversations and trust. Not
  platforms" (18 years solo); "My BD is providing a good service"
  ([r/Recruitment](https://www.reddit.com/r/Recruitment/comments/1w4x13z/anyone_here_doing_freelance_recruitment/)).
- Marketplaces as a source of roles: Paraform raised a $40M Series B in March 2026, $65M in total
  ([Paraform](https://paraform.com/blog/series-b), [Axios](https://www.axios.com/pro/all-deals/2026/03/18/paraform-ai-recruiting-series-b)).
  Recruiter sentiment is split. Against: "flooded with people cos playing as recruiters"; "Junk in, junk
  out"; "got zero feedback on candidates … got bumped off. They still spam me"; scepticism about a $10k
  monthly retainer contract. For: "I just did a $35k placement via paraAI. My 11th one on the platform"
  ([thread 1](https://www.reddit.com/r/Recruitment/comments/1sst7bl/is_paraform_actually_legit_would_love_to_get_an/),
  [thread 2](https://www.reddit.com/r/recruiting/comments/1u2jcr3/is_this_proof_that_paraform_have_been_using/),
  [thread 3](https://www.reddit.com/r/RecruitmentAgencies/comments/1jqqile/comment/nqp7gq0/)).
- Fractional recruiters working inside a client's ATS: no first-hand material found. Dover argues that
  a separate tracker removes the visibility that makes fractional work useful *(vendor,
  [Dover](https://www.dover.com/blog/ats-with-fractional-recruiter-guide))*. **Gap.**

## 5. AI in recruiting in 2026: what helps and what is noise

### 5.1 Where recruiters say it helps

All of these are assistive, drafting or recall tasks
([thread](https://www.reddit.com/r/recruiting/comments/1xxq1pf/how_are_yall_using_ai_to_help_with_your_workload/)):

- Call transcription and summaries for the ATS
- Turning a rambling intake call into a scorecard and knockout questions
- Boolean string variations, though some think this should be a basic skill
- Morning lists of stalled candidates
- Comparing top resumes side by side
- First drafts of job descriptions and outreach

Sourcing tools named positively: Juicebox and Pin ("LinkedIn search function has tanked"), and AI note
takers ([link](https://www.reddit.com/r/recruiting/comments/1nje56u/comment/neptdbq/)). One recruiter is
more sceptical: "the vast majority doesn't actually make me any more productive … AI outreach never
lands" ([link](https://www.reddit.com/r/recruiting/comments/1xxq1pf/comment/19t2kj6pa5eyo/)).

### 5.2 Where it is noise

- A 13-year recruiter's post, upvoted 96 times: "Are we supposed to replace our first round screen with
  your AI asking generic questions? Then spend the same amount of time watching the video? … Even an
  entry level recruiter can filter and screen resumes." The top reply (28 points) comes from an agency
  owner: "The more other companies add technology to their process, the more popular we have become"
  ([r/recruiting](https://www.reddit.com/r/recruiting/comments/1nje56u/ai_recruitment_companies_are_annoying/)).
- AI interviews: at one Fortune 100 company, junior candidates "had to basically beg them to take it …
  trouble maintaining a 50% success rate [completing it]"
  ([link](https://www.reddit.com/r/recruiting/comments/1u2jcr3/comment/or1ty4t/), one anecdote). A
  candidate reports that AI recruiters booked phone calls that never came
  ([link](https://www.reddit.com/r/recruiting/comments/1nje56u/comment/nfo26ir/)).
- AI ranking: "It ranked people without the jd keywords higher than people with the keywords … I
  decided to view all 750 candidates one-by-one"
  ([link](https://www.reddit.com/r/recruiting/comments/1j35vqc/comment/mfytbo1/)). Another recruiter
  rejects careless AI resumes because the model "left the name of our product … under responsibility."
- On ParaAI: "Keyword matching resumes to job descriptions. Truly innovative"
  ([link](https://www.reddit.com/r/recruiting/comments/1u2jcr3/comment/or4qgkb/)).
- Volume: "every role has over 700 applicants and we filter it down to 75"
  ([link](https://www.reddit.com/r/recruiting/comments/1j35vqc/comment/mfzllbe/)).
- Bullhorn's survey claims that top firms are 4x more likely to use AI and that 55% of firms say AI
  screening improved KPIs by more than 25% *(vendor, [Bullhorn](https://www.bullhorn.com/news-and-press/press-releases/bullhorn-grid-report-staffing-firms-using-ai-see-stronger-growth-faster-placements/))*.
  That contradicts the Reddit sentiment, so treat both with caution.

**Implications for the PRD.** "AI drafts, people decide" (PRD §7) matches what recruiters want. But
pitching "AI ranks your applicants" walks into the most hostile reaction in the data. Reposition the
assessment as **triage against fakes and junk, with evidence**: "these 40 of 700 have verifiable
evidence for the must-haves; these 90 look templated or echo the job description". That is a problem
recruiters already say they have.

## 6. Who claims "OS" or "platform", and their real wedge

| Player | Claim | Actual wedge | Gap we can use |
|---|---|---|---|
| **Recruiterflow** | "AI-first operating system for your Search & recruiting business" ([site](https://recruiterflow.com/)); about $149 per user per month; 1,700+ customers *(own claims)* | Agency CRM plus automation; its own guide says its strength is "conversational orchestration rather than full recruiting system coverage" ([blog](https://recruiterflow.com/features/recruiting-automation)) | No deal ledger or network shown **[unverified]** |
| **Loxo** | "Talent Intelligence Platform"; an agent workforce launched in Aug 2026; MCP connector and API ([Loxo](https://loxo.co/ai-agents-for-recruiters)) | Built-in people database (800M–1.2B, sources disagree) plus ATS and CRM for direct hire and executive search | Price for solos ($150–260 per month is a common complaint); deliverability; "features we don't use" |
| **Atlas** | "CRMx": CRM, ATS and agents ([Atlas](https://recruitwithatlas.com/blog/crmx/)); "from $599 per employee per month" *(review site)* | Context-rich CRM for search firms | Expensive; few independent reviews |
| **Gem** | "AI-first all-in-one" ([Gem](https://www.gem.com/blog/allow-us-to-re-introduce-ourselves-say-hello-to-the-only-ai-first-all-in-one)); from $135 per month for startups | Sourcing and CRM, with the ATS added later. A G2 reviewer said in Jan 2026 the ATS "is still very early stage" ([G2](https://www.g2.com/products/gem/reviews)) | In-house only; no agency or client model |
| **Bullhorn** | Recruitment Cloud plus Amplify agents | Installed base, VMS and pay-and-bill ecosystem | Hated by small agencies (§2.3); cannot ship a modern core quickly without breaking that installed base |
| **Paraform** | "Agentic hiring platform", a recruiter marketplace; $65M raised | Demand side: startup roles. ParaAI matches; the sourcing recruiter keeps credit ([comment](https://www.reddit.com/r/recruiting/comments/1u2jcr3/comment/oqxwpf6/)) | Client-first; quality and feedback complaints; the recruiter's book of business stays locked in the platform |
| **LinkedIn Hiring Assistant** | Agent inside Recruiter, sold to agencies through RPS+ ([LinkedIn](https://business.linkedin.com/hire/staffing-agency-tools)) | The data monopoly | Not a system of record for clients, fees or ownership |
| **Mercor** | $750M at a $20B valuation, Nov 2026 ([techstartups](https://techstartups.com/2026/11/11/mercor-raises-750m-at-20b-valuation-doubling-its-worth-in-just-over-a-year-with-backing-from-nvidia-salesforce)) | Mostly experts for AI training labs, not general recruiting | Not a direct competitor; shows that "talent marketplace" capital flows to AI-lab demand |
| **Small "OS" launches** | Perfectly (YC W26, "AI-native recruiting OS", team of 3); HyringOS; Dr.Job; EzRecruit.ai (India, Jul 2026); HireOS (India, $75 per month); RecruiterClaw ([YC](https://www.ycombinator.com/companies/perfectly), [Product Hunt](https://www.producthunt.com/products/dr-job/launches), [completeaitraining](https://completeaitraining.com/news/deeptalent-launches-ai-powered-operating-system-for-indias/), [SourceForge](https://sourceforge.net/software/product/HireOS/)) | Mostly AI agents sold as "OS". RecruiterClaw is promoted in Reddit threads in a way that looks like astroturfing | The label is crowded and cheap. **Do not lead with "OS" as the message.** |

**Gaps nobody fills, based on the evidence above:**

1. A recruiter-owned, portable **commercial ledger**: introductions, ownership windows, fees, splits,
   guarantees.
2. A **trust protocol between recruiters** that works without a marketplace taking a cut.
3. **Making clients respond**, measured: a feedback SLA and a responsiveness record, not just a portal.
4. **Identity continuity** across screen, client interview and start date for agency-presented
   candidates.
5. **Solo pricing** that does not punish a recruiter with zero placements.

## 7. Positioning options

### Option A: "Every introduction, fee and split on the record" (the deal ledger)

- **Wedge problem.** "Already applied" and ownership disputes, split partners going around each other,
  billing kept in a separate tool (§4.2, §3).
- **First users.** Independent and boutique perm agencies (1–10 recruiters) and recruiters who split.
- **Why incumbents can't easily copy it.** Bullhorn-class systems model the recruiter's own database,
  not agreements between independent parties. Marketplaces (Paraform, Top Echelon) keep the ledger
  inside their walled garden and take a cut, so a recruiter-owned, portable record cuts against their
  business model. Greenhouse, Ashby, Gem and Lever are in-house tools with no fee concept. The main risk
  is that Loxo or Recruiterflow add placement tracking. The defensibility then comes from the
  *two-sided* record: the client acknowledges, the partner acknowledges.
- **Three proving features:**
  1. A timestamped introduction record per candidate, client and role. The client gets an "already
     known?" response window, for example 48 hours, and silence is recorded as acceptance. Exportable as
     evidence.
  2. Fee terms attached to every job, with a placement, guarantee and fall-off tracker that drafts the
     invoice, and a clawback when a placement falls off.
  3. Split agreements bound to the candidate and the job, with acknowledgement from both parties, and
     automatic attribution if the shared candidate is placed anywhere within the term.
- **Caveat.** Legal enforceability of the records differs by country (UK "effective introduction" case
  **[unverified]**). Needs counsel review.

### Option B: "Clients answer within 48 hours" (the client workspace)

- **Wedge problem.** Silence after submittals (§2.2).
- **First users.** The same agencies; it pairs naturally with A.
- **Why it's hard to copy.** A portal is easy to copy and already exists (Zoho, Candidately, Recruit
  CRM). The defensible part is the **data**: responsiveness per client and hiring manager over time,
  which the agency uses to decide which roles to work. That only matters once a recruiter's whole desk
  runs through it.
- **Three proving features:**
  1. A one-link shortlist with a one-tap decision and a required reason (builds on the "why a client
     passed" record, commit `6d46cf1`).
  2. A feedback SLA per client: an automatic reminder, then an automatic status update to the candidate
     when the client is silent, so the candidate is not ghosted.
  3. A client responsiveness score and an "is this role still live?" check before the recruiter spends
     sourcing hours. This is the split-network complaint about roles that close quietly.

### Option C: "Verified people, same person at every stage" (the trust layer)

- **Wedge problem.** Fakes, proxies and deepfakes in remote tech hiring (§2.1). Agencies carry the
  brand risk with their clients.
- **First users.** IT and tech staffing agencies filling US remote roles.
- **Why incumbents can't easily copy it.** In-house ATSs already have fraud flags (prior research §1.5),
  so detection is not the wedge. The wedge is **continuity plus a candidate-held verification that is
  reusable across agencies**: verify once, with consent, and the candidate presents it to the next
  agency. Tenant rules (AGENTS.md) forbid sharing tenant data across tenants, so this has to be a
  credential the candidate holds, not a shared database. That design is hard for single-tenant
  incumbents.
- **Three proving features:**
  1. Identity and liveness check with the candidate's consent before the first client submittal.
  2. A same-person check across recorded stages: screen, client interview, start date.
  3. An evidence-versus-echo signal: the resume repeats the job description, the account is newly
     created, claims cannot be verified. Shown as a flag with reasons, never as an automatic rejection.
- **Caveat.** This needs biometric law review (Illinois BIPA and similar) and accessibility
  alternatives. Pin's survey warns that heavy verification deters genuine senior candidates.

### Option D: "Your AI, our record" (agent-ready system of record)

- **Wedge problem.** Recruiters already wire Claude and ChatGPT to their ATS (§3), and worry about GDPR
  when they paste CVs.
- **First users.** Technically capable independents and small tech-recruiting desks.
- **Why it's hard to copy.** It is only moderately defensible. Loxo, Greenhouse, Ashby and Pinpoint
  already ship MCP. We can differ on three things: (a) every outbound action from an agent waits in an
  approval queue that the human clears in bulk; (b) a per-agent audit trail and tenant-scoped
  permissions, which the Responsible AI rules already require; (c) seat pricing with no AI credits,
  because the user brings their own model. Incumbents monetise AI credits (prior research §3.2), so
  "bring your own model" cuts their revenue.
- **Three proving features:**
  1. A tenant-scoped MCP server with read and draft tools; "send" only creates an approval item.
  2. An approval inbox: batch-approve drafted outreach, stage moves and client updates, each with its
     reason.
  3. Recipes the user can run: morning digest of stalled candidates, intake transcript to scorecard,
     drafting the weekly client update. Each writes back with a recorded source.

### Option E: "Recruiter-owned split network" (the platform others build on)

- **Wedge problem.** Independents with spare delivery capacity or no business development, against
  agencies that have mandates but are stretched (§4.2).
- **First users.** Independents who already split, once Option A is in use.
- **Why incumbents can't easily copy it.** Single-tenant ATS architecture has no cross-firm objects.
  Marketplaces are client-first and take a fee. A network that runs on A's ledger, where reputation
  comes from recorded behaviour (feedback speed, submittal-to-interview rate, disputes), is a real
  network effect.
- **Risks.** Cold start. History is against it: "Most if not all have closed." The best roles stay with
  the agency that owns the client. Treat this as phase 3+, not the wedge.
- **Three proving features:**
  1. Share a role with chosen partners on terms they accept.
  2. A reputation profile built only from ledger events, not self-reported.
  3. A neutral dispute record that both parties can export.

### Recommendation

Lead with **A + B for boutique and independent perm agencies**. Price a solo seat close to free until
the first placement, then take a small fee per placement or a seat price. The objection we heard is
price, not features.

Ship **C's continuity flags** as table stakes for tech staffing, and use **D** as the platform story
for "others build on us".

**E is the long-term network effect, not the pitch.** The existing evidence-cited assessment becomes a
supporting feature, re-aimed at telling evidence from echo.

## 8. Where this challenges the current PRD

| PRD position | What this research shows | Suggested change |
|---|---|---|
| Positioning: "a shortlist you can defend" (§3) | Recruiters say screening is not hard; fakes and volume are | Reframe as triage: evidence versus echo and fakes |
| Candidate sees the same assessment (§4.2, PR-S3) | No recruiter raised this. Candidates' complaints are about how rejection is delivered and ghosting | Keep it, but put candidate status and closure first: automatic updates when a client is silent |
| Out of scope: payroll, pay-and-bill (§12) | Billing is the one tool agencies keep outside | Bring perm fee, guarantee and split tracking into scope. Keep contract payroll out. |
| Job Board Hub (§4.4) | Confirmed: posting data structure changes applicant volume by about 40% (one practitioner); apply-flow friction loses candidates | Keep. Add apply-flow conversion analytics. |
| AI recruiter in the app (commit `46c0d4b`) | Recruiters bring their own LLM over MCP | Add a tenant-scoped MCP server and an approval inbox |

## 9. Open gaps

- X/Twitter and LinkedIn recruiter posts were not reachable in this session.
- No first-hand evidence on perm fee or invoice tracking pain, or on fractional recruiters working inside
  a client's ATS.
- How incumbents handle placement, guarantee and split tracking is **[unverified]**.
- VMS integration APIs and their access cost are **[unverified]**.
- The "effective introduction" legal precedent is **[unverified]**.
- The claim that 57.3% of recruiters name "too many tools that don't integrate" as their top frustration
  appeared in a search summary attributed to a Bullhorn-linked survey. I did not open the source page:
  **[unverified]**.
- Vendor survey figures (Pin, Truffle, Bullhorn, Checkr) have commercial bias.
- Next step: five to eight interviews with independent recruiters who split fees, to test Option A
  before any build.
