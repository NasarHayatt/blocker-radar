# Test Blocker Radar in five minutes

You need a Jira site where you are a site admin. Rovo is only needed for step 5. Use the installation link from the Devpost submission and install the app in **Jira**.

## 1. Create three issues

In any test project with no other open issues, create these with no due dates:

| Issue | Priority | Assignee | Link |
|---|---|---|---|
| A: Sign the contract | High | Unassigned | A **blocks** B |
| B: Build the integration | Medium | You | B **blocks** C |
| C: Release | Medium | You | |

A never links to C. Finding that A holds up C as well is the point of the app.

## 2. Open the dashboard

Open the project, then the **Blocker Radar** tab. If you do not see it, look under **More**.

You should see:

* `0 critical, 1 high, 2 watch. Biggest bottleneck: A holds up 2 issue(s).` (with your real issue key in place of A)
* Root blockers: A holds up 2, B holds up 1 and is itself blocked
* Scores: B 38, A 30, C 28, each with its reasons in the Why column

## 3. Clear the bottleneck

Move A to Done and press **Rescan**. The headline changes to `0 critical, 0 high, 1 watch. Biggest bottleneck: B holds up 1 issue(s).`

## 4. Check the reasons

B's 38 points are 25 (blocked by an open issue), 10 (holding up one issue) and 3 (Medium priority). Every rule is in `src/core.js`.

## 5. Ask the Rovo agent

Move A back to To Do. In Rovo chat pick the **Blocker Radar** agent and ask:

* "What is stuck in this project, and what should we unblock first?" It should name A.
* "Draft a nudge for the owner of the worst blocker." It shows you the text first and posts a comment only after you approve it.

Rovo writes the wording, so it varies. The issue keys and counts come from the app.

## If a number differs

Other open issues in the project, due dates, or a priority scheme with different names will change the scores. Boards that hide Done issues do not affect the result.

`npm test` runs the same three-issue scenario without Jira.
