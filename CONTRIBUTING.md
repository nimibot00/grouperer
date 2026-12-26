# Contributing to Grouperer

Thanks for helping build Grouperer. This project favors small, verifiable changes, explicit contracts, and a clean history. Be kind and assume good intent in reviews and issues.

## Setup

1. Install **Node.js 26.15.1** (`.nvmrc`) and **pnpm 10.29.2** (`packageManager`; e.g. `npm install -g pnpm@10.29.2` or `corepack enable`).
2. `pnpm install` — installs dependencies from the frozen lockfile and installs local Git hooks (`simple-git-hooks`).
3. `pnpm verify` — confirm the baseline is green before changing anything.

Windows/PowerShell: if `pnpm.ps1` is blocked by execution policy, use `pnpm.cmd verify` or run from Git Bash.

## Find or file an issue

- **Features** live in [`docs/backlog.md`](./docs/backlog.md) and GitHub Issues (`[F-nnn] …`, label `type: feature`, assigned to a milestone). Work only on features from the active milestone unless a maintainer agrees otherwise.
- **Bugs** use the Bugfix issue form (`[B-nnn] …`, label `type: bugfix`). Before filing, search for duplicates. Include severity, build/commit, seed/room/player count, steps to reproduce, expected vs actual, logs/screenshots (no cookies/tokens), and the regression test to add.
- The `B-001`–`B-020` list in the backlog is a seeded risk register, not a list of confirmed defects. Open a `B-nnn` issue only when a failure is observed, using the next free ID.

## Branch and PR workflow

`main` is protected by ruleset `protect-main`: no direct pushes, required checks (`Quality`, `Commit messages`), linear history, no deletion/force-push; only rebase/squash merges. Required checks must pass before merge.

1. Update `main`: `git switch main && git pull --ff-only`.
2. Create a short-lived branch from the issue:
   - Feature: `feat/f-nnn-short-slug`
   - Bugfix: `fix/b-nnn-short-slug`
3. Write the failing test first for behavior changes and bugfixes (unit/property, generator batch, server integration, client netcode unit, component, or E2E as appropriate).
4. Implement in the package that owns the behavior — see the map in [`AGENTS.md`](./AGENTS.md). Rules belong in `packages/game` (or shared motion in `packages/sim`), wire formats in `packages/protocol`, orchestration in `apps/server`, and rendering/UI in `apps/web`. Never import `@grouperer/game` from `apps/web`.
5. Run focused tests while iterating, then `pnpm verify` (format check, lint, typecheck, tests, build).
6. Commit atomically using Conventional Commits (see below). The pre-commit hook runs Biome on staged files; do not bypass it.
7. Push your branch, open a PR using the template, include `Closes #<issue>`, and use a conventional PR title (it becomes the squash/rebase message for squashed merges). Keep PRs focused; update your branch by rebasing if `main` moved.
8. Wait for `Quality` and `Commit messages` to pass; a maintainer merges via **Rebase and merge** (or squash for messy histories) and deletes the branch.

Use draft PRs for early feedback. Never force-push `main` or a branch someone else is working on without coordination. If hooks/checks are failing, fix the cause — do not skip them.

## Commit messages

Format: `<type>(<scope>): <imperative summary>` (header ≤72 chars; body explains *why* when non-obvious; footers optional).

- Types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`, `revert`
- Scopes: `protocol`, `sim`, `game`, `server`, `web`, `e2e`, `security`, `ci`, `docs`, `adr`, `build`, `release`, `deps` (scope is optional)
- Examples:
  - `feat(sim): add shared player movement and dash step`
  - `fix(server): reject stale input sequences after reconnect`
  - `docs(adr): record roguelike architecture and security decisions`

Commitlint config is in `commitlint.config.mjs`; test a message locally with `pnpm exec commitlint` or lint the last commit with `git log -1 --format=%s | pnpm exec commitlint`.

## Bugfix rules

- One bugfix = one issue (`B-nnn`) = one `fix/b-nnn-slug` branch = one PR. Do not hide bugfixes inside feature PRs.
- A bugfix PR must include a regression test that fails before the fix (or a documented reason if a test is impossible, with a follow-up issue).
- Add the fix to `docs/backlog.md`'s risk register only if it reveals a new recurring failure mode; link the issue.
- Security-sensitive bugfixes also update `docs/security.md` and map to a `SEC-*` test.

## Contracts, ADRs and docs

- [`PLAN.md`](./PLAN.md), [`docs/system-contracts.md`](./docs/system-contracts.md) and [`docs/generators.md`](./docs/generators.md) are normative. If your change alters behavior or interfaces, update the relevant contract in the same PR.
- Structural changes (tick model, protocol shape, security limits, formulas/caps, run structure, dependencies) need an ADR addition/amendment in `docs/adr/` before or with the change.
- Tuning starting balance values in `balance.ts`/content modules is normal and does not need an ADR, but update docs if a published table changes.
- No magic gameplay numbers in rule code: read values from `packages/game/src/balance.ts` and the typed `packages/game/src/content/` registry (enemies, elites, boss, Hearth, puzzles, rooms, boons, event codes); new values get a typed config entry with a matching registry test.
- Keep `AGENTS.md` accurate when commands, paths, or invariants change.

## Definition of Done

A PR is ready to merge when:

- [ ] The linked issue's acceptance criteria are met and edge/failure states are handled.
- [ ] Tests cover the change at the right layer; bugfixes include a regression test first.
- [ ] Authority and security were considered (inputs only, validation, limits, no secrets/log leakage).
- [ ] UI changes are keyboard/touch checked, read well at 360 px portrait menus and 844×390 landscape rooms, and respect reduced motion; overlays are axe-clean where relevant.
- [ ] No per-frame React state, no unbudgeted allocations; frame/bundle budgets respected.
- [ ] Docs/contracts/ADRs/recipes are updated; PR template checklist completed.
- [ ] `pnpm verify` and required GitHub checks are green; commits are conventional and atomic.

## Reporting security issues

Please do not post exploit details, cookies, tokens, or other players' data in public issues. Contact the repository owner privately for vulnerabilities; include reproduction steps and affected commit. Public fixes should still land through a guarded Bugfix issue/PR once the report is handled.

## License

By contributing, you agree that your contributions may be licensed under the project's final license (to be decided before public release; see README).
