# 002 — Application and personal settings

Requires [001](001-desktop-foundation.md). Separate project rules from the preferences of the person running Relay. Store both locally for now, without promising team synchronization.

## Build

Save applications under a team with stable IDs, Dev and Test URLs, distinct configurable readiness states (defaults: Ready to Test and Ready to Test/UAT), ADO organization and project, QA owner field, frontend and backend repositories, and one or more QA repositories. Choose a default QA repo for unattended work.

Support comma-separated tags with Any or All, plus removable field/equals rows. Normalize surrounding whitespace and case for text comparisons. Empty tags impose no constraint. Require all configured field rows to match. Validate URLs, reject empty conditions and display a preview of qualifying demo tickets before saving.

Personal settings choose Azure CLI or ADO REST, GitHub CLI or REST, Claude Code/Copilot CLI/Codex, optional supported model, workspace directory, scope, interval and concurrency. Default to Azure CLI, assigned to me, five minutes, two slots and automation off. Detect executables separately from authentication. Store only credential references in SQLite; rely on CLI sign-in or OS credential storage.

## Acceptance

Save different rules for two apps and restart. Confirm editing one does not affect the other. Test Any with `storefront, storefront-app, storefront-release-1`, All with `storefront, release-dec-2026`, then add and remove `Platform = Web`. Verify clearing all filters restores untagged tickets. Missing tools must not prevent opening Settings.

## Verification — Phase 2

Typecheck, production build and six tests passed. Tests cover SQLite reopening, isolated edits, shared preferences, both tag examples, multiple field conditions, clearing filters, invalid inputs and an empty PATH. In disposable Electron, Storefront preview showed six matches for Any; saved the application and checked Tab, Escape and focus return in Settings.

Tool detection checks installation only. Model choices are static; actual account access, CLI capabilities and REST credential retrieval are not verified. Live has local setup only.
