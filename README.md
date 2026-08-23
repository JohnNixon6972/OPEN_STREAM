# GameRoom

Self-hosted private voice rooms with high-quality, low-latency screen sharing.

Small group of friends, one private room, everyone talking and watching each other's
games at up to 1440p60. No directory, no discovery, no public broadcasting — rooms exist
only for people you send a link to.

Built on **Next.js + PostgreSQL + Redis** for the application and **LiveKit** (WebRTC SFU)
for media. Media never touches the web server: the app issues a signed token, and the
browser talks straight to the SFU.

---

## Quick start

```bash
git clone <your-fork> gameroom
cd gameroom

cp .env.example .env
# Generate real secrets — the placeholders will not boot:
#   AUTH_SECRET:          openssl rand -base64 48
#   LIVEKIT_API_SECRET:   openssl rand -hex 24
#   POSTGRES_PASSWORD / REDIS_PASSWORD: anything long

npm install
docker compose up -d          # PostgreSQL + Redis + LiveKit
npm run db:migrate            # create the schema
npm run dev
```

Open <http://localhost:3000>.

Register, create a room, generate an invite, and open that invite in a second browser
profile (or a private window) as a second account. That is the whole product.

> **Note on `.env`** — this repo keeps ONE `.env` at the root, shared by docker compose,
> the Prisma CLI and the app. `apps/web/next.config.ts` loads it explicitly, because
> Next.js only auto-loads `.env` from the app directory.

### Running the app in Docker too

```bash
docker compose --profile app up -d --build
```

Adds the Next.js app as a container on port 3000. Migrations are applied automatically by
the entrypoint. Use this to check that what you are about to deploy actually works.

---

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Next.js dev server on :3000 |
| `npm run build` | Generate the Prisma client, then production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint, zero warnings tolerated |
| `npm run typecheck` | `tsc --noEmit` across the app and both packages |
| `npm test` | Unit tests (no database needed) |
| `npm run test:integration` | Service-layer tests against real PostgreSQL |
| `npm run test:all` | Both suites |
| `npm run db:migrate` | Create and apply a migration (development) |
| `npm run db:deploy` | Apply committed migrations (production) |
| `npm run db:studio` | Prisma Studio |
| `npm run db:reset` | Drop and recreate the database |
| `npm run infra:up` / `infra:down` | Just the backing services |
| `npm run db:seed` | Two dev accounts and a shared room, for testing a call |
| `node scripts/smoke-test.mjs` | End-to-end HTTP flow against a running server |
| `node scripts/webrtc-e2e.mjs` | Two real browsers, real WebRTC (needs Playwright) |

---

## Architecture

```
   Browser
      │
      │  1. HTTPS — auth, rooms, invites, tokens
      ▼
  Next.js app ──────► PostgreSQL   durable state: users, rooms, members, invites
      │         └───► Redis        ephemeral state: presence, rate limits
      │
      │  2. signed LiveKit token (never the API secret)
      ▼
   Browser ═══════════════════════► LiveKit SFU ═══════► other participants
              3. WebRTC media                  media fan-out
              (UDP 7882 / TCP 7881)
```

**The application server never carries media.** It answers "who are you, may you be in
this room" and hands back a token scoped to exactly one room. Everything after that is
browser ↔ SFU. That is what keeps voice latency in the tens of milliseconds and lets one
modest VPS serve a room full of 1440p60 screen shares.

Full detail, including why each piece was chosen: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

### Project layout

```
apps/web/                Next.js application (UI + API)
  src/app/               routes: pages and API handlers
  src/components/        UI — ui/ primitives, room/, dashboard/, auth/
  src/media/             all WebRTC/LiveKit logic, isolated from React views
  src/server/            server-only: auth, services, LiveKit, Redis, logging
  src/lib/               isomorphic helpers, schemas, API client
  tests/                 unit/ and integration/
packages/config/         quality profiles, codec policy, limits — pure, shared, testable
packages/database/       Prisma schema, migrations, client, id generation
infra/                   livekit.yaml, coturn, Caddyfile
docs/                    architecture, deployment, TURN, test plan, limitations
scripts/                 end-to-end verification
```

