# ADR 0005: Security baseline for the realtime co-op roguelike

- Status: Accepted
- Date: 2026-12-26
- Related: `PLAN.md` §5; `docs/system-contracts.md` C1, C2, C3, C7; issues #7, #30, #36, #38

## Context

Grouperer exposes a persistent WebSocket endpoint and a browser game to the public internet with no accounts. The threat model includes modified clients (aimbots, speed/teleport, fake hits, cooldown bypass), cross-site WebSocket hijacking, XSS/injection through names, vote/boon tampering, input flooding, CPU exhaustion via rooms or generators, and supply-chain compromise. OWASP's WebSocket, Input Validation, CSP, and Session Management guidance applies directly.

## Decision

Adopt the OWASP-aligned baseline as non-negotiable engineering constraints:

- **Transport & origin:** WSS/TLS terminated at the host; exact `APP_ORIGINS` allowlist on Socket.IO handshake and `POST /api/session`; Socket.IO WebSocket-only transport; `maxHttpBufferSize` 8 KB; `perMessageDeflate: false`; connection-state recovery disabled; no wildcard CORS; strict `TRUST_PROXY`.
- **Sessions:** anonymous HttpOnly + `SameSite=Lax` cookie, `Secure` in production, 256-bit opaque tokens stored only as hashes in memory; no tokens in URLs or logs; one active socket per session; `session:replaced` on second tab.
- **Input validation & authority:** strict Zod schemas at command boundaries and a fuzz-tested hot-path guard for `InputFrame`; unknown keys and non-finite numbers rejected; clients send input/vote intent only. Server owns hit registration (viewTick clamped to 250 ms), cooldowns, collisions, seeds, map/boon offers, objectives, results. Only outgoing nodes/offered boons accepted; one vote per player per phase; phase and host guards on every command.
- **Rate/size/cost limits:** input token bucket ~35/s burst 40; queue 4; seq lead ≤8; commands 10/min; join/create 20/min per IP; session creation 30/min per IP; active rooms cap 100; 40 enemies, 64 projectiles, 12 launched, 6 puzzle harassers, 128 events/tick; generator retries bounded (≤50) with fallback; hard caps 45 min/run, 5 min zero-input live room, 20 s all-disconnected grace, 60 s lobby grace, 2 h idle room TTL.
- **Headers/CSP:** HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `frame-ancestors 'none'`, strict CSP (`default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; connect-src 'self' wss://<app-host>`), self-hosted styles/fonts, no third-party scripts/analytics/CDNs.
- **XSS/content:** display names restricted to Unicode letters/numbers + limited punctuation, 1–20 chars, unique per room; React escaping; no `dangerouslySetInnerHTML`, `eval`, or dynamic HTML; generated names/room titles rendered as text/SVG shapes.
- **Logging/privacy:** structured security events with ids/counts only—never cookies, tokens, full input streams, or IPs in message bodies; no accounts/PII; no analytics.
- **Supply chain:** frozen lockfile installs in CI, production audit step, minimal dependencies, Dependabot groups, GitHub Actions pinned to commit SHAs, top-level `permissions: contents: read`, no unreviewed post-install scripts (pnpm `onlyBuiltDependencies` allowlist).
- **Verification:** automated SEC suites (aim/hitscan, movement/collision authority, input/queue abuse, run/vote authority, state/timers, auth/host rules, CSWSH/cookies, DoS caps, XSS/headers, bundle boundary checks, supply chain) plus pre-release load test, manual modified-client/DevTools checks, and an OWASP ZAP baseline once hosted.

## Consequences

- Cheating requires actual input skill; fake hits, teleportation, cooldown skips, and map/boon forgery are structurally prevented.
- Some legitimate high-latency shots beyond 250 ms rewind require leading; clients cannot force more rewind.
- No third-party scripts, external fonts, or CDNs keeps CSP tight and privacy simple; UI/art assets must be self-hosted/procedural.
- Enabling deployment providers must preserve WebSocket upgrades and forwarding config; docs/deployment.md will carry a checklist.
- Security tests are part of the definition of done, not a late audit.

## Alternatives considered

- Client-authoritative simulation for simplicity: rejected; trivial cheats and desync.
- localStorage session tokens: readable by XSS; HttpOnly cookies + strict CSP + Origin allowlist are stronger.
- CORS wildcard or permissive origin reflection: rejected (CSWSH risk).
- JWT-in-URL for sockets: leaks in logs/history; rejected.
- Allowing all transports (polling fallback): rejected to reduce request/DoS surface; modern browsers support WebSocket.

## References

- OWASP WebSocket Security, Input Validation, CSP, Session Management cheat sheets (`PLAN.md` §12)
- `PLAN.md` §5, §11
- `docs/system-contracts.md` C2 §1, C3, C7
