# Relay desktop

Use Node.js 24 and pnpm 12.4.2. From the project root:

```sh
pnpm install --frozen-lockfile
pnpm dev        # Electron with renderer hot reload
pnpm typecheck  # TypeScript
pnpm test       # SQLite migration, persistence and request validation
pnpm build      # create out/
pnpm start      # preview the built desktop app
```

Demo starts with 18 sample tickets. Runs, automation and Studio sessions reset on reload or profile change. Live supports local setup without provider connections. Applications and rules are separate for Demo and Live; personal settings are shared. Both are saved with the selected profile in `relay.sqlite` under Electron’s user data directory. Open Settings from Automation in Demo or the header in Live. Tool detection checks PATH, not sign-in.

Live Studio and automation prepare real Git worktrees under `<workspace>/.relay` using Git's configured HTTPS credentials. Choose the QA repository before starting; automation uses the application default. After a refresh, select the same ticket and readiness event to resume. Relay verifies the recorded checkout and preserves edits. Stopping during preparation lets Git finish without starting the agent. Ticket context, artifacts and read-only PR snapshots live beside the QA worktree. Relay does not run setup scripts or remove workspaces; review retained files before manual cleanup.

### Live CLI sessions

Use trusted native macOS installations on PATH. If you're already signed in to the CLI, start Relay normally. No API key setup is required. To sign in or renew an expired session, run `claude auth login`, `copilot login` or `codex login` in Terminal, then retry. Settings checks PATH only. Relay runs `claude -p`, `copilot -p` or `codex exec --sandbox workspace-write` directly in the selected worktree with Relay's inherited environment and the CLI's own login, tools and permission settings. Relay pre-approves Claude and Copilot file edits for `.spec.ts` files in the ticket worktree, not arbitrary shell commands. There is no provider fallback. The CLI may reject interactive requests in noninteractive mode. Worktrees separate edits but are not security boundaries: use only trusted repositories and tickets, including for automation. Native sessions start fresh for worktrees previously used with a private CLI home. A ten-minute timeout or 1 MiB output limit stops the CLI. Activity shows the latest redacted run; Spec lists observed file changes, not test results. Resume reuses provider state when a session ID was emitted, otherwise only the checkout. Native provider caches may contain raw transcripts; protect artifacts accordingly.

On macOS with Clang, `pnpm test` exercises parallel native fake workers. `RELAY_AGENT_SMOKE=probe node --test apps/desktop/agents.test.ts` checks installed CLI capabilities and Claude/Codex sign-in against disposable QA repositories. Copilot checks authentication on the first request. Replace `probe` with `live` to send synthetic prompts using the signed-in accounts (may incur charges).

To check persistence, switch to and wait for Live setup, quit Relay completely, then run `pnpm start` again. The app should reopen on setup. Switch back to Demo to see the sample queue.

The standalone `index.html` is the original prototype. Desktop code lives under `apps/desktop`; the renderer uses Tailwind and shadcn/ui components in `renderer/components/ui`.
