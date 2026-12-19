# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues. Use the `gh` CLI for all operations.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..."`. Use a heredoc for multi-line bodies.
- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`.
- **List issues**: `gh issue list --state open --limit 1000 --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate `--label` and `--state` filters.
  `gh issue list` defaults to 30 results and returns at most the `--limit` value (1,000 here); when more than 1,000 issues may match, use a paginated
  `gh api --paginate "repos/{owner}/{repo}/issues?state=<state>&labels=$(jq -rn --arg labels '<comma-separated-labels>' '$labels | split(",") | map(@uri) | join(",")')&per_page=100" --jq '.[] | select(.pull_request | not)'` query,
  carrying any `--state` and `--label` filters into the REST `state` and `labels` parameters, percent-encoding each label name with `@uri` so characters like `#` become `%23` while commas still separate labels (`/issues` includes pull requests, so filter them out).
  That fallback returns raw REST issue objects where `comments` is only a count; for discussion bodies use `gh api --paginate repos/{owner}/{repo}/issues/<number>/comments --jq '.[].body'`.
  `gh issue list --json comments` also returns at most 100 comments per issue and omits the total count, so use the same comments endpoint when the full discussion is needed.
- **Make an issue a sub-issue of a parent**: `gh issue create --parent <parent> ...`, or `gh issue edit <parent> --add-sub-issue <child>` afterwards (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>` (database id, as in **Blocking** below). Without sub-issues, put `Part of #<parent>` at the top of the child body.
- **Blocking**: GitHub's **native issue dependencies**, the canonical, UI-visible representation. Add an edge with `gh issue create --blocked-by <n>,<n> ...` or
  `gh issue edit <child> --add-blocked-by <blocker>` (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`,
  where `<blocker-db-id>` is the blocker's numeric **database id** (`gh api repos/<owner>/<repo>/issues/<n> --jq .id`, _not_ the `#number` or `node_id`). Where dependencies
  aren't available, fall back to a `Blocked by: #<n>, #<n>` line at the top of the child body. A ticket is unblocked when every blocker is closed.
- **Count open blockers**: `gh api repos/<owner>/<repo>/issues/<n> --jq '.issue_dependencies_summary.blocked_by // 0'` counts native open blockers only; also check any `Blocked by: #<n>` line in the ticket body and count referenced issues that are still open (see **Frontier query**). A ticket is startable only when neither source lists an open blocker. `gh issue view <n> --json blockedBy` also lists closed blockers, so filter it: `--jq '[.blockedBy.nodes[] | select(.state == "OPEN")] | length'`.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **Close**: post the explanation with `gh issue comment <number> --body "..."`, then `gh issue close <number>`. On an already-closed issue, `gh issue close --comment` drops the comment and still exits 0.

Infer the repo from `git remote -v`; `gh` does this automatically when run inside a clone.

File issues only into the user's own repo. Never file into `mattpocock/skills` (the repo these skills come from) unless the user owns it. In a fork, `gh` can default to the upstream parent, so before the first `gh issue create` of a session, check the target with `gh repo view --json nameWithOwner` and confirm it with the user if it is not their repo.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

When set to `yes`, PRs run through the same labels and states as issues, using the `gh pr` equivalents:

- **Read a PR**: `gh pr view <number>`, then `gh pr view <number> --comments` (off a TTY, `--comments` prints only the comments, not the body), and `gh pr diff <number>` for the diff.
- **List external PRs for triage**: `gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`.
- **Comment / label / close**: `gh pr comment`, `gh pr edit --add-label`/`--remove-label`, `gh pr close`.

GitHub shares one number space across issues and PRs, so a bare `#42` may be either: resolve with `gh pr view 42` and fall back to `gh issue view 42`.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body. `gh issue create --label wayfinder:map`.

- **Child ticket**: an issue linked to the map as a GitHub sub-issue (see **Make an issue a sub-issue of a parent**). Where sub-issues aren't enabled, add the child to a task list in the map body and put `Part of #<map>` at the top of the child body. Labels: `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once a claim is confirmed, the ticket is assigned to the driving dev.

- **Blocking**: see **Blocking** under Conventions.

- **Frontier query**: list the map's open sub-issues with no open blocker, in map order. Assigned issues stay in the query so stale claims do not strand them; **Eligibility** decides whether each candidate is claimable. Try candidates in order, winning each one through **Claim** before starting work. This query filters native open blockers; the loop then checks any fallback `Blocked by: #<n>` line in a candidate's body and emits it only when every referenced issue is closed:

  ```bash
  set -o pipefail
  candidates=$(
    gh api --paginate repos/{owner}/{repo}/issues/<map>/sub_issues \
      --jq '.[] | select(.state == "open" and ((.issue_dependencies_summary.blocked_by // 0) == 0)) | [.number, .html_url, .title, ((.body // "") | split("\n") | map(select(test("(?i)^\\s*Blocked by:"))) | join(" "))] | @tsv' |
    while IFS=$'\t' read -r number url title blockedLine; do
      blocked=0
      for ref in $(printf '%s\n' "$blockedLine" | grep -o '#[0-9]\+' || true); do
        if ! state=$(gh issue view "${url%/*}/${ref#\#}" --json state --jq .state); then
          exit 1
        fi
        if [ "$state" = "OPEN" ]; then
          blocked=1
          break
        fi
      done
      if [ "$blocked" = 0 ]; then
        printf '#%s %s %s\n' "$number" "$url" "$title"
      fi
    done
  ) || exit 1
  if [ -n "$candidates" ]; then
    printf '%s\n' "$candidates"
  fi
  ```

  Without sub-issues, read the children from the map's task list instead.

- **Eligibility**: After the frontier query and again immediately before writing a claim marker, assigning yourself, or starting work,
  re-read the ticket's live state, assignees, claim comments, and both blocker sources. Skip the candidate if it is closed, has an open native
  or `Blocked by:` blocker, or another session holds an active claim. Skip assigned tickets unless this session holds the confirmed active
  claim for that ticket or the assignment is an abandoned assignment whose claim expired and no active claim remains (eligible for recovery
  under **Claim**). Skip manual assignments with no claim marker and assignments held under another session's active claim. Once confirmed,
  this session may assign itself, start work, and resolve while assigned to `@me` (replacing a stale assignee first).

- **Claim**: Treat claim comments as a serialized log ordered by numeric comment ID. Generate a unique session ID once per session (e.g.
  `uuidgen`) and post a timestamped marker as the session's first write:
  `gh issue comment <child-url> --body "Claimed by session <session-id> at <ISO-8601-UTC>"`.
  Read claim comments and numeric IDs with `gh api --paginate repos/{owner}/{repo}/issues/<n>/comments` (using the child issue URL's owner and
  repo), and edit only your own marker with `gh api --method PATCH repos/{owner}/{repo}/issues/comments/<comment-id> -f body="..."`.
  Do not use `gh issue view --json comments` for claim ordering: it exposes node IDs and is capped.
  Re-read the ticket's claim comments: ignore markers edited to start `Withdrawn claim by session <session-id>` and markers whose timestamp
  is older than one hour. Of the remaining active markers, the lowest numeric comment ID owns the ticket.
  If another session's marker is earliest, edit your own marker to start `Withdrawn claim by session <session-id>` and move to the next
  frontier candidate; never delete another session's comment. If your own previous claim on the ticket expired, stop rather than reviving it.
  A claimant must still hold the earliest active claim immediately before assigning itself, starting work, or making any ownership-bearing
  write; if it expired or another session owns the claim, stop without writing. While working, refresh the timestamp in your own active
  marker at least every 30 minutes; an expired marker cannot be refreshed or revived.
  Once confirmed and still current, assign yourself with `gh issue edit <child-url> --add-assignee @me`. Recover an abandoned assignment
  only when its claim is expired and no active claim remains: win a fresh claim first, then replace the stale assignee with `@me`
  (removing the old assignee if different).

- **Resolve**: Re-read ticket state and claim ownership immediately before each write; proceed only if this session still holds the earliest
  active claim, otherwise stop without commenting, closing, or updating the map.
  Post the answer with `gh issue comment <child-url> --body "<answer>"`, add the context pointer (gist + link) under the map's
  `## Decisions so far` heading, and only then run `gh issue close <child-url>`.
  Make retries idempotent: skip any answer comment or map pointer that is already present instead of duplicating it, so an interrupted resolve
  can be resumed by a fresh confirmed claim. Recording the pointer before closing ensures a close cannot leave a closed child without its
  pointer.
