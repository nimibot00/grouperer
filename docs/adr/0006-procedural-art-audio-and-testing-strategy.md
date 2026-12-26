# ADR 0006: Procedural zero-asset art/audio, testing and CI strategy

- Status: Accepted
- Date: 2026-12-26
- Related: `PLAN.md` §1, §4.8, §6–§7; `docs/system-contracts.md` C6, C8, C9; issues #2–#7, #41–#60

## Context

The team is small and AI-assisted, with no artist or asset pipeline at the start. We still need a distinctive, readable 3D presentation and satisfying feedback, plus tests and CI that let agents iterate safely without breaking game rules, netcode, or security. Scope is Full Act Zero in roughly 15–20 focused days, with a 2-player physics/netcode sandbox before content.

## Decision

- **Visuals:** fully procedural low-poly 3D built from Three.js primitives—faceted diorama rooms, circular pillars/props, capsule/cloak lantern-bearers, blob/dart/brute/boss meshes, emissive orbs, pooled beam/particles, warm fire vs cool indigo/magenta palette, fog and a fixed angled camera. No external models, textures, or fonts in v0.1.
- **Audio:** tiny Web Audio synthesizer generating cues at runtime (beams, hits, death pops, dash, shove, bonk, orbs, runes, embers, boss, victory/defeat, ambient); no audio files, no music in v0.1; mute persisted locally; unlock on first gesture.
- **Presentation decoupling:** React owns screens, HUD (updated at 5–10 Hz), voting UI, results; R3F owns only the live room canvas (lazy-loaded chunk). A mutable net/render store outside React is read in `useFrame`; **no React state updates in `useFrame`**; pools/instancing; no per-frame allocations in hot paths; DPR capped/adaptive.
- **Budgets:** initial JS ≤250 KB gzip; total game route JS ≤700 KB gzip; worst-case frame ≤6 KB; 60 FPS desktop / 30+ FPS mid-range phone at 4 players, 40 enemies, 64 projectiles; load target ≥20 concurrent 4-player rooms at 20 Hz on a small single instance.
- **Testing pyramid:** pure unit/property tests for `sim` and generator batches (200 seeds, zero fallbacks) and game rules; golden seeded full-run bots with test-only aimbot under `game/src/bots` (never exposed by production); protocol round-trip/size tests; server integration with real Socket.IO on ephemeral ports, fake clocks/schedulers, and a lag/loss simulator; client netcode unit tests (sampler, aim projection, reconciler, interpolation); React Testing Library + axe; Playwright E2E with a guarded `E2E_FAST_BALANCE` test profile. Deterministic tests: seeded RNG, injected clocks, no sleeps. Coverage gates: `sim`/`game` ≥90% branches and lines, server ≥80%.
- **CI:** GitHub Actions on push/PR: Quality job (`pnpm verify` + production audit, Node from `.nvmrc`, pnpm from `packageManager`, pnpm store cached, SHA-pinned actions, `contents: read`), PR commitlint job, later E2E, load smoke, container build, and size/boundary checks. Red required checks block merge; main uses PRs + linear history (ruleset `protect-main`).
- **Docs/agents:** `AGENTS.md` is a concise map, not an encyclopedia; ADRs and contracts own the *why* and exact rules; recipes cover common changes; every feature/fix maps to a GitHub issue; Conventional Commits; PR template checklist; feature vs bugfix branches. Balance values live in typed content modules/`balance.ts` and are tuned via bot telemetry + playtests.

## Consequences

- Zero external asset/licensing pipeline and fast loading; the look relies on lighting, composition, VFX, and animation code rather than bespoke models.
- Pools/instancing and the no-setState-in-useFrame rule are performance-critical review items; bundle and frame budgets are tested in CI.
- E2E fast profile only runs when `NODE_ENV=test` and `E2E_FAST_BALANCE=1`; production ignores it with a warning.
- Test-only bots/aimbot live in server-only code and are never wired to production endpoints.
- Procedural art can feel flat if lighting/VFX are neglected; playtests and visual review remain necessary.

## Alternatives considered

- Commissioned or CC0 asset packs: better fidelity, but adds licensing/attribution, loading, asset pipeline, CSP, and time costs before core fun is validated; deferred.
- Auto-battler (no manual aim): simpler netcode, but rejected by product direction (aim skill is a pillar; only Nanny Lantern grants auto-aim).
- Heavy visual testing via pixel snapshots: brittle for procedural WebGL; replaced by behavioral assertions, HUD checks, and manual screenshot review.
- Required human approval on every PR in a solo repo: blocks delivery; ruleset requires PRs + green checks and permits self-merge, with reviews optional for collaborators.

## References

- `PLAN.md` §4.8, §6–§7
- `docs/system-contracts.md` C6–C9
- `.github/workflows/ci.yml`, `.github/dependabot.yml`
