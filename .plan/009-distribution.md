# 009 — Desktop distribution

Requires [008](008-review-delivery.md). Produce a repeatable internal pilot build before publishing releases.

## Build

Confirm target operating systems and architectures with the QA team. Package with Electron Builder, verify SQLite native bindings and document browser installation. Detect missing Git, approved CLIs, browser binaries and unsupported provider versions from a desktop launch, not just a developer shell.

Document signing, platform-specific verification, installer creation and how to return to the prior version. Keep signing credentials outside the repository. Back up local data before migrations. Defer updates while workers are active. Leave automatic delivery disabled until a signed update channel is approved.

Provide onboarding for personal sign-in, application setup, workspace selection and a read-only first sync. Include redacted diagnostics and retention controls for recordings, logs and artifacts. Explain that local polling requires Relay to be running.

## Acceptance

On each supported platform, verify clean install, first launch, offline behavior, upgrade and recovery with a pending review and a dirty worktree. Run the pilot from ticket sync through two concurrent explorations to draft review. Check that diagnostics contain no credentials and uninstall does not delete user workspaces. Record pilot results before requesting release approval.
