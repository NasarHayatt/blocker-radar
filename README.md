# Blocker Radar

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

**Find the one Jira issue that is holding everything else up.**

Blocker Radar is an Atlassian Forge app for Jira. It scores every open issue for delivery risk, follows "blocks" links across the whole project to find the root blockers, and explains its reasoning in plain language. It works in three places:

| Surface | What it does |
|---|---|
| **Rovo agent** (`rovo:agent`) | Ask "What is stuck in this project and what should we unblock first?" The agent calls the app's tools, names the root bottleneck, and drafts a polite nudge for the owner. It only posts a comment after you approve the exact text. |
| **MCP server** (`rovo:mcp`) | The same read-only tools are exposed to any MCP-compatible AI client (for example Cursor or VS Code) at `https://mcp.atlassian.com/forge/<appId>`, and to custom agents in Rovo Studio. |
| **Project page** (`jira:projectPage`) | A dashboard with risk counts, a "fix these first" list of root blockers ranked by how much work they hold up, and a ranked risk table with the reason behind every point. |

## Why it is different

* **Chains, not just flags.** Most tools tell you an issue is blocked. Blocker Radar walks the dependency graph and tells you which single issue, if unblocked, frees the most downstream work, including indirect dependencies.
* **Transparent scoring.** No black box. Every point in a risk score comes from a concrete signal: days without updates (weighted higher when In Progress), open blockers, issues it is holding up, priority, overdue or due soon, and missing assignee.
* **Safe by design.** All Jira calls run as the requesting user (`asUser`), so nobody sees issues they could not open in Jira. The only write action is a comment, and the agent is instructed to post only text the user approved.

## Tools

| Action key | Verb | Purpose |
|---|---|---|
| `scan-project-risk` | GET | Top risks in a project, with reasons |
| `find-blocker-chains` | GET | Root blockers ranked by total downstream work |
| `explain-issue-risk` | GET | One issue's score, reasons and full blocker chain |
| `post-unblock-nudge` | CREATE | Post an approved comment (agent only, not exposed over MCP) |

**Judging or just curious?** [JUDGES.md](JUDGES.md) is a five minute test with the exact numbers you should see.

## Install and run

Requirements: Node.js 22.23+ or 24.22+, the Forge CLI, and an Atlassian site with Jira (Rovo enabled for the agent).

```bash
npm install
forge register
forge deploy -e development
forge install -e development --site <your-site>.atlassian.net --product jira
```

Open any Jira project, then **More > Blocker Radar** for the dashboard, or **Ask Rovo > Blocker Radar** for the agent.

To use the tools from an external MCP client, a site admin enables the app's tools under **Atlassian Administration > Apps > Sites > your site > Connected apps**, then adds this HTTP MCP server URL to their client and signs in with their Atlassian account:

```
https://mcp.atlassian.com/forge/b00ddf39-7907-4c82-9cd7-a1012ae9569f
```

## Tests

The scoring and graph logic in `src/core.js` is pure JavaScript with no Forge dependencies.

```bash
npm test
```

## Project layout

```
manifest.yml           Forge modules: rovo:agent, rovo:mcp, actions, jira:projectPage
prompts/prompt.md      Agent instructions
src/core.js            Risk scoring, root-blocker graph, blocker chains (pure, unit tested)
src/index.js           Jira REST calls, action handlers, dashboard resolver
src/frontend/index.jsx UI Kit dashboard
test/core.test.mjs     Unit tests
```

## License

MIT. See [LICENSE](LICENSE).
