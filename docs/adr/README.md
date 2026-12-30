# Architecture Decision Records

This directory records the decisions that shape Grouperer. ADRs are immutable once accepted; supersede one with a new ADR instead of rewriting history. `PLAN.md` and the contracts in [`docs/system-contracts.md`](../system-contracts.md) and [`docs/generators.md`](../generators.md) are the normative sources for exact rules.

| ADR | Title | Status |
| --- | --- | --- |
| [0001](./0001-typescript-monorepo-and-2-5d-stack.md) | TypeScript monorepo and 2.5D rendering stack | Accepted |
| [0002](./0002-authoritative-simulation-and-manual-aim-netcode.md) | Authoritative simulation, manual-aim netcode and solid-body collisions | Accepted |
| [0003](./0003-roguelike-run-structure-and-procedural-generation.md) | Roguelike run structure, seeded generation and shared team boons | Accepted |
| [0004](./0004-anonymous-sessions-and-in-memory-rooms.md) | Anonymous sessions and in-memory rooms | Accepted |
| [0005](./0005-security-baseline.md) | Security baseline for the realtime co-op roguelike | Accepted |
| [0006](./0006-procedural-art-audio-and-testing-strategy.md) | Procedural zero-asset art/audio, testing and CI strategy | Accepted |
| [0007](./0007-hardening-e2e-profile-and-container-release.md) | Hardening, guarded E2E profile, container release | Accepted |

## Template for new ADRs

```markdown
# ADR NNNN: Title

- Status: Proposed | Accepted | Superseded by ADR-XXXX
- Date: YYYY-MM-DD
- Related: contract sections, issues

## Context

## Decision

## Consequences

## Alternatives considered

## References
```
