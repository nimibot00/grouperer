# Deployment & Operations

> Normative sources: [`PLAN.md`](../PLAN.md) §4.9 and [`docs/system-contracts.md`](./system-contracts.md) C7.
> Deployment is manual/approved for `v0.1.0`; no automatic production deploy workflow is enabled.

## Build and run locally

Prerequisites: Node **26.15.1** (`.nvmrc`) and pnpm **10.29.2** (`packageManager`, `engine-strict=true`).

```bash
pnpm install --frozen-lockfile
pnpm build                 # tsc -b + Vite production SPA build
pnpm verify                # format, lint, typecheck, unit/integration tests, build, budgets, boundaries
pnpm load:smoke            # short 4-player bot load smoke
pnpm test:e2e              # Playwright suite against the test-mode fast-balance server
pnpm start                 # serves API + SPA from apps/server/dist/main.js on PORT (default 3000)
```

In development, `pnpm --filter @grouperer/web dev` serves Vite on `http://localhost:5173` and proxies
`/api` and `/socket.io` to `http://localhost:3000` (`APP_ORIGINS` defaults to localhost:5173 and
localhost:3000 outside production). Run the built server with `pnpm build && pnpm start` for a
single-origin local session. Copy `.env.example` to `.env` to configure it; `pnpm start` loads
`.env` automatically via Node's `--env-file-if-exists` (missing file is fine). `.env` is ignored by
Git and Docker.

## Environment variables

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `NODE_ENV` | no | `development` | `development`, `test`, `production`. Production enables `Secure` cookies, HSTS, and requires `APP_ORIGINS`. |
| `PORT` | no | `3000` | HTTP + WebSocket listen port. |
| `APP_ORIGINS` | **production** | localhost dev origins | Comma-separated exact browser origins allowed on `POST /api/session` and Socket.IO handshake (e.g. `https://play.example.com`). The SPA CSP `connect-src` is derived from this list. |
| `TRUST_PROXY` | no | `false` | Strict boolean (`true`/`false`); set only behind a trusted reverse proxy. |
| `MAX_ACTIVE_ROOMS` | no | `100` | In-memory room cap. |
| `LOG_LEVEL` | no | `info` | Fastify/pino level; `trace` is rejected at boot in production (use `debug` or higher). |
| `E2E_FAST_BALANCE` | no | unset | **Test harness only.** Applied only when `NODE_ENV=test` and `E2E_FAST_BALANCE=1`; ignored with a warning in production. Never expose to clients. |

Secrets/tokens/cookies must not be baked into images or logged. The server has no outbound network
dependencies and stores nothing on disk; room and session state is in-memory and resets on restart.

## Docker image

The multi-stage `Dockerfile` builds with Node 26 LTS slim, installs production-only dependencies in
the runtime stage, runs as the unprivileged `node` user, exposes port 3000, and defines a
`HEALTHCHECK` against `/healthz`.

```bash
docker build -t grouperer:0.1.0 .

docker run --detach --name grouperer \
  --publish 3000:3000 \
  --read-only --tmpfs /tmp \
  --cap-drop ALL --security-opt no-new-privileges \
  --env NODE_ENV=production \
  --env PORT=3000 \
  --env APP_ORIGINS=https://play.example.com \
  grouperer:0.1.0

curl -fsS http://127.0.0.1:3000/healthz   # {"ok":true}
```

With one origin serving both the SPA and API, set `APP_ORIGINS` to that browser-visible origin
(scheme + host + optional port). For local container smoke checks use
`APP_ORIGINS=http://localhost:3000`. The server writes nothing to disk, so the container runs
read-only with all Linux capabilities dropped and `no-new-privileges`; the CI `Container` job boots
the image with those same flags and verifies `/healthz`, SPA HTML and the non-root UID.

### Reverse proxy / TLS

Terminate TLS at a reverse proxy and forward both HTTP and WebSocket upgrades to port 3000. The
Socket.IO client uses WebSocket-only transport (`/socket.io/` with `path: /socket.io/`, no polling
fallback). Set `TRUST_PROXY=true` only when the proxy is trusted; keep the 8 KB request body /
socket buffer limits and security headers intact. Do not strip the `Set-Cookie` attributes.

### Health and operations

- `GET /healthz` returns `{"ok":true}` with no auth or internal details.
- Static assets under `/assets/` are content-hashed and served `Cache-Control: public,
  max-age=31536000, immutable`; `index.html` and SPA fallbacks are `no-cache` so new deploys apply
  immediately.
- `SIGINT`/`SIGTERM` trigger graceful shutdown: runners stop, sockets disconnect, HTTP server closes.
- Because rooms are in-memory, restarting or scaling horizontally drops active rooms and sessions.
- Rollback: redeploy the previous image tag; no database migrations exist for `v0.1.0`.

## Releases

Version tags follow SemVer (`v0.1.0` first). Pushing a `v*` tag runs
`.github/workflows/release.yml`, which checks that the tag matches `package.json`, runs the
production audit (`--audit-level moderate`), `pnpm verify`, the short load smoke, the Playwright
E2E suite and `docker build`, extracts the curated `CHANGELOG.md` section with
`scripts/capture-release-notes.mjs`, and publishes a GitHub Release.
The workflow has `contents: write` only in the release job (top-level permission is read) and
does not push images or deploy; production deployment remains manual and approved following this
document. The release gate checklist lives in [`docs/release-checklist.md`](./release-checklist.md).

## CI gates

`Quality` runs `pnpm verify` (includes bundle gzip budgets, dependency boundary check, frame budget)
and the short load smoke. `E2E` builds the E2E-only web bundle (with the guarded fast-balance hook)
and runs Playwright Chromium scenarios. `Container` builds the Docker image, boots it, verifies
`/healthz`, non-root UID, and SPA HTML serving, then stops it. All GitHub Actions are pinned to
commit SHAs and run with `permissions: contents: read`.
