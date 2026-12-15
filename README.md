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

Demo starts with 18 sample tickets. Runs, settings, automation and studio sessions are simulations held in memory. Reloading or switching to Live clears demo changes. Live shows setup only; there are no external connections. Only the selected profile is saved, in `relay.sqlite` under Electron's user data directory.

To check persistence, switch to and wait for Live setup, quit Relay completely, then run `pnpm start` again. The app should reopen on setup. Switch back to Demo to see the sample queue.

The standalone `index.html` is the original prototype. Desktop code lives under `apps/desktop`; the renderer uses Tailwind and shadcn/ui components in `renderer/components/ui`.
