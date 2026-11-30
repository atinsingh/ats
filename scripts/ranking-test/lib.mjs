// Ranking test runner logic (IATS-214). Pure functions only, so they can be tested without services.
// The report never carries names or resume text: order titles, ranks and counts only.

export const BATCH = 200;
export const MAX_PLACED = 20;

/**
 * Turn placements and their orders into backtest cases.
 * asOfMode "placed": the vault when the (latest) placement on the order was made.
 * asOfMode "opened": the vault when the order was published (strict "talent you already owned").
 */
export function buildCases(placements, jobsById, asOfMode = 'placed') {
  if (asOfMode !== 'placed' && asOfMode !== 'opened') throw new Error(`unknown --as-of ${asOfMode}`);
  const byJob = new Map();
  for (const p of placements) {
    if (!p || !p.jobId || !p.candidateProfileId) continue;
    if (!byJob.has(p.jobId)) byJob.set(p.jobId, []);
    byJob.get(p.jobId).push(p);
  }
  const cases = [];
  const skipped = [];
  for (const [jobId, list] of byJob) {
    const job = jobsById.get(jobId);
    if (!job) {
      skipped.push({ jobId, reason: 'order not found' });
      continue;
    }
    const skills = (job.skills ?? []).filter((s) => typeof s === 'string' && s.trim());
    if (skills.length === 0) {
      skipped.push({ jobId, label: job.title, reason: 'order has no skills listed' });
      continue;
    }
    let asOf;
    if (asOfMode === 'opened') {
      asOf = job.publishedAt ?? null;
      if (!asOf) {
        skipped.push({ jobId, label: job.title, reason: 'order was never published, so it has no open date' });
        continue;
      }
    } else {
      asOf = list.map((p) => p.createdAt).filter(Boolean).sort().at(-1) ?? null;
    }
    const placed = [...new Set(list.map((p) => p.candidateProfileId))].slice(0, MAX_PLACED);
    cases.push({
      label: job.title ?? jobId,
      jobId,
      asOf,
      requirements: { required: skills.slice(0, 40), niceToHave: [], minYears: null },
      placedCandidateIds: placed,
    });
  }
  return { cases, skipped };
}

/** Cases given directly, for orders that came from an archive export. Light validation only. */
export function casesFromFile(json) {
  const list = Array.isArray(json) ? json : json?.cases;
  if (!Array.isArray(list)) throw new Error('cases file must be a list of cases or {"cases": [...]}');
  return list.map((c, i) => {
    if (!c?.requirements || !Array.isArray(c.placedCandidateIds) || c.placedCandidateIds.length === 0) {
      throw new Error(`case ${i + 1} needs requirements and placedCandidateIds`);
    }
    return { label: c.label ?? `Case ${i + 1}`, asOf: c.asOf ?? null, requirements: c.requirements,
      placedCandidateIds: c.placedCandidateIds };
  });
}

export function batches(cases, size = BATCH) {
  const out = [];
  for (let i = 0; i < cases.length; i += size) out.push(cases.slice(i, i + size));
  return out;
}

const round = (v, n) => (n === 0 ? 0 : Math.round((1000 * v) / n) / 1000);

/** Merge batch responses by recomputing the summary from every case result. */
export function merge(reports, k) {
  const cases = reports.flatMap((r) => r.cases ?? []);
  let fitHits = 0, kwHits = 0, fitRr = 0, kwRr = 0, fitWins = 0, kwWins = 0, ties = 0, absent = 0;
  for (const c of cases) {
    if (c.bestFitRank != null) { fitRr += 1 / c.bestFitRank; if (c.bestFitRank <= k) fitHits++; }
    if (c.bestKeywordRank != null) { kwRr += 1 / c.bestKeywordRank; if (c.bestKeywordRank <= k) kwHits++; }
    if (c.winner === 'FIT') fitWins++;
    else if (c.winner === 'KEYWORD') kwWins++;
    else if (c.winner === 'TIE') ties++;
    if (!(c.placed ?? []).some((p) => p.inVaultAtTime)) absent++;
  }
  const n = cases.length;
  return {
    summary: {
      cases: n, k,
      fit: { hitsAtK: fitHits, hitRateAtK: round(fitHits, n), mrr: round(fitRr, n) },
      keyword: { hitsAtK: kwHits, hitRateAtK: round(kwHits, n), mrr: round(kwRr, n) },
      fitWins, keywordWins: kwWins, ties, casesWithNoPlacedInVault: absent,
    },
    cases,
  };
}