---

## Media quality

Screen-share presets, selected per share:

| Preset | Target | Bitrate | Notes |
| --- | --- | --- | --- |
| Balanced | 1080p60 | 8–12 Mbps | Safe default on almost any machine |
| High | 1080p60 | 15–20 Mbps | Same resolution, ~2× bitrate — for fast motion |
| Ultra | 1440p60 | 20–30 Mbps | Needs a strong uplink and a GPU encoder |
| Maximum | up to 4K60 | 35–50 Mbps | Experimental; expect fallback |

**These are targets, not guarantees.** What actually goes out depends on your upload
bandwidth, every viewer's download, your CPU/GPU, and browser codec support. The app says
so in the share dialog, and the developer panel shows what is really happening. Read
**[docs/LIMITATIONS.md](docs/LIMITATIONS.md)** before promising anyone 4K.

**Codecs**: AV1 → VP9 → H.264 for screen share, VP9 → H.264 → VP8 for camera, Opus for
audio. The browser is probed for what it can *encode*, and if nothing preferred is
available WebRTC negotiates freely rather than being forced into a codec that fails.

**Adaptation**: a hysteresis controller walks a ladder — 2160p60 → 1440p60 → 1080p60 →
1080p30 → 720p30 → 540p30 — stepping down after 6 seconds of trouble and back up only
after 30 seconds of calm, with a 12-second cooldown between any two changes. Resolution is
given up before frame rate above 1080p, because a smooth lower-resolution game reads far
better than a sharp slideshow.

**Camera is deliberately small.** While you are screen sharing, your webcam drops to
360p/400 kbps — about 2% of an Ultra share. Your game gets the bandwidth.

---

## Features

- Email/password accounts, bcrypt (cost 12, SHA-256 pre-hash so long passphrases are not truncated)
- Database-backed sessions with instant revocation; only a SHA-256 hash of the token is stored
- Private rooms with unguessable ids; invite links with expiry, use limits and revocation
- Voice with per-participant volume, device selection, push-to-talk, microphone test
- Camera with device selection and preview
- Screen share with quality/FPS/content-type selection and optional system audio
- Multiple simultaneous screen shares with a switcher, and subscription management so
  unwatched shares cost a thumbnail's bandwidth instead of 30 Mbps
- Connection quality per participant; developer diagnostics on `Ctrl/⌘ + Shift + D`
- Keyboard shortcuts: `M` mic, `V` camera, `S` share, `Esc` stop sharing

---

## Testing

```bash
npm test                  # 146 unit tests — pure logic, no services required
npm run test:integration  # 83 tests against real PostgreSQL
```

Integration tests need the database up (`docker compose up -d postgres && npm run db:deploy`).
They truncate every table between tests, so point them at a scratch database.

### End-to-end

```bash
# HTTP flow: registration → invite → join → tokens → moderation → delete.
# Also opens a real WebSocket to LiveKit with the token the app minted.
node scripts/smoke-test.mjs http://localhost:3000

# Two real Chromium instances with synthetic camera/microphone: voice, screen share
# both ways, switching, mute, camera, leave. Playwright is already a devDependency;
# the browser binary is a separate one-time download.
npx playwright install chromium
node scripts/webrtc-e2e.mjs http://localhost:3000
```

The browser test verifies the things that cannot be faked: that user 2 decodes real video
frames from user 1's share, that a live audio track arrives, and that mute state
propagates. On the reference run it decodes **1920×1080 AV1**.

Manual procedure for everything a headless browser cannot cover — real networks, NAT,
degradation, permission denial: **[docs/WEBRTC_TEST_PLAN.md](docs/WEBRTC_TEST_PLAN.md)**.

---

## Environment variables

