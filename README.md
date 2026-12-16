# Relay desktop

Use Node.js 24 and pnpm 12.4.2. From the project root:

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium --only-shell
pnpm dev        # Electron with renderer hot reload
pnpm typecheck  # TypeScript
pnpm test       # SQLite migration, persistence and request validation
pnpm build      # create out/
pnpm start      # preview the built desktop app
```

Demo starts with 18 sample tickets. Runs, automation and Studio sessions reset on reload or profile change. Live supports local setup without provider connections. Applications and rules are separate for Demo and Live; personal settings are shared. Both are saved with the selected profile in `relay.sqlite` under Electron’s user data directory. Open Settings from Automation in Demo or the header in Live. Tool detection checks PATH, not sign-in.

Live Studio and automation prepare real Git worktrees under `<workspace>/.relay` using Git's configured HTTPS credentials. Choose the QA repository before starting; automation uses the application default. After a refresh, select the same ticket and readiness event to resume. Relay verifies the recorded checkout and preserves edits. Stopping during preparation lets Git finish without starting the agent. Ticket context, artifacts and read-only PR snapshots live beside the QA worktree. Git preparation does not install dependencies or remove workspaces; review retained files before manual cleanup.

Use Live Applications → Test accounts to configure logins before starting any ticket. In Studio → Spec, choose a draft and click Run draft. Relay prepares missing dependencies, installs the matching browser and discovers tests automatically. Runtime details are optional. Relay supports npm and pnpm frozen installs with lifecycle scripts disabled, or a pinned @playwright/test 1.65.0 install in the ticket directory above a manifest-free checkout. Use trusted suites without global setup, teardown or web server scripts. Discovery loads repository code. Configure a role with the two variable names your tests expect. Enter the login in Relay (both values are encrypted in SQLite using Electron safeStorage) or reuse an existing external `.env` file by path. New roles default to sharing across Dev and Test for that application. Uncheck sharing for an environment-specific override. Saving a shared default replaces the current environment’s override, not the other environment’s. Run draft rechecks ADO and Git before giving the selected suite the account and mapped `BASE_URL`. Use disposable accounts and targets: tests can write data and are not sandboxed. Relay discards runner output and temporary reports, but repository code can write its own files. `RELAY_QA_SMOKE=1 pnpm test` exercises both install modes against a local disposable target (requires npm cache or registry access and Chromium).

### Agent Studio

Demo ticket sessions run local sample pages in Chromium. Live uses the saved Dev or Test URL for the ticket. Freeform opens a real website, even in Demo, without assigning a ticket. Only the starting origin is approved for navigation; popups and cross-origin sign-in redirects are blocked. Take control pauses the local CLI process group and Relay’s timeout. Click a field to type; the outline and dots show focus and masked input. Resume on the same page. In Live, choose **Sign in first and request a login helper** to start paused. Enter variable names only. Sign in manually and resume. The agent is asked to reuse or draft a helper referencing those names via `process.env`; your test runner must load the variables. Relay does not load `.env` for sign-in. Fields and `[data-sensitive]` regions are masked; use test accounts and avoid pages that print secrets elsewhere. Screenshots are not saved by Relay.

Playwright MCP’s shared context is shared across clients and its origin filters do not cover redirects. Relay instead provides one private stdio MCP connection per Live worker, without exposing a debugging port. Node must be on PATH for the CLI bridge. For isolated development profiles, set `PLAYWRIGHT_BROWSERS_PATH` to the installed cache when building. `pnpm test` exercises two local Chromium flows without provider credentials.

### Live CLI sessions

Use trusted native macOS installations on PATH. If you're already signed in to the CLI, start Relay normally. No API key setup is required. To sign in or renew an expired session, run `claude auth login`, `copilot login` or `codex login` in Terminal, then retry. Settings checks PATH only. Relay runs `claude -p`, `copilot -p` or `codex exec --sandbox workspace-write` directly in the selected worktree with Relay's inherited environment and the CLI's own login, tools and permission settings. Relay pre-approves Claude and Copilot file edits for `.spec.ts` files in the ticket worktree, not arbitrary shell commands. There is no provider fallback. The CLI may reject interactive requests in noninteractive mode. Worktrees separate edits but are not security boundaries: use only trusted repositories and tickets, including for automation. Native sessions start fresh for worktrees previously used with a private CLI home. A ten-minute timeout or 1 MiB output limit stops the CLI. Activity shows the latest redacted run; Spec lists observed file changes and shows the current draft run summary separately. Resume reuses provider state when a session ID was emitted, otherwise only the checkout. Native provider caches may contain raw transcripts; protect artifacts accordingly.

On macOS with Clang, `pnpm test` exercises parallel native fake workers. `RELAY_AGENT_SMOKE=probe node --test apps/desktop/agents.test.ts` checks installed CLI capabilities and Claude/Codex sign-in against disposable QA repositories. Copilot checks authentication on the first request. Replace `probe` with `live` to send synthetic prompts using the signed-in accounts (may incur charges).

To check persistence, switch to and wait for Live setup, quit Relay completely, then run `pnpm start` again. The app should reopen on setup. Switch back to Demo to see the sample queue.

The standalone `index.html` is the original prototype. Desktop code lives under `apps/desktop`; the renderer uses Tailwind and shadcn/ui components in `renderer/components/ui`.
