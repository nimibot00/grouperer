# Grouperer — Recipes

Step-by-step guides for common changes. Always start from an issue (`feat/f-nnn-slug` or
`fix/b-nnn-slug`), write tests first where practical, update docs/contracts/ADR if behavior or
interfaces change, and run `pnpm verify` (plus `pnpm test:e2e` for UI/flow changes).

## Add or tune an enemy

1. **Contract check:** read `docs/system-contracts.md` C1/C6 §2 and `docs/generators.md` §4. If the
   change alters formulas/caps/structure, update the contract + add/supersede an ADR first.
2. **Balance/content:** add or tune stats in `packages/game/src/balance.ts` (`ACTOR_STATS`) and
   `packages/game/src/content/enemies.ts` (speeds/reach/windup/recover/damage). Encounter budget
   costs/weights live in `packages/game/src/content/rooms.ts`; kind codes for the wire belong in
   `packages/protocol/src/frame.ts` (`ENEMY_KIND_CODES`) if a new kind is added.
3. **Simulation:** implement/extend AI in `packages/game/src/ai/enemyAi.ts` (or elite/boss modules),
   keep it pure/deterministic, consume `EnemyAiContext`, return updated actors/brains/events/
   projectile spawns.
4. **Room integration:** ensure spawning/cleanup/snapshots/events flow through
   `packages/game/src/room/stepRoom.ts` and `frame/buildFrame.ts`/`buildEvents.ts`.
5. **Client rendering:** only if a new kind appears, update `apps/web/src/game/Entities.tsx` /
   `entityPose.ts` (geometry/profile/pool capacity) and FX/audio event handlers in
   `apps/web/src/game/fxSystem.ts` + `apps/web/src/audio/synth.ts`.
6. **Tests:** add deterministic unit/room tests in `packages/game/test` (timelines, damage,
   collision, caps), update golden/bot expectations if balance shifts, run `pnpm bots` before/after
   for telemetry, and add an event mapping test if new event codes were added.

## Add or tune a boon

1. Read `docs/system-contracts.md` C4 (boon formulas, max tiers, rarity, caps) and C6 §6.
2. Add the definition in `packages/game/src/content/boons.ts` (`BoonId`,
   `BOON_DEFINITIONS`: name, rarity, maxTier, flavor) and compute its values in
   `computeTeamModifiers` / `TeamModifiers` in `content/modifiers.ts` — never check boon ids
   ad-hoc inside physics/AI.
3. Add a generated description case in `packages/game/src/content/rewards.ts` (`describeBoon`)
   using modifier numbers so reward cards match gameplay.
4. Apply immediate pick effects (if any) in `applyBoonImmediate` / run engine reward resolution;
   ensure reward offers (`generateBoonOffer`) respect rarity weights, elite non-common guarantee,
   max-tier exclusion, and max 5 picks.
5. Mirror display metadata (name/rarity/maxTier/flavor) in the client's
   `apps/web/src/content/boonMeta.ts` — web must not import game code.
6. Tests: `packages/game/test/boons.test.ts`, `rewardOffers.test.ts`, content consistency tests;
   add a golden edge case for any new interaction.

## Add a puzzle type or room archetype

1. **Contract:** update/extend C5 (`docs/generators.md`) and C6 §5; add/supersede an ADR for
   structural changes.
2. **Types/generator:** extend room/puzzle types in `packages/game/src/generators/roomTypes.ts`,
   generation/validation in `roomLayout.ts`, `roomValidation.ts`, `room-clearances.ts`, and
   canonical fallbacks in `room-fallbacks.ts`. Use deterministic `rngForStream(...)` only;
   validate explicit constraints; reroll ≤50; fallback must pass validators.
3. **Room script:** implement state/events/win-lose in `packages/game/src/room/createRoom.ts` /
   `stepRoom.ts` and add objective state to `protocol` (`frame.ts`) + `frame/buildFrame.ts` +
   snapshot builders.
4. **Content:** add timings/radii to `content/puzzle.ts` or `content/rooms.ts`; encounter
   scheduling in `generators/encounter.ts` and `battle`/harass config.
5. **Web UI:** add objective HUD panel in `apps/web/src/hud/hudModel.ts` + `ui/RoomHud.tsx`,
   prompts/interactability, renderer arena/objective props if new prop kind, and FX/audio hooks.