/** One plain line on the gate: does Fit beat the keyword search on both hit@k and MRR? */
export function verdict(summary) {
  const usable = summary.cases - summary.casesWithNoPlacedInVault;
  if (usable < 10) {
    return `Not enough evidence yet: ${usable} usable order(s). Aim for at least 30 before drawing a conclusion.`;
  }
  const { fit, keyword } = summary;
  if (fit.hitRateAtK > keyword.hitRateAtK && fit.mrr > keyword.mrr) {
    return `Fit beats keyword search on this data: top-${summary.k} hit rate ${pct(fit.hitRateAtK)} vs ${pct(keyword.hitRateAtK)}, MRR ${fit.mrr} vs ${keyword.mrr}.`;
  }
  if (fit.hitRateAtK < keyword.hitRateAtK && fit.mrr < keyword.mrr) {
    return `Keyword search beats Fit on this data. Do not claim better ranking; look at the losses first.`;
  }
  return `Mixed result: Fit and keyword search each win on one measure. Look at the losses before claiming anything.`;
}

const pct = (v) => `${Math.round(v * 100)}%`;
const cell = (s) => String(s ?? '').replace(/[|\n\r]/g, ' ').slice(0, 80);
const rank = (r) => (r == null ? 'not found' : String(r));

export function renderMarkdown({ summary, cases }, skipped, meta) {
  const s = summary;
  const lines = [
    '# Ranking test on past placements',
    '',
    `Run ${meta.ranAt}. Case date: ${meta.asOfMode === 'opened' ? 'when the order opened' : 'when the placement was made'}. Source: ${meta.source}.`,
    '',
    `**${verdict(s)}**`,
    '',
    '| | Fit Score | Keyword search |',
    '|---|---|---|',
    `| Placed person in top ${s.k} | ${s.fit.hitsAtK} of ${s.cases} (${pct(s.fit.hitRateAtK)}) | ${s.keyword.hitsAtK} of ${s.cases} (${pct(s.keyword.hitRateAtK)}) |`,
    `| Mean reciprocal rank | ${s.fit.mrr} | ${s.keyword.mrr} |`,
    `| Orders won | ${s.fitWins} | ${s.keywordWins} |`,
    '',
    `Ties: ${s.ties}. Orders where no placed person was in the vault at the time: ${s.casesWithNoPlacedInVault}. Orders skipped: ${skipped.length}.`,
    '',
    '## How to read this',
    '',
    '- Keyword search means every must-have skill present, newest resume first, like a boolean search in an ATS.',
    '- Ties count against the Fit Score. Resumes received after the case date are left out.',
    '- A placed person can be a weak test: the firm may have placed someone it found another way. Read the losses before claiming anything.',
    '- This is a test of the ranking, not advice about any person.',
    '',
    '## Orders',
    '',
    '| Order | Vault | Keyword matches | Best Fit rank | Best keyword rank | Winner |',
    '|---|---|---|---|---|---|',
    ...cases.map((c) => `| ${cell(c.label)} | ${c.vaultSize} | ${c.keywordMatches} | ${rank(c.bestFitRank)} | ${rank(c.bestKeywordRank)} | ${c.winner} |`),
  ];
  if (skipped.length) {
    lines.push('', '## Skipped orders', '', '| Order | Reason |', '|---|---|',
      ...skipped.map((x) => `| ${cell(x.label ?? x.jobId)} | ${cell(x.reason)} |`));
  }
  return lines.join('\n') + '\n';
}
