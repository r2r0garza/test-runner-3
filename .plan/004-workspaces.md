# 005 — Repository management

Requires [003](003-integrations.md). Give each ticket an isolated QA working directory without duplicating every clone.

## Build

Keep managed clones under the configured workspace root. Lock preparation per repository, clone on first use and fetch on reuse. Resolve and record the base commit, then create a branch and Git worktree per job. Include project, ticket and readiness identifiers to avoid collisions. Never pull into an engineer’s dirty checkout. Resume only after verifying the recorded repository, branch and worktree.

Expose app sources as read-only snapshots at the relevant PR revisions. Store ticket context and artifacts outside tracked code. Display the selected QA repository, branch, directory and base revision in Studio. Use the default QA repository for automatic starts and permit a manual override before launch.

Record worktree ownership before starting a worker. Never silently discard edits. Require review before running unfamiliar setup scripts or removing a dirty workspace.

## Acceptance

Use local fixture repositories to start two tickets against one QA repo concurrently. Verify independent branches, a single managed clone and no cross-ticket edits. Cancel one session, restart and resume it with its changes intact. Check offline fetch and branch conflicts leave existing work untouched.
