# 007 — Agent Studio and Playwright

Requires [005](005-agent-orchestration.md). Make the browser on screen the same session the agent controls.

## Build

Support opening a ticket by ID, picker, queue or active session. Resolve the correct environment and show ticket context, agent, worktree, activity, captured locators and draft. Keep freeform exploration separate from automatic assignment.

Launch isolated Playwright browser contexts in workers. Stream the selected Chromium page to Studio, keeping background sessions alive. Evaluate Playwright MCP against the shared-session requirement before writing a small Relay MCP bridge. Bind each client to one session, restrict navigation to approved origins and revoke access at shutdown. Never expose a general debugging endpoint or renderer privileges to web content.

Support navigation, snapshots, interaction, screenshots and human handoff. Prefer role, label and test ID locators, verify uniqueness and associate actions with acceptance criteria. Pause agent input during takeover. Let the user complete sign-in directly, then resume on the same page. Do not record secrets in logs, prompts or screenshots.

## Acceptance

Exercise two local sample flows simultaneously. Switch views, take control in one, resume and stop it while the other continues. Check session isolation, out-of-scope navigation denial, popup handling and cleanup. Verify captured actions correspond to the viewed page and an existing page object is reused where appropriate.
