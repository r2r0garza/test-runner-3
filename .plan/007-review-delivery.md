# 008 — Test execution, review and delivery

Requires [006.5](006.5-qa-runtime.md). Finish automated work with a reviewable draft, not an automatic push.

## Build

Use the existing QA repository’s approved Playwright commands for manual suite runs and generated specs. Record environment, ticket, branch, revision, run ID, results, duration and available traces. Isolate output directories by run. Distinguish failed tests, infrastructure problems, cancellation and untested drafts.

Show the actual Git diff including new files, test evidence and acceptance criteria coverage. Allow rerunning a failing spec without losing the prior result. Keep incomplete coverage visible. Release the automation slot once work reaches review.

Require explicit approval of the selected changes and destination before committing, pushing, opening a PR or updating ADO. Recheck the diff before acting. Keep publication separate from the agent process. Record remote IDs so retrying a partial delivery does not create duplicate PRs or comments.

## Acceptance

Run a known passing and failing fixture, cancel a suite and inspect results after restart. Verify no remote writes occur without approval. Test changed files after approval, rejected delivery and a simulated timeout after PR creation. Keep unpublished work recoverable.
