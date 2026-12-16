# 003 — Azure DevOps and GitHub integrations

Requires [002](002-configuration.md). Replace demo data in the live profile with read-only provider results.

## Build

Implement one ADO contract for identity, readiness queries, ticket details and related links. Start with `az` plus the Azure DevOps extension and add REST parity. Pass organization and project explicitly without changing global CLI defaults. Use the selected provider only; show actionable sign-in, extension and permission errors. Implement GitHub PR metadata, changed files and diffs through `gh` or REST.

Normalize paginated results before display. Use the configured environment state, exact tag tokens, all field conditions and optional owner identity as one eligibility rule across overview, Studio lookup and automation. Compare stable user identifiers rather than display names. If owner mapping is unavailable, do not silently broaden assigned scope. Flag ambiguous matches across applications for manual resolution.

Populate description, acceptance criteria, tags, attachments metadata and linked PRs. Treat retrieved content as untrusted data. Limit context size, redact sensitive output, and distinguish missing data from access errors. Keep last successful results marked stale during outages; never dispatch on a failed refresh.

## Verification — Phase 3 (partial)

Implemented CLI-only Azure DevOps work-item retrieval and GitHub PR metadata/changed-file queries, read-only Live refresh IPC, configured state/tag/field matching, fail-closed owner identity mapping, and stale-result retention in the overview. REST calls are deliberately blocked until secure credential support exists. Fixture tests cover filtering, identity mismatch, missing fields, exact tag tokens, expired login, rate limits, secret redaction, GitHub CLI arguments, and blocked REST selection. Typecheck, all 11 tests and production build pass.

Not yet validated against an authorized real project. Applications now store one HTTPS ADO project URL instead of separate organization/project inputs. URL parsing supports `dev.azure.com/{org}/{project}`, `{org}.visualstudio.com/{project}`, and project URLs with board/repository suffixes; the URL is preserved for CLI organization calls and ticket links. Sync is visible in Live setup, and JSON parse errors identify the failing CLI operation without exposing raw output. GitHub PRs are associated to tickets only when their body explicitly references the ticket using `#<id>` or `AB#<id>`; title-only matches are ignored. Linked PR details include changed-file paths. ADO work-item IDs are fetched in small groups of five concurrent single-ID CLI calls because `az boards work-item show --id` accepts an integer, not comma-separated IDs. GitHub PR listing requests up to 1,000 records via the CLI pagination limit. Sensitive-content redaction and real-project large-result validation remain open. The app does not dispatch automation after failed refresh. Live automation intake is now gated during refresh and after failures while retaining stale queue data for visibility. GitHub PR listing and changed-file requests use `gh api --paginate --slurp`, retaining CLI authentication and removing the previous 1,000-result cap; detail calls are bounded to five concurrent requests. Provider text fields are bounded and redact common token/password/bearer/number patterns before exposure to UI/agent context. Fixture verification: typecheck, all 25 tests, production build passed. Large-project live validation was not available: the configured organization exposed only small projects, with the largest accessible project query returning eight work items.

## Acceptance

Replay the same fixtures through both provider implementations and compare eligible IDs and environments. Cover pagination, similarly named tags, missing fields, identity mismatch, expired login and rate limits. Validate an authorized read-only sample project before enabling live polling.