6. **Tests:** generator 200-seed/50-seed batches (zero unexpected fallbacks), script tests incl.
   edge cases, frame budget test, server full-run integration if a new room type enters maps,
   component HUD test, and (if needed) E2E fast-profile transform/autopilot handling.

## Add a route, screen or overlay

1. Read C9 for copy, accessibility, keyboard/touch rules and mobile behavior.
2. Keep server authority: screens render `room:snapshot` + net store; never infer outcomes or
   trust client state. Use `data-testid="screen-*"` roots for E2E selectors.
3. For overlays, use `apps/web/src/ui/Dialog.tsx` (focus trap, Esc close, focus restore, initial
   focus); use `ConfirmDialog` for destructive actions; add `aria-live` or `role="status"` where C9
   requires announcements. Use semantic buttons and labels; min 44 px tap targets.
4. Apply settings (mute/reduced motion/damage numbers/control hints) through
   `apps/web/src/settings/settings.ts`; animate via CSS respecting `prefers-reduced-motion` and
   `html.reduced-motion`.
5. Add RTL component test in `apps/web/test` (including axe via `helpers/a11y.ts`) and a
   Playwright scenario in `tests/e2e` when the flow is part of a run or recovery path.
6. Update screenshot/README docs if the landing/lobby/map experience changes.

## Add or change a protocol command/event

1. Update `docs/system-contracts.md` C7 and `packages/protocol/src` schemas/constants/errors
   (strict objects, bounded sizes, stable error codes).
2. Update server command router/gateway (`apps/server/src/realtime/roomGateway.ts`) and pure
   engine command handling in `packages/game/src/run/engine.ts`; validate phases/host/permissions
   and return `fail(code)` for invalid states.
3. Extend `frame/buildEvents.ts`/`buildFrame.ts` tuple encoding and keep `INPUT_LIMITS`/byte
   budgets in mind; update event-code consistency tests.
4. Client: parse/validate on receive (`socket.ts` schemas), handle in net store/FX/audio/HUD;
   never treat events as authority.
5. Tests: protocol accept/reject tables, server command/guard tests, full-run integration event
   coverage, web component/netcode tests, and `scripts/check-frame-budget.mjs`/`check-budgets.mjs`
   must stay green.

## Add a SEC control or security test

1. Update the threat model/control in `docs/security.md` and, if structural, ADR 0005.
2. Implement the control in the owning server/protocol/web module with stable error mapping and
   structured logging (ids/counts only, never cookies/tokens/raw input/IPs).
3. Add a named test mapped in the `SEC test mapping` table in `docs/security.md` (e.g.,
   `SEC-AUTH-01` in `apps/server/test/socketAuth.test.ts`), using real HTTP/Socket.IO where
   appropriate and fake clocks for rate limits.
4. Verify with `pnpm verify` and relevant E2E/SEC suites; update limits docs if values changed
   (contract update first).

## Add a bugfix regression test

1. Open a `B-nnn` issue with severity, build/seed/room/player count, repro steps, expected vs
   actual, evidence, and the regression test to add.
2. Branch `fix/b-nnn-slug`; add a deterministic failing test first (no sleeps; seeded/fake clock).
3. Fix in the owning package without hiding it in a feature PR; run focused tests + `pnpm verify`
   + `pnpm test:e2e` when relevant; link `Closes #<issue>` in the PR.

## Refresh E2E / screenshots / release

- `pnpm test:e2e` builds E2E-mode web (`build:e2e` adds same-origin `axe.min.js`) and runs Playwright
  against `scripts/start-e2e-server.mjs` (guarded fast-balance profile).
- Screenshots: `pnpm build && node scripts/capture-screenshots.mjs` captures landing/lobby/map into
  `docs/screenshots/`.
- Release: follow `PLAN.md` §7.2 and `docs/release-checklist.md` (G-4) — bump versions, curate
  `CHANGELOG.md`, verify `pnpm verify` + `pnpm test:e2e` + `pnpm load:smoke`, merge, tag `v0.1.0`,
  push the tag so `.github/workflows/release.yml` publishes the GitHub Release; deployment remains
  manual per `docs/deployment.md`.
