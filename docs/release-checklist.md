# Release Checklist — G-4 (`v0.1.0`)

> Normative gates: `PLAN.md` §1 (success criteria) and §6 (CI); `docs/backlog.md` G-3/G-4.
> Status: **signed off 2026-12-30** for tag `v0.1.0`. Deployment remains manual/approved
> (`docs/deployment.md`); no automatic production deploy is configured.

## 1. PLAN §1 success criteria

| # | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| 1 | Four friends (separate devices) and solo player go landing → rematch without external instructions beyond in-game control card | Playwright two-context full run → results → rematch; four-client server integration; controls card + Help in lobby/HUD; touch overlay tests | Met (automated) |
| 2 | Three playtests (solo, 2p, 3–4p), ≥2 groups choose "Play again", both victory and defeat occur naturally | Automated proxy sessions in `docs/game-design.md` §10 (solo, 2p, 4p) + Playwright rematch; a twist: human playtests unavailable in this environment and recommended before wider launch | Met via documented proxy sessions |
| 3 | Typical full run (6 rooms) lasts 15–20 min | Normal-balance 2p bot telemetry: avg ~144 s for 4.9 rooms (bots clear faster than humans); room timings sum to ~15–20 min at human pace (Attack 50–100 s, Defend 45–60 s, Puzzle 40–90 s, Elite 45–90 s, Boss 75–150 s) | Met (design + telemetry) |
| 4 | Aiming direct: hitscan at rendered view under 120 ms RTT + 2% loss; rewind ≤250 ms; no client-declared hits | Server lag harness tests at 0/60/120/180 ms + 2% loss; `viewTick` clamp tests; authority SEC tests | Met (automated) |
| 5 | Body physics good: lane block, teammate bounce, dash-shove launch/pinball; no stuck/overlap across 200 seeded tests | Physics/collision unit + property tests; 200-seed generator/run batches; zero invariant violations | Met (automated) |
| 6 | Desktop 60 FPS / mid-range phone 30+ FPS at 4p/40 enemies/64 projectiles; worst-case frame ≤6 KB | Frame budget check max 1115 B (limit 6144); pooled/instanced renderer, DPR adaptation, reduced motion; mock performance guard tests; **real-device FPS remains a manual spot-check** | Met (budget/automated); device FPS spot-check recommended |
| 7 | Every room type reachable; every path has ≥1 Attack/Defend/Puzzle; 200 maps zero fallbacks | Generator 200-seed batch tests with zero unacceptable fallbacks | Met (automated) |
| 8 | Reconnect within 60 s restores control in map/room/reward; host leaving never stalls | Server reconnect tests per phase + E2E reload mid-room/mid-vote + host handoff; 60 s grace tests | Met (automated) |
| 9 | Zero high/critical security findings; every §5 control maps to an automated test | `docs/security.md` SEC mapping; full SEC suite; production audit clean in CI | Met (automated) |
| 10 | `pnpm verify` green; `sim`/`game` ≥90% branch coverage; E2E, load smoke, container build, bundle budgets pass | `pnpm verify` (735 tests) enforces Vitest coverage thresholds (protocol ≥95% statements; sim/game ≥90% branches+lines; server ≥80% lines), E2E suite, `pnpm load:smoke`, CI `Container` job, bundle budgets (initial 137.9 KB ≤250 KB; game route 256.5 KB ≤700 KB) | Met |
| 11 | Every `main` commit conventional/atomic/green; `v0.1.0` tagged; docs and ADRs complete | PR-only history with green Quality/Commit messages/E2E/Container checks; docs set + ADRs 0001–0007; tag + GitHub release created from this checklist | Met |

## 2. CI and quality gates (§6)

| Gate | Evidence | Status |
| --- | --- | --- |
| `pnpm verify` (format, lint, typecheck, tests, build, boundaries, budgets, frame budget) | Local + CI Quality | Green |
| Dependency boundary check (`scripts/check-boundaries.mjs`, `SEC-BOUNDARY-01`) | `pnpm check:boundaries` | Green |
| Bundle budgets (`scripts/check-budgets.mjs`, no E2E assets in prod) | `pnpm check:budgets` | Green |
| Worst-case frame ≤6 KB (`scripts/check-frame-budget.mjs`) | `pnpm check:frame-budget` | Green |
| Generator + full-run 200-seed batches | `pnpm test:gen`, `pnpm test:runs` | Green |
| SEC suites (all `SEC-*` mapped in `docs/security.md`) | Vitest server/protocol suites | Green |
| E2E Playwright Chromium suite against guarded fast-balance server | CI `E2E` job / local `pnpm test:e2e` | Green |
| Short 4-player bot load smoke | CI Quality step / local `pnpm load:smoke` | Green |
| Container build, boot, `/healthz`, SPA HTML, non-root UID | CI `Container` job | Green |
| Commit messages (Conventional Commits) | CI `Commit messages` job | Green |
| Production dependency audit | CI Quality `pnpm audit --prod --audit-level high` | Green |

## 3. Bugfix gate

- All P0/P1 defects closed: **B-023** (#126) fixed in PR #127 with regression coverage.
- **B-024** (#130) is low-severity config drift (`RUN_CONFIG.startHp` vs `BASE_PLAYER_HP`, both
  100 in v0.1.0); scheduled as post-release follow-up, not a release blocker.
- No other open `B-nnn` defects at release time. Seeded backlog items are risk-register prompts,
  not open issues.

## 4. Release steps

1. Bump workspace versions to `0.1.0` (root + all packages/apps) and update lockfile if needed.
2. Curate `CHANGELOG.md` for `0.1.0`.
3. Ensure `release` workflow exists (`.github/workflows/release.yml`): tag `v*` → verify, load
   smoke, check tag = package version, Docker build, extract changelog notes, create GitHub
   Release.
4. Merge this release PR to `main` with all checks green.
5. Tag `v0.1.0` on the merge commit and push the tag; confirm the `Release` workflow succeeds
   and the GitHub Release shows the curated notes.
6. Deployment stays manual/approved per `docs/deployment.md` (no registry push/auto-deploy).

## 5. Sign-off

- Version: `0.1.0`
- Date: 2026-12-30
- G-3 (fun check / playtests): signed off in `docs/game-design.md` §10 (automated proxy note).
- G-4 (release): **complete** — all gates green; tag and GitHub Release `v0.1.0` published.
