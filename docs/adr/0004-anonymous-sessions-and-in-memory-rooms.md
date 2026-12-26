# ADR 0004: Anonymous sessions and in-memory rooms

- Status: Accepted
- Date: 2026-12-26
- Related: `PLAN.md` §4.7, §4.9; `docs/system-contracts.md` C3, C7; issues #30–#38

## Context

Players should join a friend's room in seconds—no downloads, no accounts, no emails. The game is ephemeral and social: runs last 15–20 minutes, parties are at most four, and there is no persistent inventory or progression in v0.1. We still need stable identity across reconnects and protection against session hijacking and griefing.

## Decision

- **Anonymous guest sessions:** `POST /api/session` issues/refreshes a random 256-bit opaque token in an `HttpOnly`, `SameSite=Lax`, `Secure`-in-production cookie. Only a hash of the token is stored in server memory. No passwords, emails, OAuth, or third-party auth. Sessions expire after 24 h; tokens never appear in URLs or logs.
- **One active socket per session:** a new connection replaces the previous one (`session:replaced`), preventing double-submit tabs. Actions are keyed to server-side player ids, never socket ids. Reconnect after refresh/network drop reattaches to the same roster player and sends fresh per-player state.
- **In-memory RoomRepository and RoomService:** rooms are keyed by 6-char CSPRNG codes from a 31-char alphabet, capacity 4, with join-order color/symbol slots. Lobby supports create/join/kick/start; host = earliest-joined connected player and migrates immediately. No horizontal scaling, Redis, or database in v0.1; a server restart ends active runs (documented).
- **Lifecycle policies:** lobby disconnect grace 60 s; run states map/room/reward/results are command- or deadline-driven with wall-clock deadlines only for votes and lifecycle caps; all-players-disconnected for 20 s abandons a run to lobby; rooms expire after 2 h idle; sessions 24 h.
- **RoomRunner:** one fixed-step loop per live room using an injectable scheduler; 25 ms interval, clamp accumulator to 250 ms, run `floor(acc/50ms)` ticks capped at 5 catch-up ticks per wake. Each tick consumes one input per player, steps `game.stepRoom`, drains events, and emits frames/events. Runners stop on clear/fail countdown end, abandon, or shutdown.
- **New joins during a run are rejected** (`RUN_IN_PROGRESS`); only reconnecting existing sessions are allowed. Rematch drops offline players; host can return to lobby.

## Consequences

- Zero signup friction for friends; no personal data beyond transient display names in memory; only a strictly necessary cookie, so no cookie banner.
- No persistent stats, accounts, or recovery across devices/browsers; clearing cookies or switching devices makes a player a new guest.
- Server restarts/deploys drop active runs; deploys should be done outside game nights.
- Single process bounds capacity (target ≥20 concurrent 4-player rooms on a small instance); scaling later needs a repository/Redis adapter and shared room ownership.
- Session cookie + Origin allowlist + per-session reconnect semantics must be tested (see ADR 0005).

## Alternatives considered

- Account system (email/OAuth): adds friction, privacy obligations, and operational surface for zero v0.1 gameplay value.
- Database/session store now: persistence is not needed for 15-minute anonymous runs; the repository seam can be replaced later.
- Host-authoritative P2P rooms: avoids server cost but exposes cheating, NAT traversal, and host advantage; violates server authority.
- Tokens in URL query strings: leak via logs/history; rejected.

## References

- `PLAN.md` §4.7, §4.9
- `docs/system-contracts.md` C3, C7
