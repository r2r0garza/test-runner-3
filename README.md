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

Live Studio and automation prepare real Git worktrees under `<workspace>/.relay` using Git's configured HTTPS credentials. Choose the QA repository before starting; automation uses the application default. After a refresh, select the same ticket and readiness event to resume. Relay verifies the recorded checkout and preserves edits. Stopping during preparation lets Git finish without starting the simulated agent. Ticket context, artifacts and read-only PR snapshots live beside the QA worktree. Relay does not run setup scripts or remove workspaces; review retained files before manual cleanup.

To check persistence, switch to and wait for Live setup, quit Relay completely, then run `pnpm start` again. The app should reopen on setup. Switch back to Demo to see the sample queue.

The standalone `index.html` is the original prototype. Desktop code lives under `apps/desktop`; the renderer uses Tailwind and shadcn/ui components in `renderer/components/ui`.
