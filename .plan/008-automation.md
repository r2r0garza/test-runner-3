# 004 — Polling and parallel dispatch

Requires [007](007-review-delivery.md). Run a local scheduler outside the renderer. Use a deterministic demo worker until real execution is available. Keep unattended live execution disabled until workspace, agent and permission checks pass.

## Scheduling contract

Start with an immediate poll, then every five minutes by default. Coalesce manual and scheduled refreshes; never overlap polls. After waking from sleep, refresh once. Closing the application stops local polling. Show last successful poll, next poll and failures.

Sort waiting tickets by numeric ID ascending across eligible apps. This is lowest-ID priority, not arrival FIFO: a newly eligible lower ID moves ahead of higher waiting IDs but never interrupts active work. Break ties by organization and project. Fill two slots by default. Refill on completion without waiting for another poll. Manual sessions consume the same capacity.

Persist jobs and transitions in SQLite. Use a unique local key of organization, project, application, ticket, environment and readiness entry revision. Track entry into readiness, not every comment edit. Keep completed or cancelled work out of repeat polls unless explicitly retried or newly ready. Atomically claim slots, revalidate eligibility before starting and remove stale waiting jobs. A failed poll is not evidence of leaving readiness.

Pause stops intake and new starts, not active sessions. Cancel targets one job. On restart, reconcile interrupted work and offer resume or retry instead of blindly repeating actions. Preserve dirty workspaces. Local deduplication cannot prevent two machines claiming one ticket: limit automatic starts to assigned work until an atomic shared claim exists. Team scope can preview the queue.

## Acceptance

With a fake clock, submit IDs 42, 7 and 19. Start 7 and 19. Repeat the poll, then add 12. Finish 19 and expect 12 next. Verify no duplicates after restart, cancellation or repeated polls. Test pause, lower slot limits, ownership changes, Dev to Test transitions, outages and recovery. Switching Studio sessions must not interrupt any job.
