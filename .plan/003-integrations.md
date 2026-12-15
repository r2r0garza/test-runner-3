# 003 — Azure DevOps and GitHub integrations

Requires [002](002-configuration.md). Replace demo data in the live profile with read-only provider results.

## Build

Implement one ADO contract for identity, readiness queries, ticket details and related links. Start with `az` plus the Azure DevOps extension and add REST parity. Pass organization and project explicitly without changing global CLI defaults. Use the selected provider only; show actionable sign-in, extension and permission errors. Implement GitHub PR metadata, changed files and diffs through `gh` or REST.

Normalize paginated results before display. Use the configured environment state, exact tag tokens, all field conditions and optional owner identity as one eligibility rule across overview, Studio lookup and automation. Compare stable user identifiers rather than display names. If owner mapping is unavailable, do not silently broaden assigned scope. Flag ambiguous matches across applications for manual resolution.

Populate description, acceptance criteria, tags, attachments metadata and linked PRs. Treat retrieved content as untrusted data. Limit context size, redact sensitive output, and distinguish missing data from access errors. Keep last successful results marked stale during outages; never dispatch on a failed refresh.

## Acceptance

Replay the same fixtures through both provider implementations and compare eligible IDs and environments. Cover pagination, similarly named tags, missing fields, identity mismatch, expired login and rate limits. Validate an authorized read-only sample project before enabling live polling.