Full annotated list in [`.env.example`](.env.example). The ones without defaults:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `AUTH_SECRET` | Session/CSRF secret. `openssl rand -base64 48` |
| `LIVEKIT_URL` | **Browser-facing** LiveKit URL (`ws://localhost:7880`, `wss://livekit.example.com`) |
| `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` | Must match `LIVEKIT_KEYS` in docker-compose |
| `NEXT_PUBLIC_APP_URL` | Public origin; used for invite links and secure cookies |

Optional: `REDIS_URL` (falls back to an in-process store), `LIVEKIT_INTERNAL_URL` (when
the server reaches LiveKit at a different address than the browser), `TURN_*`,
`TRUST_PROXY`, `LOG_LEVEL`, `LOG_PRETTY`.

No secret is ever sent to the browser. The LiveKit API secret is used only to sign tokens
server-side.

---

## Configuring LiveKit

`infra/livekit/livekit.yaml` (dev) and `livekit.prod.yaml` (template).

Two things bite people, both called out in the file itself:

1. **LiveKit does not expand `${ENV_VAR}` in its config.** Every value must be a literal.
   API key *secrets* therefore arrive through the `LIVEKIT_KEYS` environment variable so
   nothing sensitive is committed.

2. **`rtc.node_ip` decides which address ICE candidates advertise.** In Docker, LiveKit
   otherwise advertises its bridge address (e.g. `172.18.0.4`), which your browser cannot
   route to — the call connects, shows both participants, then dies with "lost contact
   with the media server". The dev config pins `127.0.0.1`. Testing from another machine
   on your LAN? Set it to your host's LAN address and update `LIVEKIT_URL` to match.

Media uses a single muxed UDP port (7882) plus a TCP fallback (7881) instead of a large
port range: one firewall rule, instant container start-up, no throughput cost.

---

## Deployment and TURN

- **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** — Ubuntu VPS, Caddy, HTTPS, firewall ports,
  kernel tuning, server sizing, backups.
- **[docs/TURN.md](docs/TURN.md)** — coturn setup, when TURN is actually needed, and how
  to verify it is being used.

Short version: TCP 443 (app + signalling via Caddy), **UDP 7882 and TCP 7881 open
directly to the internet, not proxied**. Media bypasses the reverse proxy entirely.

---

## Browser support

| | Voice | Camera | Screen share | Screen-share audio |
| --- | --- | --- | --- | --- |
| Chrome / Edge (desktop) | ✅ | ✅ | ✅ | ✅ tab + system |
| Firefox (desktop) | ✅ | ✅ | ✅ | ❌ not implemented |
| Safari (desktop) | ✅ | ✅ | ⚠️ whole screen only | ❌ |
| Mobile browsers | ✅ | ✅ | ❌ platform limitation | ❌ |

The app detects all of this and tells the user before they try, rather than failing
mid-call. Details and the reasoning: [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

---

## Security

- bcrypt cost 12 with SHA-256 pre-hashing; identical timing whether or not an account exists
- Sessions in the database, `httpOnly` + `SameSite=Lax` + `Secure` on HTTPS, revocable
- CSRF: origin check **and** double-submit token, on every state-changing request
- Zod validation shared by client and server; the server never trusts the client's copy
- Room membership re-derived from the database on every request — middleware only does an
  optimistic redirect, never authorisation
- Non-members get `404`, not `403`, so room ids cannot be probed
- Rate limits on login (per IP *and* per account), registration, invites, tokens, and a
  blanket API backstop
- Logs are redacted by pino: passwords, tokens, cookies and invite codes never reach disk

`npm audit` reports advisories in `deepmerge-ts`, reachable only through the **Prisma CLI's
config loader** — a development dependency, not the runtime client. It does not ship in the
production image.

---

## Extension points

Designed for, but deliberately not implementing: text chat and reactions (the LiveKit data
channel is already permitted in every token), friends and presence (Redis presence is
already keyed per room), recording (LiveKit Egress), OAuth (`user-service.ts` is the only
file that knows about passwords), and moderation tooling (roles and the audit log exist).

## Licence

Yours to do with as you like.
