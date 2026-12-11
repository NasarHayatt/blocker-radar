// Pure risk logic. No Forge imports here so it can be unit tested with plain Node.

const DAY = 24 * 60 * 60 * 1000;

const PRIORITY_POINTS = { Highest: 15, High: 10, Medium: 3, Low: 0, Lowest: 0 };

export const isDone = (issue) => issue?.fields?.status?.statusCategory?.key === 'done';
const isInProgress = (issue) => issue?.fields?.status?.statusCategory?.key === 'indeterminate';

const daysBetween = (fromIso, now) => Math.floor((now - new Date(fromIso).getTime()) / DAY);

// "Blocks" link type: inward = "is blocked by", outward = "blocks".
const isBlocksLink = (link) => /block/i.test(link?.type?.name || '') || /block/i.test(link?.type?.inward || '');

export function openBlockersOf(issue) {
  return (issue.fields.issuelinks || [])
    .filter((l) => isBlocksLink(l) && l.inwardIssue && !isDone(l.inwardIssue))
    .map((l) => l.inwardIssue.key);
}

export function openBlockedBy(issue) {
  // issues this one is blocking
  return (issue.fields.issuelinks || [])
    .filter((l) => isBlocksLink(l) && l.outwardIssue && !isDone(l.outwardIssue))
    .map((l) => l.outwardIssue.key);
}

export function scoreIssue(issue, { now = Date.now(), staleDays = 5 } = {}) {
  const f = issue.fields;
  const reasons = [];
  let score = 0;
  if (isDone(issue)) return { key: issue.key, score: 0, reasons: [] };

  const idle = daysBetween(f.updated, now);
  if (idle >= staleDays) {
    const pts = Math.min(35, (idle - staleDays + 1) * (isInProgress(issue) ? 5 : 2));
    score += pts;
    reasons.push({ code: 'stale', points: pts, text: `No updates for ${idle} days${isInProgress(issue) ? ' while In Progress' : ''}` });
  }

  const blockers = openBlockersOf(issue);
  if (blockers.length) {
    const pts = Math.min(45, blockers.length * 25);
    score += pts;
    reasons.push({ code: 'blocked', points: pts, text: `Blocked by open ${blockers.join(', ')}` });
  }

  const blocking = openBlockedBy(issue);
  if (blocking.length) {
    const pts = Math.min(30, blocking.length * 10);
    score += pts;
    reasons.push({ code: 'blocking', points: pts, text: `Holding up ${blocking.length} issue(s): ${blocking.join(', ')}` });
  }

  const pr = PRIORITY_POINTS[f.priority?.name] ?? 0;
  if (pr) {
    score += pr;
    reasons.push({ code: 'priority', points: pr, text: `${f.priority.name} priority` });
  }

  if (f.duedate) {
    const left = Math.ceil((new Date(f.duedate + 'T23:59:59Z').getTime() - now) / DAY);
    if (left < 0) {
      score += 25;
      reasons.push({ code: 'overdue', points: 25, text: `Overdue by ${-left} day(s)` });
    } else if (left <= 3) {
      score += 12;
      reasons.push({ code: 'due-soon', points: 12, text: `Due in ${left} day(s)` });
    }
  }

  if (!f.assignee && (isInProgress(issue) || pr >= 10)) {
    score += 10;
    reasons.push({ code: 'unassigned', points: 10, text: 'No assignee' });
  }

  return { key: issue.key, score: Math.min(100, score), reasons };
}

export function level(score) {
  if (score >= 60) return 'critical';
  if (score >= 35) return 'high';
  if (score >= 15) return 'watch';
  return 'ok';
}

export function rankIssues(issues, opts = {}) {
  return issues
    .filter((i) => !isDone(i))
    .map((i) => {
      const s = scoreIssue(i, opts);
      return {
        ...s,
        level: level(s.score),
        summary: i.fields.summary,
        status: i.fields.status?.name,
        assignee: i.fields.assignee?.displayName || 'Unassigned',
        priority: i.fields.priority?.name || 'None',
      };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
}

// Root blockers: open issues that (directly or transitively) hold up the most other open work.
export function rootBlockers(issues) {
  const byKey = new Map(issues.map((i) => [i.key, i]));
  const blocks = new Map(); // key -> keys it blocks
  for (const i of issues) {
    if (isDone(i)) continue;
    blocks.set(i.key, openBlockedBy(i));
  }
  const reach = (key, seen = new Set()) => {
    for (const k of blocks.get(key) || []) {
      if (seen.has(k)) continue;
      seen.add(k);
      reach(k, seen);
    }
    return seen;
  };
  return [...blocks.keys()]
    .map((key) => {
      const downstream = [...reach(key)];
      const i = byKey.get(key);
      return {
        key,
        summary: i?.fields.summary,
        status: i?.fields.status?.name,
        assignee: i?.fields.assignee?.displayName || 'Unassigned',
        directlyBlocks: blocks.get(key).length,
        totalDownstream: downstream.length,
        downstream,
        isItselfBlocked: i ? openBlockersOf(i).length > 0 : false,
      };
    })
    .filter((r) => r.totalDownstream > 0)
    .sort((a, b) => b.totalDownstream - a.totalDownstream);
}

// Walk "is blocked by" links upward from one issue, using a fetcher for issues outside the set.
export async function blockerChain(startKey, fetchIssue, maxDepth = 5) {
  const chain = [];
  const seen = new Set([startKey]);
  let frontier = [startKey];
  for (let depth = 1; depth <= maxDepth && frontier.length; depth++) {
    const next = [];
    for (const key of frontier) {
      const issue = await fetchIssue(key);
      if (!issue) continue;
      for (const b of openBlockersOf(issue)) {
        if (seen.has(b)) {
          chain.push({ from: key, blocker: b, depth, cycle: true });
          continue;
        }
        seen.add(b);
        chain.push({ from: key, blocker: b, depth });
        next.push(b);
      }
    }
    frontier = next;
  }
  return chain;
}

export function summarize(ranked, roots) {
  const counts = { critical: 0, high: 0, watch: 0 };
  for (const r of ranked) if (counts[r.level] !== undefined) counts[r.level]++;
  return {
    counts,
    headline:
      ranked.length === 0
        ? 'No risky open issues found.'
        : `${counts.critical} critical, ${counts.high} high, ${counts.watch} watch. ` +
          (roots[0] ? `Biggest bottleneck: ${roots[0].key} holds up ${roots[0].totalDownstream} issue(s).` : 'No blocker chains.'),
  };
}
