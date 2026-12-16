# 001 — Desktop foundation

Start here. Keep [the HTML prototype](../index.html) intact as the visual and interaction reference. The goal is a working local desktop shell, not a hosted service.

## Roadmap

After the shell, build [configuration](002-configuration.md), [integrations](003-integrations.md), [workspaces](004-workspaces.md), [CLI agents](005-agent-orchestration.md), [Agent Studio](006-agent-studio.md), [review and delivery](007-review-delivery.md), [automation](008-automation.md), then [distribution](009-distribution.md). Each phase should leave the app runnable. Record verification and unresolved issues in the relevant plan before moving on.

## Frontend requirement for all phases

Build the React frontend with **shadcn/ui** and Tailwind CSS. Initialize shadcn in the renderer and keep its components in `components/ui`. Compose screens from those components, including Button, Dialog, Select, Table and Tabs. Use shared theme tokens to match Relay’s mockup. Build custom pieces only for specialized features such as the live browser viewport, using shadcn/ui for the surrounding controls.

For every UI change, verify that standard controls use the shared shadcn/ui components and that keyboard navigation and focus handling work.

## Build

Use pnpm, Electron, React, TypeScript and electron-vite. Keep the renderer under `apps/desktop` with main and preload entry points. Keep domain logic independent of Electron; extract worker packages as their first real use appears. Document development, build, typecheck and test commands.

Port the prototype navigation, application summaries, queue filters, ticket detail and remaining views into components. Use an explicitly labeled demo profile for fixtures, never real integrations. An empty live profile should lead to setup, not display fake results.

The main process owns SQLite in the OS user data directory. Apply versioned migrations on startup. Use a sandboxed renderer, context isolation and a narrow, validated preload API. No raw shell, database or filesystem access in the renderer. Long-running jobs belong in workers.

## Acceptance

Launch from a clean checkout. Navigate every view, search the sample queue and open a ticket. Relaunch without losing the selected profile. Reject invalid IPC requests. Confirm the original HTML still opens independently.

## Verification — Phase 1

On macOS with Node 24 and pnpm 12, installation, frozen lockfile check, typecheck, tests and production build passed. Opened the unchanged standalone HTML and compared it with the built Electron overview. Using a fresh disposable Electron profile, visited all five views, searched for `guest`, opened #4826, dismissed with Escape, verified focus returned to the ticket button and switched to Live setup. Standard controls use shared shadcn components.

Tests cover database creation and reopening with Live selected, plus rejection of untrusted and malformed requests at the main-process handler boundary. The user confirmed that Relay reopened in Live after quitting and restarting with `npm run dev`.

Phase 1 complete. In a fresh source copy without existing dependencies or build output, frozen-lockfile installation, typecheck, both tests and build passed. Electron launched and displayed the test queue and guest checkout ticket. This used a source copy rather than a Git checkout because the workspace had no Git repository. Live configuration and real integrations remain out of scope.
