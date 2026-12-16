# 006 — CLI agent orchestration

Requires [004](004-workspaces.md). Use installed coding agents rather than building a reasoning loop.

## Build

Detect Claude Code, GitHub Copilot CLI and Codex. Check installed capabilities for `claude -p`, `copilot -p` and `codex exec`, including authentication, streaming, model choice, MCP and resume support. Respect personal defaults and per-session overrides. Never silently switch providers.

Start a child process with an argument array, no shell interpolation, a limited environment and the ticket worktree as its working directory. Give it the approved description, acceptance criteria, PR changes and read-only app context. Require a test plan linked to criteria and discovery of existing helpers, fixtures, page objects and specs before drafting code.

Enforce workspace and permission limits outside the prompt. Do not grant blanket tool approval. Keep credentials, publishing and unrelated directories out of scope. Where restrictions cannot be enforced, disable unattended mode for that provider. Present requested approvals, provider errors and timeouts explicitly.

Normalize observable events into the session timeline, record changed files and preserve redacted output. Support cancellation of the process tree and resumable sessions where available. A clean agent exit is not proof of passing tests.

## Acceptance

Test with fake CLI executables emitting partial output, auth errors, cancellation and successful completion. Confirm each parallel worker sees only its own writable workspace. Run an opt-in smoke check for each available real CLI against a disposable QA repository; document unsupported capabilities.
