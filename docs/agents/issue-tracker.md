# Issue tracker: GitHub

Issues and PRDs for this repo live as GitHub issues in the **private** notes repo `Deepbluewarn/badge-collector-notes`, not in this (public) repo. Use the `gh` CLI for all operations and always pass `-R Deepbluewarn/badge-collector-notes`. Do not create issues or comments in `Deepbluewarn/twitch-badge-collector-v2`; its issues are only for reading reports that users file.

## Conventions

- **Create an issue**: `gh issue create -R Deepbluewarn/badge-collector-notes --title "..." --body "..."`. Use a heredoc for multi-line bodies.
- **Read an issue**: `gh issue view -R Deepbluewarn/badge-collector-notes <number> --comments`, filtering comments by `jq` and also fetching labels.
- **List issues**: `gh issue list -R Deepbluewarn/badge-collector-notes --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate `--label` and `--state` filters.
- **Comment on an issue**: `gh issue comment -R Deepbluewarn/badge-collector-notes <number> --body "..."`
- **Apply / remove labels**: `gh issue edit -R Deepbluewarn/badge-collector-notes <number> --add-label "..."` / `--remove-label "..."`
- **Close**: `gh issue close -R Deepbluewarn/badge-collector-notes <number> --comment "..."`

Labels there: kind `아이디어` / `할 일` / `보류`, area `확장` / `사이트` / `운영`, `중요`, and `ops-alert` (opened by the ovm watcher).

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Run `gh issue view -R Deepbluewarn/badge-collector-notes <number> --comments`.
