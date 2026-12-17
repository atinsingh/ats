# Product research log (IATS-257)

Read on 2026-12-17 from public pages only. Observations are what the page shows or states; they
were not verified in the products themselves.

| Product | Link | Observable behaviour | Idea adapted | Tradeoff |
|---|---|---|---|---|
| Ashby (AI-assisted application review) | https://www.ashbyhq.com/product-updates/ai-assisted-application-review | Per-criterion "meets / does not meet" with citations from the resume; no auto-reject; reviewers override; opt-in. | Per-requirement status with a link to the exact passage, and a human decision per requirement. | Binary meets/does-not reads as a verdict. We use Evidence found / Unclear / Conflicting / Not mentioned / Not read, and never treat silence as failure. |
| Linear (UI refresh, 2026-03-12) | https://linear.app/changelog/2026-03-12-ui-refresh | Consistent headers and view controls on every page, dimmer sidebar, redrawn icons. | One compact page header and a quiet rail with tooltips. | Dense chrome assumes keyboard-heavy users; we keep visible labels and a "?" shortcut sheet. |
| Lever (candidate profile vs opportunity) | https://help.lever.co/hc/en-us/articles/20087320573469 | The help article did not render in our fetch; only titles were visible: a person can have several opportunities. | Show "Also applied to …" so the reviewer acts on the right application. | Not confirmed beyond the title, so we only borrowed the concept. |
| Greenhouse (scorecard visibility) | https://support.greenhouse.io/hc/en-us/articles/16187220652059 | Firms choose when interviewers see others' scorecards: never, always, or after submitting their own. | Notes are Team or "Only me", chosen per note. | Per-note choice is simpler than Greenhouse's firm-level rule but can be forgotten; the default is Team. |
| Workday (configurable candidate grid) | https://doc.workday.com/admin-guide/en-us/human-capital-management/recruiting/candidates/prospect-and-candidate-management/concept--configurable-candidate-grid.html | Filters, personal column choices, mass actions from a toolbar, a vendor grade column. | Column chooser, saved views, bulk actions that name the scope ("3 selected in Needs review of 35 shown"). | We left out the grade column: an opaque score in the list invites ranking by it. |
| Metaview (AI-native challenger) | https://www.metaview.ai/resources/blog/candidate-review-align | Summaries cite the interview transcript; the hiring manager edits and confirms. | Every suggestion links to its source and waits for a person. | We have no transcripts here yet; applies to debriefs later. |
| Cal.com (recruiting scheduling) | https://cal.com/scheduling/usecases/recruiting | Landing page only; not studied in detail. | Not adapted in this pass. | Scheduling redesign is deferred. |
