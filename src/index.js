import api, { route } from '@forge/api';
import Resolver from '@forge/resolver';
import { rankIssues, rootBlockers, blockerChain, summarize, scoreIssue, level } from './core';

const FIELDS = 'summary,status,priority,assignee,updated,duedate,issuelinks,issuetype';
const MAX_ISSUES = 300;
const KEY_RE = /^[A-Z][A-Z0-9_]+$/;
const ISSUE_RE = /^[A-Z][A-Z0-9_]+-\d+$/;

// All Jira calls run as the requesting user, so nobody sees issues they could not open in Jira.
async function jira(path, init) {
  const res = await api.asUser().requestJira(path, init);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Jira ${res.status}: ${body.slice(0, 200)}`);
  }
  return res.status === 204 ? null : res.json();
}

export async function fetchOpenIssues(projectKey) {
  const jql = `project = "${projectKey}" AND statusCategory != Done ORDER BY updated ASC`;
  const issues = [];
  let token;
  do {
    const page = await jira(
      token
        ? route`/rest/api/3/search/jql?jql=${jql}&fields=${FIELDS}&maxResults=100&nextPageToken=${token}`
        : route`/rest/api/3/search/jql?jql=${jql}&fields=${FIELDS}&maxResults=100`
    );
    issues.push(...(page.issues || []));
    token = page.nextPageToken;
  } while (token && issues.length < MAX_ISSUES);
  return issues;
}

const fetchIssue = async (key) => {
  try {
    return await jira(route`/rest/api/3/issue/${key}?fields=${FIELDS}`);
  } catch {
    return null;
  }
};

function resolveProjectKey(payload) {
  const raw = payload?.projectKey || payload?.context?.jira?.projectKey || '';
  const key = String(raw).trim().toUpperCase();
  if (!KEY_RE.test(key)) throw new Error('Please give a Jira project key, for example "SCRUM".');
  return key;
}

function resolveIssueKey(payload) {
  const raw = payload?.issueKey || payload?.context?.jira?.issueKey || '';
  const key = String(raw).trim().toUpperCase();
  if (!ISSUE_RE.test(key)) throw new Error('Please give a Jira issue key, for example "SCRUM-12".');
  return key;
}

export async function analyzeProject(projectKey, staleDays = 5) {
  const issues = await fetchOpenIssues(projectKey);
  const ranked = rankIssues(issues, { staleDays });
  const roots = rootBlockers(issues);
  return { projectKey, scanned: issues.length, staleDays, ...summarize(ranked, roots), risks: ranked, rootBlockers: roots };
}

const safe = (fn) => async (payload) => {
  try {
    return await fn(payload);
  } catch (e) {
    return { error: e.message };
  }
};

// ---------- Rovo actions (also exposed as MCP tools) ----------

export const scanProjectRisk = safe(async (payload) => {
  const projectKey = resolveProjectKey(payload);
  const staleDays = Math.max(1, Math.min(60, Number(payload?.staleDays) || 5));
  const limit = Math.max(1, Math.min(25, Number(payload?.limit) || 10));
  const r = await analyzeProject(projectKey, staleDays);
  return {
    projectKey,
    scanned: r.scanned,
    headline: r.headline,
    counts: r.counts,
    topRisks: r.risks.slice(0, limit).map(({ key, score, level, summary, status, assignee, reasons }) => ({
      key, score, level, summary, status, assignee, why: reasons.map((x) => x.text),
    })),
  };
});

export const findBlockerChains = safe(async (payload) => {
  const projectKey = resolveProjectKey(payload);
  const issues = await fetchOpenIssues(projectKey);
  const roots = rootBlockers(issues).slice(0, 10);
  return {
    projectKey,
    scanned: issues.length,
    rootBlockers: roots.map(({ key, summary, status, assignee, directlyBlocks, totalDownstream, downstream, isItselfBlocked }) => ({
      key, summary, status, assignee, directlyBlocks, totalDownstream, downstream: downstream.slice(0, 15), isItselfBlocked,
    })),
    advice: roots.length
      ? `Unblocking ${roots[0].key} first frees the most work (${roots[0].totalDownstream} issue(s) downstream).`
      : 'No open blocker chains in this project.',
  };
});

export const explainIssueRisk = safe(async (payload) => {
  const issueKey = resolveIssueKey(payload);
  const issue = await fetchIssue(issueKey);
  if (!issue) return { error: `Could not open ${issueKey}. It may not exist or you may not have access.` };
  const s = scoreIssue(issue, { staleDays: Number(payload?.staleDays) || 5 });
  const chain = await blockerChain(issueKey, fetchIssue, 5);
  return {
    issueKey,
    summary: issue.fields.summary,
    status: issue.fields.status?.name,
    assignee: issue.fields.assignee?.displayName || 'Unassigned',
    score: s.score,
    level: level(s.score),
    why: s.reasons.map((r) => `${r.text} (+${r.points})`),
    blockerChain: chain,
    deepestBlocker: chain.length ? chain[chain.length - 1].blocker : null,
  };
});

export const postUnblockNudge = safe(async (payload) => {
  const issueKey = resolveIssueKey(payload);
  const message = String(payload?.message || '').trim().slice(0, 2000);
  if (!message) return { error: 'A message is required.' };
  const body = {
    body: {
      type: 'doc',
      version: 1,
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: message }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Posted via Blocker Radar', marks: [{ type: 'em' }] }] },
      ],
    },
  };
  const res = await jira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  return { posted: true, issueKey, commentId: res?.id };
});

// ---------- UI resolver for the project page ----------

const resolver = new Resolver();
resolver.define('getRadar', async ({ payload, context }) => {
  const projectKey = context?.extension?.project?.key;
  if (!projectKey) return { error: 'Open this page from inside a Jira project.' };
  try {
    return await analyzeProject(projectKey, Number(payload?.staleDays) || 5);
  } catch (e) {
    return { error: e.message };
  }
});
export const radarResolver = resolver.getDefinitions();
